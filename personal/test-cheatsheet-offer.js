// test-cheatsheet-offer.js — 1.2.0 速查卡入口二: 主人教的同一组要求在不同的几天被一起查到, memory_query 末尾提议做卡。
// 跑法: node personal/test-cheatsheet-offer.js
//
// 为什么程序数: 11-28 A/B 里回执提示「可以自己写技能」后, haiku 和 deepseek 都没主动写 —— 「经常做」小模型自己留意不到。
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const z = require('zod');
const { MemoryGraphV2 } = require('../core/memory-v2');
const { registerMemoryToolsV2 } = require('../core/memory-tools-v2');
const O = require('../core/memory-v2/cheatsheet-offer');
// 11-29 出厂已关(改由 cheatsheet-repeat 程序出卡片), 代码留着: 这里强开来测它本身
const cfg = require('./config-loader');   // host 注入的就是这一份
const _json = cfg.json;
cfg.json = (k) => (k === 'main/cheatsheet_offer' ? { ..._json(k), enabled: true } : _json(k));

let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };
const MARK = '💡';

function setup({ withCheatsheet = false, factorySecond = false, sourceKind = 'user' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-cheatsheet-offer-'));
  const g = new MemoryGraphV2(dir);
  g.upsert({ slug: 'user_grandma_no_spicy', type: 'user', keywords: '外婆 不吃辣 聚餐 餐厅 点菜', claim: '外婆不吃辣, 家里聚餐点菜要避开辣菜' });
  g.upsert({ slug: 'feedback_family_dinner_budget_150', type: 'feedback', keywords: '聚餐 预算 人均 150 餐厅', claim: '家庭聚餐人均不超过 150 元',
    ...(factorySecond ? { is_factory: 1 } : {}) });
  if (withCheatsheet) {
    g.upsert({ slug: 'cheatsheet_family_dinner', type: 'cheatsheet', title: '家庭聚餐', keywords: '家庭聚餐 聚餐 订餐厅 全家吃饭 外婆 预算',
      claim: '做家庭聚餐要顾到这几面: 忌口(外婆不吃辣) · 预算(人均≤150)',
      body: '## 方面\n- 忌口: 外婆 不吃辣 聚餐 餐厅 点菜\n- 预算: 聚餐 预算 人均 150 餐厅' });
  }
  const idOf = (slug) => Object.values(g._activeIdx().nodes).find((m) => m.slug === slug).id;
  const tools = registerMemoryToolsV2({ tool: (name, desc, schema, handler) => ({ name, handler }), z, graph: g,
    agent: { model: 'haiku-test', _turnSeq: 1, _turnSourceKind: sourceKind } });
  const q = tools.find((t) => t.name === 'memory_query');
  const ask = async (query) => (await q.handler({ reaction: 'neutral', query })).content[0].text;
  // 过去三个不同的日子各有一次查询把这两条一起带回
  const seedDays = (n, ids) => {
    for (let i = 1; i <= n; i++) {
      const d = new Date(Date.now() - i * 86400e3);
      g.store.logRecall({ q: `聚餐 ${i}`, kind: 'query', hits: 2, top_ids: ids, at: require('../core/memory').nowLocalISO(d) });
    }
  };
  return { dir, g, ask, seedDays, ids: () => ['user_grandma_no_spicy', 'feedback_family_dinner_budget_150'].map(idOf) };
}

(async () => {
  console.log('\n[1] 一起被查到的日子不够 → 不提');
  let s = setup();
  s.seedDays(1, s.ids());
  ok(!(await s.ask('聚餐 餐厅 外婆 预算')).includes(MARK), '只有今天 + 1 天 → 不提');

  console.log('\n[2] 三个不同的日子一起被查到 → 最前提议做卡, 点名这几条');
  s = setup();
  s.seedDays(3, s.ids());
  const t = await s.ask('聚餐 餐厅 外婆 预算'); if (process.env.SHOW) console.log(t);
  ok(t.includes(MARK) && t.includes('user_grandma_no_spicy') && t.includes('feedback_family_dinner_budget_150'), '提议里点名两条');
  ok(t.includes('sop_make_cheatsheet'), '指向出厂剧本 sop_make_cheatsheet');
  ok(t.startsWith(MARK) && t.indexOf('top-') > t.indexOf('again.'), '排在结果最前, 命中条目在它后面');
  const offers = JSON.parse(fs.readFileSync(path.join(s.dir, O.FILE), 'utf8'));
  ok(offers.length === 1 && offers[0].ids.length === 2, `记下提过哪组 (${JSON.stringify(offers)})`);

  console.log('\n[3] 不重复提: 同一天不再提; 换一天同一组也不再提');
  ok(!(await s.ask('聚餐 餐厅 外婆 预算')).includes(MARK), '同一天第二次 → 不提');
  offers[0].day = '2000-01-01'; fs.writeFileSync(path.join(s.dir, O.FILE), JSON.stringify(offers));
  ok(!(await s.ask('聚餐 餐厅 外婆 预算')).includes(MARK), '换一天, 同一组提过 → 不提');

  console.log('\n[4] 已被速查卡覆盖的不提');
  s = setup({ withCheatsheet: true });
  s.seedDays(3, s.ids());
  ok(!(await s.ask('聚餐 餐厅 外婆 预算')).includes(MARK), '两条都在速查卡的方面里 → 不提');

  console.log('\n[5] 出厂记忆不算主人教的');
  s = setup({ factorySecond: true });
  s.seedDays(3, s.ids());
  ok(!(await s.ask('聚餐 餐厅 外婆 预算')).includes(MARK), '一条主人教的 + 一条出厂的 → 不够 2 条, 不提');

  console.log('\n[5b] 自动轮(起床 / 心跳)不提, 也不占一天一次的名额');
  s = setup({ sourceKind: 'auto' });
  s.seedDays(3, s.ids());
  ok(!(await s.ask('聚餐 餐厅 外婆 预算')).includes(MARK), 'auto 轮 → 不提');
  ok(!fs.existsSync(path.join(s.dir, O.FILE)), 'auto 轮不记提议, 名额留给有人说话的那轮');

  console.log('\n[6] 开关: core 出厂已关(11-29 换成 cheatsheet_repeat), 行业版 / 企业版 / 教育版覆盖成关');
  const R = path.join(__dirname, '..');
  const j = (p) => JSON.parse(fs.readFileSync(path.join(R, p), 'utf8'));
  ok(j('core/config/main/cheatsheet_offer.json').enabled === false, 'core 出厂 enabled=false');
  for (const v of ['industry', 'enterprise/server', 'education']) ok(j(`${v}/config/main/cheatsheet_offer.json`).enabled === false, `${v} 覆盖 enabled=false`);

  console.log(`\n${fail ? '❌' : '✅'} ${pass} 过 / ${fail} 挂`);
  process.exit(fail ? 1 : 0);
})();
