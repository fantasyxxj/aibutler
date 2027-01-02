'use strict';
// 1.2.0 错题账兜底(11-30 作者定): 判「这是在纠正我」仍归模型, 程序只认两件事实 —— 主人在说话的回合里
//   ① 改了一条主人教的要求(命题变了)却没带 corrected → 退回一次问「是被纠正了吗」
//   ② 用新条目取代(arbitrate)了一条主人教的要求 → 账跟着换名(记一笔 renamed), 本回合没记过纠正就在回执里问一句
//   ③ 新建一条要求、links 连到本回合之前就有的主人教的要求, 却没带 corrected → 退回一次问「是被纠正了吗, 是就改那条」
//   ④ 新建 reference / project 连着更早的同类条目 → 回执里问「是不是其中一条的新值, 是就 arbitrate」(12-07, 不退回)
// 11-30 e2e 第三轮: 两模型被纠正两次都没带 corrected(前两轮都带了), 账上空着, 纠正还被算成「又交代一遍」弹了卡片;
// deepseek 每纠正一次就 confirm_new 另建一条再裁决旧的, 按名字记的账断成几截。
const ledger = require('../rule-ledger');

const norm = (s) => String(s || '').replace(/[\s\p{P}\p{S}]+/gu, '');
// 主人教的要求只有 feedback: user 是关于人的事实, 它变了是事实更新(或问题有了答案), 不是纠正我 —— 12-28 g3G 两次 haiku 被「纠正 / 另一条」二选一推去新建
const taught = (m) => m && !m.is_factory && m.type === 'feedback';
const on = (cfg) => { try { return cfg.json('main/memory_correct_check').enabled === true; } catch (_) { return false; } };

// memory_upsert 更新已有节点、写库之前调。返回退回文案, 不该问返回 ''
function beforeUpdate({ g, a, agent, cfg }) {
  if (!on(cfg) || !agent || agent._turnSourceKind === 'auto' || a.corrected || !a.claim) return '';
  const id = g.resolve(a.id); const m = id && g._activeIdx().nodes[id];
  if (!taught(m) || norm(m.claim) === norm(a.claim)) return '';
  if (!agent._correctAsked || agent._correctAsked.seq !== agent._turnSeq) agent._correctAsked = { seq: agent._turnSeq, ids: new Set() };
  if (agent._correctAsked.ids.has(id)) return '';
  agent._correctAsked.ids.add(id);
  return cfg.render('main/memory_correct_ask', { slug: m.slug, old: m.claim, claim: a.claim });
}

// memory_upsert 新建、写库之前调。linked = 这次 links 解析出的节点 id; created / fixed = 本回合新建的 / 已因纠正改过的。
// 11-30 老库升级测试(老师副本): 被纠正时模型新建 feedback 连到老要求、命题里自己写着「第二次纠正」, 却不改老条也不带
// corrected —— 字面重合 0.31 不够「抄了」, ①② 都不碰新建, 于是重复一条、账上空着。相同与否程序判不了(余弦同一件事 0.963,
// 相关不同的 0.947), 只认「连到了老要求」这件事实, 判断归模型。速查卡 / project 连要求是本分, 不问。
function beforeCreate({ g, a, agent, cfg, linked, created, fixed }) {
  if (!on(cfg) || !agent || agent._turnSourceKind === 'auto' || a.corrected || !a.claim) return '';
  if (a.type !== 'feedback') return '';
  const idx = g._activeIdx();
  const old = [...new Set(linked || [])].map((id) => idx.nodes[id])
    .filter((m) => taught(m) && m.status !== 'superseded' && m.slug && !(created && created.has(m.id)) && !(fixed && fixed.has(m.id))
      && Number((g.store.node(m.id) || m).claim_provisional) !== 2);   // 暂定条归「改写暂定条」那道闸管, confirm_new 是它的出口
  if (!old.length) return '';
  if (!agent._correctAsked || agent._correctAsked.seq !== agent._turnSeq) agent._correctAsked = { seq: agent._turnSeq, ids: new Set() };
  if (agent._correctAsked.ids.has(a.id)) return '';
  agent._correctAsked.ids.add(a.id);
  return cfg.render('main/memory_correct_ask_new', { slug: a.id, list: old.slice(0, 3).map((m) => `- ${m.slug}: ${m.claim || ''}`).join('\n') });
}

// 新建 reference / project 存成之后调(只附回执, 不退回): links 连着已有的同类条目, 就列出来请它判「这是不是其中一条的新值」,
// 是就 arbitrate 让旧的退场。换词推翻旧结论(老黄管家旧口径「MR20」→ 新口径「60 日最高收盘涨幅」)词面、向量都抓不到,
// 只有写的那一刻模型知道它在替换哪条(12-07 作者定)。不退回问: 近两周新建的同类条目约一半连着更早的同类,
// 每次多跑一轮都要重读整个上下文; 附在回执里只有真取代时才多一次调用。skip = 已被向量查重点过名的 id。
function afterCreateState({ g, a, r, cfg, linked, skip }) {
  if (!on(cfg) || !r || !r.is_new || !['reference', 'project'].includes(a.type)) return '';
  const idx = g._activeIdx();
  const old = [...new Set(linked || [])].map((id) => idx.nodes[id])
    .filter((m) => m && m.id !== r.id && !m.is_factory && m.type === a.type && m.status !== 'superseded' && m.slug && !(skip && skip.has(m.id)));
  if (!old.length) return '';
  return `\n\n${cfg.render('main/memory_supersede_note', { slug: r.slug, list: old.slice(0, 3).map((m) => `- ${m.slug}: ${m.claim || ''}`).join('\n') })}`;
}

// arbitrate 成功之后调。fixed = 本回合已因纠正改过的节点 id(memory-tools-v2 turnBag)。返回附在回执后的文字
function afterArbitrate({ g, winner, loser, agent, cfg, fixed }) {
  if (!on(cfg) || !g.dir) return '';
  const idx = g._activeIdx();
  const lw = g.store.node(g.resolve(loser)); const w = idx.nodes[g.resolve(winner)] || g.store.node(g.resolve(winner));
  if (!taught(lw) || !w || !w.slug) return '';
  try { ledger.append(g.dir, { source: 'renamed', from: lw.slug, slug: w.slug }); } catch (_) { /* 账坏了不挡裁决 */ }
  if (!agent || agent._turnSourceKind === 'auto' || (fixed && (fixed.has(w.id) || fixed.has(lw.id)))) return '';
  return `\n\n${cfg.render('main/memory_correct_ask_arbitrate', { winner: w.slug, loser: lw.slug, claim: w.claim || '' })}`;
}

module.exports = { beforeUpdate, beforeCreate, afterCreateState, afterArbitrate };
