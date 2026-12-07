'use strict';
// 1.2.0「同一件事只有一条记忆」: 助手存记忆(新建或更新)时, 新命题若抄了它连着的主人教的要求, 先退回一次问模型
// 「是不是就是那一条 / 别抄内容写名字」。判断归模型(那几条它手里就有), 程序只认「抄了」—— 没抄就一轮都不多问(作者 11-30 定)。
// 「抄了」= 老要求命题的相邻字对有 copy_ratio 以上出现在新命题里, 且新命题没直接写老要求的 slug。
// 11-29 真机 ab14/ab15 标定: 抄了的 0.42–0.60, 写名字引用的 ≤ 0.30, 候选餐厅这类资料 ≤ 0.25 → 0.4。
const pairs = (s) => {
  const u = String(s || '').replace(/[\s\p{P}\p{S}]+/gu, '').match(/[0-9]+|[A-Za-z]+|[^\x00-\x7f]/g) || [];
  const out = new Set();
  for (let i = 0; i < u.length - 1; i++) out.add(u[i] + u[i + 1]);
  return out;
};

function copyRatio(from, into) {
  const a = pairs(from);
  if (!a.size) return 0;
  const b = pairs(into);
  let n = 0; for (const p of a) if (b.has(p)) n++;
  return n / a.size;
}

// 已被取代的老版本不算: 改新版时它是一跳邻居(supersedes 边), 再问「是不是同一件事、去改那条」就把模型往废条上引
const taught = (m) => m && !m.is_factory && ['feedback', 'user'].includes(m.type) && m.status !== 'superseded';

// 返回 { text, ids }(该退回时的文案 · 被抄的老要求), 不该问就返回 null。ids = 候选老要求(新建: 这次填的 links; 更新: 再加上这条已连着的)
function check({ g, a, ids, agent, cfg }) {
  let conf;
  try { conf = cfg.json('main/memory_same_thing_check'); } catch (_) { return null; }
  // 速查卡就是把几条要求汇成一张, 抄是本分
  if (!conf || conf.enabled !== true || a.confirm_new || !agent || !a.claim || a.type === 'cheatsheet') return null;
  if (agent._turnSourceKind === 'auto') return null;
  if (!agent._sameAsked || agent._sameAsked.seq !== agent._turnSeq) agent._sameAsked = { seq: agent._turnSeq, ids: new Set() };
  if (agent._sameAsked.ids.has(a.id)) return null;
  const idx = g._activeIdx();
  const self = g.resolve(a.id);
  const near = [...new Set(ids)].map((id) => idx.nodes[id]).filter((m) => taught(m) && m.id !== self && m.slug
    && !String(a.claim).includes(m.slug)).map((m) => ({ m, r: copyRatio(m.claim, a.claim) }));
  // 抄一条抄得多(≥ copy_ratio), 或把几条各压缩着抄一点(≥ multi_ratio 的有 2 条以上):
  // 11-30 e2e haiku 把「人均≤150、家附近 3 公里内、包间 · 订好发群」压进一条 project, 两条老要求各 0.34 / 0.31, 单看都不到 0.4
  let hit = near.filter((x) => x.r >= (conf.copy_ratio || 0.4));
  const multi = near.filter((x) => x.r >= (conf.multi_ratio || 0.3));
  if (!hit.length && multi.length >= 2) hit = multi;
  hit = hit.map((x) => x.m);
  if (!hit.length) return null;
  agent._sameAsked.ids.add(a.id);
  return { ids: hit.map((m) => m.id),
    text: cfg.render('main/memory_same_thing_ask', { slug: a.id, list: hit.map((m) => `- ${m.slug}: ${m.claim || ''}`).join('\n') }) };
}

module.exports = { check, copyRatio };
