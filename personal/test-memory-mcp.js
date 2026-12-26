// test-memory-mcp.js — Memory MCP (personal/memory-mcp.js) gate. Plain node, does not start Electron.
//
// Guards five things:
//   ① Keys: missing / wrong / revoked / persona not enabled / persona does not exist → all refused (each with its own error code)
//   ② The read tools (memory_query / memory_section / memory_neighbors) return the right shape against a temp persona store
//   ③ The read path never writes the store: after a run of reads, memory.v2.db's size + mtime are unchanged (same as test-memory-viz.js)
//   ④ tell_persona goes through the poke path (main.js pokePersona); persona offline (memory-edit freeze / tab closed) → persona_offline, nothing queued
//   ⑤ flood control (mcp-flood.js): cap on unanswered questions · merged into one turn · reminder only when idle
// Also drives a real HTTP round trip with the official SDK client: initialize → tools/list → tools/call, wrong key → 401.
//
// Run with: node personal/test-memory-mcp.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-mcp-data-'));
process.env.BUTLER_DATA_DIR = DATA;
require('./host-wiring');

const { MemoryGraphV2 } = require('../core/memory-v2');
const registry = require('../core/registry');
const viz = require('./memory-viz-ipc');
const freeze = require('./persona-freeze');
const mcp = require('./memory-mcp');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

viz.init(() => ({ sessions: new Map(), sidOf: (d) => path.resolve(d) }));   // no persona is running → read-only direct access

// ── Two temp personas: A is enabled, B is not ─────────────────────────────────
const mkHome = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `butler-mcp-${n}-`));
const homeA = mkHome('a'), homeB = mkHome('b');
const memA = path.join(homeA, '.memory'); fs.mkdirSync(memA, { recursive: true });
const seed = new MemoryGraphV2(memA);
seed.upsert({ slug: 'reference_coffee', type: 'reference', title: 'Coffee', claim: '主人每天早上喝一杯手冲咖啡', keywords: 'coffee 咖啡 morning', body: '只喝浅烘。' });
seed.upsert({ slug: 'feedback_cup', type: 'feedback', title: 'Cup', claim: '端咖啡要用白色杯子', keywords: 'cup 杯子', links: ['reference_coffee'] });
seed.close();
const A = registry.ensureEntry(homeA, { name: 'McpA' });
const B = registry.ensureEntry(homeB, { name: 'McpB' });
ok(A && B && A.id !== B.id, `登记了两个人格 (${A.id}, ${B.id})`);
const dbA = path.join(memA, 'memory.v2.db');

// secrets is replaced with an in-memory map (the real one needs Electron safeStorage); poke records calls; online follows main.js mcpOnline (frozen → memory_editing, closed set → closed)
const vault = new Map();
const pokes = [];
const asked = [];   // envelopes handed to the persona by ask_persona
const closed = new Set();   // persona ids whose tab is "closed"
mcp.init({
  online: (id) => {
    const t = registry.resolveRef(id);
    if (freeze.isFrozen(t.homeDir)) return { ok: false, reason: 'memory_editing' };
    return closed.has(id) ? { ok: false, reason: 'closed' } : { ok: true };
  },
  deliver: async (a) => { asked.push(a); return { ok: true }; },
  secrets: { get: (k) => vault.get(k) || '', set: (k, v) => { if (v) vault.set(k, v); else vault.delete(k); return { ok: true }; } },
  poke: async (a) => {
    pokes.push(a);
    const t = registry.resolveRef(a.persona);
    return { ok: true, persona: t.name, delivered: true };
  },
  port: () => 0, log: () => {},
});

