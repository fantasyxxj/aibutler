'use strict';
// guard-grants.js — 「以后这条都允许」存下的规则, 每个人格一份: <记忆目录>/guard-grants.json(作者 12-25 定)。
//
// 第 2 版格式: { version: 2, rules: [{ id, kind, value, sha?, cat?, at }], approved: { <脚本路径>: { sha, at } } }
//   kind: script(路径 + 内容 sha256, 内容一改就不算) · inline(-c / heredoc 代码的 sha256) · dir(这个目录和子目录里的写或删, cat 分开记)
//         · host(这台机器) · db(这个库文件) · prefix(这样开头的命令, 同 Claude 的 Bash(git commit:*))
//   approved: 每个脚本最近一次被允许(这一次或以后都允许)时的内容指纹; 内容留一份在 <记忆目录>/guard-scripts/<sha>.txt,
//             改过的脚本再来问时, 卡片拿它和现在的内容比出改了哪几行。
// 第 1 版是 { always: [{ target: 'dir:/x' | 'host:h' | 'db:/x.db' }] }(撤不回动作底线授权那会儿), 读的时候换成第 2 版, 下次写盘落成新格式。
// 撤销: 用户在顶栏「已授权」里点(personal/renderer/guard-grants.js → guard-revoke IPC → revoke)。

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const VERSION = 2;
const COPY_MAX = 256 * 1024;   // 留底的脚本内容上限; 更大的只记指纹, 比不出改动
const file = (memoryDir) => (memoryDir ? path.join(memoryDir, 'guard-grants.json') : '');
const copyDir = (memoryDir) => path.join(memoryDir, 'guard-scripts');
const idOf = (r) => crypto.createHash('sha256').update([r.kind, r.value, r.sha || '', r.cat || ''].join('|')).digest('hex').slice(0, 12);

function migrate(raw) {
  if (raw && raw.version === VERSION) return { version: VERSION, rules: Array.isArray(raw.rules) ? raw.rules : [], approved: raw.approved && typeof raw.approved === 'object' ? raw.approved : {} };
  const rules = [];
  for (const g of (raw && Array.isArray(raw.always) ? raw.always : [])) {
    const m = String(g.target || '').match(/^(dir|host|db):(.*)$/);
    if (!m) continue;
    // 第 1 版的「一直允许」只管撤不回的那几类: 目录 = 删除, 机器 = 远程(含远程库)
    const r = { kind: m[1], value: m[2], cat: m[1] === 'dir' ? 'delete' : m[1] === 'db' ? 'db' : 'network', at: g.at || new Date().toISOString() };
    rules.push({ id: idOf(r), ...r });
  }
  return { version: VERSION, rules, approved: {} };
}
function read(memoryDir) {
  const f = file(memoryDir);
  if (!f) return migrate(null);
  try { return migrate(JSON.parse(fs.readFileSync(f, 'utf8'))); } catch (_) { return migrate(null); }
}
function write(memoryDir, data) {
  const f = file(memoryDir);
  if (!f) return false;
  try { fs.mkdirSync(memoryDir, { recursive: true }); fs.writeFileSync(f, JSON.stringify({ ...data, version: VERSION }, null, 1), 'utf8'); return true; }
  catch (e) { console.error('[guard] 写授权失败:', e.message); return false; }
}

const rules = (memoryDir) => read(memoryDir).rules;
// 加几条规则(已有的同样一条不重复记), 返回真加上的
function addRules(memoryDir, list) {
  const d = read(memoryDir); const added = [];
  for (const p of list || []) {
    if (!p || !p.kind || p.value == null || p.value === '') continue;
    const r = { kind: p.kind, value: String(p.value), ...(p.sha ? { sha: p.sha } : {}), ...(p.cat ? { cat: p.cat } : {}), at: new Date().toISOString() };
    const id = idOf(r);
    if (d.rules.some((x) => x.id === id)) continue;
    // 同一个脚本的旧指纹那条让给新的: 留着只会让列表越积越长, 旧内容反正已经不在了
    if (r.kind === 'script') d.rules = d.rules.filter((x) => !(x.kind === 'script' && x.value === r.value));
    d.rules.push({ id, ...r }); added.push({ id, ...r });
  }
  if (added.length) write(memoryDir, d);
  return added;
}
// 撤销: 认 id, 也认第 1 版的 'dir:/x' 这种写法(旧界面传来的)
function revoke(memoryDir, key) {
  const d = read(memoryDir);
  const k = String(key || '');
  const next = d.rules.filter((r) => r.id !== k && `${r.kind}:${r.value}` !== k);
  if (next.length === d.rules.length) return false;
  d.rules = next;
  write(memoryDir, d);
  console.log(`[guard] 撤销授权 ${k}`);
  return true;
}

// 脚本被允许了: 记下指纹, 内容留一份底给下次比改动
function remember(memoryDir, scriptPath, content) {
  if (!memoryDir || !scriptPath || content == null) return;
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content));
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  const d = read(memoryDir);
  d.approved[scriptPath] = { sha, at: new Date().toISOString() };
  try {
    if (buf.length <= COPY_MAX) { fs.mkdirSync(copyDir(memoryDir), { recursive: true }); fs.writeFileSync(path.join(copyDir(memoryDir), `${sha}.txt`), buf); }
  } catch (e) { console.error('[guard] 脚本留底失败:', e.message); }
  write(memoryDir, d);
}
// 这个脚本上次被允许时的内容; 没批过、或那份底没留下 → null
function approvedContent(memoryDir, scriptPath) {
  const a = read(memoryDir).approved[scriptPath];
  if (!a) return null;
  try { return { sha: a.sha, at: a.at, content: fs.readFileSync(path.join(copyDir(memoryDir), `${a.sha}.txt`), 'utf8') }; }
  catch (_) { return { sha: a.sha, at: a.at, content: null }; }
}

// 两份文本比出改了哪几行: 去掉相同的开头和结尾, 中间那块旧的标 -、新的标 +, 前后各带 2 行原样。够看清一次改动, 不求最短
function diff(oldText, newText, max = 80) {
  const a = String(oldText || '').split('\n'); const b = String(newText || '').split('\n');
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  if (i === a.length && i === b.length) return '';
  const ctx = 2; const out = [];
  if (i > ctx) out.push(`@@ ${i - ctx + 1}`);
  for (let k = Math.max(0, i - ctx); k < i; k++) out.push(`  ${a[k]}`);
  for (let k = i; k < a.length - j; k++) out.push(`- ${a[k]}`);
  for (let k = i; k < b.length - j; k++) out.push(`+ ${b[k]}`);
  for (let k = b.length - j; k < Math.min(b.length, b.length - j + ctx); k++) out.push(`  ${b[k]}`);
  return (out.length > max ? [...out.slice(0, max), `… (+${out.length - max})`] : out).join('\n');
}

module.exports = { read, rules, addRules, revoke, remember, approvedContent, diff, migrate, idOf, file, VERSION };
