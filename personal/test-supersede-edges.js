// test-supersede-edges.js — 1.3 作废转边(core/store-v2/edge-journal.js)在造出来的小图上逐个边界情况:
// 判作废时除「取代」以外的边全部改接到接替者 · 已有的合并不重复 · 新旧之间的边丢掉不自连 · 拆分几条都接 · 退休拆掉 ·
// 取代链 · 成环不动且体检报出来 · 置顶/红线/出厂不跟着丢 · 撤销后边表逐行回到判之前 · 重复跑一条不动。
// 跑法: node personal/test-supersede-edges.js
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { MemoryGraphV2 } = require('../core/memory-v2');
const J = require('../core/store-v2/edge-journal');

let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };

function setup(names) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-sup-edges-'));
  const g = new MemoryGraphV2(dir);
  const id = {};
  for (const n of names) id[n] = g.store.upsertNode({ slug: `n_${n.toLowerCase()}`, title: n, claim: `claim ${n}`, type: 'reference' });
  return { dir, g, s: g.store, id };
}
// 边表快照: 一行一个字符串, 全列都比(made_by / weight / created 也要原样回来)
const snap = (s) => s.db.all('SELECT src,dst,rel,made_by,weight,created FROM edges ORDER BY src,dst,rel')
  .map((e) => `${e.src}>${e.dst}>${e.rel}>${e.made_by}>${e.weight}>${e.created}`);
const nonSup = (s, id) => s.edgesOf(id).filter((e) => e.rel !== 'supersedes');
const has = (s, a, b, rel) => !!s.db.get('SELECT 1 FROM edges WHERE src=? AND dst=? AND rel=?', [a, b, rel]);
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const diff = (a, b) => `-${a.filter((x) => !b.includes(x)).join(' ')} +${b.filter((x) => !a.includes(x)).join(' ')}`;
const rawSupersede = (s, w, l) => { s.addEdge(w, l, 'supersedes', 'human'); s.db.run("UPDATE nodes SET status='superseded' WHERE id=?", [l]); };

console.log('\n[1] 判作废: 出边 · 入边 · 共现边都转到接替者, 方向和关系不变; 旧记忆只剩取代边; 撤销逐行还原');
{
  const { g, s, id } = setup(['A', 'B', 'X', 'Y', 'Z']);
  s.addEdge(id.A, id.X, 'relates', 'human');
  s.addEdge(id.Y, id.A, 'refines', 'human', 0.7);
  s.bumpCoEdge(id.A, id.Z, 3);
  const before = snap(s);
  const r = g.supersede({ winner: id.B, loser: id.A, reason: '改口了' });
  ok(r.moved === 3 && r.merged === 0, `回报 moved=3 (${r.moved}/${r.merged})`);
  ok(nonSup(s, id.A).length === 0, '旧记忆身上只剩取代边');
  ok(has(s, id.B, id.X, 'relates') && has(s, id.Y, id.B, 'refines'), '出边、入边方向不变地接到 B');
  const co = s.db.get("SELECT * FROM edges WHERE rel='co_used'");
  ok(co && co.src === Math.min(id.B, id.Z) && co.dst === Math.max(id.B, id.Z) && co.weight === 3 && co.made_by === 'engine', '共现边按小号在前、次数和来源照搬');
  ok(s.db.get("SELECT weight FROM edges WHERE src=? AND dst=? AND rel='refines'", [id.Y, id.B]).weight === 0.7, 'weight 原样');
  const hist = s.historyOf(id.A, 50);
  ok(hist.some((h) => h.field === 'edges' && /moved 3/.test(h.after)) && hist.some((h) => h.field === 'reason' && h.after === '改口了'), '修订历史一行汇总 + 理由');
  ok(!hist.some((h) => /^edge_move/.test(h.op)), '逐笔账不进人看的修订历史');
  ok(s.db.get("SELECT COUNT(*) n FROM history WHERE op='edge_move' AND node_id=?", [id.A]).n === 3, '逐笔账 3 行');
  const u = g.unsupersede({ winner: id.B, loser: id.A });
  ok(u.edges_restored === 3 && s.node(id.A).status === 'active', '撤销: 状态复原, 还回 3 条');
  ok(same(before, snap(s)), `边表逐行回到判之前 ${same(before, snap(s)) ? '' : diff(before, snap(s))}`);
  ok(s.db.get("SELECT COUNT(*) n FROM history WHERE op='edge_move'").n === 0, '账全部结清');
}

