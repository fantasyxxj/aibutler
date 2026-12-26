'use strict';
// ssh 到别的机器上跑的命令是不是只读 —— 白名单判法(作者 12-23 定): 每一段都认得出是只读才放行, 认不出就当会改东西。
// 以前按「已知会改东西的命令」黑名单判, ssh my-server "deploy-ib" 这种自家脚本被当成只读放了过去。
// 给授权三档的命令分类 core/guard-rules.js 用(ssh 段: 远程命令逐段只读才放行); 切段、认程序名、认变量、拆重定向这几个
// shell 解析也放这里, 同用一套。

// 只读命令白名单、带子命令的规则、远程 curl 的写参数都在配置 main/guard_patterns.json 的 ssh_readonly 里(core/guard-patterns.js)
const RO = () => require('./guard-patterns').get().ro;
// ssh 自己带值的选项
const SSH_OPT_VAL = new Set(['-b', '-c', '-D', '-E', '-e', '-F', '-I', '-i', '-J', '-L', '-l', '-m', '-O', '-o', '-p', '-Q', '-R', '-S', '-W', '-w', '-B']);

// 粗切 shell 词: 认单双引号, 不展开变量
function words(s) {
  const out = []; let cur = ''; let q = null; let has = false;
  for (const ch of String(s)) {
    if (q) { if (ch === q) q = null; else cur += ch; continue; }
    if (ch === '"' || ch === "'") { q = ch; has = true; continue; }
    if (/\s/.test(ch)) { if (cur || has) out.push(cur); cur = ''; has = false; continue; }
    cur += ch;
  }
  if (cur || has) out.push(cur);
  return out;
}

// 从整条命令里取出每个 ssh 调用: { host, remote(远程命令原文, 空 = 交互登录), tunnel(只开端口转发) }
function sshCalls(cmd) {
  const calls = [];
  const w = words(cmd);
  for (let i = 0; i < w.length; i++) {
    if (!/(^|\/)ssh$/.test(w[i])) continue;
    let j = i + 1; let tunnel = false;
    while (j < w.length && w[j].startsWith('-')) {
      const o = w[j];
      if (/^-[a-zA-Z]*N/.test(o)) tunnel = true;
      j += SSH_OPT_VAL.has(o) ? 2 : 1;
    }
    const host = (w[j] || '').replace(/^[^@]*@/, '');
    const rest = w.slice(j + 1);
    // 远程命令到本地的管道/分号为止(引号里的已被 words 合成一个词)
    const k = rest.findIndex((x) => /^(\||;|&&|\|\||&)$/.test(x));
    calls.push({ host, remote: (k < 0 ? rest : rest.slice(0, k)).join(' '), tunnel });
    i = j;
  }
  return calls;
}

