// test-memory-viz.js — 记忆可视化窗口的主进程 IPC(personal/memory-viz-ipc.js)。
//
// 两件事要守:
//   ① graph/node/search 的返回形状对 —— 这是渲染层唯一能依赖的契约。
//   ② 对一个**关着**的人格连续调用之后, 它的 memory.v2.db 必须一个字节都没变 ——
//      这个模块的全部意义就是"只读浏览", 真要是悄悄碰了 schema.js 的建表/补列/扳 WAL 头,
//      文件大小或 mtime 会先露馅(core/store-v2/schema.js 头注说得很清楚: 那几步都会写盘)。
//
// 跑法: node test-memory-viz.js
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Database } = require('node-sqlite3-wasm');

const { MemoryGraphV2 } = require('../core/memory-v2');
const ipc = require('./memory-viz-ipc');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (得到 ${JSON.stringify(a)}, 要 ${JSON.stringify(b)})`}`);

// 没有任何人格开着(sessions 空) —— 全部调用都该走只读直连那条路, 不走 MemoryGraphV2/MemoryStoreV2。
ipc.init(() => ({ sessions: new Map(), sidOf: (d) => path.resolve(d) }));

// ── 建一个临时人格的记忆库(与出生礼物等测试同样的手法: new MemoryGraphV2(memoryDir)) ──
const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-memviz-'));
const memoryDir = path.join(tmpHome, '.memory');
fs.mkdirSync(memoryDir, { recursive: true });
const dbPath = path.join(memoryDir, 'memory.v2.db');

const seed = new MemoryGraphV2(memoryDir);
const alpha = seed.upsert({
  slug: 'reference_alpha', type: 'reference', title: 'Alpha',
  claim: 'Alpha 是测试用的事实节点', keywords: 'alpha test',
}).id;
const beta = seed.upsert({
  slug: 'feedback_beta', type: 'feedback', title: 'Beta',
  claim: 'Beta 说的是关于 alpha 的一条规矩', keywords: 'beta test',
  links: ['reference_alpha'],
}).id;
seed.upsert({
  slug: 'project_gamma', type: 'project', title: 'Gamma',
  claim: 'Gamma 是进行中的项目', keywords: 'gamma', exit_criteria: '跑通就算完',
}).id;
// 再改一次 alpha 的命题, 好让它留一条修订历史(buildNode 要带 history)
seed.upsert({ id: alpha, claim: 'Alpha 是测试用的事实节点(改过一次)' });
seed.store.setPinned(beta, '测试常驻');
seed.close();   // 🔴 这个人格此后就是"关着的" —— 没有会话, viewFor() 必须走只读直连

const statBefore = fs.statSync(dbPath);
const countNodesDirect = () => {
  const db = new Database(dbPath, { readOnly: true, fileMustExist: true });
  const n = db.get('SELECT COUNT(*) AS n FROM nodes').n;
  db.close();
  return n;
};
const countBefore = countNodesDirect();

console.log('\n[1] memviz-graph: 形状 + 内容');
{
  const r = ipc.graphHandler({ homeDir: tmpHome });
  ok(r.ok === true, 'ok');
  ok(r.live === false, '关着的人格 live=false');
  eq(r.nodes.length, 3, '三个节点都在');
  ok(r.edges.length >= 1, '至少一条边(beta→alpha 的 relates)');
  const a = r.nodes.find((n) => n.slug === 'reference_alpha');
  ok(!!a, '能按 slug 找到 alpha');
  for (const k of ['id', 'slug', 'title', 'type', 'claim', 'importance', 'status', 'updated', 'pinned', 'hits']) {
    ok(k in a, `节点带字段 ${k}`);
  }
  ok(a.claim.includes('改过一次'), '节点带的是最新命题, 不是正文(图层不该带 body)');
  ok(!('body' in a), '图层节点不带 body(省体积)');
  const b = r.nodes.find((n) => n.slug === 'feedback_beta');
  ok(b.pinned === true, 'beta 的 pinned 标对了');
  const e = r.edges.find((x) => x.rel === 'relates');
  ok(!!e, '边带 rel');
  ok('src' in e && 'dst' in e, '边是 {src,dst,rel}形状');

  const empty = ipc.graphHandler({});
  ok(empty.ok === false, '没给 homeDir 时拒绝而不是裸炸');
  const none = ipc.graphHandler({ homeDir: path.join(os.tmpdir(), 'butler-memviz-does-not-exist') });
  ok(none.ok === true && none.nodes.length === 0, '没有记忆库的人格回空图, 不报错');
}

