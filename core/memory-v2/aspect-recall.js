'use strict';
// 1.2.0 方面查询: 一次 memory_query 里程序替模型多想一步。
//   ① 照常查 AI 给的词(关掉同族饱和抑制 —— 它把「命中词被前一条整个装下」的候选挪到队尾,
//      A→B 跳转要的 B 恰恰长这样: 「大阪 酒店 预订」下只撞上 酒店/预订 的报销上限条被挤出前 100)
//   ② 拿第一轮够格的每一条的 keywords 再查一轮, 每条取 hopK 条新的。keywords 里写着
//      「以后办哪些事用得上它」(memory_upsert 的写法要求), 所以这一跳就是顺着用途去想。
//      这一轮不用普通分档线: 拿 15-20 个词去查, 把握度(= 讲到了查询里几成概念)天然偏低,
//      纯关键词时真相关的只有 0.13、噪音 0.005 —— 用单独的下限 hopFloor 分开它们
//   ③ 程序二次评价, 不调模型: 第一轮够格的全留, 再查结果按来源名次逐名轮流补, 截到 cap 条
// 11-29 离线 18 题(scripts/wip/probe-recall-pipeline.js): 跳转题 1/5 → 4/5, 截到 12 条 4 组里 3 组零损失;
// 普通召回 probe-all 52 题与四语探针关掉抑制前后逐题不变。
class AspectRecallMixin {
  // prepare(q) → release: 宿主的语义预热(prepareSemantic), 每个子查询各算一次向量。
  async aspectQuery(q, { k = 8, hops = 2, extra = 0, cap = 12, hopK = 3, hopFloor = 0.1, prepare = null } = {}) {
    const run = async (qq, kk, kind) => {
      const release = prepare ? await prepare(qq) : null;
      try { return this.query(qq, { k: kk, hops, minTier: 'low', kind, familySat: 0 }); }
      finally { if (release) release(); }
    };
    const all = await run(q, k + extra, 'query');
    const first = all.filter((r) => r.tier !== 'low').slice(0, k);
    const seen = new Set(first.map((r) => r.id));
    const idx = this._activeIdx();
    const hopsOut = [];
    for (const r of first) {
      const kw = ((idx.nodes[r.id] || {}).keywords || '').trim();
      if (!kw) continue;
      // kind 'aspect' 不进召回成绩单: 这是程序替模型查的, 模型没机会 touch 它
      const got = (await run(kw, hopK + seen.size, 'aspect'))
        .filter((x) => (x.tier !== 'low' || x.confidence >= hopFloor) && !seen.has(x.id)).slice(0, hopK);
      for (const x of got) { seen.add(x.id); x.via = `方面←${r.slug || r.id}`; }
      hopsOut.push(got);
    }
    const picked = [...first];
    for (let i = 0; picked.length < cap && hopsOut.some((h) => h[i]); i++) {
      for (const h of hopsOut) if (h[i] && picked.length < cap) picked.push(h[i]);
    }
    const took = new Set(picked.map((r) => r.id));   // 第一轮的兜底条目被再查顶成够格的, 就不再列进兜底
    return { solid: picked, weak: all.filter((r) => r.tier === 'low' && !took.has(r.id)) };
  }
}

module.exports = AspectRecallMixin;