console.log('\n[2] 新旧之间本来就有一条边: 丢掉, 不自连; 撤销时还回来');
{
  const { g, s, id } = setup(['A', 'B', 'X']);
  s.addEdge(id.A, id.B, 'relates', 'human'); s.addEdge(id.B, id.A, 'relates', 'human'); s.addEdge(id.A, id.X, 'supports', 'human');
  const before = snap(s);
  const r = g.supersede({ winner: id.B, loser: id.A });
  ok(r.dropped === 2 && r.moved === 1, `两条新旧之间的丢掉, 一条转走 (${r.dropped}/${r.moved})`);
  ok(!s.db.get('SELECT 1 FROM edges WHERE src=dst'), '没有自连边');
  ok(nonSup(s, id.A).length === 0, '旧记忆干净');
  g.unsupersede({ winner: id.B, loser: id.A });
  ok(same(before, snap(s)), '撤销后逐行还原(包括那两条新旧之间的边)');
}

console.log('\n[3] 新记忆已有同一条边: 合并不重复; 撤销时不误删新记忆原来那条');
{
  const { g, s, id } = setup(['A', 'B', 'X']);
  s.addEdge(id.A, id.X, 'relates', 'human', 1);
  s.addEdge(id.B, id.X, 'relates', 'seed', 2);
  const before = snap(s);
  const r = g.supersede({ winner: id.B, loser: id.A });
  ok(r.merged === 1 && r.moved === 0, '记一笔合并');
  ok(s.db.get("SELECT COUNT(*) n FROM edges WHERE dst=? AND rel='relates'", [id.X]).n === 1, '没有重复边');
  const e = s.db.get("SELECT made_by, weight FROM edges WHERE src=? AND dst=? AND rel='relates'", [id.B, id.X]);
  ok(e.made_by === 'seed' && e.weight === 2, '新记忆那条的来源和权重不被旧的覆盖');
  g.unsupersede({ winner: id.B, loser: id.A });
  ok(has(s, id.B, id.X, 'relates') && same(before, snap(s)), '撤销后新记忆原有的那条还在, 整表还原');
}

console.log('\n[4] 两条旧记忆合并进同一条边: 撤一条时边交给另一笔, 不丢');
{
  const { g, s, id } = setup(['A1', 'A2', 'B', 'X']);
  s.addEdge(id.A1, id.X, 'relates', 'human'); s.addEdge(id.A2, id.X, 'relates', 'human');
  const before = snap(s);
  g.supersede({ winner: id.B, loser: id.A1 });
  const r2 = g.supersede({ winner: id.B, loser: id.A2 });
  ok(r2.merged === 1 && has(s, id.B, id.X, 'relates'), '第二条合并进第一条转来的那条');
  g.unsupersede({ winner: id.B, loser: id.A1 });
  ok(has(s, id.B, id.X, 'relates') && has(s, id.A1, id.X, 'relates'), '撤 A1: A1 拿回自己的, B 身上那条因为 A2 还在留着');
  g.unsupersede({ winner: id.B, loser: id.A2 });
  ok(!has(s, id.B, id.X, 'relates') && same(before, snap(s)), '再撤 A2: B 身上那条才删, 整表还原');
}

