// test-mcp-ext.js — 扩展 MCP 目录(core/mcp-ext.js + personal/mcp-ext-ipc.js)门禁。纯 node, 不起 Electron。
//
// 守这几件:
//   ① 目录形状: <数据目录>/mcp/<name>/server.json + README.md, 摘要取 README 第一段, 坏的照样列出并写明哪坏
//   ② 迁移: 目录空 + ~/.claude.json 有 mcpServers → 逐条复制; claude.json 一个字节不改; 目录非空不再迁
//   ③ 定义转 SDK 条目: stdio 垫代理 env、http/sse 带 url; resolveExtMcp 只认目录, 不读 claude.json
//   ④ 人格名单沿用 mcp.json { servers }: 写回读到的那份, 别的键保留
//   ⑤ mcp_load: 不带 name / 'list' 列出(名字 · 开没开 · 说明) · 认目录里的扩展 · 已是该状态不登记 · 不认识的不编 · 记忆 MCP 老形状不变 · 一轮多个合并
//   ⑥ 回合末执行: 改名单 + 只在真变了时存档清空重启; main.js 的接线还在
//
// 跑法: node personal/test-mcp-ext.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-mcpext-data-'));
process.env.BUTLER_DATA_DIR = DATA;
require('./host-wiring');

const mcpExt = require('../core/mcp-ext');
const persona = require('../core/persona');
const hostSide = require('./mcp-ext-ipc');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

// —— ② 迁移 ——
console.log('\n[迁移]');
const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-mcpext-home-'));
const claudeJson = path.join(fakeHome, '.claude.json');
const claudeSrc = JSON.stringify({
  numStartups: 3,
  mcpServers: {
    browser: { type: 'stdio', command: '/Applications/X.app/Contents/MacOS/X', args: ['/tools/browser/server/index.js'], env: { BROWSER_TOKEN: 'secret-a' } },
    'dc-platform': { command: 'node', args: ['/ext/dc/index.js'], env: { DC_KEY: 'secret-b' } },
    'bad name!': { command: 'x' },
  },
}, null, 2);
fs.writeFileSync(claudeJson, claudeSrc);
const before = fs.statSync(claudeJson).mtimeMs;
ok(mcpExt.dirOf(DATA) === path.join(DATA, 'mcp'), '目录 = <数据目录>/mcp');
let m = mcpExt.migrateFromClaudeJson(DATA, { claudeJson });
ok(m.migrated.join(',') === 'browser,dc-platform', `迁了两条: ${m.migrated.join(', ')}`);
ok(fs.readFileSync(claudeJson, 'utf8') === claudeSrc && fs.statSync(claudeJson).mtimeMs === before, 'claude.json 原样没动');
const bdef = JSON.parse(fs.readFileSync(path.join(DATA, 'mcp', 'browser', 'server.json'), 'utf8'));
ok(bdef.command === '/Applications/X.app/Contents/MacOS/X' && bdef.env.BROWSER_TOKEN === 'secret-a', 'server.json 与 claude.json 条目同形(含 env)');
ok((fs.statSync(path.join(DATA, 'mcp', 'browser', 'server.json')).mode & 0o077) === 0, 'server.json 只有本人可读(env 里有密钥)');
ok(fs.existsSync(path.join(DATA, 'mcp', 'browser', 'README.md')) && fs.existsSync(path.join(DATA, 'mcp', 'browser', 'README.zh-CN.md')), 'browser 带两份说明');
ok(/extension/.test(fs.readFileSync(path.join(DATA, 'mcp', 'browser', 'README.md'), 'utf8')), 'browser 说明里写了要用户亲手装 Chrome 扩展');
ok(fs.existsSync(path.join(DATA, 'mcp', 'dc-platform', 'README.md')), '不认得的也落一份说明(写来源, 等人补)');
m = mcpExt.migrateFromClaudeJson(DATA, { claudeJson });
ok(m.migrated.length === 0 && m.reason === 'not-empty', '目录非空 → 不再迁');
const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-mcpext-e-'));
ok(mcpExt.migrateFromClaudeJson(empty, { claudeJson: path.join(empty, 'nope.json') }).reason === 'no-claude-json', '没有 claude.json → 什么也不做');

