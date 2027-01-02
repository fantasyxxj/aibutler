// test-memory-timeline.js — 时间线(core/memory-v2/timeline.js): 进展一条条挂在节点下, 只加不改, 每条都查得到。
// 🔴 存在的理由: 时间线前, 推进 = 改写同一条命题, 旧状态只剩修订历史(memory_query 搜不到);
// 关掉 = 标 superseded, 普通召回从此不给 —— 一件事的变化过程整段看不见。这里守的就是这两件。
// happened 是新加的可写列, 与 projects 一样要动五处(schema.sql · _addMissingColumns · NODE_COLS/GRAPH_COLS ·
// FIELDS · INSERT), 漏一处不报错, 只是那一列永远是空的 —— 所以老库补列也测。
// 跑: node personal/test-memory-timeline.js
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');
const { MemoryGraphV2 } = require('../core/memory-v2');
const { parseTimeline } = require('../core/memory-v2/timeline');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS ' + m); } else { fail++; console.log('  FAIL ' + m); } };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-tl-'));
const g = new MemoryGraphV2(dir); g.actor = 'test';
const P = 'project_caroline_adoption';
const items = (r) => (r.items || r.results || r || []);

console.log('=== ① 解析: 只收绝对日期 ===');
const pt = parseTimeline('2023-05-07 | went to a support group\n2023-05 ｜ vaguer month\n2023-05..2023-06 | a range\nlast Saturday | relative\nno separator here');
ok(pt.items.length === 3, `三种绝对写法都收下(${pt.items.length})`);
ok(pt.bad.length === 2 && pt.bad[0].startsWith('last Saturday'), '相对日期和没分隔符的行退回, 不静默吞掉');

console.log('=== ② 写入: 追加成子节点, 带 happened · part_of ===');
g.upsert({ slug: P, title: 'Caroline adoption', type: 'project', claim: 'Caroline is adopting as a single parent',
  keywords: 'Caroline adoption', exit_criteria: 'adopted' });
const r1 = g.upsert({ slug: P, claim: 'Caroline is adopting as a single parent',
  timeline: '2023-05-07 | went to an LGBTQ support group\n2023-05-25 | researching LGBTQ-friendly adoption agencies' });
ok(r1.timeline && r1.timeline.added.length === 2, `回执里带新增条数(${r1.timeline && r1.timeline.added.length})`);
const tl = g.timelineOf(P);
ok(tl.length === 2 && tl[0].happened === '2023-05-07' && tl[1].happened === '2023-05-25', '按发生时间正序');
const child = g.store.nodeBySlug(tl[0].slug);
ok(child && child.happened === '2023-05-07' && child.type === 'project', '子节点落库 happened 与父节点类型');
const edge = g.store.db.get("SELECT rel FROM edges WHERE src=? AND dst=?", [child.id, g.store.idOf(P)]);
ok(edge && edge.rel === 'part_of', '子节点 part_of 父节点');

console.log('=== ③ 只加不改: 父命题改写不动时间线, 同一条不重挂 ===');
g.upsert({ slug: P, claim: 'Caroline has applied to an adoption agency' });
ok(g.timelineOf(P).length === 2, '改命题后时间线还在');
const r2 = g.upsert({ slug: P, claim: 'Caroline has applied to an adoption agency', timeline: '2023-05-07 | went to an LGBTQ support group' });
ok(r2.timeline.added.length === 0 && g.timelineOf(P).length === 2, '同一天同一句不重挂');

console.log('=== ④ 检索: 每一条进展都查得到, 命中行带日期 ===');
const hit = items(g.query('support group', { k: 5, semantic: false })).find((x) => x.slug === tl[0].slug);
ok(!!hit && /^2023-05-07 · /.test(hit.claim), `问到那件事直接命中那一条: ${hit && hit.claim}`);

console.log('=== ⑤ timeline by=happened: 按发生先后 + 日期段 ===');
const may = g.timeline(10, 'happened', { from: '2023-05', to: '2023-05' });
ok(may.length === 2 && may[0].happened === '2023-05-25', '五月两条, 新的在前');
ok(g.timeline(10, 'happened', { from: '2023-06' }).length === 0, '六月以后没有');