console.log('\n[5] 拆分: A 同时被 B、C 取代 —— B 和 C 都接上 A 的邻居; A 与 C 之间的边丢掉');
{
  const { g, s, id } = setup(['A', 'B', 'C', 'X', 'Y']);
  s.addEdge(id.A, id.X, 'relates', 'human'); s.addEdge(id.Y, id.A, 'part_of', 'human'); s.addEdge(id.A, id.C, 'relates', 'human');
  const before = snap(s);
  s.transaction(() => { s.addEdge(id.B, id.A, 'supersedes'); s.addEdge(id.C, id.A, 'supersedes'); s.upsertNode({ id: id.A, status: 'superseded' }); });
  ok(has(s, id.B, id.X, 'relates') && has(s, id.C, id.X, 'relates') && has(s, id.Y, id.B, 'part_of') && has(s, id.Y, id.C, 'part_of'), 'B、C 都接上');
  ok(!has(s, id.B, id.C, 'relates') && !has(s, id.C, id.C, 'relates') && nonSup(s, id.A).length === 0, 'A—C 那条丢掉(不转成 B—C, 不自连), A 干净');
  g.unsupersede({ winner: id.B, loser: id.A });
  ok(s.node(id.A).status === 'superseded' && !has(s, id.B, id.X, 'relates') && has(s, id.C, id.X, 'relates'), '只撤 B: A 仍被 C 取代, B 上加出来的删掉, C 上的留着');
  g.unsupersede({ winner: id.C, loser: id.A });
  const after = snap(s);
  const beforeNoSup = before;   // before 里没有取代边
  ok(same(beforeNoSup, after), `再撤 C: 整表还原 ${same(beforeNoSup, after) ? '' : diff(beforeNoSup, after)}`);
}

console.log('\n[6] 取代链 A←B←C: C 接到 A 和 B 原来的全部邻居; 撤销 B 以后 B 的边回到 B');
{
  const { g, s, id } = setup(['A', 'B', 'C', 'XA', 'XB', 'XC']);
  s.addEdge(id.A, id.XA, 'relates', 'human'); s.addEdge(id.B, id.XB, 'relates', 'human'); s.addEdge(id.C, id.XC, 'relates', 'human');
  const before = snap(s);
  g.supersede({ winner: id.B, loser: id.A });
  g.supersede({ winner: id.C, loser: id.B });
  ok(has(s, id.C, id.XA, 'relates') && has(s, id.C, id.XB, 'relates') && has(s, id.C, id.XC, 'relates'), 'C 有 A、B、自己的全部邻居');
  ok(nonSup(s, id.A).length === 0 && nonSup(s, id.B).length === 0, 'A、B 都只剩取代边');
  g.unsupersede({ winner: id.C, loser: id.B });
  ok(has(s, id.B, id.XB, 'relates') && !has(s, id.C, id.XB, 'relates'), '撤 B: B 自己的边回到 B');
  // A 的末端此刻又是 B(B 恢复有效、A 仍被 B 取代), A 的边跟着它的末端走 —— 留在 C 上会与「每条作废记忆的边都在它的接替者身上」矛盾
  ok(has(s, id.B, id.XA, 'relates') && !has(s, id.C, id.XA, 'relates'), 'A 的边跟着 A 现在的末端(B)走');
  ok(has(s, id.C, id.XC, 'relates'), 'C 自己的边不动');
  g.unsupersede({ winner: id.B, loser: id.A });
  ok(same(before, snap(s)), '两判都撤: 整表还原');
}

console.log('\n[7] 存量: 链上的状态直接写进库(老库的样子), 补跑一遍 = 同样的结果; 第二遍一条不动');
{
  const { s, id } = setup(['A', 'B', 'C', 'XA', 'XB']);
  s.addEdge(id.A, id.XA, 'relates', 'human'); s.addEdge(id.B, id.XB, 'relates', 'human'); s.addEdge(id.A, id.B, 'relates', 'human');
  rawSupersede(s, id.B, id.A); rawSupersede(s, id.C, id.B);
  const t1 = J.reconcileAll(s);
  ok(has(s, id.C, id.XA, 'relates') && has(s, id.C, id.XB, 'relates') && nonSup(s, id.A).length === 0 && nonSup(s, id.B).length === 0, '先处理 A(它的末端已是 C)也能一步接到 C');
  ok(!has(s, id.C, id.C, 'relates'), 'A—B 那条: 对端 B 也作废了, 换成 B 的末端 C = 自己, 丢掉');
  const t2 = J.reconcileAll(s);
  ok(t1.moved >= 2 && t2.moved + t2.merged + t2.dropped + t2.retired + t2.unmoved + t2.restored === 0 && t2.nodes === 0, `第二遍一条不动 (${JSON.stringify({ ...t2, stuck: t2.stuck.size })})`);
}

