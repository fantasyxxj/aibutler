// mcp-ext.js — butler 自己的扩展 MCP 目录(作者 12-22 定: ~/.claude.json 不能再用)。
//
// 目录 = <数据目录>/mcp/(跟 packages.local 并排; dev = ~/.butler-dev/mcp, 打包 = 用户数据目录/mcp)。
// 每个扩展一个子目录, 子目录名就是扩展名:
//   <name>/server.json   定义, 跟 Claude 的 mcpServers 条目同形: { command, args, env } 或 { type: 'http'|'sse', url, headers }
//   <name>/README.md     说明(给人格和用户看): 第一段正文是摘要; 写它是什么、提供哪些工具、要用户亲手做的步骤
//   <name>/README.<locale>.md  可选, 编辑面板按界面语言优先读它
// 哪个人格挂哪些: 沿用人格自己的 mcp.json({"servers":[...]}, persona.loadMcpServers 读), 不另造字段。
// 记忆 MCP(personal/memory-mcp.js)不在这里 —— 那是别的程序连进来, 不是人格连出去。
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const DIR_NAME = 'mcp';
const SERVER_FILE = 'server.json';
const README = 'README.md';
// 不许当扩展名: memory 是 mcp_load 的内置项, list 是列表口令, butler 是人格自己那台 MCP 的名字
const RESERVED = new Set(['memory', 'list', 'butler']);
const NAME_RE = /^[a-z0-9][a-z0-9_.-]{0,63}$/i;

function dirOf(dataDir) { return path.join(dataDir, DIR_NAME); }
function validName(n) { return typeof n === 'string' && NAME_RE.test(n) && !RESERVED.has(n.toLowerCase()); }

function readText(p) { try { return fs.readFileSync(p, 'utf8'); } catch (_) { return ''; } }

// 摘要 = README 第一段正文(跳过标题行和空行), 拼成一行
function summaryOf(md) {
  const lines = String(md || '').split(/\r?\n/);
  const out = [];
  for (const l of lines) {
    const s = l.trim();
    if (!s) { if (out.length) break; continue; }
    if (/^#/.test(s)) { if (out.length) break; continue; }
    out.push(s);
  }
  return out.join(' ');
}

// 一个扩展的全貌。def 读不出来时 error 写明, 列表里照样列(人格才知道它坏了, 而不是凭空消失)
function read(dataDir, name, locale) {
  const dir = path.join(dirOf(dataDir), name);
  const out = { name, dir, readmePath: path.join(dir, README), def: null, error: '' };
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, SERVER_FILE), 'utf8'));
    if (!j || typeof j !== 'object' || (!j.command && !j.url)) out.error = `${SERVER_FILE} needs "command" or "url"`;
    else out.def = j;
  } catch (e) { out.error = `${SERVER_FILE}: ${e.code === 'ENOENT' ? 'missing' : e.message}`; }
  const md = readText(out.readmePath);
  const loc = locale ? readText(path.join(dir, `README.${locale}.md`)) : '';
  out.summary = summaryOf(md);
  out.summaryLocal = summaryOf(loc) || out.summary;
  return out;
}

function list(dataDir, locale) {
  let names = [];
  try { names = fs.readdirSync(dirOf(dataDir), { withFileTypes: true }).filter((d) => d.isDirectory() && validName(d.name)).map((d) => d.name).sort(); }
  catch (_) { return []; }
  return names.map((n) => read(dataDir, n, locale));
}

function has(dataDir, name) { return validName(name) && fs.existsSync(path.join(dirOf(dataDir), name, SERVER_FILE)); }

// Claude mcpServers 条目 → SDK mcpServers 条目。stdio 的 env 先垫 extraEnv(代理键: MCP stdio 只继承
// PATH/HOME/USER 等白名单, 不显式补就被剥掉), 条目自己的 env 盖在上面。
function toSdkEntry(def, extraEnv = {}) {
  if (!def) return null;
  const type = def.type || (def.url ? 'http' : 'stdio');
  if (type === 'http' || type === 'sse') return def.url ? { type, url: def.url, ...(def.headers ? { headers: def.headers } : {}) } : null;
  if (!def.command) return null;
  return { command: def.command, args: Array.isArray(def.args) ? def.args : [], env: { ...extraEnv, ...(def.env || {}) } };
}