// 按 ; && || | 换行切段, 引号里的不切(grep -E "a|b" 是一个参数, 不是管道 —— 12-25 狂人两次只读 ssh 因此被拦)
function segments(s) {
  const t = String(s || ''); const out = []; let cur = ''; let q = null;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { cur += ch; if (ch === q) q = null; else if (ch === '\\' && q === '"' && i + 1 < t.length) cur += t[++i]; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === '\\' && i + 1 < t.length) { cur += ch + t[++i]; continue; }
    if (ch === ';' || ch === '\n' || ch === '|' || (ch === '&' && t[i + 1] === '&')) {
      out.push(cur); cur = '';
      if ((ch === '|' && t[i + 1] === '|') || ch === '&') i++;
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

// 一段命令真正执行的是哪个程序: 跳过 do/then 这类关键字、行首变量赋值、sudo/env/nohup/time/exec, 取文件名
function firstCmd(seg) {
  let ws = words(String(seg || '').replace(/^[({\s]+/, ''));
  for (;;) {
    if (ws.length && /^(do|done|then|else|elif|fi|esac|\{|\}|!|if|while|until)$/.test(ws[0])) { ws = ws.slice(1); continue; }
    if (ws.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(ws[0])) { ws = ws.slice(1); continue; }
    if (ws.length && /^(sudo|env|nohup|time|exec|command)$/.test(ws[0])) { ws = ws.slice(1); continue; }
    break;
  }
  return (ws[0] || '').replace(/^.*\//, '');
}

// 这条命令里 NAME=/路径 这样的赋值(含 export): 给 rm $W、sqlite3 "$DB" 认出真目标。值里还有认不出的 $ 就不记
function assignments(cmd) {
  const vars = new Map();
  for (const seg of segments(cmd)) {
    let ws = words(seg);
    if (ws[0] === 'export') ws = ws.slice(1);
    for (const w of ws) {
      const m = w.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s);
      if (!m) break;
      const v = expand(m[2], vars);
      if (v == null) vars.delete(m[1]); else vars.set(m[1], v);
    }
  }
  return vars;
}
// 把 $NAME / ${NAME} 换成已知的值; 还剩 $ 就返回 null(认不出)
function expand(s, vars) {
  const v = String(s).replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (all, a, b) => (vars.has(a || b) ? vars.get(a || b) : all));
  return v.includes('$') ? null : v;
}

// scp/rsync 调用: 某个参数写成 主机:路径(或 rsync://)才是往别的机器拷; 两端都是本机路径就只是改本机文件
// (12-25 本机 rsync 被当成远程, 还从提交说明「0.3.1: …」里取出主机名 0.3.1)
function copyCalls(cmd, tools) {
  const calls = [];
  for (const seg of segments(cmd)) {
    const c = firstCmd(seg);
    if (!tools.has(c)) continue;
    const ws = words(seg); const i = ws.findIndex((x) => x.replace(/^.*\//, '') === c);
    let host = ''; let remote = false;
    for (const a of ws.slice(i + 1)) {
      if (a.startsWith('-')) continue;
      const m = a.match(/^(?:rsync:\/\/)?(?:[^@\/\s]+@)?([A-Za-z0-9_][\w.-]*):/);
      if (/^rsync:\/\//.test(a) || (m && !/^[\/.~]/.test(a))) { remote = true; host = host || (m ? m[1] : ''); }
      else if (a.includes('$') && a.includes(':')) remote = true;   // $H:/x 认不出是哪台, 按远程算
    }
    calls.push({ tool: c, remote, host });
  }
  return calls;
}

// 一段远程命令是不是只读: 切段后每段第一个词都在白名单里, 且没有往文件里写的重定向
function readOnly(remote) {
  const s = String(remote || '').trim();
  if (!s) return false;
  if (/(^|[^0-9&>-])>>?\s*[^&\s=]/.test(s.replace(/[12]?>\s*\/dev\/null|[12]>&[12]/g, ' '))) return false;
  if (/\btee\b/.test(s)) return false;
  // $(…)、<(…)、反引号里的是另一条命令, 拆出来同样判; 嵌套认不出就不算只读
  const inner = []; let flat = s; let m;
  const SUBST = /[$<>]\(([^()]*)\)|`([^`]*)`/;
  while ((m = flat.match(SUBST))) { inner.push(m[1] != null ? m[1] : m[2]); flat = flat.replace(SUBST, ' _ '); }
  if (/\$\(|`/.test(flat)) return false;
  if (!inner.every((x) => !x.trim() || readOnly(x))) return false;
  const P = RO();
  for (const seg of segments(flat)) {
    let ws = words(seg);
    while (ws.length && /^(do|done|then|else|elif|fi|esac|\{|\}|!)$/.test(ws[0])) ws = ws.slice(1);
    if (/^(for|while|until|if|case|in)$/.test(ws[0] || '')) { if (ws[0] === 'for' || ws[0] === 'case') continue; ws = ws.slice(1); }
    while (ws.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(ws[0])) ws = ws.slice(1);   // 行首的变量赋值
    if (ws[0] === 'sudo') ws = ws.slice(1);
    if (ws[0] === 'timeout') ws = ws.slice(2);
    if (!ws.length || ws.every((x) => /^[0-9]?>&?[0-9]?$|^[0-9]?>\/dev\/null$/.test(x))) continue;   // 只剩 2>&1 这类重定向
    const c = ws[0].replace(/^.*\//, '');
    if (c === 'su') {   // su - user -c "…": 判里面那段
      const k = ws.indexOf('-c');
      if (k < 0 || !readOnly(ws[k + 1])) return false;
      continue;
    }
    const rest = ws.slice(1).join(' ');
    if (c === 'curl') { if (P.curl_write.test(rest)) return false; continue; }
    if (P.sub[c]) { if (!P.sub[c].test(rest)) return false; continue; }
    if (!P.read.has(c)) return false;
  }
  return true;
}

// 整条命令里的 ssh 全是只读(或只开隧道)才算只读; scp/rsync/sftp 由调用方判(core/guard-rules.js)
function sshReadOnly(cmd) {
  const calls = sshCalls(cmd);
  if (!calls.length) return false;
  return calls.every((c) => (c.tunnel && !c.remote) || readOnly(c.remote));
}

// ── 三档判定用的深切(core/guard-rules.js): 比 segments 多认 单个 & · ( ) · $(…) / `…` / <(…) · heredoc · 注释 ──
// 返回 [{ text, heredoc, sub }]: heredoc = 这一段 << 喂进去的正文(不切成命令); sub = 来自 $(…) 这类替换。
// 替换在外层留一个 $__SUB 占位: 含它的参数展开不出来(expand 返回 null), 授权对象就认不准, 只给「这一次」。
const SUB_MARK = '$__SUB';
function closeParen(t, i) {   // t[i] 是 '(' 之后的第一个字符, 找配对的 ')'
  let depth = 1; let q = null;
  for (let j = i; j < t.length; j++) {
    const ch = t[j];
    if (q) { if (ch === q) q = null; else if (ch === '\\' && q === '"') j++; continue; }
    if (ch === "'" || ch === '"') q = ch;
    else if (ch === '\\') j++;
    else if (ch === '(') depth++;
    else if (ch === ')' && --depth === 0) return j;
  }
  return t.length;
}
function split(cmd, sub = false) {
  const t = String(cmd || '').replace(/\\\n/g, ' ');
  const out = []; let cur = ''; let info = { heredoc: null }; let q = null; const docs = [];
  const push = () => { const s = cur.trim(); if (s) out.push(Object.assign(info, { text: s, sub })); cur = ''; info = { heredoc: null }; };   // 同一个对象: heredoc 正文读到后才填进去
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q === "'") { cur += ch; if (ch === "'") q = null; continue; }
    if (ch === '\\' && i + 1 < t.length) { cur += ch + t[++i]; continue; }
    if ((ch === '$' && t[i + 1] === '(') || ((ch === '<' || ch === '>') && t[i + 1] === '(' && !q)) {
      if (ch === '$' && t[i + 2] === '(') { const j = closeParen(t, i + 3); cur += '0'; i = Math.min(t.length, j + 1); continue; }   // $(( 算术 ))
      const j = closeParen(t, i + 2);
      out.push(...split(t.slice(i + 2, j), true));
      cur += SUB_MARK; i = j; continue;
    }
    if (ch === '`') {
      let j = i + 1; while (j < t.length && t[j] !== '`') { if (t[j] === '\\') j++; j++; }
      out.push(...split(t.slice(i + 1, j), true));
      cur += SUB_MARK; i = j; continue;
    }
    if (q === '"') { cur += ch; if (ch === '"') q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === '#' && (!cur || /\s$/.test(cur))) { while (i + 1 < t.length && t[i + 1] !== '\n') i++; continue; }
    if (ch === '<' && t[i + 1] === '<' && t[i + 2] !== '<') {   // heredoc: 记下结束词, 正文在本行之后
      const m = t.slice(i + 2).match(/^(-?)\s*(['"]?)([\w.-]+)\2/);
      if (m) { docs.push({ strip: !!m[1], delim: m[3], owner: info }); cur += `<<${m[3]}`; i += 1 + m[0].length; continue; }
    }
    if (ch === '\n') {
      push();
      for (const d of docs.splice(0)) {   // 依次吃掉每个 heredoc 的正文, 直到单独一行的结束词
        const lines = [];
        while (i < t.length) {
          const e = t.indexOf('\n', i + 1); const line = t.slice(i + 1, e < 0 ? t.length : e);
          i = e < 0 ? t.length : e;
          if ((d.strip ? line.replace(/^\t+/, '') : line).trim() === d.delim) break;
          lines.push(line);
        }
        d.owner.heredoc = lines.join('\n');
      }
      continue;
    }
    const amp = ch === '&' && t[i + 1] !== '>' && !/[<>]$/.test(cur);
    if (ch === ';' || ch === '|' || ch === '(' || ch === ')' || amp) {
      push();
      if ((ch === '|' && (t[i + 1] === '|' || t[i + 1] === '&')) || (ch === '&' && t[i + 1] === '&') || (ch === ';' && t[i + 1] === ';')) i++;
      continue;
    }
    cur += ch;
  }
  push();
  for (const d of docs) if (d.owner.heredoc == null) d.owner.heredoc = '';   // 最后一行就是 << 的(正文没给全)
  return out;
}

// 一段命令拆成词和重定向: { words, redirs: [{ op, fd, target }] }。只收往文件写的(> >> >| &> <>), 2>&1 这类复制描述符不算;
// < 读文件、<<< 字符串、<<EOF 不收。词去掉引号, 同 words()。
function parseSeg(text) {
  const s = String(text || ''); const ws = []; const redirs = [];
  let cur = ''; let has = false; let q = null;
  const flush = () => { if (cur || has) ws.push(cur); cur = ''; has = false; };
  const readWord = (i) => {   // 从 i 起跳过空白读一个词(认引号), 返回 [词, 最后一个字符的位置]
    while (i < s.length && /[ \t]/.test(s[i])) i++;
    let w = ''; let qq = null;
    for (; i < s.length; i++) {
      const c = s[i];
      if (qq) { if (c === qq) qq = null; else w += c; continue; }
      if (c === '"' || c === "'") { qq = c; continue; }
      if (/\s|[<>|;&]/.test(c)) break;
      w += c;
    }
    return [w, i - 1];
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === q) q = null; else cur += ch; continue; }
    if (ch === '"' || ch === "'") { q = ch; has = true; continue; }
    if (ch === '\\' && i + 1 < s.length) { cur += s[++i]; continue; }
    if (/\s/.test(ch)) { flush(); continue; }
    if (ch === '>' || ch === '<') {
      let fd = '';
      if (/^(\d+|&)$/.test(cur) && !has) { fd = cur; cur = ''; } else flush();
      if (ch === '<' && s[i + 1] === '<') {   // <<EOF / <<<str: 跳过后面那个词
        const n = s[i + 2] === '<' ? 3 : 2; const [, e] = readWord(i + n + (s[i + n] === '-' ? 1 : 0)); i = e; continue;
      }
      let op = ch;
      if (s[i + 1] === '>' || s[i + 1] === '|' || s[i + 1] === '&') op += s[++i];
      const [w, e] = readWord(i + 1); i = e;
      if ((op === '>&' || op === '<&') && /^(\d+-?|-)$/.test(w)) continue;
      if (op === '<' || op === '<&') continue;
      redirs.push({ op: fd === '&' ? '&' + op : op, fd, target: w });
      continue;
    }
    cur += ch;
  }
  flush();
  return { words: ws, redirs };
}

module.exports = { sshReadOnly, sshCalls, readOnly, words, segments, firstCmd, assignments, expand, copyCalls, split, parseSeg, SUB_MARK };