console.log('\n[8] 环: A 取代 B、B 又取代 A(数据坏了) —— 转边不动、检索不死循环、体检报出来; 正常入口不让造环');
{
  const { g, s, id } = setup(['A', 'B', 'X']);
  s.addEdge(id.A, id.X, 'relates', 'human');
  rawSupersede(s, id.A, id.B); rawSupersede(s, id.B, id.A);
  const before = snap(s);
  const t = J.reconcileAll(s);
  ok(t.stuck.size === 2 && same(before, snap(s)), '两条都 stuck, 边一条不动');
  const t0 = Date.now();
  const rows = g.query('claim A', { minTier: 'low' });
  ok(Date.now() - t0 < 3000 && !rows.some((r) => r.status === 'superseded'), '检索返回且不给作废的');
  const d = g.doctor({ raw: true });
  ok(d.problems.some((p) => p.kind === 'supersede cycle' && p.count === 2), '体检报 supersede cycle');
  const h = setup(['P', 'Q', 'R']);
  h.g.supersede({ winner: h.id.Q, loser: h.id.P });
  h.g.supersede({ winner: h.id.R, loser: h.id.Q });
  let err = '';
  try { h.g.supersede({ winner: h.id.P, loser: h.id.R }); } catch (e) { err = e.message; }
  ok(/cycle/.test(err) && h.s.node(h.id.R).status === 'active', 'arbitrate 造环被拒, 带撤销的写法');
}

console.log('\n[8b] 接替者后来自己退休了(链走到头没有有效的): 跟退休一样拆; 接替者复活时边跟过去');
{
  const { g, s, id } = setup(['A', 'B', 'X']);
  s.addEdge(id.A, id.X, 'relates', 'human');
  const before = snap(s);
  g.supersede({ winner: id.B, loser: id.A });
  g.upsert({ slug: 'n_b', claim: 'claim B', status: 'superseded' });   // B 退休
  ok(nonSup(s, id.A).length === 0 && nonSup(s, id.B).length === 0 && !has(s, id.B, id.X, 'relates'), 'A、B 都只剩取代边');
  ok(!g.doctor({ raw: true }).problems.some((p) => p.kind === 'superseded memory still linked' || p.kind === 'supersede cycle'), '体检不当成坏数据');
  g.upsert({ slug: 'n_b', claim: 'claim B', status: 'active' });
  ok(has(s, id.B, id.X, 'relates'), 'B 复活: A 的边跟到 B');
  g.unsupersede({ winner: id.B, loser: id.A });
  ok(same(before, snap(s)), '全撤: 整表还原');
}

console.log('\n[9] 出厂 / 置顶 / 红线的记忆被作废: 转边以后置顶和红线不跟着丢');
{
  const { g, s, id } = setup(['A', 'B', 'X']);
  s.db.run('UPDATE nodes SET is_factory=1 WHERE id=?', [id.A]);
  s.setPinned(id.A, 'test');
  g.setRedline(id.A, { trigger_pattern: 'Bash:rm', correct_action: 'do not', level: 'block' });
  s.addEdge(id.A, id.X, 'relates', 'human');
  g.supersede({ winner: id.B, loser: id.A });
  ok(has(s, id.B, id.X, 'relates'), '出厂记忆的边照样转');
  ok(s.isPinned(id.A) && !!s.redline(id.A) && s.node(id.A).is_factory === 1, '置顶 / 红线 / 出厂标记都还在');
}

console.log('\n[10] 退休(没有接替者): 边全部拆掉并记账; 复活时原样还回');
{
  const { g, s, id } = setup(['A', 'X', 'Y']);
  s.addEdge(id.A, id.X, 'relates', 'human'); s.addEdge(id.Y, id.A, 'refines', 'human');
  const before = snap(s);
  g.upsert({ slug: 'n_a', claim: 'claim A', status: 'superseded' });
  ok(s.edgesOf(id.A).length === 0, '拆光');
  ok(s.db.get("SELECT COUNT(*) n FROM history WHERE op='edge_move' AND field='retired' AND node_id=?", [id.A]).n === 2, '两笔 retired 记账');
  g.upsert({ slug: 'n_a', claim: 'claim A', status: 'active' });
  ok(same(before, snap(s)), '复活后原样还回');
}

