// test-cheatsheet-expand.js — 1.2.0 cheatsheet nodes: recognise the kind of task, bring every aspect back in one call.
// 跑法: node personal/test-cheatsheet-expand.js
//
// 病(2026-11-28 离线探针 scripts/wip/probe-cheatsheet-recall.js): 新助手查「插件 喝水 提醒 面板」,
// 库里没有「喝水」, 整组结果掉成兜底; 配色、排版这些方面跟插件那一族抢名额永远排不上。
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { MemoryGraphV2 } = require('../core/memory-v2');
const { parseAspects } = require('../core/memory-v2/cheatsheets');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-cheatsheet-expand-'));
const g = new MemoryGraphV2(dir);
let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };

const ref = (slug, keywords, claim) => g.upsert({ slug, type: 'reference', keywords, claim });
ref('plugin_write_your_own', '插件 自己写 样板 例子', '插件可以自己写, 照出厂样板改');
ref('plugin_find_first', '插件 现成 先找', '先找现成插件再自己写');
ref('plugin_ready', '插件 就绪 ready 四秒', '插件界面四秒内报就绪');
ref('plugin_db_shape', '插件 数据库 参数', '插件调数据库参数只能是标量');
ref('plugin_state', '插件 状态 保存', '插件状态有上限');
ref('ui_colors_vars', '插件 沙箱 配色 颜色变量 主题', '插件里配色用颜色变量');
ref('ui_spacing', '界面 留白 对齐 层级', '界面难看先查留白对齐');
ref('pie_recipe', '饼图 svg 配方 扇形', '饼图每段一个 path');
ref('bar_recipe', '柱状图 svg 配方', '柱状图每根一个 rect');
g.upsert({ slug: 'cheatsheet_ui_tool', type: 'cheatsheet', title: '做一个带界面的小工具',
  keywords: '小工具 小程序 小面板 小窗口 面板 窗口 插件 界面',
  claim: '做带界面的小工具按这几面走',
  body: '## 方面\n- 先找: 先找现成插件\n- 怎么写: 自己写插件 样板\n- 配色: 插件 沙箱 配色 颜色变量 主题\n- 排版: 界面 留白 对齐 层级\n- 就绪: 插件 就绪 ready 四秒' });
g.upsert({ slug: 'cheatsheet_chart', type: 'cheatsheet', title: '画一张图表', keywords: '图表 饼图 柱状图 画图',
  claim: '画图表按这几面走', body: '## 方面\n- 配方: 饼图 柱状图 svg 配方' });

console.log('\n[1] 方面清单从正文「## 方面」一节读');
const asp = parseAspects('前言\n## 方面\n- 配色: 颜色变量\n- 排版：留白 对齐\n## 别的\n- 不算: x');
ok(asp.length === 2 && asp[0].name === '配色' && asp[1].query === '留白 对齐', `解析出 2 面, 全角冒号也认 (${JSON.stringify(asp)})`);

console.log('\n[2] 认速查卡时不让库外词稀释');
const sk = g.matchCheatsheet('插件 喝水 提醒 面板');
ok(sk && sk.slug === 'cheatsheet_ui_tool', `「喝水」不在库里也认出 cheatsheet_ui_tool (${sk && sk.slug})`);
ok(!g.matchCheatsheet('明天下午三点提醒我开会'), '无关请求不认成速查卡');

console.log('\n[3] 每个方面各带回一条, 不与主题抢名额');
const got = g.expandCheatsheet(sk, '插件 喝水 提醒 面板').map((a) => a.row && a.row.slug);
ok(got.join(',') === 'plugin_find_first,plugin_write_your_own,ui_colors_vars,ui_spacing,plugin_ready',
  `五面各一条 (${got.join(',')})`);
const ex = g.expandCheatsheet(sk, '插件 喝水', { exclude: new Set([g.resolve('plugin_find_first')]) });
const first = ex.find((a) => a.name === '先找');
ok(first.row && first.row.slug === 'plugin_find_first' && first.shown === true, '调用方已显示的那条只指过去(shown), 不换成次一等的');

console.log('\n[4] 请求里的具体词挑对同一面的那条');
const chart = g.matchCheatsheet('帮我画个本月开销的饼图');
const pick = chart && g.expandCheatsheet(chart, '帮我画个本月开销的饼图')[0].row;
ok(pick && pick.slug === 'pie_recipe', `要饼图取饼图配方 (${pick && pick.slug})`);

console.log('\n[5] 没有速查卡的库什么都不变');
const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-cheatsheet-none-'));
const g2 = new MemoryGraphV2(dir2);
g2.upsert({ slug: 'plugin_x', type: 'reference', keywords: '插件 界面', claim: 'x' });
ok(g2.matchCheatsheet('插件 界面') === null, '无速查卡 → matchCheatsheet 返回 null');

(async () => {
  console.log('\n[6] 存速查卡: 正文读不出「## 方面」就退回, 给出格式(12-01 行业版真机写成表格 + 流程)');
  const z = require('zod');
  const { registerMemoryToolsV2 } = require('../core/memory-tools-v2');
  const tools = registerMemoryToolsV2({ tool: (name, d, sc, handler) => ({ name, handler }), z, graph: g, agent: { _turnSeq: 1, _turnSourceKind: 'auto' } });
  const up = tools.find((t) => t.name === 'memory_upsert');
  await tools.find((t) => t.name === 'memory_query').handler({ query: '界面 留白 对齐', hops: 0 });   // links 要出自本轮查询
  const card = { id: 'cheatsheet_group_booking', type: 'cheatsheet', title: '团体预约', keywords: '团体预约 团体 宴会 包场 预算 厨房', claim: '接团体预约要顾到: 人均 · 厨房', links: 'ui_spacing' };
  const bad = (await up.handler({ ...card, body: '| 面 | 要求 |\n|---|---|\n| 人均 | 4000 |\n\n**处理流程**: 确认 → 通知厨房' })).content[0].text;
  ok(/Not saved yet/.test(bad) && bad.includes('## 方面') && !g.resolve('cheatsheet_group_booking'), '表格 + 流程 → 退回, 没存');
  ok(/Not saved yet/.test((await up.handler({ ...card })).content[0].text), '新建不带正文 → 退回');
  const good = (await up.handler({ ...card, body: '## 方面\n- 人均: 团体 人均 预算\n- 厨房: 团体 厨房 提前' })).content[0].text;
  ok(!/Not saved/.test(good) && g.resolve('cheatsheet_group_booking'), `格式对 → 存成 (${good.slice(0, 60)})`);
  ok(!/Not saved/.test((await up.handler({ id: 'cheatsheet_group_booking', claim: '接团体预约要顾到: 人均 · 厨房 · 通知' })).content[0].text), '只改命题不带正文 → 照常');
  ok(/Not saved yet/.test((await up.handler({ id: 'cheatsheet_group_booking', claim: card.claim, body: '先确认人数, 再通知厨房' })).content[0].text), '改正文改坏 → 退回');

  g.close(); g2.close();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(dir2, { recursive: true, force: true });
  console.log(`\n${fail ? '❌' : '✅'} ${pass} 过 / ${fail} 挂`);
  process.exit(fail ? 1 : 0);
})();
