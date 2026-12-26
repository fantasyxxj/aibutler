// test-cheatsheet-repeat.js — 1.2.0 速查卡入口二(11-29 改): 主人把已存过的要求又交代一遍, 同一类事不同回合累计 2 次,
// 程序在回合结束时直接贴卡片提议做速查卡(不经模型)。
// 跑法: node personal/test-cheatsheet-repeat.js
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const z = require('zod');
const cfg = require('./config-loader');
const { MemoryGraphV2 } = require('../core/memory-v2');
const { registerMemoryToolsV2 } = require('../core/memory-tools-v2');
const R = require('../core/memory-v2/cheatsheet-repeat');

let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };

function setup({ factory = false, linked = false, cheatsheet = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-cheatsheet-repeat-'));
  const g = new MemoryGraphV2(dir);
  g.upsert({ slug: 'user_grandma_no_spicy', type: 'user', keywords: '外婆 不吃辣 聚餐 餐厅 点菜', claim: '外婆不吃辣, 家里聚餐点菜要避开辣菜',
    ...(factory ? { is_factory: 1 } : {}) });
  g.upsert({ slug: 'feedback_family_dinner_notify', type: 'feedback', keywords: '聚餐 订好 家庭群 通知 时间 地址', claim: '订好家庭聚餐后在家庭群发通知, 写清时间和地址',
    ...(linked ? { links: ['user_grandma_no_spicy'] } : {}) });
  g.upsert({ slug: 'feedback_report_font', type: 'feedback', keywords: '周报 字体 格式', claim: '周报正文用 12 号宋体' });
  if (cheatsheet) {
    g.upsert({ slug: 'cheatsheet_family_dinner', type: 'cheatsheet', title: '家庭聚餐', keywords: '家庭聚餐 聚餐 订餐厅',
      claim: '做家庭聚餐要顾到忌口', body: '## 方面\n- 忌口: 外婆 不吃辣 聚餐 餐厅 点菜' });
  }
  const id = (slug) => g.resolve(slug);
  const rec = (slug, turn, sourceKind = 'user') => R.record({ g, ids: [id(slug)], turn, cfg, sourceKind });
  return { dir, g, id, rec };
}

(async () => {
  console.log('\n[1] 同一条重复交代: 一次不提, 不同回合第二次提; 同类只有这一条 → 不提(一条成不了卡)');
  let s = setup({ linked: true });
  ok(s.rec('user_grandma_no_spicy', 't1') === null, '第一次 → 不提');
  ok(s.rec('user_grandma_no_spicy', 't1') === null, '同一回合再撞一次 → 仍只算一笔');
  let o = s.rec('user_grandma_no_spicy', 't2');
  ok(o && o.slugs.includes('user_grandma_no_spicy'), `不同回合第二次 → 提议 (${o && o.slugs})`);
  ok(s.rec('user_grandma_no_spicy', 't3') === null, '同一组提过 → 不再提');
  s = setup();
  s.rec('feedback_report_font', 't1');
  ok(s.rec('feedback_report_font', 't2') === null, '周报字体重说两回, 同类没有别的要求 → 不提');

  console.log('\n[2] 同一类事: 连着边的两条各重复一次 → 提, 两条都点名');
  s = setup({ linked: true });
  ok(s.rec('user_grandma_no_spicy', 't1') === null, '外婆不吃辣重复一次 → 不提');
  o = s.rec('feedback_family_dinner_notify', 't2');
  ok(o && o.slugs.length === 2, `聚餐通知重复一次, 两条连着边 → 提议点名两条 (${o && o.slugs})`);

  console.log('\n[3] 不相干的两条各重复一次 → 不提');
  s = setup();
  s.rec('user_grandma_no_spicy', 't1');
  ok(s.rec('feedback_report_font', 't2') === null, '外婆不吃辣 + 周报字体 → 不算同一类事');

  console.log('\n[4] 曾被同一次查询一起带回 → 算同一类事');
  s = setup();
  s.g.store.logRecall({ q: '聚餐', kind: 'query', hits: 2, top_ids: [s.id('user_grandma_no_spicy'), s.id('feedback_family_dinner_notify')],
    at: require('../core/memory').nowLocalISO(new Date()) });
  s.rec('user_grandma_no_spicy', 't1');
  o = s.rec('feedback_family_dinner_notify', 't2');
  ok(o && o.slugs.length === 2, `一起被查到过 → 提议点名两条 (${o && o.slugs})`);

  console.log('\n[5] 自动轮不记 · 出厂记忆不算 · 已被速查卡覆盖不提');
  s = setup();
  s.rec('user_grandma_no_spicy', 't1', 'auto');
  ok(s.rec('user_grandma_no_spicy', 't2') === null, 'auto 轮那笔不算 → 只有一笔, 不提');
  s = setup({ factory: true });
  s.rec('user_grandma_no_spicy', 't1');
  ok(s.rec('user_grandma_no_spicy', 't2') === null, '出厂条目 → 不记');
  s = setup({ cheatsheet: true });
  s.rec('user_grandma_no_spicy', 't1');
  ok(s.rec('user_grandma_no_spicy', 't2') === null, '已在速查卡的方面里 → 不提');

  console.log('\n[6] 走工具: 查重挡门拦下的重复存两回合 → 第二回合 agent 上挂着提议, 卡片带按钮和 slug');
  s = setup();
  const agent = { model: 'haiku-test', _turnSeq: 1, _turnSourceKind: 'user', _turnUserText: '外婆不吃辣' };
  const tools = registerMemoryToolsV2({ tool: (name, d, sc, handler) => ({ name, handler }), z, graph: s.g, agent });
  const q = tools.find((t) => t.name === 'memory_query');
  const up = tools.find((t) => t.name === 'memory_upsert');
  const again = async () => {
    await q.handler({ reaction: 'neutral', query: '外婆 不吃辣 聚餐' });
    return (await up.handler({ id: 'user_grandma_no_spicy_again', type: 'user', keywords: '外婆 不吃辣 聚餐 餐厅 点菜',
      claim: '外婆不吃辣, 家里聚餐点菜要避开辣菜', links: 'user_grandma_no_spicy' })).content[0].text;
  };
  const t1 = await again();
  ok(!/saved to memory/.test(t1) && !agent._cheatsheetRepeatOffer, `第一回合被挡门拦下, 还没提议 (${t1.slice(0, 40)})`);
  agent._turnSeq = 2;
  await again();
  ok(agent._cheatsheetRepeatOffer && agent._cheatsheetRepeatOffer.slugs.includes('user_grandma_no_spicy'), '第二回合 → agent 上挂着提议');
  const card = R.takeCard(agent, { cfg, name: '小灶' });
  if (process.env.SHOW) console.log(card);
  ok(/\{\{btn:[^}]*user_grandma_no_spicy/.test(card) && card.includes('外婆不吃辣'), '卡片里有要求原文和带 slug 的按钮');
  ok(!card.includes('{{items}}') && !card.includes('{{slugs}}') && !card.includes('{{personaName}}'), '占位符都填上了');
  ok(R.takeCard(agent, { cfg, name: '小灶' }) === '', '取走后不再出第二次');

  console.log('\n[8] 卡片把同类没被重说的要求列在「同一类事里你还交代过」下面, 按钮带上全部 slug');
  s = setup();
  s.g.upsert({ slug: 'user_dinner_budget', type: 'user', keywords: '聚餐 预算 人均', claim: '家庭聚餐人均不超过 150', links: ['feedback_family_dinner_notify'] });
  s.rec('feedback_family_dinner_notify', 't1');
  o = s.rec('feedback_family_dinner_notify', 't2');
  ok(o && o.slugs.includes('user_dinner_budget') && o.claims.length === 1 && o.more.length === 1, `连着边的预算进了候选 (${o && o.slugs})`);
  const ag8 = { _cheatsheetRepeatOffer: o };
  const card8 = R.takeCard(ag8, { cfg, name: '小灶' });
  if (process.env.SHOW) console.log(card8);
  ok(card8.includes('人均不超过 150') && card8.indexOf('人均不超过 150') > card8.indexOf('家庭群发通知') && /\{\{btn:[^}]*user_dinner_budget/.test(card8), '卡片: 重说的在前, 同类的在后, 按钮带全');
  const ja8 = R.takeCard({ _cheatsheetRepeatOffer: o }, { cfg, name: '小灶', lang: 'ja' });
  ok(ja8.includes('この要望は前にも') && !ja8.includes('交代过不止一次'), '指定 lang=ja 出日文卡片(行业版按店主界面语言)');
  ok(/\{\{btn:整理这组记忆：[^}]*user_dinner_budget/.test(card8) && /\{\{btn:この記憶をまとめて整理：/.test(ja8), '卡片另有「整理这组记忆」按钮, 带全 slug(12-22 作者要)');
  for (const lg of ['en', 'zh-TW']) ok(/\{\{btn:(Tidy up this group of memories|整理這組記憶)[:：]/.test(R.takeCard({ _cheatsheetRepeatOffer: o }, { cfg, name: '小灶', lang: lg })), `${lg} 卡片也有整理按钮`);
  ok(!/\n{3,}/.test(card8) && !R.takeCard({ _cheatsheetRepeatOffer: { claims: ['a'], slugs: ['x'] } }, { cfg }).match(/\n{3,}|\{\{more\}\}/), '没有同类时不留空段');

  console.log('\n[9] 走工具: 带 corrected 的改写不算重说 · 本回合刚建的那条被撞上不算');
  s = setup({ linked: true });
  const ag9 = { model: 'haiku-test', _turnSeq: 1, _turnSourceKind: 'user', _turnUserText: '不对' };
  const tl9 = registerMemoryToolsV2({ tool: (name, d, sc, handler) => ({ name, handler }), z, graph: s.g, agent: ag9 });
  const up9 = tl9.find((t) => t.name === 'memory_upsert');
  for (const seq of [1, 2]) {
    ag9._turnSeq = seq;
    await up9.handler({ id: 'feedback_family_dinner_notify', claim: `订好家庭聚餐后在家庭群发通知, 写清时间和地址(第 ${seq} 次改)`, corrected: '记错了时间' });
  }
  ok(!ag9._cheatsheetRepeatOffer, `被纠正两回合 → 不提卡 (${JSON.stringify(ag9._cheatsheetRepeatOffer || null).slice(0, 60)})`);
  const reps = () => { try { return JSON.parse(fs.readFileSync(path.join(s.dir, R.FILE), 'utf8')); } catch (_) { return []; } };
  ok(reps().length === 0, `账上一笔都没记 (${reps().length})`);
  await up9.handler({ id: 'feedback_family_dinner_notify', claim: '订好家庭聚餐后在家庭群发通知, 写清时间和地址(第 2 次改)', hook: 'reminder:create' });
  ok(reps().length === 0, `同回合改完再单挂钩子存一次 → 也不算重说 (${reps().length})`);
  ag9._turnSeq = 3;
  const tq9 = tl9.find((t) => t.name === 'memory_query');
  await tq9.handler({ reaction: 'neutral', query: '周报 字体' });
  const mk9 = { id: 'feedback_report_font_size', type: 'feedback', keywords: '周报 字号 格式', claim: '周报标题用 16 号黑体', links: 'feedback_report_font' };
  await up9.handler(mk9);
  await up9.handler(mk9);   // 连着老要求新建先被 correct-check 问一次「是不是被纠正」(12-01 9b9e5434), 答「是另一条」= 原样再存
  await up9.handler({ id: 'feedback_report_font_size', claim: '周报标题用 16 号黑体, 正文另按 feedback_report_font' });
  ok(s.id('feedback_report_font_size') && !reps().some((r) => r.id === s.id('feedback_report_font_size')), '同一回合新建又改写自己 → 不记');

  console.log('\n[7] 开关: core 出厂开, 行业版 / 企业版 / 教育版覆盖成关; 四种语言的卡片都在');
  const RT = path.join(__dirname, '..');
  const j = (p) => JSON.parse(fs.readFileSync(path.join(RT, p), 'utf8'));
  ok(j('core/config/main/cheatsheet_repeat.json').enabled === true, 'core 出厂 enabled=true');
  // 12-01 推到行业版 / 企业版: 两版不再覆盖, 走 core 出厂(开); 教育版仍覆盖成关
  for (const v of ['industry', 'enterprise/server']) ok(!fs.existsSync(path.join(RT, `${v}/config/main/cheatsheet_repeat.json`)), `${v} 不覆盖(随 core 开)`);
  ok(j('education/config/main/cheatsheet_repeat.json').enabled === false, 'education 覆盖 enabled=false');
  for (const l of ['zh-CN', 'zh-TW', 'ja', 'en']) ok(fs.existsSync(path.join(RT, `core/config/main/cheatsheet_repeat_card.${l}.md`)), `卡片 ${l}`);

  console.log(`\n${fail ? '❌' : '✅'} ${pass} 过 / ${fail} 挂`);
  process.exit(fail ? 1 : 0);
})();
