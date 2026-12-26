'use strict';
// guard-rules.js — 三档授权(core/cautious-gate.js)给 Bash 命令分类(作者 12-25 定: 像 Claude Code 的权限那样只看命令本身,
// 脚本里面写了什么程序看不见, 也不去猜)。
//
// 一条命令先切段(; && || | & 换行 ( ) $(…) heredoc, core/remote-readonly.js split), 每段取程序名查配置
// main/guard_patterns.json 的 commands 表: readonly 放行 · write / delete / network / db / system 是改东西的 ·
// runners 是跑脚本的 · 表里没有的算 unknown。每段得出它要授权的「需要」(need): { cat, obj }, cat 是类别
// (write delete network db system script unknown), obj 是程序认出来的对象 ——
//   file 文件路径 · script 脚本路径 + 内容 sha256 · inline 命令里直接给的代码(-c / -e / heredoc)的 sha256 ·
//   host 机器 · db 库文件 · cmd 认不出对象时就是这段命令本身(「以后都允许」存成前缀规则, 同 Claude 的 Bash(git commit:*))。
// 授权只认这些程序算出来的对象, 不认模型列的清单 —— 12-25 狂小弟两次点「这件活都允许」范围都是空的, 就是因为范围靠模型写。
// 人格自己的记忆目录、.work 草稿目录、系统临时目录里写和删不算(cautious-gate 传 exempt 进来)。

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const RR = require('./remote-readonly');

