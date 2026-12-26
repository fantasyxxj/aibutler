'use strict';
// 作废转边与它的账(1.3 · 作废记忆改造 ①②⑥)。
// 一条记忆被判作废后, 它身上除「取代」以外的边全部改接到取代链末端仍然有效的记忆上 —— 否则邻居顺着这些边一扩散,
// 作废的又被带出来, 接替它的新记忆却一条关系都没继承到(老黄库 148 条作废记忆挂着 631 条别的边)。
//
// 账记在 history 表, 一笔一行。node_id = 这条边原来的主人(下称原主; 原主被删时账跟着外键级联走):
//   op     = 'edge_move'(在账) | 'edge_move_closed'(已结: 撤销了, 或末端换了人重新摆过)
//   field  = moved   接替者身上新加了这条
//          | merged  接替者本来就有同一条, 不重复加, 只记一笔
//          | dropped 新旧之间的边(不让新记忆自己连自己), 或对端已无去处
//          | retired 退休: 没有接替者, 拆掉
//   before = 原边 JSON {src,dst,rel,made_by,weight,created} —— 撤销时一字不差写回去
//   after  = JSON {holder, peer, src, dst}: holder 替原主拿着这条边的那条有效记忆, peer 对端, src/dst 拿着的那条边
//
// 🔴 只有一个动作 reconcile(原主): 按它此刻的状态把它的原边摆到该在的地方。判作废 · 撤销 · 退休 · 复活 ·
//    存量升级 · 链上别处变了, 全走这一个函数 —— 「转对了」和「能原样还原」由同一段代码保证, 不是几处各写各的。
//   有效            → 原边全部回到原主; 接替者身上因此加出来的删掉, 接替者本来就有的不动
//   作废, 有接替者   → 原边摆到取代链末端每一条有效记忆上(拆分时几条都接), 原主身上只剩「取代」边
//   作废, 没接替者   → 拆掉(退休); 接替者自己后来也退休了、链走到头没有有效的, 同样算退休
//   接替链成环 / 超过 5 层 / 接替者已停用 → 一条都不动(stuck), 交体检报 —— 数据坏了, 动了反而说不清
const { activeEnds, cycles, MAX_HOPS } = require('./supersede-chain');

const LIVE = 'edge_move';
const CLOSED = 'edge_move_closed';
const SUP = 'supersedes';

// co_used 无方向, 库里按小号在前存一行(graph.js bumpCoEdge)。摆到接替者身上照这个规矩, 否则同一对会长出两行
const norm = (src, dst, rel) => (rel === 'co_used' && src > dst ? [dst, src] : [src, dst]);
const keyOf = (src, dst, rel) => { const [a, b] = norm(src, dst, rel); return `${a}>${b}>${rel}`; };
const okey = (o) => keyOf(o.src, o.dst, o.rel);

const stateOf = (store, id) => { const r = store.db.get('SELECT status FROM nodes WHERE id = ?', [id]); return r ? (r.status || 'active') : null; };
const winnersOf = (store, id) => store.db.all(`SELECT src FROM edges WHERE dst = ? AND rel = '${SUP}'`, [id]).map((r) => r.src);
const losersOf = (store, id) => store.db.all(`SELECT dst FROM edges WHERE src = ? AND rel = '${SUP}'`, [id]).map((r) => r.dst);
const endsOf = (store, id) => activeEnds(id, { winners: (x) => winnersOf(store, x), state: (x) => stateOf(store, x) });
// 有接替者却走不到有效的末端时, 分两种: 链走到头全是退休的(A 被 B 取代, B 后来退休了)—— 正常, 跟退休一样拆;
// 成环 / 超过 5 层 / 接替者被停用或没了 —— 数据坏了, 一条不动交体检。
function chainBroken(store, id) {
  const seen = new Set([id]), edges = [];
  let layer = [id];
  for (let hop = 0; hop < MAX_HOPS && layer.length; hop++) {
    const next = [];
    for (const x of layer) {
      for (const w of winnersOf(store, x)) {
        edges.push({ src: w, dst: x });
        const st = stateOf(store, w);
        if (st === null || st === 'archived') return true;
        if (!seen.has(w)) { seen.add(w); if (st === 'superseded') next.push(w); }
      }
    }
    layer = next;
  }
  return layer.length > 0 || cycles(edges).length > 0;
}
const edgeRow = (store, src, dst, rel) => store.db.get(
  'SELECT src,dst,rel,made_by,weight,created FROM edges WHERE src = ? AND dst = ? AND rel = ?', [src, dst, rel]) || null;