console.log('=== ⑥ done: 办完了照常召回, 不跟作废混 ===');
g.upsert({ slug: P, claim: 'Caroline adopted a child', status: 'done' });
const got = items(g.query('Caroline adoption', { k: 5, semantic: false })).find((x) => x.slug === P);
ok(got && got.status === 'done', '标 done 后普通召回照样给, status 带出来');
ok(g.timelineOf(P).length === 2, 'done 之后时间线一条不少');

console.log('=== ⑦ 体检: 时间线条目的日期不算「命题带日期」 ===');
const rep = JSON.stringify(g.doctor ? g.doctor() : {});
ok(!tl.some((t) => rep.includes(t.slug)), '体检样例里没有时间线条目');

console.log('=== ⑧ 老库补列 ===');
try {
  const oldDir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-tl-old-'));
  const g0 = new MemoryGraphV2(oldDir); g0.upsert({ slug: 'reference_seed', claim: 'seed', keywords: 'seed' }); g0.close();
  const dbPath = path.join(oldDir, 'memory.v2.db');
  execSync(`/usr/bin/sqlite3 "${dbPath}" "ALTER TABLE nodes DROP COLUMN happened;"`);
  const g1 = new MemoryGraphV2(oldDir);
  ok(g1.store.db.all('PRAGMA table_info(nodes)').some((c) => c.name === 'happened'), '🔴 重开后 _addMissingColumns 把 happened 补回来了');
  g1.upsert({ slug: 'reference_seed', claim: 'seed', timeline: '2024 | planted' });
  ok(g1.timelineOf('reference_seed').length === 1, '补列之后时间线写得进去');
} catch (e) {
  console.log('  (skip) 老库模拟失败:', e.message.split('\n')[0]);
}

console.log('=== ⑦ 检索父子带齐: 子条目带上主记忆, 主记忆带上最近 3 条 ===');
{
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-tl-bundle-'));
  const g2 = new MemoryGraphV2(d2); g2.actor = 'test';
  const lines = Array.from({ length: 30 }, (_, i) => `2023-01-${String(i + 1).padStart(2, '0')} | studio step ${i + 1}`);
  lines.push('2023-02-01 | signed the lease for the riverside unit');
  g2.upsert({ slug: 'project_jon_studio', title: 'Jon studio', type: 'project', claim: 'Jon is opening a dance studio; next: hire teachers',
    keywords: 'Jon dance studio', exit_criteria: 'studio open', timeline: lines.join('\n') });
  const hitKid = items(g2.query('riverside lease', { k: 8, semantic: false }));
  const kidAt = hitKid.findIndex((x) => /riverside/.test(x.claim));
  ok(kidAt >= 0 && hitKid[kidAt + 1] && hitKid[kidAt + 1].slug === 'project_jon_studio', '命中子条目, 主记忆紧跟在它后面');
  const hitParent = items(g2.query('Jon dance studio hire teachers', { k: 8, semantic: false }));
  const pAt = hitParent.findIndex((x) => x.slug === 'project_jon_studio');
  ok(pAt === 0 && hitParent.slice(1, 4).some((x) => /riverside/.test(x.claim)), '命中主记忆, 最近一条子条目跟着出来');
  g2.close();
}

console.log('=== ⑧ 引擎层 happened: 主记忆带发生日期也不算子条目(工具层不开放, 只有 project 时间线写日期) ===');
{
  const d3 = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-tl-fact-'));
  const g3 = new MemoryGraphV2(d3); g3.actor = 'test';
  g3.upsert({ slug: 'user_tom_rome', type: 'user', claim: 'Tom has been to Rome', keywords: 'Tom Rome trip', happened: '2024-05' });
  const n = g3.store.nodeBySlug('user_tom_rome');
  ok(n && n.happened === '2024-05', 'date 落进 happened 列');
  let threw = '';
  try { g3.upsert({ slug: 'user_tom_rome', claim: 'Tom has been to Rome', happened: 'last May' }); } catch (e) { threw = e.message; }
  ok(/absolute date/.test(threw), '相对日期退回, 不静默落库');
  g3.upsert({ slug: 'user_tom_bank', type: 'user', claim: 'Tom works at a bank', keywords: 'Tom bank job' });
  const hit = items(g3.query('Tom Rome', { k: 8, semantic: false }));
  ok(hit[0] && hit[0].slug === 'user_tom_rome' && !hit.slice(1).some((x) => x.slug === 'user_tom_rome'), '带日期的主记忆照常命中, 没被当成子条目去找主记忆');
  g3.close();
}

console.log(`\n结果: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
