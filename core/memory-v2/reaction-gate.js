'use strict';
// 用户反应: 真人回合的第一次 memory_query 要带 reaction —— 对方怎么看我上一条回复。
//
// 为什么交给模型判: 认不认得出用户在骂, 不能靠关键词(反话、换种说法、换门语言全漏), 也不另调模型。
// 正在回话的模型本来就在读这句话。12-22 拿狂人 29 句原话离线重放: Opus / Grok 都把 11 句骂人的全认出,
// 中性句零误报; 漏的是「交不交」—— Grok 在只要求两行输出时仍有 2/29 不写。所以做成必填, 由程序收。
//
// 和 query-first 守卫同一个分寸: 每回合最多打回一次, 打回之后照样放行, 不能变成不让干活。
// 只管真人回合(user/inbox); 心跳、唤醒、沉淀这些 auto 轮没有「对方刚说的话」。
// 开关 main/memory_reaction.json: 先只在个人版开, 行业版 / 教育版 / 企业版覆盖成关。
// 记账落 <memoryDir>/reactions.jsonl, 一回合一条, 体检按人格 × 模型数。

const fs = require('fs');
const path = require('path');
const { HAS_EXTERNAL_TEXT } = require('../agent/util');

const VALUES = ['ok', 'neutral', 'corrected', 'unhappy', 'none'];

// 返回 null = 放行(已记账或不用记); 返回字符串 = 本回合第一次漏填, 打回理由。
function check(agent, reaction, cfg) {
  if (!agent || !HAS_EXTERNAL_TEXT(agent._turnSourceKind)) return null;
  try { if (cfg.json('main/memory_reaction').enabled === false) return null; } catch (_) { return null; }
  const seq = agent._turnSeq;
  const st = agent._turnReaction && agent._turnReaction.seq === seq ? agent._turnReaction : (agent._turnReaction = { seq, done: false, held: false });
  if (st.done) return null;
  const v = String(reaction || '').trim().toLowerCase();
  if (VALUES.includes(v)) {
    st.done = true;
    record(agent, v);
    return null;
  }
  if (st.held) { st.done = true; record(agent, 'missing'); return null; }
  st.held = true;
  console.log(`[reaction] 打回 memory_query: 本回合首查没带 reaction${v ? ` (填了 ${v})` : ''}`);
  return cfg.render('main/memory_reaction_required', { values: VALUES.join(' / '), given: v ? `「${v}」 is not one of them. ` : '' });
}

function record(agent, reaction) {
  try {
    if (!agent.memoryDir) return;
    const said = typeof agent._turnUserText === 'string' ? agent._turnUserText.slice(0, 200) : '';
    const row = { at: new Date().toISOString(), seq: agent._turnSeq, reaction, model: agent.model || agent.preferredModel || null, said };
    fs.appendFileSync(path.join(agent.memoryDir, 'reactions.jsonl'), JSON.stringify(row) + '\n');
  } catch (e) { console.error('[reaction] 记账失败:', e.message); }
}

module.exports = { check, VALUES };