// 找现成的同一条边: co_used 两个方向都算(老库里可能有没按小号在前存的)
const findEdge = (store, src, dst, rel) => edgeRow(store, src, dst, rel) || (rel === 'co_used' ? edgeRow(store, dst, src, rel) : null);

function parse(r) {
  let a = {};
  try { a = JSON.parse(r.after || '{}') || {}; } catch (_) { a = {}; }
  return { id: r.id, field: r.field, orig: JSON.parse(r.before), holder: a.holder ?? null, peer: a.peer ?? null, src: a.src, dst: a.dst };
}
const liveOf = (store, origin) => store.db.all(
  `SELECT id, field, before, after FROM history WHERE node_id = ? AND op = '${LIVE}' ORDER BY id`, [origin]).map(parse);
// 别的原主经过 id 中转的: id 替它们拿着边(holder), 是摆出去那条的对端(peer), 或就是它们原边的另一端
// (对端作废时摆的是对端的末端, 链中间这一环变了, 末端跟着变 —— 只看 peer 会漏掉这一类)。id 的状态一变, 它们的摆法都要重算
const originsVia = (store, id) => store.db.all(
  `SELECT DISTINCT node_id FROM history WHERE op = '${LIVE}'
     AND (json_extract(after, '$.holder') = ? OR json_extract(after, '$.peer') = ?
          OR json_extract(before, '$.src') = ? OR json_extract(before, '$.dst') = ?)`, [id, id, id, id]).map((r) => r.node_id);
// id 身上哪几条边是替别人拿着的(在账的 moved): 这些不是 id 自己的原边, 不能当成它的转走
function heldKeys(store, id) {
  const rows = store.db.all(
    `SELECT before, after FROM history WHERE op = '${LIVE}' AND field = 'moved'
       AND (json_extract(after, '$.src') = ? OR json_extract(after, '$.dst') = ?)`, [id, id]);
  return new Set(rows.map((r) => { const e = parse({ ...r, id: 0 }); return keyOf(e.src, e.dst, e.orig.rel); }));
}

function journal(store, origin, field, orig, after, actor) {
  store.addHistory({ node_id: origin, op: LIVE, field, before: JSON.stringify(orig), after: JSON.stringify(after), actor: actor || '' });
}
const closeEntry = (store, id) => store.db.run(`UPDATE history SET op = '${CLOSED}' WHERE id = ?`, [id]);

// 把一笔账摆出去的那条边撤回来。moved 的边有别的原主「合并」在它上面时不删, 改由那一笔接手(它记成 moved),
// 否则撤一条会把别人的关系一起带走。merged / dropped / retired 没往图上加过东西, 只结账。
function unplace(store, e, t) {
  // 现读一遍: 同一趟里前一笔撤回时可能刚把这一笔从 merged 改成 moved(接手), 用手上那份旧值会漏删边
  const cur = store.db.get('SELECT field FROM history WHERE id = ?', [e.id]);
  if (cur && cur.field === 'moved') {
    const twin = store.db.get(
      `SELECT id FROM history WHERE op = '${LIVE}' AND field = 'merged' AND id != ?
         AND json_extract(after, '$.src') = ? AND json_extract(after, '$.dst') = ? AND json_extract(before, '$.rel') = ?
       ORDER BY id LIMIT 1`, [e.id, e.src, e.dst, e.orig.rel]);
    if (twin) store.db.run("UPDATE history SET field = 'moved' WHERE id = ?", [twin.id]);
    else { store.db.run('DELETE FROM edges WHERE src = ? AND dst = ? AND rel = ?', [e.src, e.dst, e.orig.rel]); t.unmoved++; }
  }
  closeEntry(store, e.id);
}