console.log('\n[10b] 同一次 upsert 既标作废又带 links(dev 真机抓到的): 写回来的边照样拆掉, 账不重记');
{
  const { g, s, id } = setup(['A', 'X', 'Y']);
  g.upsert({ slug: 'n_a', claim: 'claim A done', status: 'superseded', links: ['n_x', 'n_y'] });
  ok(s.edgesOf(id.A).length === 0, '作废的身上不留 links 写回来的边');
  ok(s.db.get("SELECT COUNT(*) n FROM history WHERE op='edge_move' AND node_id=?", [id.A]).n === 2, '两笔 retired');
  g.upsert({ slug: 'n_a', claim: 'claim A done', status: 'active' });
  ok(has(s, id.A, id.X, 'relates') && has(s, id.A, id.Y, 'relates'), '复活后两条都回来');
}

console.log('\n[10c] 作废之后又长出边(出厂同步补边 / 新记忆 links 连到它): links 换成接替者, 别的路进来的由每次冷启动的 sweep 摆好');
{
  const { g, s, id } = setup(['A', 'B', 'X', 'N']);
  s.addEdge(id.A, id.X, 'relates', 'human');
  g.supersede({ winner: id.B, loser: id.A });
  g.upsert({ slug: 'n_n', claim: 'claim N', links: ['n_a'] });
  ok(has(s, id.N, id.B, 'relates') && !has(s, id.N, id.A, 'relates'), 'links 指向作废的 → 连到接替者');
  s.addEdge(id.A, id.X, 'refines', 'seed');   // 模拟出厂同步按包补回来的边
  s.addEdge(id.A, id.X, 'relates', 'seed');   // 同一条原边又补回来
  const t = J.sweep(s);
  ok(t.nodes === 1 && nonSup(s, id.A).length === 0 && has(s, id.B, id.X, 'refines'), 'sweep 摆好: A 干净, 新补的转给 B');
  ok(J.sweep(s).nodes === 0, '再扫一条不动');
}

console.log('\n[11] 对端也作废了: 原边接到对端的末端; 撤销全部后整表还原');
{
  const { g, s, id } = setup(['A', 'B', 'X', 'Y']);
  s.addEdge(id.A, id.X, 'relates', 'human');
  const before = snap(s);
  g.supersede({ winner: id.Y, loser: id.X });   // X 先作废: A—X 那条转成 A—Y
  ok(has(s, id.A, id.Y, 'relates') && nonSup(s, id.X).length === 0, 'X 作废 → A—Y');
  g.supersede({ winner: id.B, loser: id.A });   // A 再作废: 那条到 B—Y
  ok(has(s, id.B, id.Y, 'relates') && nonSup(s, id.A).length === 0 && nonSup(s, id.X).length === 0, 'A 作废 → B—Y, A 和 X 都干净');
  g.unsupersede({ winner: id.Y, loser: id.X });
  ok(has(s, id.B, id.X, 'relates') && !has(s, id.B, id.Y, 'relates'), '撤 X: 那条回到 B—X(A 的末端仍是 B, 对端又是 X)');
  g.unsupersede({ winner: id.B, loser: id.A });
  ok(same(before, snap(s)), `全撤: 整表还原 ${same(before, snap(s)) ? '' : diff(before, snap(s))}`);
}

