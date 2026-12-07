// Cheatsheet expansion (1.2.0). A cheatsheet node (type 'cheatsheet') names one kind of task and lists the aspects
// that task always needs, one per line in its body:
//
//   ## Aspects
//   - 配色: 插件界面 配色 颜色变量
//   - 排版: 界面 留白 对齐 层级
//
// When a query is recognised as that kind of task, every aspect is looked up here, in-process, and
// the hits come back grouped with the cheatsheet. The model gets all the aspects in one call instead of
// re-querying, and an aspect no longer has to out-score the topic's own family to be seen
// (the topic family fills the plain ranked list; see reference_recall_neighbors_lose_to_topic_family).
//
// Two things the plain query does not do, both measured on scripts/wip/probe-cheatsheet-recall.js:
//   - recognising the cheatsheet ignores query words the library has never seen. "插件 喝水 提醒 面板"
//     otherwise drops every hit below the silence line because 喝水 dilutes the confidence.
//   - each aspect picks, among its top hits, the one naming the request's slot word, so "饼图" in
//     the request picks the pie-chart recipe over the bar-chart one.
const ASPECT_HEAD = /^#{1,4}\s*(aspects|方面)\s*$/i;
const ASPECT_LINE = /^\s*[-*]\s*([^:：]+)[:：]\s*(.+?)\s*$/;

