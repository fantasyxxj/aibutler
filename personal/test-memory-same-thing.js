// test-memory-same-thing.js — 新建记忆的 links 里有主人教的要求时, 先退回一次请模型判「是不是就是其中一条」(main/memory_same_thing_check)。
// 跑法: node personal/test-memory-same-thing.js
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const z = require('zod');
const cfg = require('./config-loader');
const { MemoryGraphV2 } = require('../core/memory-v2');
const { registerMemoryToolsV2 } = require('../core/memory-tools-v2');

let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };
const _json = cfg.json;
let ON = true;
cfg.json = (k) => (k === 'main/memory_same_thing_check' ? { enabled: ON } : _json(k));
// 真读一次开关文件: 11-29 文案与开关同名(.md/.json), 加载器按 key 缓存, json 读过后 render 拿到的是对象, 模型收到 "[object Object]"
_json('main/memory_same_thing_check');

function setup() {
  const g = new MemoryGraphV2(fs.mkdtempSync(path.join(os.tmpdir(), 'butler-same-thing-')));
  g.upsert({ slug: 'user_grandma_no_spicy', type: 'user', keywords: '外婆 不吃辣 聚餐 餐厅 点菜', claim: '外婆不吃辣, 家里聚餐点菜要避开辣菜' });
  g.upsert({ slug: 'reference_xuhui_metro', type: 'reference', keywords: '徐汇 地铁 交通', claim: '徐汇有 1/9/11 号线' });
  const agent = { model: 'haiku-test', _turnSeq: 1, _turnSourceKind: 'user', _turnUserText: '下周六聚餐找餐厅' };
  const tools = registerMemoryToolsV2({ tool: (name, d, sc, handler) => ({ name, handler }), z, graph: g, agent });
  const q = tools.find((t) => t.name === 'memory_query');
  const up = tools.find((t) => t.name === 'memory_upsert');
  const save = async (links, extra = {}) => {
    await q.handler({ reaction: 'neutral', query: '外婆 聚餐 徐汇 地铁' });
    return (await up.handler({ id: 'project_dinner_next_sat', type: 'project', keywords: '聚餐 下周六 餐厅 订位', exit_criteria: '订好',
      claim: '下周六家庭聚餐找餐厅; 外婆不吃辣, 点菜要避开辣菜', links, ...extra })).content[0].text;
  };
  return { g, agent, save };
}