const exists = (store, id) => stateOf(store, id) !== null;
function insertExact(store, o) {
  if (!exists(store, o.src) || !exists(store, o.dst) || o.src === o.dst) return false;
  store.db.run('INSERT OR IGNORE INTO edges(src,dst,rel,made_by,weight,created) VALUES(?,?,?,?,?,?)',
    [o.src, o.dst, o.rel, o.made_by || 'human', o.weight == null ? 1.0 : o.weight, o.created || null]);
  return true;
}

const tally = () => ({ moved: 0, merged: 0, dropped: 0, retired: 0, restored: 0, unmoved: 0, nodes: 0, stuck: new Set() });

// 原主现在该把每条原边摆在哪: 槽位 = 原边 × 拿着它的末端 × 对端。对端自己作废了就换成对端的末端
function wanted(store, origin, origs, holders, retired) {
  const want = new Map();
  for (const [k, o] of origs) {
    if (retired) { want.set(`${k}|-|-`, { o, field: 'retired' }); continue; }
    const X = o.src === origin ? o.dst : o.src;
    const sx = stateOf(store, X);
    const xs = sx === 'superseded' ? endsOf(store, X) : (sx ? [X] : []);
    for (const H of holders) {
      // 对端退休了 / 它的链断了: 没处可接, 记一笔丢掉。peer 记原对端, 它哪天又有了去处, 经 originsVia 回来重摆
      if (!xs.length) { want.set(`${k}|${H}|${X}`, { o, H, x: X, field: 'dropped' }); continue; }
      // 新旧之间原有的边丢掉: 对端就是这条的某个接替者(拆分时也包括另一片), 或这一端就是对端的接替者。
      // 两个条件都看, 结果才跟先处理哪一端无关(两端都作废的边只记在先处理的那一端名下)
      for (const x of xs) want.set(`${k}|${H}|${x}`, { o, H, x, field: (holders.has(x) || xs.includes(H)) ? 'dropped' : 'place' });
    }
  }
  return want;
}
const slotOf = (e) => `${okey(e.orig)}|${e.holder ?? '-'}|${e.peer ?? '-'}`;
const sameKind = (w, e) => (w.field === 'place' ? (e.field === 'moved' || e.field === 'merged') : w.field === e.field);

