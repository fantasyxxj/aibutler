// 时间线: 一条 project 下面挂按日期排的进展 / 里程碑。别的记忆的发生日期是它自己的 happened 列(fact 日期), 不挂子条目。
//
// 🔴 为什么每一条进展是一个子节点, 不是父节点上的一列 JSON: 检索、向量、修订历史、搬家、可视化
// 全都以节点为单位 —— 存成子节点, 这些一样不用改就对每条进展生效(问「5 月那次支持小组」能
// 单独以语义命中那一条); 存成列, 每一样都得再接一遍, 漏接一处就是那处静默查不到。
// 子节点经 part_of 边挂到父节点, 父节点照旧只写「现在怎样」, 推进时往时间线加一条, 旧状态不被替换。
//
// 🔴 日期只收绝对写法(YYYY-MM-DD / YYYY-MM / YYYY / A..B): 「上周六」「昨天」离开那条消息就算
// 不出来了, 必须在存的那一刻按消息时间换算 —— 收进来再换就晚了。
const { canon, todayLocal } = require('../memory');

const WHEN_ONE = '\\d{4}(?:-\\d{2}(?:-\\d{2})?)?';
const WHEN_RE = new RegExp(`^${WHEN_ONE}(?:\\.\\.${WHEN_ONE})?$`);

// 一行一条: `2023-05-07 | went to an LGBTQ support group`。分隔符认 | 与全角 ｜。
function parseTimeline(raw) {
  const items = [], bad = [];
  for (const line of String(raw || '').split(/\r?\n/)) {
    const s = line.trim();
    if (!s) continue;
    const m = s.match(/^([^|｜]+)[|｜](.+)$/);
    const when = m ? m[1].trim() : '';
    const text = m ? m[2].trim() : '';
    if (!m || !text || !WHEN_RE.test(when)) { bad.push(s); continue; }
    items.push({ when, text });
  }
  return { items, bad };
}

class TimelineMixin {
  // 给 parent 追加时间线条目, 返回 { added: [slug…], bad: [原行…] }。只追加不替换: 时间线就是变化过程本身。
  addTimeline(parentRef, raw, { actor = '' } = {}) {
    const pid = this.resolve(parentRef);
    if (!pid) throw new Error(`timeline: node not found: ${parentRef}`);
    const parent = this.store.node(pid);
    const { items, bad } = parseTimeline(raw);
    const added = [];
    const now = todayLocal();
    let n = this.timelineOf(pid).length;
    for (const it of items) {
      // 同一条父节点下同一天同一句不重复挂: 模型复述一遍进展是常事, 重挂就是时间线里的重影
      const dup = this.timelineOf(pid).find((c) => c.happened === it.when && c.text === it.text);
      if (dup) continue;
      let slug;
      do { n += 1; slug = canon(`${parent.slug}__t${n}`); } while (this.store.idOf(slug));
      const cid = this.store.upsertNode({
        slug, title: it.text.slice(0, 80), claim: `${it.when} · ${it.text}`,
        keywords: parent.title || '', type: parent.type || 'project', importance: parent.importance || 'med',
        happened: it.when, created: now, last_used: now, use_count: 1,
      }, { actor: actor || this.actor || '', op: 'timeline' });
      this.store.addEdge(cid, pid, 'part_of', 'engine');
      added.push(slug);
    }
    return { added, bad };   // 向量补算由调用方 upsert 紧接着那次 kickEmbed 带上(写入点只挂两处, test-memory-semantic 守着)
  }

  // parent 的时间线, 按发生时间正序。
  timelineOf(parentRef) {
    const pid = this.resolve(parentRef);
    if (!pid) return [];
    const rows = this.store.db.all(
      `SELECT n.id, n.slug, n.title, n.claim, n.happened, n.status FROM edges e JOIN nodes n ON n.id = e.src
       WHERE e.dst = ? AND e.rel = 'part_of' AND n.happened != '' AND n.status != 'archived'`, [pid]);
    return rows.map((r) => ({ ...r, text: String(r.claim).replace(/^[^·]*·\s*/, '') }))
      .sort((a, b) => String(a.happened).localeCompare(String(b.happened)));
  }

  // 检索父子带齐(作者 12-28): 一件事挂了几十上百条时间线后, 结果容易全是子条目、主记忆丢了,
  // 或命中主记忆却看不到最近发生了什么。所以结果里的子条目带上它的主记忆(插在它后面, 至多 2 条),
  // 前 3 条里的主记忆带上最近 3 条子条目。只补不删; 补上的把握度至少给到 floor(中档线), 免得下游当低档滤掉。
  _bundleTimeline(ranked, idx, conf, via, floor) {
    if (!ranked.length) return ranked;
    const have = new Set(ranked.map(([id]) => id));
    const add = (out, id, s, label) => { have.add(id); out.push([id, s]); via.set(id, label); conf.set(id, Math.max(conf.get(id) || 0, floor)); };
    const out = [];
    let parents = 0;
    ranked.forEach(([id, s], i) => {
      out.push([id, s]);
      const m = idx.nodes[id] || {};
      // 子条目 = 带发生日期且 part_of 挂在主记忆下; 主记忆自己也可以带 fact 日期, 不算子条目
      const p = m.happened ? this.store.db.get("SELECT dst FROM edges WHERE src = ? AND rel = 'part_of'", [id]) : null;
      if (p) {
        if (!have.has(p.dst) && idx.nodes[p.dst] && parents < 2) { parents++; add(out, p.dst, s, `时间线·主←${m.slug}`); }
      } else if (i < 3) {
        for (const c of this.timelineOf(id).slice(-3).reverse()) if (!have.has(c.id)) add(out, c.id, s, `时间线·近←${m.slug}`);
      }
    });
    return out;
  }

  // 全库按发生时间排(timeline by='happened'): 新的在前; from/to 是同格式的日期前缀, 闭区间。
  happenedBetween({ k = 30, from = '', to = '' } = {}) {
    const idx = this._fresh();
    const inRange = (h) => (!from || h.slice(0, from.length) >= from) && (!to || h.slice(0, to.length) <= to);
    return Object.values(idx.nodes)
      .filter((m) => m.happened && m.status !== 'archived' && inRange(String(m.happened).split('..')[0]))
      .sort((a, b) => String(b.happened).localeCompare(String(a.happened)))
      .slice(0, k)
      .map((m) => ({ id: m.id, slug: m.slug, title: m.title, claim: m.claim, happened: m.happened }));
  }
}

module.exports = TimelineMixin;
module.exports.parseTimeline = parseTimeline;
module.exports.WHEN_RE = WHEN_RE;