console.log('\n[13] 存量: 一条旧记忆的两条原边落到接替者身上是同一条(一条转来、一条合并) —— 撤销时两条都回来, 接替者身上那条删掉');
{
  // 老黄库实测抓到的形状: O 先处理, 它的两条原边 P→O(P 也作废了, 末端 Q)与 Q→O 都落成 Q→W
  const { g, s, id } = setup(['O', 'P', 'W', 'Q']);
  s.addEdge(id.P, id.O, 'relates', 'human'); s.addEdge(id.Q, id.O, 'relates', 'human');
  const before = snap(s);
  rawSupersede(s, id.Q, id.P); rawSupersede(s, id.W, id.O);
  const t = J.reconcileAll(s);
  ok(has(s, id.Q, id.W, 'relates') && t.moved === 1 && t.merged === 1, `落成同一条 Q→W (moved ${t.moved} merged ${t.merged})`);
  g.unsupersede({ winner: id.W, loser: id.O });
  ok(!has(s, id.Q, id.W, 'relates') && has(s, id.Q, id.O, 'relates'), '撤 O: Q→W 删掉(那一笔刚由同一趟里的另一笔接手, 也得删), 原边回来');
  g.unsupersede({ winner: id.Q, loser: id.P });
  ok(same(before, snap(s)), `全撤: 整表还原 ${same(before, snap(s)) ? '' : diff(before, snap(s))}`);
}

console.log('\n[14] 记忆窗口删掉可清理的作废记忆: 不留断边, 人格回来不收修复说明; 正文里还有人引用它的不算可清理');
{
  const { applyEdits } = require('../core/store-v2/purge');
  const freeze = require('./persona-freeze');
  const { g, s, id } = setup(['A', 'B', 'X', 'C', 'D']);
  s.addEdge(id.A, id.X, 'relates', 'human');
  g.supersede({ winner: id.B, loser: id.A });
  g.supersede({ winner: id.D, loser: id.C });
  s.upsertNode({ id: id.X, body: '见 [[n_c]]' });
  const edgesB = s.edgesOf(id.B).filter((e) => e.rel !== 'supersedes').length;
  const r = applyEdits(s, [{ op: 'delete', slug: 'n_a' }, { op: 'delete', slug: 'n_c' }]);
  const a = r.deleted.find((d) => d.slug === 'n_a'), c = r.deleted.find((d) => d.slug === 'n_c');
  ok(a.clean === true && c.clean === false, `只连取代边的可清理; 正文被引用的不算 (${a.clean}/${c.clean})`);
  ok(s.edgesOf(id.B).filter((e) => e.rel !== 'supersedes').length === edgesB && has(s, id.B, id.X, 'relates'), '接替者身上的关联一条不少');
  const cfg = { render: (k, v) => `${k}:${v.deleted}` };
  ok(freeze.repairText(cfg, { deleted: [{ slug: 'n_a', clean: true }], updated: [], isolated: [] }) === null, '只删了可清理的 → 不送修复说明');
  ok(/n_c/.test(freeze.repairText(cfg, { deleted: [{ slug: 'n_a', clean: true }, { slug: 'n_c', clean: false }], updated: [], isolated: [] }) || ''), '夹着不可清理的 → 照常送, 只列那一条');
}

console.log('\n[12] split 走同一套: 每一片都接一份, 记账');
{
  const z = require('zod');
  const { registerMemoryToolsV2 } = require('../core/memory-tools-v2');
  const { g, s, id } = setup(['A', 'X']);
  s.addEdge(id.A, id.X, 'relates', 'human');
  s.bumpCoEdge(id.A, id.X, 2);
  const tools = registerMemoryToolsV2({ tool: (name, d, sc, handler) => ({ name, handler }), z, graph: g });
  const admin = tools.find((t) => t.name === 'memory_admin');
  (async () => {
    const r = (await admin.handler({ op: 'split', id: 'n_a', parts: [{ slug: 'p_one', claim: 'one' }, { slug: 'p_two', claim: 'two' }] })).content[0].text;
    const p1 = s.idOf('p_one'), p2 = s.idOf('p_two');
    ok(/split into 2/.test(r) && has(s, p1, id.X, 'relates') && has(s, p2, id.X, 'relates'), '两片都接上 A 的邻居');
    ok(nonSup(s, id.A).length === 0 && has(s, p1, p2, 'relates'), 'A 只剩取代边, 两片互连');
    console.log(`\n${fail ? '❌' : '✅'} test-supersede-edges: ${pass} 过 / ${fail} 失败`);
    process.exit(fail ? 1 : 0);
  })();
}