function reconcileOne(store, origin, t, actor, next) {
  const st = stateOf(store, origin);
  if (st === null) return;
  const sup = st === 'superseded';
  const wins = sup ? winnersOf(store, origin) : [];
  const ends = wins.length ? endsOf(store, origin) : [];
  const retired = sup && (!wins.length || (!ends.length && !chainBroken(store, origin)));
  if (sup && !retired && !ends.length) { t.stuck.add(origin); return; }
  const holders = new Set(ends);
  const live = liveOf(store, origin);
  const origs = new Map();
  for (const e of live) origs.set(okey(e.orig), e.orig);
  const own = [];
  if (sup) {
    const held = heldKeys(store, origin);
    for (const e of store.edgesOf(origin)) {
      if (e.rel === SUP) continue;
      const row = edgeRow(store, e.src, e.dst, e.rel);
      const k = keyOf(e.src, e.dst, e.rel);
      if (!row || held.has(k)) continue;
      origs.set(k, row); own.push(row);
    }
  }
  const want = sup ? wanted(store, origin, origs, holders, retired) : new Map();
  let changed = 0;
  // ① 账上有、现在不该在那儿的 → 撤回
  const have = new Set();
  for (const e of live) {
    const slot = slotOf(e), w = want.get(slot);
    if (w && !have.has(slot) && sameKind(w, e)) { have.add(slot); continue; }
    unplace(store, e, t); changed++;
  }
  // ② 该在、账上还没有的 → 摆上去
  for (const [slot, w] of want) {
    if (have.has(slot)) continue;
    changed++;
    if (w.field !== 'place') { journal(store, origin, w.field, w.o, { holder: w.H ?? null, peer: w.x ?? null }, actor); t[w.field]++; continue; }
    const out = w.o.src === origin;
    const [s, d] = norm(out ? w.H : w.x, out ? w.x : w.H, w.o.rel);
    const ex = findEdge(store, s, d, w.o.rel);
    if (ex) { journal(store, origin, 'merged', w.o, { holder: w.H, peer: w.x, src: ex.src, dst: ex.dst }, actor); t.merged++; continue; }
    insertExact(store, { ...w.o, src: s, dst: d });
    journal(store, origin, 'moved', w.o, { holder: w.H, peer: w.x, src: s, dst: d }, actor);
    t.moved++;
  }
  // ③ 原主身上: 作废 → 只留「取代」边; 有效 → 原边全部写回(两端还在才写)
  // 账上早有的原边又被补回来(出厂同步按包补边)也算动过: 不记新账, 只拆掉
  if (sup) for (const o of own) { store.db.run('DELETE FROM edges WHERE src = ? AND dst = ? AND rel = ?', [o.src, o.dst, o.rel]); changed++; }
  else {
    for (const o of origs.values()) {
      if (edgeRow(store, o.src, o.dst, o.rel)) continue;
      if (insertExact(store, o)) { t.restored++; changed++; }
      // 写回的对端如今作废了: 这条在它身上不该留, 让它自己再摆一次
      const X = o.src === origin ? o.dst : o.src;
      if (stateOf(store, X) === 'superseded') next.add(X);
    }
  }
  if (changed) t.nodes++;
  // ④ 链上的连锁: 它取代过的旧记忆、经过它中转的别的原主, 末端都可能变了
  for (const o of losersOf(store, origin)) next.add(o);
  for (const o of originsVia(store, origin)) next.add(o);
}

// 按原主现在的状态把它(以及受它牵连的)原边摆到该在的地方。幂等: 摆对了的再跑一次一条不动。
function reconcile(store, origin, { actor = '', tally: t0 } = {}) {
  const t = t0 || tally();
  const run = () => {
    const seen = new Set();
    const queue = [origin];
    while (queue.length) {
      const id = queue.shift();
      if (seen.has(id)) continue;
      seen.add(id);
      const next = new Set();
      reconcileOne(store, id, t, actor, next);
      for (const n of next) if (!seen.has(n)) queue.push(n);
    }
  };
  store.transaction(run);
  return t;
}

// 存量升级(⑥): 库里每条已经作废的记忆补做一次。可以重复跑, 第二次一条不动。
function reconcileAll(store, { actor = 'upgrade' } = {}) {
  const t = tally();
  const ids = store.db.all("SELECT id FROM nodes WHERE status = 'superseded' ORDER BY id").map((r) => r.id);
  for (const id of ids) reconcile(store, id, { actor, tally: t });
  return t;
}

// 扫一遍: 作废了却又长出非「取代」边的(出厂同步每次冷启动按包补边、别的记忆新连上它), 按规矩再摆一次。
// 摆对了的库一条 SQL 就返回; 成环 / 链断了的照样不动(stuck)。
function sweep(store, { actor = 'sweep' } = {}) {
  const t = tally();
  const ids = store.db.all(`SELECT DISTINCT n.id FROM nodes n JOIN edges e ON (e.src = n.id OR e.dst = n.id) AND e.rel != '${SUP}'
                             WHERE n.status = 'superseded' ORDER BY n.id`).map((r) => r.id);
  for (const id of ids) reconcile(store, id, { actor, tally: t });
  return t;
}

module.exports = { reconcile, reconcileAll, sweep };