// 给某人格的启用名单解析成 SDK mcpServers。目录里没有的名字跳过并回报(不报错, 少一台而已)
function resolve(dataDir, names, extraEnv) {
  const servers = {}, missing = [];
  for (const n of names || []) {
    const r = validName(n) ? read(dataDir, n) : null;
    const e = r && toSdkEntry(r.def, extraEnv);
    if (e) servers[n] = e; else missing.push(n);
  }
  return { servers, missing };
}

// —— 人格的启用名单: 人格自己的 mcp.json { servers: [...] } ——
// 读的顺序同 persona.loadMcpServers(记忆目录优先, 再人格目录); 写回读到的那份, 都没有就落记忆目录。
function personaMcpFile(homeDir, memoryDir) {
  const cands = [memoryDir && path.join(memoryDir, 'mcp.json'), homeDir && path.join(homeDir, 'mcp.json')].filter(Boolean);
  return cands.find((p) => fs.existsSync(p)) || cands[0];
}
function setEnabled(homeDir, memoryDir, names) {
  const file = personaMcpFile(homeDir, memoryDir);
  let j = {};
  try { j = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (_) { j = {}; }
  const clean = [...new Set((names || []).filter((n) => typeof n === 'string' && n))];
  j.servers = clean;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(j, null, 2) + '\n');
  fs.renameSync(tmp, file);
  return clean;
}

// —— 迁移: 目录为空(或不存在)且 ~/.claude.json 有 mcpServers → 逐条复制过来。只读 claude.json, 不改它 ——
// 说明文件: 认得的(browser)写一份像样的; 不认得的写一句来源, 等人补。
function migrateFromClaudeJson(dataDir, { claudeJson = path.join(os.homedir(), '.claude.json'), log = () => {} } = {}) {
  const dir = dirOf(dataDir);
  if (list(dataDir).length) return { migrated: [], reason: 'not-empty' };
  let all;
  try { all = (JSON.parse(fs.readFileSync(claudeJson, 'utf8')) || {}).mcpServers; }
  catch (_) { return { migrated: [], reason: 'no-claude-json' }; }
  if (!all || typeof all !== 'object' || !Object.keys(all).length) return { migrated: [], reason: 'no-entries' };
  const migrated = [];
  for (const [name, def] of Object.entries(all)) {
    if (!validName(name) || !def || (!def.command && !def.url)) { log(`[mcp-ext] 跳过 ${name}: 名字或定义不合格`); continue; }
    const d = path.join(dir, name);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, SERVER_FILE), JSON.stringify(def, null, 2) + '\n', { mode: 0o600 });   // env 里常有密钥
    const docs = knownReadme(name, def);
    for (const [file, text] of Object.entries(docs)) {
      if (!fs.existsSync(path.join(d, file))) fs.writeFileSync(path.join(d, file), text);
    }
    migrated.push(name);
  }
  if (migrated.length) log(`[mcp-ext] 从 ~/.claude.json 迁入 ${migrated.length} 个扩展 MCP: ${migrated.join(', ')} → ${dir}`);
  return { migrated, reason: 'ok' };
}

function knownReadme(name, def) {
  if (name === 'browser') {
    const tool = def.args && def.args[0] ? path.dirname(path.dirname(def.args[0])) : '';
    return {
      [README]: `# browser — the user's own Chrome\n\nReads and operates the user's own Chrome (with their logins): tabs, open, snapshot, screenshot, click, type, scroll.\n\n`
        + `## Tools\n- tabs · open · snapshot (page text + numbered controls) · screenshot · click · type · scroll\n\n`
        + `## What the user does by hand\n1. Load the Chrome extension once: chrome://extensions → Developer mode → Load unpacked → choose \`${tool ? path.join(tool, 'extension') : '<tool folder>/extension'}\`.\n`
        + `2. The first click/type on each website opens a small Butler window asking them to trust the site.\n3. Captchas, SMS codes, QR logins and payment passwords.\n\n`
        + (tool ? `Full install guide: \`${path.join(tool, 'INSTALL.md')}\`\n` : ''),
      'README.zh-CN.md': `# browser — 用户自己的 Chrome\n\n读和操作用户自己的 Chrome(带着他的登录状态): 看标签页、打开网页、读页面、截图、点击、输入、滚动。\n\n`
        + `## 要用户亲手做的\n1. 装一次 Chrome 扩展: chrome://extensions → 开发者模式 → 加载已解压的扩展 → 选 \`${tool ? path.join(tool, 'extension') : '<工具目录>/extension'}\`。\n`
        + `2. 每个网站第一次点击/输入时, 会弹一个小窗问他信不信任这个网站。\n3. 验证码、短信码、扫码登录、支付密码。\n`,
    };
  }
  return {
    [README]: `# ${name}\n\nMoved here from ~/.claude.json (mcpServers.${name}) on ${new Date().toISOString().slice(0, 10)}. No description yet — write what it is, which tools it provides, and what the user must do by hand.\n`,
  };
}

