'use strict';
// 普通召回不给作废的(1.3 · 作废记忆改造 ③⑤)。
// 主动检索 · 自动召回 · 第二轮补查(aspect-recall.js) · 动作钩子(index-guard.js) 都走 query(), 改这一处就全管到:
//   · 命中一条作废记忆 → 换成取代链末端仍然有效的那条, 分数和名次沿用; 那条已经在结果里的直接跳过
//   · 图扩散走到作废记忆就停, 不从它往外找邻居(retrieval.js 里只加了一行判断, 走这里的 _isSup)
//   · 结果里不再出现作废记忆, 也就不用再附「已被谁取代」那一行
// 「顺着旧线索找到新结论」那条路不断: 用旧说法里的词查, 撞上的是旧那条, 交出去的是接替它的新结论。
// 只有两处要看作废的本身: 存记忆前的查重(query 传 superseded:true, 防把推翻过的说法又写回来)和
// memory_admin(op='superseded') 查历史(下面的 supersededList)。
const { activeEnds } = require('../store-v2/supersede-chain');
const { tokenize } = require('../memory');

class SupersedeRecallMixin {
  _isSup(idx, id) { const m = idx.nodes[id]; return !!m && m.status === 'superseded'; }

  // loser → [winner], 跟着 idx 缓存: 图变了 idx 就换了, 这张表随之重建
  _supWinners(idx) {
    if (this._supFor === idx) return this._supMap;
    const m = new Map();
    for (const e of idx.edges) {
      if (e.rel !== 'supersedes') continue;
      if (!m.has(e.dst)) m.set(e.dst, []);
      m.get(e.dst).push(e.src);
    }
    this._supFor = idx; this._supMap = m;
    return m;
  }

  // 取代链末端(拆分时可能几条)。走法与转边同一份(store-v2/supersede-chain.js): 成环 / 超过 5 层停下。
  // idx 是 _activeIdx(): 停用(archived)的不在里面, 走到那儿这一支就断了。
  _supEnds(idx, id) {
    const win = this._supWinners(idx);
    return activeEnds(id, {
      winners: (x) => win.get(x) || [],
      state: (x) => { const m = idx.nodes[x]; return m ? (m.status || 'active') : null; },
    });
  }

  // ranked: [[id, score]], 已按名次排好。作废的那条原位换成末端(几条就插几条), 末端已在结果里 / 前面已换出来过的跳过。
  // 换上来的那条没有自己的命中词, 凭的是旧那条的命中 —— 把握度、来路照搬, 来路写明是从哪条换来的。
  _substituteSuperseded(ranked, idx, conf, via, semScore) {
    if (!ranked.some(([id]) => this._isSup(idx, id))) return ranked;
    const present = new Set(ranked.filter(([id]) => !this._isSup(idx, id)).map(([id]) => id));
    const out = [], placed = new Set();
    for (const [id, score] of ranked) {
      if (!this._isSup(idx, id)) { if (!placed.has(id)) { placed.add(id); out.push([id, score]); } continue; }
      for (const w of this._supEnds(idx, id)) {
        conf.set(w, Math.max(conf.get(w) || 0, conf.get(id) || 0));   // 已在结果里的也抬一下: 旧说法撞得准, 新结论不该被当低档滤掉
        if (present.has(w) || placed.has(w)) continue;
        placed.add(w);
        out.push([w, score]);
        via.set(w, `取代←${(idx.nodes[id] && idx.nodes[id].slug) || id}`);
        if (semScore.has(id) && !semScore.has(w)) semScore.set(w, semScore.get(id));
      }
    }
    return out;
  }

  // memory_admin(op='superseded', q): 按关键词列作废记忆, 每条带被谁取代、什么时候、为什么。查历史用, 不当现行结论。
  // 只在作废的那一小撮里打分(不跟有效记忆抢名额); 不给 q 就按作废时间从近到远。
  supersededList(q = '', { k = 10 } = {}) {
    const idx = this._activeIdx();
    const nodes = {};
    for (const [id, m] of Object.entries(idx.nodes)) if (m.status === 'superseded') nodes[id] = m;
    let ids;
    const terms = tokenize(String(q || ''));
    if (terms.length) {
      const sc = this._flatScores({ nodes, edges: [], pinned: idx.pinned }, terms, true);
      ids = [...sc.entries()].filter(([, v]) => v.exact || v.rel > 0).sort((a, b) => b[1].combined - a[1].combined).map(([id]) => id);
      if (ids.length < k) {   // 词只在正文里: 兜底按正文字面再捞一轮
        for (const id of this._bodyHitIds(terms)) if (nodes[id] && !ids.includes(id)) ids.push(id);
      }
    } else ids = Object.keys(nodes).map(Number);
    const rows = ids.map((id) => {
      const m = nodes[id];
      const hist = this.store.db.all(
        "SELECT at, op, field, before, after FROM history WHERE node_id = ? AND ((field = 'status' AND after = 'superseded') OR (op = 'arbitrate' AND field = 'reason')) ORDER BY id DESC", [id]);
      const at = (hist.find((h) => h.field === 'status') || {}).at || '';
      const why = (hist.find((h) => h.field === 'reason') || {}).after || '';
      const by = this.store.supersededBy(id).map((s) => ({ id: s.id, slug: s.slug, claim: s.claim }));
      const now = this._supEnds(idx, id).filter((e) => !by.some((b) => b.id === e))
        .map((e) => ({ id: e, slug: (idx.nodes[e] || {}).slug || '', claim: (idx.nodes[e] || {}).claim || '' }));
      return { id, slug: m.slug || '', claim: m.claim || '', at, why, by, now };
    });
    if (!terms.length) rows.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return rows.slice(0, k);
  }
}

// op=superseded 的回执。头一行写明是历史: 模型读到旧说法时最容易把它当成现在的答案转述出去。
function renderSuperseded(rows, q) {
  if (!rows.length) return `(no superseded memory${q ? ` matches "${q}"` : ''})`;
  const { head } = require('../lone-surrogate');
  const one = (s) => `#${s.id} ${s.slug} — ${head(String(s.claim || ''), 160)}`;
  return '⛔ HISTORY ONLY — these claims were replaced or retired; they are not current conclusions.\n\n' + rows.map((r) =>
    `#${r.id} ${r.slug}${r.at ? ` (superseded ${String(r.at).slice(0, 10)})` : ''}\n    was: ${r.claim}`
    + (r.by.length ? r.by.map((b) => `\n    replaced by: ${one(b)}`).join('') : '\n    retired, no successor')
    + r.now.map((n) => `\n    current now: ${one(n)}`).join('')
    + (r.why ? `\n    why: ${r.why}` : '')).join('\n\n');
}

module.exports = SupersedeRecallMixin;
module.exports.renderSuperseded = renderSuperseded;