(async () => {
  console.log('\n[1] 钥匙');
  ok(mcp.authorize(A.id, 'Bearer x').error === 'persona_not_enabled', '没开通的人格: 拒(persona_not_enabled)');
  const k1 = mcp.issueKey(A.id);
  ok(k1.ok && /^bmk_/.test(k1.key), '开通: 发一把 bmk_ 开头的密钥');
  ok(!JSON.stringify(require('./settings').read()).includes(k1.key), '密钥不在 settings.json 里');
  ok(mcp.authorize(A.id, `Bearer ${k1.key}`).ok, '对的钥匙: 放行');
  ok(mcp.authorize(A.id, '').error === 'missing_key', '没带钥匙: 拒(missing_key)');
  ok(mcp.authorize(A.id, 'Bearer bmk_wrong').error === 'wrong_key', '错钥匙: 拒(wrong_key)');
  ok(mcp.authorize(B.id, `Bearer ${k1.key}`).error === 'persona_not_enabled', 'A 的钥匙开不了没开通的 B');
  ok(mcp.authorize('nobody', `Bearer ${k1.key}`).error === 'unknown_persona', '不存在的人格: 拒(unknown_persona)');
  const k2 = mcp.issueKey(A.id);
  ok(k2.key !== k1.key && mcp.authorize(A.id, `Bearer ${k1.key}`).error === 'wrong_key', '换新密钥后旧的立刻作废');
  mcp.issueKey(B.id); mcp.revokeKey(B.id);
  ok(mcp.authorize(B.id, 'Bearer anything').error === 'persona_not_enabled' && !mcp.isEnabled(B.id), '吊销 = 关闭: B 又被拒');
  const key = k2.key;

  console.log('\n[2] 读工具的形状(关着的人格, 只读直连)');
  const before = fs.statSync(dbA);
  const q = await mcp.callTool(A, 'memory_query', { query: '咖啡' });
  ok(q.ok && q.live === false && q.persona === 'McpA', 'memory_query: ok · live=false · 带人格名');
  ok(q.results.some((r) => r.slug === 'reference_coffee' && r.claim.includes('手冲')), 'memory_query: 搜到 reference_coffee 带命题');
  ok(q.results.every((r) => 'slug' in r && 'title' in r && 'claim' in r && !('body' in r) && !('id' in r)), 'memory_query: 结果只带 slug/title/claim…, 不带正文和内部 id');
  const top = await mcp.callTool(A, 'memory_query', { query: '', limit: 1 });
  ok(top.ok && top.results.length === 1, 'memory_query: 空查询回最常用, limit 生效');
  const s = await mcp.callTool(A, 'memory_section', { slug: 'reference_coffee' });
  ok(s.ok && s.node.slug === 'reference_coffee' && s.node.body.includes('浅烘') && 'keywords' in s.node && 'claim' in s.node, 'memory_section: 带正文 · 关键词 · 命题');
  ok(!('history' in s.node) && !('id' in s.node) && s.node.links === 1, 'memory_section: 不带修订历史和内部 id, links 是个数');
  ok((await mcp.callTool(A, 'memory_section', { slug: 'nope' })).error === 'not_found', 'memory_section: 不存在的 slug → not_found');
  const nb = await mcp.callTool(A, 'memory_neighbors', { slug: 'reference_coffee' });
  ok(nb.ok && nb.neighbors.length === 1 && nb.neighbors[0].slug === 'feedback_cup' && nb.neighbors[0].direction === 'in' && nb.neighbors[0].rel, 'memory_neighbors: 一跳邻居带 rel/方向');
  ok((await mcp.callTool(A, 'no_such', {})).error === 'unknown_tool', '未知工具 → unknown_tool');

  console.log('\n[3] tell_persona 走 poke 那条路');
  const t1 = await mcp.callTool(A, 'tell_persona', { message: '记一下: 下周三体检', from: 'Cursor' });
  ok(t1.ok && t1.delivered, '在线: 投递');
  ok(pokes.length === 1 && pokes[0].persona === A.id && pokes[0].text === '记一下: 下周三体检' && /^MCP · Cursor$/.test(pokes[0].from), 'poke 收到 {persona:id, text, from:"MCP · Cursor"}');
  ok((await mcp.callTool(A, 'tell_persona', { message: '  ' })).error === 'empty_message', '空消息不投');
  freeze.mark(homeA, { name: 'McpA' });
  const n0 = pokes.length, a0 = asked.length;
  const t2 = await mcp.callTool(A, 'tell_persona', { message: '冻结期间的话' });
  ok(!t2.ok && t2.error === 'persona_offline' && t2.reason === 'memory_editing' && pokes.length === n0, '冻结中 tell: persona_offline(memory_editing), 不投');
  const q0 = await mcp.callTool(A, 'ask_persona', { question: '冻结期间的问题' });
  ok(!q0.ok && q0.error === 'persona_offline' && !q0.id && asked.length === a0, '冻结中 ask: persona_offline, 不建问题不投');
  ok(!fs.existsSync(path.join(memA, freeze.INBOX)) || !fs.readFileSync(path.join(memA, freeze.INBOX), 'utf8').includes('冻结期间'), '冻结队列里没有 MCP 来的东西');
  freeze.finish(homeA);
  closed.add(A.id);
  const t3 = await mcp.callTool(A, 'tell_persona', { message: '关着时的话' });
  ok(!t3.ok && t3.error === 'persona_offline' && t3.reason === 'closed' && pokes.length === n0, '标签页关着 tell: persona_offline(closed), 不唤醒');
  ok((await mcp.callTool(A, 'ask_persona', { question: '关着时的问题' })).error === 'persona_offline', '标签页关着 ask: persona_offline');
  ok((await mcp.callTool(A, 'memory_section', { slug: 'reference_coffee' })).ok, '下线时只读工具照常');
  closed.delete(A.id);
  const mainSrc = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const dq = mainSrc.slice(mainSrc.indexOf('async function deliverMcpQuestion'), mainSrc.indexOf('function mcpOnline'));
  ok(/persona_offline/.test(dq) && !/freeze\.queue|openPersona/.test(dq), 'main.js deliverMcpQuestion: 下线报错, 不排队不唤醒');
  ok(/require\('\.\/memory-mcp'\)\.init\(\{ poke: pokePersona, deliver: deliverMcpQuestion, online: mcpOnline/.test(mainSrc), 'main.js 把 pokePersona / mcpOnline 交给 memory-mcp');

  console.log('\n[3b] ask_persona · 多个问题按编号对上回答');
  {
    const Q = require('./mcp-questions');
    const { ChannelHost } = require('./channels');
    const memDirA = require('../core/persona').resolveMemoryDir(homeA);
    const q1 = await mcp.callTool(A, 'ask_persona', { question: '咖啡喜欢喝什么?', from: 'CRM' });
    const q2 = await mcp.callTool(A, 'ask_persona', { question: '周末几点起?', from: 'Calendar' });
    ok(q1.ok && q2.ok && q1.status === 'pending' && Q.validId(q1.id) && q1.id !== q2.id, `每个问题当场拿到自己的编号 (${q1.id} · ${q2.id})`);
    ok(asked.length === 2 && asked[0].rawText === '咖啡喜欢喝什么?' && asked[0].text.includes(`to=${q1.id}`) && asked[0].text.includes('channel=mcp'), '投给人格的信封带编号, 叫它用 send_message channel=mcp 回');
    ok(/CRM/.test(asked[0].from) && /Calendar/.test(asked[1].from), '投递标明是哪个外部系统问的');
    const host = new ChannelHost({ personaName: 'McpA', log: () => {}, stateFile: path.join(memDirA, 'channels_state.json') });
    host.addBuiltin('mcp', Q.channel(memDirA));
    ok(host.list().some((c) => c.id === 'mcp' && c.direction === 'two-way'), 'send_message 的通道清单里有 mcp');
    await host.install([]);
    ok(host.list().some((c) => c.id === 'mcp'), '重装通道配置后 mcp 还在');
    const pending = mcp.callTool(A, 'get_answer', { id: q1.id, wait_seconds: 5 });
    ok(!(await host.send('mcp', { text: 'x' })).ok, '回答不带编号 → 拒');
    ok(!(await host.send('mcp', { to: 'q20990101-000000-zzzz', text: 'x' })).ok, '编号不存在 → 拒');
    const r2 = await host.send('mcp', { to: q2.id, text: '一般九点' });
    const r1 = await host.send('mcp', { to: q1.id, text: '手冲, 不加糖' });
    ok(r1.ok && r2.ok, '人格按编号回答两个问题(先答后问的那个)');
    const a1 = await pending;
    ok(a1.status === 'answered' && a1.answer === '手冲, 不加糖', 'get_answer 等着的那个拿到自己的回答, 不被先到的别人的回答顶掉');
    const a2 = await mcp.callTool(A, 'get_answer', { id: q2.id, wait_seconds: 0 });
    ok(a2.answer === '一般九点', '另一个问题的回答对得上');
    const q3 = await mcp.callTool(A, 'ask_persona', { question: '还没答的' });
    const t0 = Date.now(); const a3 = await mcp.callTool(A, 'get_answer', { id: q3.id, wait_seconds: 1 });
    ok(a3.status === 'pending' && Date.now() - t0 >= 900, '没答的: 等到时限回 pending');
    ok((await mcp.callTool(A, 'get_answer', { id: '../etc' })).error === 'bad_id', '编号格式不对 → bad_id');
    ok(asked[0].qid === q1.id, '投递带上问题编号(给聊天窗口那行记录用)');
    const note = require('./mcp-qa-note');
    const sent = []; const convo = [];
    const sess = { butler: { homeDir: homeA, memoryDir: memDirA }, convo, persist: () => {} };
    note.init(() => ({ sessions: new Map([['sidA', sess]]), sidOf: () => 'sidA', sendUI: (ch, d) => sent.push([ch, d]) }));
    note.asked(sess, q3.id);
    ok(convo.length === 1 && convo[0].kind === 'mcp-qa' && convo[0].mcpQ === q3.id, '聊天历史记一条 mcp-qa(重开窗口照样画)');
    ok(sent[0][0] === 'mcp-qa' && sent[0][1].rec.status === 'pending' && sent[0][1].rec.question === '还没答的', '推给界面: 问题 + 还没回答');
    await host.send('mcp', { to: q3.id, text: '现在答了' });
    ok(sent.length === 2 && sent[1][1].rec.status === 'answered' && sent[1][1].rec.answer === '现在答了', '人格回答后界面那行跟着变「已回答」');
    ok(note.getHandler({ sid: 'sidA', id: q3.id }).rec.answer === '现在答了', 'mcp-qa-get: 重画历史时取当前状态');
    const lst = require('./log-windows').mcpQuery({ homeDir: homeA });
    ok(lst.ok && lst.items.length === 3 && lst.items[0].id === q3.id, `MCP 记录窗口: 3 条, 最新在前`);
    const mainSrc2 = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
    ok(/_mute: true, _allowEmptyTurn: true/.test(mainSrc2.slice(mainSrc2.indexOf('async function deliverMcpQuestion'), mainSrc2.indexOf('async function pokePersona'))), 'MCP 提问那一轮: 静音 + 允许不说话');
    ok(!(await mcp.callTool(A, 'ask_persona', { question: ' ' })).ok, '空问题 → 拒');
  }

  console.log('\n[3c] 防洪 · 人格在线时一大堆提问涌来');
  {
    const Q = require('./mcp-questions');
    const flood = require('./mcp-flood');
    const memDirA = require('../core/persona').resolveMemoryDir(homeA);
    const n0 = asked.length;
    const open = [];
    for (let i = 0; i < flood.MAX_OPEN; i++) open.push(await mcp.callTool(A, 'ask_persona', { question: `问题${i}`, from: 'Bulk' }));
    ok(open.every((r) => r.ok), `未答满 ${flood.MAX_OPEN} 个之前都收`);
    const over = await mcp.callTool(A, 'ask_persona', { question: '第六个', from: 'Bulk' });
    ok(!over.ok && over.error === 'persona_busy' && !over.id && asked.length === n0 + flood.MAX_OPEN, '满了: persona_busy, 不建问题不投');
    ok(Q.openCount(memDirA, flood.OPEN_WINDOW_MS, Date.now() + flood.OPEN_WINDOW_MS + 1000) === 0, '超过时间窗的没答问题不再占名额');
    const before = Q.openCount(memDirA, flood.OPEN_WINDOW_MS);
    const lost = Q.create(memDirA, { question: '送不到的问题', from: 't' });
    Q.drop(memDirA, lost.id);
    ok(Q.openCount(memDirA, flood.OPEN_WINDOW_MS) === before && Q.get(memDirA, lost.id).status === 'undelivered', '投递失败的问题标成未送达, 不占名额(12-15 L3)');
    Q.answer(memDirA, open[0].id, '答了一个');
    ok((await mcp.callTool(A, 'ask_persona', { question: '腾出一个名额后' })).ok, '答掉一个 → 又能问');
    for (const r of Q.list(memDirA, { status: 'pending', limit: 200 }).items) Q.answer(memDirA, r.id, '清掉');

    const subs = [];
    let running = true;
    const sess = { butler: { homeDir: '/tmp/flood-x', isRunning: () => running } };
    flood.init({ sidOf: (x) => x.butler.homeDir, render: (n, v) => `${n}|${v.count}|${v.lines}`, submit: async (x, text) => { subs.push(text); } });
    const nap = (ms) => new Promise((r) => setTimeout(r, ms));
    for (const id of ['qA', 'qB', 'qC']) flood.deliver(sess, { qid: id, from: 'X', question: `问 ${id}`, envelope: `单条 ${id}` });
    await nap(300);
    ok(subs.length === 0 && !flood.idle(sess), '人格正忙: 一个都不投, 不算空闲');
    running = false; flood.turnEnd(sess); await nap(300);
    ok(subs.length === 1 && /^inbox\/mcp_batch\|3\|/.test(subs[0]) && ['qA', 'qB', 'qC'].every((id) => subs[0].includes(`[${id}]`)), '这轮结束: 三个合成一轮, 每个带编号');
    flood.deliver(sess, { qid: 'qD', from: 'X', question: '问 qD', envelope: '单条 qD' });
    await nap(300);
    ok(subs.length === 1 && !flood.idle(sess), '交出去的那批没答完: 新来的等着, 不另起一轮');
    flood.turnEnd(sess); await nap(300);
    ok(subs.length === 2 && subs[1] === '单条 qD', '只剩一个: 用单条信封');
    flood.turnEnd(sess);
    ok(flood.idle(sess), '都交完且这轮结束: 空闲');
    flood.deliver(sess, { qid: 'qE', from: 'X', question: '问 qE', envelope: '-', nudge: true });
    flood.deliver(sess, { qid: 'qF', from: 'Y', question: '问 qF', envelope: '-' });
    await nap(300);
    ok(subs.length === 3 && /\[qE\][^\n]*reminder/.test(subs[2]), '催答也走合并, 标成 reminder');
    flood.turnEnd(sess);
    const mcpSrc = fs.readFileSync(path.join(__dirname, 'memory-mcp.js'), 'utf8');
    ok(/if \(H\.idle && !H\.idle\(entry\.id\)\) \{ if \(\+\+tries < NUDGE_TRIES\) arm\(\); return; \}/.test(mcpSrc), '催答前先看人格空不空, 忙就过一会儿再看');
    const mainSrc3 = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
    ok(/mcpFlood\.turnEnd\(s\)/.test(mainSrc3) && /mcpFlood\.deliver\(s,/.test(mainSrc3) && /idle: mcpIdle/.test(mainSrc3), 'main.js: 投递进防洪 · 每轮结束放行 · 空闲钩子交给 memory-mcp');
  }

  console.log('\n[4] 真 HTTP + 官方 SDK 客户端');
  const st = await mcp.sync();
  ok(st.running && st.port > 0, `有人开通 → 服务起来 (127.0.0.1:${st.port})`);
  const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
  const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
  const connect = async (id, k) => {
    const c = new Client({ name: 'gate', version: '0' });
    await c.connect(new StreamableHTTPClientTransport(new URL(mcp.urlFor(id)), { requestInit: { headers: { Authorization: `Bearer ${k}` } } }));
    return c;
  };
  const c = await connect(A.id, key);
  const tools = (await c.listTools()).tools.map((x) => x.name).sort();
  ok(JSON.stringify(tools) === JSON.stringify(['ask_persona', 'get_answer', 'memory_neighbors', 'memory_query', 'memory_section', 'tell_persona']), `tools/list: ${tools.join(',')}`);
  const res = await c.callTool({ name: 'memory_query', arguments: { query: 'coffee' } });
  const body = JSON.parse(res.content[0].text);
  ok(!res.isError && body.results.some((r) => r.slug === 'reference_coffee'), 'tools/call memory_query 经 HTTP 回结果');
  await c.close();
  let refused = '';
  try { await connect(A.id, 'bmk_wrong'); } catch (e) { refused = String(e && e.message); }
  ok(/401|wrong_key/.test(refused), `错钥匙连不上 (${refused.slice(0, 60)})`);
  refused = '';
  try { await connect(B.id, key); } catch (e) { refused = String(e && e.message); }
  ok(/403|persona_not_enabled/.test(refused), `没开通的人格连不上 (${refused.slice(0, 60)})`);
  const raw = await fetch(`http://127.0.0.1:${st.port}/mcp/${encodeURIComponent(A.id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: '{}' });
  ok(raw.status === 401, '裸 HTTP 不带钥匙 → 401');
  const snip = mcp.snippets(A, key);
  ok(JSON.parse(snip.http).mcpServers && snip.http.includes(key) && snip.desktop.includes('mcp-remote') && snip.cli.startsWith('claude mcp add'), '客户端配置片段三种都有, 带钥匙');
  mcp.revokeKey(A.id);
  await mcp.sync();
  ok(!mcp.status().running, '最后一个吊销 → 服务停');

  console.log('\n[5] 读路径没写库');
  viz.closeAllCached();
  const after = fs.statSync(dbA);
  ok(after.size === before.size && after.mtimeMs === before.mtimeMs, `memory.v2.db size/mtime 原样 (${before.size}B)`);
  ok(!fs.existsSync(dbA + '-wal') || fs.statSync(dbA + '-wal').size === 0, '没长出 WAL');

  let archived = false;
  mcp.init({ beforeChange: async () => { archived = true; } });
  mcp.revokeKey(B.id);
  const changed = await mcp.panelAction(homeB, 'issue');
  ok(archived && changed.ok && changed.enabled, '开通先存档清空，再写密钥并启动');

  console.log(`\n${pass} passed, ${fail} failed`);
  for (const d of [DATA, homeA, homeB]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) {} }
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
