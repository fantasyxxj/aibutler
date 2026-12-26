'use strict';
// 谨慎模式三档(core/cautious-gate.js · core/guard-rules.js)认 Bash 命令用的写法 ——
// 从配置 main/guard_patterns.json 读, 不写死在代码里: 本机覆盖层改了当场生效, 规矩热更新(core/rules-update.js)
// 换上新版后清了配置缓存, 下一次判定就用新写法(作者 12-25 定)。
// 每一项单独编译: 哪一项写坏了, 只那一项退回出厂那份(core/config/main/guard_patterns.json), 并报一行日志 ——
// 不能因为一处写错就整张表失效, 更不能因此全放行。

const fs = require('fs');
const path = require('path');

const FACTORY = path.join(__dirname, 'config', 'main', 'guard_patterns.json');
const REGEX_KEYS = ['delete', 'py_delete', 'write', 'ssh', 'sftp', 'http_write', 'http_get', 'py_db', 'sql_write'];
const LIST_KEYS = ['copy_tools', 'http_tools', 'db_clients'];
// commands 一节(core/guard-rules.js 的分类表): 名单 → 类别; 每个名单、args 里每个程序、每一档都单独退回出厂
const CLASS_LISTS = ['readonly', 'write', 'delete', 'network', 'db', 'system'];
const CLASSES = new Set([...CLASS_LISTS, 'fetch', 'runner', 'unknown']);   // fetch 只出现在 args 规则里(curl 读外网)
const LEVEL_CATS = new Set(['write', 'delete', 'network', 'fetch', 'db', 'system', 'script', 'unknown']);

let factory = null;
const factoryRaw = () => { if (!factory) factory = JSON.parse(fs.readFileSync(FACTORY, 'utf8')); return factory; };
const compiled = new WeakMap();   // 配置对象 → 编译好的表; 配置缓存一清, 拿到的是新对象, 自然重编

function raw() {
  try { const v = require('./host').cfg.json('main/guard_patterns'); if (v && typeof v === 'object') return v; }
  catch (e) { if (!/宿主没注入/.test(e.message)) console.error('[guard-patterns] 读配置失败, 用出厂那份:', e.message); }
  return factoryRaw();
}

function regex(spec) {
  const s = typeof spec === 'string' ? { re: spec } : spec;
  if (!s || typeof s.re !== 'string' || !s.re) throw new Error('缺 re');
  if (s.flags && !/^[imsu]*$/.test(s.flags)) throw new Error(`flags 只能是 i/m/s/u: ${s.flags}`);
  return new RegExp(s.re, s.flags || '');
}
function list(v) {
  if (!Array.isArray(v) || !v.length || !v.every((x) => typeof x === 'string' && x)) throw new Error('要非空的字符串数组');
  return new Set(v);
}
function subs(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('要「命令: 正则」对象');
  const m = {};
  for (const [k, v] of Object.entries(o)) if (!k.startsWith('_')) m[k] = regex(v);
  return m;
}

// args 里一个程序的规则表: [{ if?, unless?, local?, class }], 按顺序第一条命中的算数
function argRules(v) {
  if (!Array.isArray(v) || !v.length) throw new Error('要非空的规则数组');
  return v.map((r) => {
    if (!r || typeof r !== 'object' || !CLASSES.has(r.class)) throw new Error(`class 只能是 ${[...CLASSES].join('/')}`);
    return { if: r.if ? regex(r.if) : null, unless: r.unless ? regex(r.unless) : null, local: !!r.local, class: r.class };
  });
}
function cats(v) {
  if (!Array.isArray(v) || !v.every((x) => LEVEL_CATS.has(x))) throw new Error(`要类别数组(${[...LEVEL_CATS].join('/')})`);
  return new Set(v);
}
function commands(src) {
  const f = factoryRaw().commands;
  const s = (src && src.commands) || f;   // 覆盖层是 12-25 以前那份(没有 commands 一节): 整节用出厂的, 不当写坏
  const pick = (key, make, a = s, b = f) => {
    try { return make(a[key]); }
    catch (e) {
      if (a !== b) console.error(`[guard-patterns] commands.${key} 写坏了, 这一项用出厂那份: ${e.message}`);
      return make(b[key]);
    }
  };
  const byName = new Map();   // 程序名 → 类别; 同名出现在几个名单里时, 排在后面的(更要紧的)算数
  for (const k of CLASS_LISTS) for (const n of pick(k, list)) byName.set(n, k);
  const runners = pick('runners', list);
  const sysRunners = pick('system_runners', list);
  const args = {};
  const names = new Set([...Object.keys(f.args || {}), ...Object.keys((s.args && typeof s.args === 'object') ? s.args : {})].filter((k) => !k.startsWith('_')));
  for (const n of names) {
    const own = s.args && s.args[n] !== undefined ? s.args : f.args;
    if (!own || own[n] === undefined) continue;
    args[n] = pick(n, argRules, own, f.args && f.args[n] !== undefined ? f.args : own);
  }
  const levels = {};
  for (const lv of ['cautious', 'default', 'none']) levels[lv] = pick(lv, cats, s.levels || {}, f.levels);
  return { byName, runners, sysRunners, args, levels, localHosts: pick('local_hosts', regex), systemPaths: pick('system_paths', regex) };
}

function build(src) {
  const f = factoryRaw();
  const pick = (grp, key, make) => {
    try { return make(src[grp][key]); }
    catch (e) {
      if (src !== f) console.error(`[guard-patterns] ${grp}.${key} 写坏了, 这一项用出厂那份: ${e.message}`);
      return make(f[grp][key]);
    }
  };
  const bash = {};
  for (const k of REGEX_KEYS) bash[k] = pick('bash', k, regex);
  for (const k of LIST_KEYS) bash[k] = pick('bash', k, list);
  const ro = { read: pick('ssh_readonly', 'read', list), sub: pick('ssh_readonly', 'sub', subs), curl_write: pick('ssh_readonly', 'curl_write', regex) };
  return { bash, ro, cmds: commands(src) };
}

function get() {
  const src = raw();
  let v = compiled.get(src);
  if (!v) { v = build(src); compiled.set(src, v); }
  return v;
}

module.exports = { get, FACTORY };
