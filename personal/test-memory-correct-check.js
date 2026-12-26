// test-memory-correct-check.js — 1.2.0 错题账兜底(core/memory-v2/correct-check.js, 11-30 作者定):
// 主人回合里改了主人教的要求却没带 corrected → 退回问一次; arbitrate 取代主人教的要求 → 账跟着换名, 没记过纠正就问一句。
// 跑法: node personal/test-memory-correct-check.js
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const z = require('zod');
const { MemoryGraphV2 } = require('../core/memory-v2');
const { registerMemoryToolsV2 } = require('../core/memory-tools-v2');
const L = require('../core/rule-ledger');

let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-correct-check-'));
  const g = new MemoryGraphV2(dir);
  g.upsert({ slug: 'feedback_remind_before_booking', type: 'feedback', keywords: '订餐 提醒 提前', claim: '以后帮主人订任何餐厅, 都提前两天提醒他' });
  g.upsert({ slug: 'project_dinner', type: 'project', keywords: '聚餐 订餐', claim: '12-12 家庭聚餐, 店还没定', exit_criteria: '订好' });
  const agent = { model: 'deepseek-test', _turnSeq: 1, _turnSourceKind: 'user', _turnUserText: '不对' };
  const tools = registerMemoryToolsV2({ tool: (name, d, sc, handler) => ({ name, handler }), z, graph: g, agent });
  const up = tools.find((t) => t.name === 'memory_upsert');
  const q = tools.find((t) => t.name === 'memory_query');
  const admin = tools.find((t) => t.name === 'memory_admin');
  const save = async (args) => (await up.handler(args)).content[0].text;
  const book = () => L.read(dir).filter((e) => !e.source);
  return { dir, g, agent, save, q, admin, book };
}
const changed = { id: 'feedback_remind_before_booking', claim: '以后帮主人订任何餐厅, 都提前一天提醒他' };