// —— ① 目录形状 ——
console.log('\n[目录]');
const broken = path.join(DATA, 'mcp', 'broken'); fs.mkdirSync(broken);
fs.writeFileSync(path.join(broken, 'server.json'), '{ not json');
const web = path.join(DATA, 'mcp', 'web-api'); fs.mkdirSync(web);
fs.writeFileSync(path.join(web, 'server.json'), JSON.stringify({ type: 'http', url: 'https://example.com/mcp', headers: { Authorization: 'Bearer x' } }));
fs.writeFileSync(path.join(web, 'README.md'), '# web-api\n\nA remote MCP\nover HTTP.\n\n## Tools\n- a\n');
fs.writeFileSync(path.join(web, 'README.ja.md'), '# web-api\n\nリモート MCP。\n');
fs.mkdirSync(path.join(DATA, 'mcp', 'memory'));   // 保留名, 不当扩展
fs.writeFileSync(path.join(DATA, 'mcp', 'memory', 'server.json'), '{"command":"x"}');
const L = mcpExt.list(DATA, 'ja');
ok(L.map((x) => x.name).join(',') === 'broken,browser,dc-platform,web-api', `列出: ${L.map((x) => x.name).join(', ')}(保留名 memory 不算)`);
const w = L.find((x) => x.name === 'web-api');
ok(w.summary === 'A remote MCP over HTTP.' && w.summaryLocal === 'リモート MCP。', '摘要 = README 第一段; 有本地语言版时面板用它');
ok(/server\.json/.test(L.find((x) => x.name === 'broken').error), '坏的照样列出, 写明哪坏');