const GP = () => require('./guard-patterns').get();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const DEV = /^\/dev\/(null|stdout|stderr|tty|fd\/\d+)$/;
const SCRIPT_MAX = 2 * 1024 * 1024;   // 读脚本算指纹的上限; 更大的认不准, 只给「这一次」
// 行首这些词不是程序: 关键字 · 只改怎么跑的前缀(nohup time nice …)
const SKIP_HEAD = /^(do|done|then|else|elif|fi|if|while|until|!|\{|\}|nohup|time|exec|builtin|nice|caffeinate|stdbuf|setsid)$/;
const base = (w) => String(w || '').replace(/^.*\//, '');

// 程序名 + 参数 → 类别: args 规则(按顺序第一条命中的) → runners → 各类名单 → unknown
function lookup(name, argStr, C) {
  const t = (re) => re.test(argStr) || re.test(' ' + argStr);
  for (const r of C.args[name] || []) {
    if (r.if && !t(r.if)) continue;
    if (r.unless && t(r.unless)) continue;
    if (r.local && !localOnly(argStr, C)) continue;
    return r.class;
  }
  if (C.runners.has(name) || C.sysRunners.has(name)) return 'runner';
  return C.byName.get(name) || 'unknown';
}
const urlHosts = (s) => [...String(s).matchAll(/\b(?:https?|ftp):\/\/(\[[^\]]+\]|[^/:\s'"?#]+)/g)].map((m) => m[1]);
function localOnly(argStr, C) { const hs = urlHosts(argStr); return hs.length > 0 && hs.every((h) => C.localHosts.test(h)); }

// 一段里每个参数怎么变成路径: 先展开 $VAR / ~, 相对路径按前面 cd 到的目录补; 认不准的 sure=false(不给「以后都允许」)
function resolver(st) {
  return (arg) => {
    const raw = String(arg || '');
    let v = RR.expand(raw.replace(/^~(?=\/|$)/, os.homedir()), st.vars);
    if (v == null || v.includes(RR.SUB_MARK)) return { path: raw, sure: false };
    if (path.isAbsolute(v)) return { path: path.resolve(v), sure: true };
    if (!st.cwd) return { path: v, sure: false };
    return { path: path.resolve(st.cwd, v), sure: st.cwdSure };
  };
}
const fileObj = (r) => ({ kind: 'file', value: r.path, sure: r.sure });
const cmdObj = (ws) => ({ kind: 'cmd', value: ws.join(' '), prefix: prefixOf(ws), sure: true });
// 前缀规则: 程序名 + 第一个像子命令的词(git commit · npm install · launchctl load); sudo 带上后面那个程序
function prefixOf(ws) {
  const w = ws[0] === 'sudo' ? ws.slice(1) : ws;
  const head = base(w[0] || '');
  const sub = w[1] && /^[A-Za-z][\w.-]*$/.test(w[1]) ? ` ${w[1]}` : '';
  return `${ws[0] === 'sudo' ? 'sudo ' : ''}${head}${sub}`;
}

// 脚本: 读出内容算指纹。读不到(不存在、太大、是目录)的 sha='unreadable', 只能一次一批
function scriptObj(r) {
  try {
    const s = fs.statSync(r.path);
    if (s.isFile() && s.size <= SCRIPT_MAX) return { kind: 'script', value: r.path, sha: sha256(fs.readFileSync(r.path)), sure: r.sure, exists: true };
  } catch (_) { /* 不存在 */ }
  return { kind: 'script', value: r.path, sha: 'unreadable', sure: false, exists: false };
}
const inlineObj = (code) => ({ kind: 'inline', value: sha256(String(code)), sha: sha256(String(code)), code: String(code), sure: true });

// 跑脚本的那段: 认出脚本文件或直接给的代码
function runnerTarget(name, args, seg, res) {
  const inlineFlag = { python: '-c', python2: '-c', python3: '-c', bash: '-c', sh: '-c', zsh: '-c', fish: '-c', node: /^(-e|--eval|-p|--print)$/, deno: /^(-e|eval)$/, bun: /^(-e|--eval)$/, perl: /^-[a-zA-Z]*e$/, ruby: '-e', php: '-r', osascript: '-e', lua: '-e', Rscript: '-e', swift: '-e' }[name];
  const isInline = (a) => (inlineFlag instanceof RegExp ? inlineFlag.test(a) : a === inlineFlag);
  const withVal = /^(-W|-X|-r|--require|--import|--loader|-I|-M|--config|-C)$/;   // 带值的选项, 值不是脚本
  const codes = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (isInline(a)) { codes.push(args[i + 1] || ''); i++; continue; }
    if (a === '-m' && /^python/.test(name)) return { inline: args.slice(i).join(' ') };
    if (codes.length) continue;
    if (a === '-' ) break;
    if (a.startsWith('-')) { if (withVal.test(a)) i++; continue; }
    if ((name === 'deno' || name === 'bun') && a === 'run') continue;
    return { script: res(a) };
  }
  if (codes.length) return { inline: codes.join('\n') };
  return { inline: seg.heredoc != null ? seg.heredoc : '' };   // python3 - <<EOF / 光一个 bash: 代码从标准输入来
}

// 改文件的命令要改的是哪些路径; 认不出就返回 null(按整段命令授权)
function writeTargets(name, args) {
  const pos = args.filter((a) => a && !a.startsWith('-'));
  if (/^(cp|install|ditto|ln)$/.test(name)) return pos.slice(-1);
  if (/^(mv|mkdir|touch|tee|mkfifo)$/.test(name)) return pos;
  if (/^(chmod|chown|chgrp)$/.test(name)) return pos.slice(1);
  if (name === 'sed' || name === 'perl') {
    const vals = new Set(); args.forEach((a, i) => { if (a === '-e' || a === '--expression') vals.add(i + 1); });
    const files = args.filter((a, i) => a && !a.startsWith('-') && !vals.has(i));
    return vals.size ? files : files.slice(1);
  }
  if (name === 'dd') return args.filter((a) => a.startsWith('of=')).map((a) => a.slice(3));
  return null;
}
function deleteTargets(name, args) {
  if (name === 'find') { const k = args.findIndex((a) => /^[-(!]/.test(a)); const roots = args.slice(0, k < 0 ? args.length : k); return roots.length ? roots : ['.']; }
  if (name === 'truncate') return args.filter((a, i) => !a.startsWith('-') && args[i - 1] !== '-s');
  if (name === 'git') return null;
  return args.filter((a) => a && !a.startsWith('-'));
}
function hostOf(name, args, seg, C, P) {
  if (name === 'ssh') { const c = RR.sshCalls(seg.text).find((x) => x.host); return c && c.host; }
  if (P.bash.copy_tools.has(name)) { const c = RR.copyCalls(seg.text, P.bash.copy_tools).find((x) => x.host); return c && c.host; }
  const u = urlHosts(args.join(' '))[0]; if (u) return u;
  if (/^(sftp|nc|ncat|netcat|telnet|ftp)$/.test(name)) { const a = args.find((x) => !x.startsWith('-') && !/^\d+$/.test(x)); return a && a.replace(/^[^@]*@/, ''); }
  return '';
}

function hostsAllLocal(name, seg, C, P) {
  const hs = name === 'ssh' ? RR.sshCalls(seg.text).map((x) => x.host)
    : P.bash.copy_tools.has(name) ? RR.copyCalls(seg.text, P.bash.copy_tools).filter((c) => c.remote).map((c) => c.host) : [];
  return hs.length > 0 && hs.every((h) => h && C.localHosts.test(h));
}

// 一段 → { text, cls, needs }
function classifySeg(seg, st, ctx) {
  const P = GP(); const C = P.cmds;
  const res = resolver(st);
  const { words: raw, redirs } = RR.parseSeg(seg.text);
  const needs = []; const redirNeeds = [];
  const sysPath = (p) => C.systemPaths.test(p);
  for (const r of redirs) {   // > 文件: 排在这段程序自己的需要后面(卡片上先说跑什么, 再说写到哪)
    if (DEV.test(r.target)) continue;
    const f = res(r.target);
    redirNeeds.push({ cat: sysPath(f.path) ? 'system' : 'write', obj: fileObj(f) });
  }
  let w = raw.slice(); let sudo = false;
  for (;;) {
    if (!w.length) break;
    if (SKIP_HEAD.test(w[0]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])) { w.shift(); continue; }
    if (w[0] === 'env' && w.length > 1) { w.shift(); while (w.length && (/^-/.test(w[0]) || /^[A-Za-z_]\w*=/.test(w[0]))) w.shift(); continue; }
    if (/^g?timeout$/.test(w[0]) && w.length > 2) { w.shift(); while (w.length && /^-/.test(w[0])) w.shift(); w.shift(); continue; }
    if (w[0] === 'perl' && w[1] === '-e' && /exec\s*@ARGV/.test(w[2] || '')) { w.splice(0, 3); continue; }   // 本机的 timeout 替身: perl -e 'alarm N; exec @ARGV' 命令…
    if (w[0] === 'xargs') { w.shift(); while (w.length && /^-/.test(w[0])) { const o = w.shift(); if (/^-[nIPLdsE]$/.test(o)) w.shift(); } continue; }
    if (w[0] === 'command' && w[1] && !/^-/.test(w[1])) { w.shift(); continue; }
    if (w[0] === 'sudo' || w[0] === 'doas') { sudo = true; w.shift(); while (w.length && /^-/.test(w[0])) { const o = w.shift(); if (/^-[ugpChrtD]$/.test(o)) w.shift(); } continue; }
    break;
  }
  const out = (cls) => { needs.push(...redirNeeds); return { text: seg.text, cls: needs.length && cls === 'readonly' ? 'act' : cls, needs }; };
  if (!w.length) return out('readonly');
  if (sudo) { needs.push({ cat: 'system', obj: cmdObj(['sudo', ...w]) }); return out('act'); }
  const name = base(w[0]); const args = w.slice(1); const argStr = args.join(' ');
  if (name === 'cd' || name === 'pushd') {
    const a = args.find((x) => !x.startsWith('-'));
    if (!a) { st.cwd = os.homedir(); st.cwdSure = true; }
    else { const r = res(a); st.cwd = r.sure || st.cwd ? r.path : null; st.cwdSure = r.sure; if (!path.isAbsolute(st.cwd || '')) st.cwd = null; }
    return out('readonly');
  }
  const known = C.byName.has(name) || C.runners.has(name) || C.sysRunners.has(name) || C.args[name];
  let cls = w[0].includes('/') && !known ? 'runner' : lookup(name, argStr, C);
  if (cls === 'network' && name === 'ssh' && RR.sshReadOnly(seg.text)) cls = 'readonly';
  if (P.bash.copy_tools.has(name) && cls === 'network' && !RR.copyCalls(seg.text, P.bash.copy_tools).some((c) => c.remote)) cls = 'write';
  // 连的是本机回环(127.0.0.1 / localhost …): 改东西也只改本机, 按改文件问(默认档不问); ssh 到本机按里面那条命令本身判(rm 照旧算删除)
  if (cls === 'network' && hostsAllLocal(name, seg, C, P)) {
    const inner = name === 'ssh' && RR.sshCalls(seg.text)[0].remote;
    if (!inner) cls = 'write';
    else { for (const s of analyze(inner, { cwd: os.homedir() })) needs.push(...s.needs); return out(needs.length ? 'act' : 'readonly'); }
  }
  if (cls === 'db' && P.bash.db_clients.has(name) && !P.bash.sql_write.test(`${seg.text}\n${seg.heredoc || ''}`)) cls = 'readonly';

  if (cls === 'readonly') return out('readonly');
  if (cls === 'runner') {
    const t = w[0].includes('/') && !known ? { script: res(w[0]) } : runnerTarget(name, args, seg, res);
    const obj = t.script ? scriptObj(t.script) : inlineObj(t.inline);
    let cat = C.sysRunners.has(name) ? 'system' : 'script';
    // 直接写在命令里的代码看得见: 删文件、写库照旧按那一类问(默认档也问)
    if (obj.kind === 'inline') {
      if (P.bash.py_delete.test(obj.code)) cat = 'delete';
      else if (P.bash.py_db.test(obj.code) && P.bash.sql_write.test(obj.code)) cat = 'db';
    }
    needs.push({ cat, obj });
    return out('runner');
  }
  if (cls === 'write' || cls === 'delete') {
    const ts = cls === 'write' ? writeTargets(name, args) : deleteTargets(name, args);
    if (!ts || !ts.length) needs.push({ cat: cls, obj: cmdObj(w) });
    else for (const a of ts) { const f = res(a); needs.push({ cat: cls === 'write' && sysPath(f.path) ? 'system' : cls, obj: fileObj(f) }); }
    return out('act');
  }
  if (cls === 'network' || cls === 'fetch') {   // fetch: curl 读外网, 谨慎档才问
    const h = name === 'git' ? '' : hostOf(name, args, seg, C, P);
    needs.push({ cat: cls, obj: h ? { kind: 'host', value: h, sure: !/\$/.test(h) } : cmdObj(w) });
    return out('act');
  }
  if (cls === 'db') {
    let obj = null;
    if (name === 'sqlite3') { const a = args.find((x) => !x.startsWith('-')); const f = a && res(a); if (f && f.sure) obj = { kind: 'db', value: f.path, sure: true }; }
    else { const m = seg.text.match(/(?:-h\s*|--host[= ])([\w.-]+)/); if (m) obj = { kind: 'host', value: m[1], sure: true }; }
    needs.push({ cat: 'db', obj: obj || cmdObj(w) });
    return out('act');
  }
  needs.push({ cat: cls === 'system' ? 'system' : 'unknown', obj: cmdObj(w) });
  return out(cls === 'system' ? 'act' : 'unknown');
}

const under = (p, d) => p === d || p.startsWith(d.endsWith('/') ? d : d + '/');
// 整条命令 → 每段 { text, cls, needs }; ctx = { cwd: 起点目录(人格目录), exempt: [不问的目录] }
function analyze(cmd, ctx = {}) {
  const vars = RR.assignments(String(cmd || ''));
  if (!vars.has('HOME')) vars.set('HOME', os.homedir());
  const st = { cwd: ctx.cwd ? path.resolve(ctx.cwd) : null, cwdSure: false, vars };
  const exempt = (ctx.exempt || []).filter(Boolean).map((d) => path.resolve(d));
  return RR.split(cmd).map((seg) => {
    const r = classifySeg(seg, st, ctx);
    r.needs = r.needs.filter((n) => !(n.obj.kind === 'file' && n.obj.sure && (n.cat === 'write' || n.cat === 'delete') && exempt.some((d) => under(n.obj.value, d))));
    return r;
  });
}

// Write / Edit 工具(谨慎档): 改的那个文件
function toolNeeds(name, input, ctx = {}) {
  const p = input && (input.file_path || input.notebook_path);
  if (!p) return [];
  const f = path.resolve(String(p).replace(/^~(?=\/|$)/, os.homedir()));
  const exempt = (ctx.exempt || []).filter(Boolean).map((d) => path.resolve(d));
  if (exempt.some((d) => under(f, d))) return [];
  return [{ cat: GP().cmds.systemPaths.test(f) ? 'system' : 'write', obj: { kind: 'file', value: f, sure: true, tool: name } }];
}

// 一个需要的钥匙(「这一次允许」按它认) 和 「以后都允许」存成什么规则
const needKey = (n) => `${n.cat}|${n.obj.kind}:${n.obj.value}${n.obj.sha ? '@' + n.obj.sha : ''}`;
function proposal(n) {
  const o = n.obj;
  if (!o.sure) return null;
  if (o.kind === 'script') return o.sha === 'unreadable' ? null : { kind: 'script', value: o.value, sha: o.sha, cat: n.cat };
  if (o.kind === 'inline') return { kind: 'inline', value: o.sha, cat: n.cat };
  if (o.kind === 'file') return { kind: 'dir', value: path.dirname(o.value), cat: n.cat };
  if (o.kind === 'host') return { kind: 'host', value: o.value, cat: n.cat };
  if (o.kind === 'db') return { kind: 'db', value: o.value, cat: n.cat };
  return { kind: 'prefix', value: o.prefix, cat: n.cat };
}
// 存下的规则管不管这个需要
function covers(rule, n) {
  const o = n.obj;
  switch (rule.kind) {
    case 'script': return o.kind === 'script' && o.value === rule.value && o.sha === rule.sha;
    case 'inline': return o.kind === 'inline' && o.sha === rule.value;
    case 'dir': return o.kind === 'file' && o.sure && n.cat === (rule.cat || 'delete') && under(o.value, rule.value);
    case 'host': return o.kind === 'host' && o.value === rule.value;
    case 'db': return o.kind === 'db' && o.value === rule.value;
    case 'prefix': { if (o.kind !== 'cmd') return false; const v = o.value; return v === rule.value || v.startsWith(rule.value + ' '); }
    default: return false;
  }
}

// 旧口径(谨慎模式 / 底线授权那套)的一个词: delete / remote / write / null。热更新门禁和旧测试用
function verdict(cmd) {
  const cats = new Set(analyze(cmd).flatMap((s) => s.needs.map((n) => n.cat)));
  if (cats.has('delete')) return 'delete';
  if (cats.has('network') || cats.has('db')) return 'remote';
  if (cats.has('fetch')) return null;   // 读外网在旧口径里也不算改动
  if (cats.has('write') || cats.has('system')) return 'write';
  return null;
}

module.exports = { analyze, toolNeeds, needKey, proposal, covers, prefixOf, verdict, sha256, SCRIPT_MAX };