function parseAspects(body) {
  const out = [];
  let inSection = false;
  for (const line of String(body || '').split('\n')) {
    if (/^#{1,4}\s/.test(line)) { inSection = ASPECT_HEAD.test(line.trim()); continue; }
    if (!inSection) continue;
    const m = line.match(ASPECT_LINE);
    if (m) out.push({ name: m[1].trim(), query: m[2].trim() });
  }
  return out;
}

const wordsOf = (q) => String(q || '').split(/[\s,，、。;；!！?？]+/).filter(Boolean);
const textOfNode = (m) => `${m.slug || ''} ${m.title || ''} ${m.keywords || ''} ${m.claim || ''}`;

class CheatsheetsMixin {
  // The active cheatsheet nodes, cached on the same index object the retrieval path uses.
  _cheatsheetNodes() {
    const idx = this._activeIdx();
    if (this._cheatsheetsFor === idx) return this._cheatsheetsCache;
    this._cheatsheetsFor = idx;
    this._cheatsheetsCache = Object.values(idx.nodes).filter((m) => m.type === 'cheatsheet');
    return this._cheatsheetsCache;
  }

  // Which cheatsheet (if any) this query is an instance of. Words no node mentions are dropped first;
  // a query made only of unknown words is kept as is (a raw sentence has no spaces to split on).
  matchCheatsheet(q, { floor = 0.15 } = {}) {
    const cheatsheets = this._cheatsheetNodes();
    if (!cheatsheets.length || !q) return null;
    const nodes = Object.values(this._activeIdx().nodes);
    const words = wordsOf(q);
    const known = words.filter((w) => nodes.some((m) => textOfNode(m).includes(w)));
    const cleaned = (known.length ? known : words).join(' ');
    const ids = new Set(cheatsheets.map((m) => m.id));
    const hits = this.query(cleaned, { k: 40, flat: true, semantic: false, minTier: 'low', kind: 'cheatsheet' });
    const hit = hits.find((r) => ids.has(r.id) && r.confidence >= floor);
    if (hit) return cheatsheets.find((m) => m.id === hit.id);
    return this._cheatsheetByContainment(q, cheatsheets, nodes);
  }

  // Raw sentences have no spaces, so one rare word (饼图 in 「帮我画个本月开销的饼图」) gets lost
  // among the sentence's 2-grams. Second try: which cheatsheet keywords appear verbatim in the request.
  // A keyword many nodes mention (插件 · 界面) is not evidence on its own — 「这个插件怎么打不开了」
  // is not a request to build one — so a cheatsheet needs one rare keyword, or two of any kind.
  _cheatsheetByContainment(q, cheatsheets, nodes, { rareDf = 5 } = {}) {
    const text = String(q);
    const dfCache = new Map();
    const df = (w) => {
      if (!dfCache.has(w)) dfCache.set(w, nodes.filter((m) => textOfNode(m).includes(w)).length);
      return dfCache.get(w);
    };
    let best = null; let bestScore = 0;
    for (const m of cheatsheets) {
      const found = [...new Set(String(m.keywords || '').split(/\s+/))].filter((w) => w.length >= 2 && text.includes(w));
      const rare = found.filter((w) => df(w) <= rareDf).length;
      if (!(rare >= 1 || found.length >= 2)) continue;
      const score = rare * 2 + found.length;
      if (score > bestScore) { best = m; bestScore = score; }
    }
    return best;
  }

  // Look every aspect up and keep the best hit per aspect. `exclude` = ids the caller already shows;
  // an aspect whose best hit is among them comes back with shown: true.
  _isFactoryId(id) { const m = this._activeIdx().nodes[id]; return !!(m && m.is_factory); }

  expandCheatsheet(cheatsheet, q, { perAspect = 6, maxAspects = 8, exclude = new Set(), ownerFirst = false } = {}) {
    const cheatsheetIds = new Set(this._cheatsheetNodes().map((m) => m.id));
    const taken = new Set([cheatsheet.id]);
    const out = [];
    // body is a cold column (not in the retrieval index); read it on demand, cheatsheets are few.
    const body = cheatsheet.body !== undefined ? cheatsheet.body : (this.store.bodiesOf([cheatsheet.id]).get(cheatsheet.id) || '');
    for (const a of parseAspects(body).slice(0, maxAspects)) {
      // Pool includes weak hits: a slot match (饼图 → pie recipe) is evidence enough on its own;
      // without one, only a hit that clears the silence line is offered.
      // Hits the caller already shows stay in the pool: if the best one is already on screen the aspect
      // points at it (shown: true) instead of offering a worse second choice.
      const hits = this.query(a.query, { k: perAspect, semantic: false, minTier: 'low', kind: 'cheatsheet_aspect' })
        .filter((r) => !taken.has(r.id) && !cheatsheetIds.has(r.id));
      // Matched against the request text itself, so it also works on a raw sentence with no spaces.
      // A slot word only counts if it tells the hits apart: 饼图 is in one recipe, 插件 is in all of them.
      const has = (r, w) => `${r.slug} ${r.title} ${r.claim}`.includes(w);
      const slots = wordsOf(a.query).filter((w) => String(q).includes(w))
        .filter((w) => hits.length < 2 || hits.filter((r) => has(r, w)).length < hits.length);
      const overlap = (r) => slots.filter((w) => has(r, w)).length;
      let best = null;
      for (const r of hits) if (overlap(r) > 0 && (!best || overlap(r) > overlap(best))) best = r;
      if (!best) best = hits.find((r) => r.tier !== 'low') || null;
      // 主人教的压过出厂默认: 选中的是出厂条目, 而同一面里有一样够格的主人教的那条 → 换成主人的
      if (ownerFirst && best && this._isFactoryId(best.id)) {
        const fit = (r) => (slots.length ? overlap(r) > 0 : r.tier !== 'low');
        const own = hits.find((r) => r !== best && !this._isFactoryId(r.id) && OWNER_TYPES.includes((this._activeIdx().nodes[r.id] || {}).type) && fit(r));
        if (own) best = own;
      }
      if (!best) { out.push({ name: a.name, row: null }); continue; }
      taken.add(best.id);
      out.push({ name: a.name, row: best, shown: exclude.has(best.id) });
    }
    return out;
  }
}

const OWNER_TYPES = ['feedback', 'user'];
module.exports = CheatsheetsMixin;
module.exports.parseAspects = parseAspects;