// —— ③ 定义 → SDK 条目 ——
console.log('\n[SDK 条目]');
const r = mcpExt.resolve(DATA, ['browser', 'web-api', 'broken', 'ghost'], { HTTPS_PROXY: 'http://p' });
ok(r.servers.browser.command === '/Applications/X.app/Contents/MacOS/X' && r.servers.browser.env.HTTPS_PROXY === 'http://p' && r.servers.browser.env.BROWSER_TOKEN === 'secret-a', 'stdio: 代理 env 垫底, 条目 env 盖上');
ok(r.servers['web-api'].type === 'http' && r.servers['web-api'].url === 'https://example.com/mcp' && r.servers['web-api'].headers.Authorization === 'Bearer x', 'http: url + headers');
ok(r.missing.join(',') === 'broken,ghost', '坏的和不存在的跳过并回报');
const McpToolsMixin = require('../core/agent/mcp-tools');
const acts = [];
const fake = { extMcpNames: ['dc-platform', 'ghost'], _emit: (_k, t) => acts.push(t) };
const ext = McpToolsMixin.prototype.resolveExtMcp.call(fake);
ok(Object.keys(ext).join(',') === 'dc-platform' && ext['dc-platform'].args[0] === '/ext/dc/index.js', 'resolveExtMcp 从目录读');
ok(acts.some((t) => /ghost/.test(t)), '目录里没有的名字在活动条上说一声');
ok(!/claude\.json'\)/.test(fs.readFileSync(path.join(__dirname, '..', 'core', 'agent', 'mcp-tools.js'), 'utf8')), 'mcp-tools.js 不再读 ~/.claude.json');

// —— ④ 人格名单 ——
console.log('\n[人格名单 mcp.json]');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-mcpext-p-'));
const mem = path.join(home, '.memory'); fs.mkdirSync(mem);
fs.writeFileSync(path.join(home, 'mcp.json'), JSON.stringify({ servers: ['browser'], note: 'keep me' }));
ok(mcpExt.personaMcpFile(home, mem) === path.join(home, 'mcp.json'), '只有人格目录那份 → 写回它');
mcpExt.setEnabled(home, mem, ['browser', 'web-api', 'browser']);
const pj = JSON.parse(fs.readFileSync(path.join(home, 'mcp.json'), 'utf8'));
ok(pj.servers.join(',') === 'browser,web-api' && pj.note === 'keep me', '去重, 别的键保留');
ok(persona.loadMcpServers(home, mem).join(',') === 'browser,web-api', 'persona.loadMcpServers 读到的就是它');
const home2 = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-mcpext-q-'));
mcpExt.setEnabled(home2, path.join(home2, '.memory'), ['dc-platform']);
ok(fs.existsSync(path.join(home2, '.memory', 'mcp.json')), '都没有 → 落记忆目录');

// —— ⑤ mcp_load ——
console.log('\n[mcp_load]');
let o = mcpExt.loadOp({}, { dataDir: DATA, enabled: ['browser'] });
ok(/memory —/.test(o.text) && /- browser \[on\]/.test(o.text) && /- web-api \[off\] — A remote MCP over HTTP\./.test(o.text), '不带 name: 列出 memory + 扩展, 写开没开和摘要');
ok(o.text.includes(path.join(DATA, 'mcp', 'browser', 'README.md')), '列表给出说明文件路径(用户要做的步骤在里面)');
ok(/broken \[off\] ⚠️ broken/.test(o.text), '坏的标出来');
ok(o.request === null, '列表不登记');
ok(mcpExt.loadOp({ name: 'list' }, { dataDir: DATA }).text === mcpExt.loadOp({}, { dataDir: DATA }).text, "name='list' 同不带 name");
o = mcpExt.loadOp({ name: 'web-api' }, { dataDir: DATA, enabled: ['browser'] });
ok(o.request && o.request.ext['web-api'] === 'load' && !o.request.name, '加载扩展 → 登记 ext');
ok(/README\.md/.test(o.text), '加载回执提醒去读说明告诉用户');
o = mcpExt.loadOp({ name: 'browser', action: 'unload' }, { dataDir: DATA, enabled: ['browser'], pending: o.request });
ok(o.request.ext['web-api'] === 'load' && o.request.ext.browser === 'unload', '一轮里多个合并到一次');
o = mcpExt.loadOp({ name: 'memory', action: 'unload' }, { dataDir: DATA, pending: o.request });
ok(o.request.name === 'memory' && o.request.action === 'unload' && o.request.ext.browser === 'unload', '记忆 MCP 仍是老形状 { name, action }, 跟扩展并存');
o = mcpExt.loadOp({ name: 'browser' }, { dataDir: DATA, enabled: ['browser'] });
ok(o.request === null && /already on/.test(o.text), '已开着 → 不登记(免得白清空一次)');
o = mcpExt.loadOp({ name: 'chrome' }, { dataDir: DATA });
ok(o.request === null && /No MCP called "chrome"/.test(o.text) && /browser/.test(o.text), '不认识的: 不登记, 列出可用的');
o = mcpExt.loadOp({ name: 'broken' }, { dataDir: DATA });
ok(o.request === null && /broken/.test(o.text), '坏的不让开');

// —— ⑥ 回合末执行 ——
console.log('\n[回合末]');
(async () => {
  const clears = [];
  const butler = { homeDir: home, memoryDir: mem, extMcpNames: ['browser', 'web-api'], doClearWithSediment: async (why) => { clears.push(why); return { ok: true }; } };
  const sessions = new Map([[path.resolve(home), { butler }]]);
  hostSide.setHost(() => ({ sessions, sidOf: (d) => path.resolve(d), dataDir: () => DATA, locale: () => 'zh-CN', log: () => {} }));
  let res = hostSide.applyExtRequest(butler, { browser: 'unload', 'dc-platform': 'load' });
  ok(res.changed && res.names.join(',') === 'web-api,dc-platform', `名单算对: ${res.names.join(', ')}`);
  ok(butler.extMcpNames.join(',') === 'web-api,dc-platform', '实例上的名单同步(下次建流就用它)');
  ok(JSON.parse(fs.readFileSync(path.join(home, 'mcp.json'), 'utf8')).servers.join(',') === 'web-api,dc-platform', '写进 mcp.json');
  res = hostSide.applyExtRequest(butler, { 'dc-platform': 'load' });
  ok(!res.changed, '没变 → changed=false(main.js 据此不清空)');
  const rr = await hostSide.restart(home, 'x');
  ok(rr.applied && clears.length === 1, '开着的人格: 存档清空重启一次');
  ok((await hostSide.restart(home2, 'x')).applied === false, '没开着的人格不用重启');
  const ps = hostSide.panelState(home);
  ok(ps.ok && ps.open && ps.items.find((x) => x.name === 'web-api').enabled && !ps.items.find((x) => x.name === 'browser').enabled, '面板状态: 列出全部, 按人格标勾');
  mcpExt.setEnabled(home, mem, ['web-api', 'gone']); butler.extMcpNames = ['web-api', 'gone'];
  ok(hostSide.panelState(home).orphans.join(',') === 'gone', '名单里有、目录里没了的单列出来(才勾得掉)');

  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  ok(/mcpExtHost\.applyExtRequest\(butler, mcpLoad\.ext\)/.test(main) && /ext && ext\.changed \? await mcpExtHost\.restart/.test(main), 'main.js runTurnEndMcpLoad 接上扩展');
  ok(/mcpExtHost\.migrate\(\)/.test(main), 'main.js 启动时跑迁移');
  const pre = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
  const panel = fs.readFileSync(path.join(__dirname, 'renderer', 'mcp-ext-panel.js'), 'utf8');
  ok(['mcpExtList', 'mcpExtSet', 'mcpExtApply'].every((k) => pre.includes(k + ':') && panel.includes('butler.' + k)), 'preload 暴露的三个口面板都用上了');
  const D = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'core', 'config', 'tools', 'descriptions.json'), 'utf8'));
  ok(!/not available yet/.test(D.mcp_load) && /no name lists/.test(D.mcp_load), 'mcp_load 说明不再说浏览器没接上');

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