// —— mcp_load 工具的全部逻辑(壳在 core/agent/mcp-tools.js; 写进那个闭包就测不到) ——
// 返回 { text, request }: request 是要留到回合末执行的登记(agent.mcpLoadRequested), 形状
//   { name:'memory', action }  记忆 MCP(老形状, main.js runTurnEndMcpLoad 照旧认)
//   ext: { <扩展名>: 'load'|'unload' }  扩展, 一轮可登记多个, 回合末一次存档清空重启
// enabled = 这个人格当前挂着的扩展名单(agent.extMcpNames)。
function loadOp(input, { dataDir, enabled = [], pending = null } = {}) {
  const name = String((input && input.name) || '').trim();
  const action = input && input.action === 'unload' ? 'unload' : 'load';
  const exts = list(dataDir);
  const on = new Set(enabled);
  if (!name || name.toLowerCase() === 'list') {
    const rows = exts.map((x) => `- ${x.name} [${on.has(x.name) ? 'on' : 'off'}]${x.error ? ` ⚠️ broken: ${x.error}` : ''} — ${x.summary || '(no description)'}\n  details and user steps: ${x.readmePath}`);
    return { request: pending, text: `Available MCP (mcp_load(name=…) to turn on, action='unload' to turn off):\n`
      + `- memory — lets other programs on this computer (Claude Desktop, Cursor…) read your memory and ask you questions\n`
      + (rows.length ? rows.join('\n') : `(no extension MCP installed — the folder is ${dirOf(dataDir)}, one subfolder per MCP with server.json + README.md)`)
      + `\nRead the README before turning one on: it says what the user has to do by hand.` };
  }
  if (name.toLowerCase() === 'memory') {
    return { request: { ...(pending || {}), name: 'memory', action },
      text: `✅ Registered — ${action} memory MCP at the end of this turn. The program archives, clears, writes the key, and starts it. Tell the person one short line that it is being turned ${action === 'unload' ? 'off' : 'on'}.` };
  }
  const x = exts.find((e) => e.name === name) || exts.find((e) => e.name.toLowerCase() === name.toLowerCase());
  if (!x) {
    return { request: pending, text: `⚠️ No MCP called "${name}". Available: memory${exts.length ? ', ' + exts.map((e) => e.name).join(', ') : ''}. Call mcp_load() with no name to see the list — do not invent install steps.` };
  }
  if (action === 'load' && x.error) return { request: pending, text: `⚠️ "${x.name}" is broken (${x.error}); not turned on. Its folder: ${x.dir}` };
  const ext = { ...((pending && pending.ext) || {}) };
  const already = (action === 'load') === on.has(x.name);
  if (already && !ext[x.name]) return { request: pending, text: `"${x.name}" is already ${action === 'load' ? 'on' : 'off'} for you — nothing to do.` };
  ext[x.name] = action;
  return { request: { ...(pending || {}), ext },
    text: `✅ Registered — turn ${action === 'unload' ? 'off' : 'on'} "${x.name}" at the end of this turn. The program archives, clears, and restarts you with it ${action === 'unload' ? 'removed' : 'attached'}; its tools appear after that, not in this turn.`
      + (action === 'load' ? ` If the person still has to do something by hand, it is in ${x.readmePath} — tell them now.` : '')
      + ` Tell the person one short line.` };
}

module.exports = { loadOp, DIR_NAME, SERVER_FILE, RESERVED, dirOf, validName, summaryOf, read, list, has, toSdkEntry, resolve, personaMcpFile, setEnabled, migrateFromClaudeJson };