console.log('\n[2] memviz-node: 正文 · 关键词 · 关联 · 修订历史');
{
  const r = ipc.nodeHandler({ homeDir: tmpHome, slug: 'reference_alpha' });
  ok(r.ok === true, 'ok');
  const n = r.node;
  eq(n.slug, 'reference_alpha', 'slug 对');
  ok(n.claim.includes('改过一次'), 'claim 是改过之后的那句');
  ok(n.keywords.includes('alpha'), '带 keywords');
  ok(Array.isArray(n.links) && n.links.length === 1, '带回一条关联');
  ok(n.links[0].slug === 'feedback_beta', '关联另一头解析对了(beta→alpha, 查 alpha 时看到 beta)');
  ok(n.links[0].out === false, '方向对: beta 是连过来的那一边, 不是 alpha 连出去的');
  ok(Array.isArray(n.history) && n.history.length >= 1, '带回修订历史(改过一次命题)');
  ok(n.history.some((h) => h.field === 'claim'), '历史里有一条 claim 字段的改动');

  const nf = ipc.nodeHandler({ homeDir: tmpHome, slug: 'does_not_exist' });
  ok(nf.ok === false, '查不到的 slug 回 ok:false 不是裸炸');
  const bad = ipc.nodeHandler({ homeDir: tmpHome });
  ok(bad.ok === false, '缺 slug 参数时拒绝');
}

console.log('\n[3] memviz-search: 关着的人格走朴素 LIKE, 不是它自己的 query()');
{
  const r = ipc.searchHandler({ homeDir: tmpHome, q: 'alpha' });
  ok(r.ok === true, 'ok');
  ok(r.live === false, '标明 live:false(字面匹配, 不是检索排序)');
  const slugs = r.results.map((x) => x.slug);
  ok(slugs.includes('reference_alpha'), '字面命中 alpha 本身');
  ok(slugs.includes('feedback_beta'), 'beta 的命题里提到了 alpha, 字面匹配也该捞到');

  const empty = ipc.searchHandler({ homeDir: tmpHome, q: '' });
  ok(empty.ok === true && empty.results.length === 3, '空查询回最常用那一批(这里就是全部 3 条)');

  const miss = ipc.searchHandler({ homeDir: tmpHome, q: '这串字全库都没有' });
  ok(miss.ok === true && miss.results.length === 0, '查不到就是空数组, 不报错');
}

console.log('\n[4] memviz-personas: 不炸, 形状对');
{
  const r = ipc.personasHandler();
  ok(r.ok === true, 'ok');
  ok(Array.isArray(r.personas), 'personas 是数组');
  ok(r.personas.every((p) => 'homeDir' in p && 'name' in p), '每条都有 homeDir/name');
}

console.log('\n[5] 只读: 关着的人格连续调用一大串之后, db 文件一个字节都没变');
{
  // 多打几轮, 覆盖三个读 handler, 故意包含"查不到"的分支(那条路最容易让人手滑在哪补一句 UPDATE)
  for (let i = 0; i < 5; i++) {
    ipc.graphHandler({ homeDir: tmpHome });
    ipc.nodeHandler({ homeDir: tmpHome, slug: 'reference_alpha' });
    ipc.nodeHandler({ homeDir: tmpHome, slug: 'nope' });
    ipc.searchHandler({ homeDir: tmpHome, q: 'beta' });
  }
  ipc.closeAllCached();   // 门禁不想等 30s 的闲置超时, 手动收掉只读连接
  const statAfter = fs.statSync(dbPath);
  const countAfter = countNodesDirect();
  eq(countAfter, countBefore, `节点数没变(前 ${countBefore} · 后 ${countAfter})`);
  ok(statAfter.size === statBefore.size, `文件大小没变(前 ${statBefore.size} · 后 ${statAfter.size})`);
  ok(statAfter.mtimeMs === statBefore.mtimeMs, 'mtime 没变(没人写过它)');
  ok(!fs.existsSync(`${dbPath}-journal`) && !fs.existsSync(`${dbPath}-wal`),
     '没有残留的 -journal / -wal(只读连接连临时文件都不该留下)');
}

try { fs.rmSync(tmpHome, { recursive: true, force: true }); } catch (_) {}

console.log(`\n${fail ? '❌' : '✅'} test-memory-viz: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
