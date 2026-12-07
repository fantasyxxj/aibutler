// test-aspect-recall.js — 1.2.0 方面查询: memory_query 顺着命中记忆的 keywords 再查一轮, 程序截到 cap 条。
// 跑法: node personal/test-aspect-recall.js
//
// 病(2026-11-29 离线探针 scripts/wip/probe-recall-pipeline.js): 「帮我订大阪的酒店」撞上大阪出差那条,
// 却想不到公司住宿报销上限 —— 两条不共词也没连边, 只有出差那条的用途词(报销)连得过去。
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const z = require('zod');
const { MemoryGraphV2 } = require('../core/memory-v2');
const { registerMemoryToolsV2 } = require('../core/memory-tools-v2');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-aspect-recall-'));
const g = new MemoryGraphV2(dir);
let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };

g.upsert({ slug: 'trip_osaka', type: 'project', exit_criteria: '出差结束', keywords: '大阪 出差 酒店 机票 行程 报销',
  claim: '主人 12 月底去大阪出差 5 天, 机票已订, 酒店还没订' });
g.upsert({ slug: 'hotel_reimburse_cap', type: 'user', keywords: '公司 出差 报销 上限 差旅 发票',
  claim: '主人公司差旅住宿报销上限每晚 800 元' });
g.upsert({ slug: 'son_peanut', type: 'user', keywords: '儿子 花生 过敏 餐厅 外卖', claim: '主人的儿子花生过敏' });
// 纯 node 跑没有语义向量: 再查那一轮是 A 的整串 keywords, B 只撞一个词会落进兜底档(产品里余弦给把握),
// 所以 B 与 A 共两个用途词(出差 报销)。
for (let i = 0; i < 12; i++) {
  g.upsert({ slug: `trip_note_${i}`, type: 'reference', keywords: `报销 差旅 第${i}条 备忘`, claim: `差旅报销备忘第 ${i} 条` });
}

(async () => {
  console.log('\n[1] 第一轮撞不上的 B, 顺着 A 的 keywords 再查带回来');
  const plain = g.query('大阪 酒店 预订', { k: 8, minTier: 'low' }).map((r) => r.slug);
  ok(plain.includes('trip_osaka') && !plain.includes('hotel_reimburse_cap'), `普通检索只有 A (${plain.join(',')})`);
  const r = await g.aspectQuery('大阪 酒店 预订', { k: 8, cap: 12, hopK: 3 });
  const hit = r.solid.find((x) => x.slug === 'hotel_reimburse_cap');
  ok(!!hit, `方面查询带回 B (${r.solid.map((x) => x.slug).join(',')})`);
  ok(hit && hit.via === '方面←trip_osaka', `B 标出是从哪条想到的 (via=${hit && hit.via})`);
  ok(r.solid[0].slug === 'trip_osaka', '第一轮的结果排在前面, 再查的跟在后面');

  console.log('\n[2] 程序二次评价: 截到 cap 条, 不重复');
  const r2 = await g.aspectQuery('大阪 酒店 预订', { k: 8, cap: 4, hopK: 3 });
  ok(r2.solid.length <= 4, `cap=4 时最多 4 条 (实得 ${r2.solid.length})`);
  const ids = r2.solid.map((x) => x.id);
  ok(new Set(ids).size === ids.length, '没有重复条目');
  const r3 = await g.aspectQuery('大阪 酒店 预订', { k: 8, cap: 12, hopK: 1 });
  ok(r3.solid.filter((x) => (x.via || '').startsWith('方面←trip_osaka')).length <= 1, 'hopK=1 时每条命中记忆只带回 1 条');

  console.log('\n[3] memory_query 工具: 个人版默认打开, hops=0 不走方面查询');
  const tools = registerMemoryToolsV2({ tool: (name, desc, schema, handler) => ({ name, handler }), z, graph: g });
  const q = tools.find((t) => t.name === 'memory_query');
  const txt = (await q.handler({ query: '大阪 酒店 预订' })).content[0].text;
  ok(txt.includes('hotel_reimburse_cap') && txt.includes('方面←trip_osaka'), '工具输出带回 B 并标来源');
  const flat = (await q.handler({ query: '大阪 酒店 预订', hops: 0 })).content[0].text;
  ok(!flat.includes('方面←'), 'hops=0(扁平检索)不再查');

  console.log('\n[4] 开关: core 出厂开, 行业版 / 企业版 / 教育版覆盖成关');
  const read = (p) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', p), 'utf8'));
  ok(read('core/config/main/memory_aspects.json').enabled === true, 'core 出厂 enabled=true');
  // 12-01 推到行业版 / 企业版: 两版不再覆盖, 走 core 出厂(开); 教育版仍覆盖成关
  for (const v of ['industry', 'enterprise/server']) ok(!fs.existsSync(path.join(__dirname, '..', `${v}/config/main/memory_aspects.json`)), `${v} 不覆盖(随 core 开)`);
  ok(read('education/config/main/memory_aspects.json').enabled === false, 'education 覆盖 enabled=false');

  g.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${fail ? '❌' : '✅'} ${pass} 过 / ${fail} 挂`);
  process.exit(fail ? 1 : 0);
})();