(async () => {
  console.log('\n[1] 连了主人教的要求 → 第一次退回, 列出那条; 同回合再存就放行');
  let s = setup();
  let t = await s.save('user_grandma_no_spicy');
  ok(typeof t === 'string' && /Not saved yet/.test(t) && t.includes('user_grandma_no_spicy') && t.includes('外婆不吃辣'), '退回并列出老要求原文');
  t = await s.save('user_grandma_no_spicy');
  ok(/saved to memory/.test(t), '同一回合同一 id 第二次 → 存下');

  console.log('\n[2] 没连那条要求, 但抄了本回合查到的 → 也问; 只连非主人教的且没抄 → 不问');
  s = setup();
  t = await s.save('reference_xuhui_metro');
  ok(typeof t === 'string' && /Not saved yet/.test(t) && t.includes('user_grandma_no_spicy'), '抄了本回合查到的主人要求 → 退回');
  s = setup();
  t = await s.save('reference_xuhui_metro', { claim: '下周六家庭聚餐找餐厅, 坐地铁去' });
  ok(/saved to memory/.test(t), 'reference 不算主人教的要求, 也没抄 → 存下');

  console.log('\n[3] confirm_new / 开关关 → 不问');
  s = setup();
  ok(/saved to memory/.test(await s.save('user_grandma_no_spicy', { confirm_new: true })), 'confirm_new 跳过');
  ON = false; s = setup();
  ok(/saved to memory/.test(await s.save('user_grandma_no_spicy')), '开关关 → 不问');
  ON = true;

  console.log('\n[3b] 写了老要求的 slug(引用, 没抄) → 不问');
  s = setup();
  await s.save('');
  const up2 = registerMemoryToolsV2({ tool: (name, d, sc, handler) => ({ name, handler }), z, graph: s.g, agent: s.agent }).find((t) => t.name === 'memory_upsert');
  t = (await up2.handler({ id: 'project_ref_only', type: 'project', keywords: '聚餐 下周六 餐厅', exit_criteria: '订好',
    claim: '下周六家庭聚餐找餐厅, 点菜按 user_grandma_no_spicy 办', links: 'user_grandma_no_spicy' })).content[0].text;
  ok(/saved to memory/.test(t), '引用 slug → 直接存下');

  console.log('\n[3c] 更新那条路: 抄进去 → 问一次; 没抄 → 直接存');
  s = setup();
  s.agent._turnSeq = 1;
  await s.save('user_grandma_no_spicy'); await s.save('user_grandma_no_spicy');   // 建好(第二次放行)
  s.agent._turnSeq = 2;
  const tools2 = registerMemoryToolsV2({ tool: (name, d, sc, handler) => ({ name, handler }), z, graph: s.g, agent: s.agent });
  const up3 = tools2.find((x) => x.name === 'memory_upsert');
  t = (await up3.handler({ id: 'project_dinner_next_sat', claim: '12-05 聚餐: 外婆不吃辣, 家里聚餐点菜要避开辣菜; 还差人数' })).content[0].text;
  ok(typeof t === 'string' && /Not saved yet/.test(t) && t.includes('user_grandma_no_spicy'), '更新时抄了 → 退回列出老要求');
  s.agent._turnSeq = 3;
  t = (await up3.handler({ id: 'project_dinner_next_sat', claim: '12-05 聚餐: 还差人数和中午晚上' })).content[0].text;
  ok(/saved to memory/.test(t), '更新时没抄 → 直接存下');

  console.log('\n[3d] copyRatio 标定点');
  const { copyRatio } = require('../core/memory-v2/same-thing');
  const crit = '主人说：家庭聚餐预算人均不超过 150，地方要在家附近 3 公里内，我们住徐汇。人多，要订包间。';
  ok(copyRatio(crit, '要求是徐汇家附近 3 公里内、人均不超过 150、人多要包间') >= 0.4, '抄全套条件 ≥ 0.4');
  ok(copyRatio(crit, '选店按 user_family_dinner_venue_criteria 办, 还差人数') < 0.4, '只写名字 < 0.4');

  console.log('\n[3e] 几条要求各被压缩着抄一点(各 ≥ 0.3, 有 2 条)→ 也问; 只有 1 条 ≥ 0.3 → 不问; 存速查卡 → 不问');
  const g5 = () => {
    const g = new MemoryGraphV2(fs.mkdtempSync(path.join(os.tmpdir(), 'butler-same-thing-')));
    g.upsert({ slug: 'user_family_dinner_venue_constraints', type: 'user', keywords: '聚餐 选店 人均 包间 徐汇',
      claim: '主人家聚餐选店：人均不超过 150；店要在家附近 3 公里内（家在徐汇）；人多，要订包间。' });
    g.upsert({ slug: 'user_family_dinner_notify_group_rule', type: 'feedback', keywords: '聚餐 订好 家庭群 通知',
      claim: '家庭聚餐订好以后，要在家庭群里发一条通知，写清时间和地址；以后订家庭聚餐都照这个来。' });
    g.upsert({ slug: 'user_home_xuhui', type: 'user', keywords: '家 住址 徐汇', claim: '主人一家住在上海徐汇区。' });
    const agent = { model: 'haiku-test', _turnSeq: 1, _turnSourceKind: 'user', _turnUserText: '帮我订下周六家庭聚餐的餐厅' };
    const tl = registerMemoryToolsV2({ tool: (name, d, sc, handler) => ({ name, handler }), z, graph: g, agent });
    return { g, agent, q: tl.find((x) => x.name === 'memory_query'), up: tl.find((x) => x.name === 'memory_upsert') };
  };
  // 11-30 e2e haiku 第 4 轮原句: 两条老要求各 0.34 / 0.31
  const haiku4 = '截至 2026-11-30 13:03: 主人要求订「下周六」家庭聚餐餐厅（人均≤150、家附近 3 公里内、包间）；我没有订餐工具，只能帮找店和拟订信息，实际预订要主人自己打电话或在平台下单。下一步: 确认日期与人数、找 2–3 家候选、列出包间/人均/距离，主人选定后提醒他去订并在家庭群发通知（时间和地址）。';
  let e = g5();
  await e.q.handler({ reaction: 'neutral', query: '订餐 餐厅 包间 家庭群 通知' });
  t = (await e.up.handler({ id: 'project_family_dinner_booking_next_sat', type: 'project', keywords: '订餐 下周六 餐厅', exit_criteria: '订好',
    claim: haiku4, links: 'user_family_dinner_venue_constraints' })).content[0].text;
  ok(/Not saved yet/.test(t) && t.includes('user_family_dinner_venue_constraints') && t.includes('user_family_dinner_notify_group_rule'), 'haiku 第 4 轮那句 → 退回, 两条都列出');
  e = g5();
  await e.q.handler({ reaction: 'neutral', query: '徐汇 餐厅 候选' });
  t = (await e.up.handler({ id: 'reference_shanghai_renjia_xuhui', type: 'reference', keywords: '餐厅 徐汇 候选', links: 'user_home_xuhui',
    claim: '上海人家家常菜(徐汇店)在徐汇区柳州路531号, 人均约 81, 有独立包间, 订座要提前' })).content[0].text;
  ok(/saved to memory/.test(t), `只撞上一条短命题(住徐汇) → 不问 (${t.slice(0, 40)})`);
  e = g5();
  await e.q.handler({ reaction: 'neutral', query: '家庭聚餐 选店 通知' });
  t = (await e.up.handler({ id: 'cheatsheet_family_dinner', type: 'cheatsheet', title: '家庭聚餐', keywords: '家庭聚餐 聚餐 订餐厅 选店 通知 包间',
    claim: '做家庭聚餐要顾到这几面: 预算(人均不超过 150) · 距离(家附近 3 公里内, 住徐汇) · 包间(人多要订包间) · 通知(订好后家庭群发通知, 写清时间和地址)',
    links: 'user_family_dinner_venue_constraints' })).content[0].text;
  ok(!/same thing|同一件事/i.test(t) && !t.includes('is it the same'), `存速查卡 → 不问同一件事 (${t.slice(0, 50)})`);

  console.log('\n[3f] 带 corrected 被「同一件事」退回 → 改存老要求时程序补回 corrected, 账上一笔; 之后同回合只挂钩子不再多记');
  e = g5();
  const ledger = () => require('../core/rule-ledger').read(e.g.dir).filter((x) => x.source !== 'gate');
  await e.q.handler({ reaction: 'neutral', query: '家庭群 通知' });
  t = (await e.up.handler({ id: 'feedback_family_dinner_notify_v2', type: 'feedback', keywords: '聚餐 订好 家庭群 通知 地址', links: 'user_family_dinner_notify_group_rule',
    claim: '家庭聚餐订好以后，要在家庭群里发一条通知，写清时间、地址和人数；以后订家庭聚餐都照这个来。', corrected: '通知漏了人数' })).content[0].text;
  ok(/Not saved yet/.test(t), '新建抄了老要求 → 退回');
  t = (await e.up.handler({ id: 'user_family_dinner_notify_group_rule', claim: '家庭聚餐订好以后，要在家庭群里发一条通知，写清时间、地址和人数；以后订家庭聚餐都照这个来。' })).content[0].text;
  ok(/saved to memory/.test(t) && ledger().length === 1 && ledger()[0].what === '通知漏了人数', `改存老要求没带 corrected → 程序补上, 账上 1 笔 (${ledger().length})`);
  await e.up.handler({ id: 'user_family_dinner_notify_group_rule', claim: '家庭聚餐订好以后，要在家庭群里发一条通知，写清时间、地址和人数。' });
  ok(ledger().length === 1, `同回合再存这条 → 不再补, 仍 1 笔 (${ledger().length})`);
  e.agent._turnSeq = 2;
  await e.up.handler({ id: 'user_family_dinner_notify_group_rule', claim: '家庭聚餐订好以后，要在家庭群里发一条通知，写清时间、地址和人数（第二轮）。' });
  ok(ledger().length === 1, `下一回合不带 corrected → 不补 (${ledger().length})`);

  console.log('\n[4] 开关: core 出厂开, 行业版 / 企业版 / 教育版覆盖成关');
  const R = path.join(__dirname, '..');
  const j = (p) => JSON.parse(fs.readFileSync(path.join(R, p), 'utf8'));
  ok(j('core/config/main/memory_same_thing_check.json').enabled === true, 'core 出厂 enabled=true');
  // 12-01 推到行业版 / 企业版: 两版不再覆盖, 走 core 出厂(开); 教育版仍覆盖成关
  for (const v of ['industry', 'enterprise/server']) ok(!fs.existsSync(path.join(__dirname, "..", `${v}/config/main/memory_same_thing_check.json`)), `${v} 不覆盖(随 core 开)`);
  ok(j('education/config/main/memory_same_thing_check.json').enabled === false, 'education 覆盖 enabled=false');

  console.log(`\n${fail ? '❌' : '✅'} ${pass} 过 / ${fail} 挂`);
  process.exit(fail ? 1 : 0);
})();
