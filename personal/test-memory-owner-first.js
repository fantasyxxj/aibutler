// test-memory-owner-first.js — 1.2.0 主人教的压过出厂默认: memory_query 标来源, 两种都在时说一句谁优先。
// 跑法: node personal/test-memory-owner-first.js
//
// 病(11-28 深色背景 A/B): 主人说「小工具都用深色背景」, 出厂规矩「插件配色用颜色变量」。两条都查到了,
// 模型多半照出厂的做(haiku 0/6, deepseek 带速查卡后 0/6) —— 它分不出哪条是主人定的。
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const z = require('zod');
const cfg = require('./config-loader');
const { MemoryGraphV2 } = require('../core/memory-v2');
const { registerMemoryToolsV2, renderHit } = require('../core/memory-tools-v2');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-owner-first-'));
const g = new MemoryGraphV2(dir);
let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };

g.upsert({ slug: 'ui_colors_vars', type: 'feedback', keywords: '小工具 插件 配色 颜色变量 背景 主题', claim: '小工具配色用跟随主题的颜色变量', is_factory: 1 });
g.upsert({ slug: 'tool_dark_bg', type: 'feedback', keywords: '小工具 插件 配色 深色背景 背景', claim: '以后做的小工具都用深色背景' });
g.upsert({ slug: 'family_dinner_budget', type: 'feedback', keywords: '聚餐 人均 预算 150', claim: '家庭聚餐人均不超过 150' });
g.upsert({ slug: 'cheatsheet_ui_tool', type: 'cheatsheet', title: '做小工具', keywords: '小工具 插件 面板 界面',
  claim: '做小工具按这几面走', body: '## 方面\n- 配色: 小工具 配色 颜色变量 背景' });

const _json = cfg.json; let on = true;
cfg.json = (k) => (k === 'main/memory_owner_first' ? { enabled: on } : _json(k));
const tools = registerMemoryToolsV2({ tool: (name, desc, schema, handler) => ({ name, handler }), z, graph: g, agent: { _turnSeq: 1 } });
const q = tools.find((t) => t.name === 'memory_query');
const ask = async (query) => (await q.handler({ query, hops: 0 })).content[0].text;

(async () => {
  console.log('\n[1] 两种来源都在: 各自标上, 末尾说一句主人优先');
  const t1 = await ask('小工具 配色 背景');
  ok(/👤owner-set #\d+ tool_dark_bg/.test(t1), '主人教的标 owner-set');
  ok(/🏭factory-default #\d+ ui_colors_vars/.test(t1), '出厂的标 factory-default');
  ok(t1.includes('do what your owner set'), '末尾说明照主人定的做');

  console.log('\n[2] 只有一种来源: 只标不说');
  const t2 = await ask('聚餐 人均 预算');
  ok(t2.includes('👤owner-set') && !t2.includes('do what your owner set'), '只有主人教的 → 不加那一句');

  console.log('\n[3] 速查卡同一面: 主人教的压过出厂条目');
  const sk = g.matchCheatsheet('做个喝水小工具');
  const plain = g.expandCheatsheet(sk, '做个喝水小工具')[0].row;
  const first = g.expandCheatsheet(sk, '做个喝水小工具', { ownerFirst: true })[0].row;
  ok(plain && first && first.slug === 'tool_dark_bg', `配色那面取主人的 (不开: ${plain && plain.slug} · 开: ${first && first.slug})`);

  console.log('\n[4] 开关关掉: 一个字都不多');
  on = false;
  const t4 = await ask('小工具 配色 背景');
  ok(!t4.includes('owner-set') && !t4.includes('factory-default') && !t4.includes('do what your owner set'), '关掉后不标不说');
  ok(!renderHit({ score: 1, via: 'x', tier: 'high', id: 1, slug: 's', claim: 'c' }).includes('owner'), 'renderHit 不传来源时照旧');

  console.log('\n[5] 开关: core 出厂开, 行业版 / 企业版 / 教育版覆盖成关');
  const read = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
  ok(read('core/config/main/memory_owner_first.json').enabled === true, 'core 出厂 enabled=true');
  // 12-01 推到行业版 / 企业版: 两版不再覆盖, 走 core 出厂(开); 教育版仍覆盖成关
  for (const v of ['industry', 'enterprise/server']) ok(!fs.existsSync(path.join(__dirname, '..', `${v}/config/main/memory_owner_first.json`)), `${v} 不覆盖(随 core 开)`);
  ok(read('education/config/main/memory_owner_first.json').enabled === false, 'education 覆盖 enabled=false');

  g.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${fail ? '❌' : '✅'} ${pass} 过 / ${fail} 挂`);
  process.exit(fail ? 1 : 0);
})();
