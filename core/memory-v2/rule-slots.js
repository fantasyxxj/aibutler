'use strict';
// 做法位: 事务类记忆(这位客户、这件事)和做法类记忆(这类活怎么做)挤在同一张定长排名表里时,
// 做法总排不上来 —— 成长评测 g3「学过又犯」147 次里 96 次是存对了的规矩在首稿那一轮没进前列。
// 另查一遍只留用户教过的 feedback, 取前 N 条单列给模型。条数是调参表 rule_slots(0 = 关)。
// 标题文案由调用方传进来(main/memory_rule_slots.md), 引擎自己不读配置。
const { tune } = require('./tuning');

function ruleSlots(g, q, exclude = new Set()) {
  const n = tune('rule_slots');
  if (!(n > 0) || !q || !g || typeof g.query !== 'function') return [];
  const rows = g.query(q, { k: 60, flat: true, minTier: 'low', kind: 'rule_slot', familySat: 0 }) || [];
  return rows.filter((r) => r.type === 'feedback' && !r.is_factory && !r.pinned && r.status !== 'superseded' && !exclude.has(r.id)).slice(0, n);
}
const ruleSlotBlock = (rs, head) => (rs.length ? `${head}${rs.map((r) => `- #${r.id} ${r.slug}: ${r.claim}`).join('\n')}\n\n` : '');
module.exports = { ruleSlots, ruleSlotBlock };