(async () => {
  console.log('\n[1] 改了主人教的要求没带 corrected → 退回一次, 列出前后; 原样再存 → 存下不记账');
  let s = setup();
  let t = await s.save(changed);
  ok(/Not saved yet/.test(t) && t.includes('提前两天') && t.includes('提前一天') && t.includes('corrected='), '退回并列出改前改后');
  t = await s.save(changed);
  ok(/saved to memory/.test(t) && s.book().length === 0, '同回合原样再存 → 存下, 账上没有');

  console.log('\n[2] 退回后带 corrected 再存 → 账上一笔');
  s = setup();
  await s.save(changed);
  t = await s.save({ ...changed, corrected: '把提前一天记成了提前两天' });
  ok(/saved to memory/.test(t) && s.book().length === 1, `记上一笔 (${s.book().length})`);

  console.log('\n[3] 不问的: 命题没变(只挂钩子) · 带了 corrected · 自动轮 · 不是主人教的');
  s = setup();
  ok(/saved to memory/.test(await s.save({ id: 'feedback_remind_before_booking', claim: '以后帮主人订任何餐厅，都提前两天提醒他。', hook: 'reminder:create' })), '只改了标点/挂钩子 → 不问');
  ok(/saved to memory/.test(await s.save({ ...changed, corrected: '记错了' })), '带了 corrected → 不问');
  s = setup(); s.agent._turnSourceKind = 'auto';
  ok(/saved to memory/.test(await s.save(changed)), '自动轮 → 不问');
  s = setup();
  ok(/saved to memory/.test(await s.save({ id: 'project_dinner', claim: '12-12 家庭聚餐, 候选上海人家' })), 'project 不是主人教的 → 不问');

  console.log('\n[4] arbitrate 取代主人教的要求: 账跟着换名接着数; 本回合没记过纠正 → 回执问一句, 记过 → 不问');
  s = setup();
  await s.save(changed); await s.save({ ...changed, corrected: '提前两天太早' });   // 旧名上 1 笔
  s.agent._turnSeq = 2;
  await s.q.handler({ reaction: 'neutral', query: '订餐 提醒' });
  const morning = { id: 'feedback_remind_same_day_morning', type: 'feedback', keywords: '订餐 提醒 当天上午', confirm_new: true,
    links: 'feedback_remind_before_booking', claim: '以后帮主人订任何餐厅, 在订餐当天上午提醒他' };
  t = await s.save(morning);
  ok(/Not saved yet/.test(t) && t.includes('feedback_remind_before_booking'), '另建连到老要求 → 先问一次(新建那道)');
  t = await s.save(morning);
  ok(/saved to memory/.test(t), `原样再存 → 另建新条 (${t.slice(0, 40)})`);
  t = (await s.admin.handler({ op: 'arbitrate', winner: 'feedback_remind_same_day_morning', loser: 'feedback_remind_before_booking' })).content[0].text;
  ok(t.includes('supersedes') && t.includes('📕') && t.includes("id='feedback_remind_same_day_morning'"), '回执问是不是被纠正');
  ok(L.countFor(s.dir, 'feedback_remind_same_day_morning') === 1, `新名接着旧名的账 (${L.countFor(s.dir, 'feedback_remind_same_day_morning')})`);
  t = await s.save({ id: 'feedback_remind_same_day_morning', claim: '以后帮主人订任何餐厅, 在订餐当天上午提醒他', corrected: '又记成提前一天' });
  ok(/📕/.test(t) && L.countFor(s.dir, 'feedback_remind_same_day_morning') === 2, `补记后 2 笔, 到门槛催挂钩子 (${L.countFor(s.dir, 'feedback_remind_same_day_morning')})`);
  ok(!L.top(s.dir).some((x) => x.count === 0) && L.top(s.dir).reduce((n, x) => n + x.count, 0) === 2, '体检的次数不把换名算成一次纠正');
  s = setup();
  await s.save(changed); await s.save({ ...changed, corrected: '提前两天太早' });
  await s.q.handler({ reaction: 'neutral', query: '订餐 提醒' });
  await s.save({ id: 'feedback_remind_one_day', type: 'feedback', keywords: '订餐 提醒 提前一天', confirm_new: true, links: 'feedback_remind_before_booking', claim: '订餐厅提前一天提醒' });
  t = (await s.admin.handler({ op: 'arbitrate', winner: 'feedback_remind_one_day', loser: 'feedback_remind_before_booking' })).content[0].text;
  ok(!t.includes('📕'), '本回合已因纠正改过旧条 → 不再问');

  console.log('\n[5] 新建连到本回合之前就有的主人教的要求、没带 corrected → 退回一次, 列出老要求; 选「是纠正」去改老条记账');
  s = setup();
  await s.q.handler({ reaction: 'neutral', query: '订餐 提醒' });
  const dup = { id: 'feedback_remind_two_days_again', type: 'feedback', keywords: '订餐 提醒 第二次', links: 'feedback_remind_before_booking',
    claim: '主人第二次纠正: 订位之前 48 小时就得通知到他, 别拖' };   // 改写过、不抄老要求(抄了归同一件事那道)
  t = await s.save(dup);
  ok(/Not saved yet/.test(t) && t.includes('feedback_remind_before_booking') && t.includes('corrected='), '退回并点名老要求');
  t = await s.save({ id: 'feedback_remind_before_booking', claim: '以后帮主人订任何餐厅, 都提前两天提醒他, 不许当天才说', corrected: '订餐当天才提醒' });
  ok(/saved to memory/.test(t) && s.book().length === 1 && !s.g.resolve('feedback_remind_two_days_again'), '改老条带 corrected → 账上一笔, 没有重复条');
  s = setup();
  await s.q.handler({ reaction: 'neutral', query: '订餐 提醒' });
  t = await s.save(dup); t = await s.save(dup);
  ok(/saved to memory/.test(t) && s.book().length === 0, '模型判「另一条要求」原样再存 → 存下, 不记账');
  console.log('  不问的: 带 corrected · project · 速查卡 · 连的是本回合刚建的 · 自动轮');
  s = setup(); await s.q.handler({ reaction: 'neutral', query: '订餐 提醒' });
  ok(/saved to memory/.test(await s.save({ ...dup, corrected: '当天才提醒' })), '带了 corrected → 不问');
  s = setup(); await s.q.handler({ reaction: 'neutral', query: '订餐 提醒' });
  ok(/saved to memory/.test(await s.save({ id: 'project_dinner2', type: 'project', keywords: '聚餐 订餐', links: 'feedback_remind_before_booking', claim: '12-20 公司聚餐, 照提前两天提醒', exit_criteria: '订好' })), 'project 连要求 → 不问');
  s = setup(); await s.q.handler({ reaction: 'neutral', query: '订餐 提醒' });
  await s.save({ id: 'feedback_window_seat', type: 'feedback', keywords: '订餐 靠窗', links: 'feedback_remind_before_booking', confirm_new: true, claim: '订餐厅要靠窗的位子' });
  await s.save({ id: 'feedback_window_seat', type: 'feedback', keywords: '订餐 靠窗', links: 'feedback_remind_before_booking', confirm_new: true, claim: '订餐厅要靠窗的位子' });
  await s.q.handler({ reaction: 'neutral', query: '靠窗' });
  ok(/saved to memory/.test(await s.save({ id: 'feedback_no_smoking_area', type: 'feedback', keywords: '订餐 禁烟', links: 'feedback_window_seat', claim: '吸烟席一律不要' })), '连的是本回合刚建的 → 不问');
  s = setup(); s.agent._turnSourceKind = 'auto'; await s.q.handler({ reaction: 'neutral', query: '订餐 提醒' });
  ok(/saved to memory/.test(await s.save(dup)), '自动轮 → 不问');

  console.log('\n[5b] 新建 reference / project 连着已有的同类 → 回执问是不是新值、是就 arbitrate(不退回)');
  s = setup(); await s.q.handler({ reaction: 'neutral', query: '聚餐 订餐' });
  t = await s.save({ id: 'project_dinner_place', type: 'project', keywords: '聚餐 订餐 川菜', links: 'project_dinner', claim: '12-12 家庭聚餐定在川菜馆', exit_criteria: '吃完' });
  ok(/saved to memory/.test(t) && t.includes('🔁') && t.includes('- project_dinner: 12-12 家庭聚餐') && t.includes("winner='project_dinner_place'"), `存下, 回执列出旧条并给出 arbitrate (${t.slice(-200)})`);
  t = await s.save({ id: 'project_dinner', claim: '12-12 家庭聚餐, 定在川菜馆' });
  ok(/saved to memory/.test(t) && !t.includes('🔁'), '改写老条 → 不提');
  t = await s.save({ id: 'project_trip', type: 'project', keywords: '订餐 提醒 出差', links: 'feedback_remind_before_booking', claim: '12-15 出差回来那天订餐', exit_criteria: '订好' });
  ok(!t.includes('🔁'), '连的不是同类 → 不提');
  await s.admin.handler({ op: 'arbitrate', winner: 'project_dinner_place', loser: 'project_dinner', reason: '定了店' });
  t = await s.save({ id: 'project_dinner_dessert', type: 'project', keywords: '聚餐 甜品', links: 'project_dinner', claim: '12-12 聚餐后买蛋糕', exit_criteria: '买好' });
  ok(!t.includes('🔁'), '已被取代的旧条 → 不提');

  console.log('\n[6] 开关: core 出厂开, 行业版 / 企业版 / 教育版覆盖成关');
  const j = (p) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', p), 'utf8'));
  ok(j('core/config/main/memory_correct_check.json').enabled === true, 'core 出厂 enabled=true');
  // 12-01 推到行业版 / 企业版: 两版不再覆盖, 走 core 出厂(开); 教育版仍覆盖成关
  for (const v of ['industry', 'enterprise/server']) ok(!fs.existsSync(path.join(__dirname, "..", `${v}/config/main/memory_correct_check.json`)), `${v} 不覆盖(随 core 开)`);
  ok(j('education/config/main/memory_correct_check.json').enabled === false, 'education 覆盖 enabled=false');

  console.log(`\n${fail ? '❌' : '✅'} ${pass} 过 / ${fail} 挂`);
  process.exit(fail ? 1 : 0);
})();
