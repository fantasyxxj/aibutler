// test-superseded-recall.js — 1.3 普通召回不给作废的(core/memory-v2/supersede-recall.js + retrieval.js query):
// 主动检索 / 自动召回 / 第二轮补查 / 动作钩子共用 query —— 结果里永远没有作废记忆 · 命中旧说法换成取代链末端的接替者 ·
// 图扩散走到作废记忆就停 · 查重照样看得见作废的并点名被谁取代 · op=superseded 查得到历史(被谁取代、何时、为什么)。
// 跑法: node personal/test-superseded-recall.js
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const z = require('zod');
const { MemoryGraphV2 } = require('../core/memory-v2');
const { registerMemoryToolsV2 } = require('../core/memory-tools-v2');
const { IndexGuard } = require('../core/index-guard');

let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-sup-recall-'));
  const g = new MemoryGraphV2(dir);
  const up = (slug, claim, keywords) => g.upsert({ slug, title: slug, type: 'reference', claim, keywords });
  up('reference_report_deadline_friday', '周报截止时间是每周五下午五点, 迟交要在部门群里说明原因并抄送主管', '周报 截止 时间 周五 deadline 迟交 抄送 主管 部门群');
  up('reference_report_deadline_thursday', '周报截止改到每周四中午十二点', '周报 截止 提交 周四');
  up('reference_report_template', '周报用公司统一模板, 三段式', '周报 模板 格式');
  up('reference_coffee_beans', '咖啡豆放冰箱冷冻保存', '咖啡豆 保存 冷冻');
  const id = (slug) => g.store.idOf(slug);
  return { dir, g, id };
}
const tools = (g, agent = null) => {
  const ts = registerMemoryToolsV2({ tool: (name, d, sc, handler) => ({ name, handler }), z, graph: g, agent });
  const call = async (name, args) => (await ts.find((t) => t.name === name).handler(args)).content[0].text;
  return call;
};

(async () => {
  console.log('\n[1] 判作废之后: 普通查询查不到它; 用旧说法里的词查, 换成接替者, 来路写明');
  {
    const { g, id } = setup();
    g.addEdge('reference_report_deadline_friday', 'reference_report_template', 'relates');
    g.supersede({ winner: 'reference_report_deadline_thursday', loser: 'reference_report_deadline_friday', reason: '公司改了规定' });
    const old = id('reference_report_deadline_friday'), cur = id('reference_report_deadline_thursday');
    for (const [q, o] of [['周五 下午五点', {}], ['周报 截止', { minTier: 'low' }], ['deadline', { flat: true, minTier: 'low' }], ['周五', { k: 20, hops: 2, minTier: 'low', kind: 'auto' }]]) {
      const rows = g.query(q, o);
      ok(!rows.some((r) => r.id === old || r.status === 'superseded'), `「${q}」${JSON.stringify(o)}: 结果里没有作废的`);
    }
    const rows = g.query('周五 下午五点', { minTier: 'low' });
    const hit = rows.find((r) => r.id === cur);
    ok(!!hit && /取代←reference_report_deadline_friday/.test(hit.via), `只撞得上旧说法的词 → 交出的是接替者 (via=${hit && hit.via})`);
    ok(rows.every((r) => !(r.overturned_by || []).length), '结果不再附「已被谁取代」');
    const both = g.query('周报 截止 时间', { minTier: 'low' });
    ok(both.filter((r) => r.id === cur).length === 1, '接替者本来就在结果里 → 不重复出现');
  }

  console.log('\n[2] 取代链 A←B←C: 命中 A 交出 C; 拆分时几条末端都交出');
  {
    const { g, id } = setup();
    g.upsert({ slug: 'reference_report_deadline_wed', title: 'wed', type: 'reference', claim: '周报截止再改到周三晚上', keywords: '周报 周三' });
    g.supersede({ winner: 'reference_report_deadline_thursday', loser: 'reference_report_deadline_friday' });
    g.supersede({ winner: 'reference_report_deadline_wed', loser: 'reference_report_deadline_thursday' });
    const rows = g.query('下午五点', { minTier: 'low' });
    ok(rows.some((r) => r.id === id('reference_report_deadline_wed')) && !rows.some((r) => r.status === 'superseded'), '走到链末端 C');
    const s = setup();
    s.g.upsert({ slug: 'reference_part_one', title: 'p1', type: 'reference', claim: '第一片', keywords: '片一' });
    s.g.upsert({ slug: 'reference_part_two', title: 'p2', type: 'reference', claim: '第二片', keywords: '片二' });
    s.g.supersede({ winner: 'reference_part_one', loser: 'reference_coffee_beans' });
    s.g.supersede({ winner: 'reference_part_two', loser: 'reference_coffee_beans' });
    const r2 = s.g.query('咖啡豆 冷冻', { minTier: 'low' });
    ok(r2.some((r) => r.id === s.id('reference_part_one')) && r2.some((r) => r.id === s.id('reference_part_two')), '拆分: 两片都交出');
  }

  console.log('\n[3] 图扩散走到作废记忆就停, 不从它往外找邻居(老库还没转边的样子)');
  {
    const { g, id } = setup();
    const S = id('reference_report_template'), L = id('reference_report_deadline_friday'), N = id('reference_coffee_beans');
    g.store.addEdge(S, L, 'relates'); g.store.addEdge(L, N, 'relates');
    const before = g.query('模板 格式', { k: 20, hops: 2, minTier: 'low' });
    ok(before.some((r) => r.id === N), '对照: L 有效时两跳扩散到 N');
    g.store.addEdge(id('reference_report_deadline_thursday'), L, 'supersedes');
    g.store.db.run("UPDATE nodes SET status='superseded' WHERE id=?", [L]);   // 直接改状态, 不触发转边: 模拟升级前
    const after = g.query('模板 格式', { k: 20, hops: 2, minTier: 'low' });
    ok(!after.some((r) => r.id === N) && !after.some((r) => r.id === L), '作废之后: 不经它扩散到 N, 它自己也不出现');
  }

  console.log('\n[4] 第二轮补查(aspectQuery)同样不给作废的');
  {
    const { g, id } = setup();
    g.supersede({ winner: 'reference_report_deadline_thursday', loser: 'reference_report_deadline_friday' });
    const r = await g.aspectQuery('周报 截止 周五', { k: 5 });
    ok(![...r.solid, ...r.weak].some((x) => x.status === 'superseded' || x.id === id('reference_report_deadline_friday')), 'solid / weak 都没有');
  }

  console.log('\n[5] 查重照样看得见作废的: 把旧说法原文当新记忆写入 → 回执点名它已被谁取代, 不存');
  {
    const { g, id } = setup();
    // 垫一批不相干的: 四条的库里 IDF 撑不起查重分(挡门线是按真库标定的)
    for (let i = 0; i < 40; i++) g.upsert({ slug: `reference_filler_${i}`, title: `filler ${i}`, type: 'reference', claim: `无关条目 ${i} 号 关于园艺和天气`, keywords: `园艺 天气 杂项${i}` });
    g.supersede({ winner: 'reference_report_deadline_thursday', loser: 'reference_report_deadline_friday' });
    const call = tools(g);
    const n0 = g.stats().nodes;
    const t = await call('memory_upsert', { id: 'reference_weekly_report_due', type: 'reference', title: 'reference_report_deadline_friday',
      claim: '周报截止时间是每周五下午五点, 迟交要在部门群里说明原因并抄送主管', keywords: '周报 截止 时间 周五 deadline 迟交 抄送 主管 部门群', links: 'reference_report_template' });
    ok(/already overturned/.test(t) && t.includes(`#${id('reference_report_deadline_thursday')}`) && t.includes('reference_report_deadline_thursday'), '回执点名接替者');
    ok(t.includes('undo=true') && g.stats().nodes === n0, '给了撤销的写法, 没存');
    const t2 = await call('memory_upsert', { id: 'reference_weekly_report_due', type: 'reference', claim: '周报截止时间是每周五下午五点, 迟交要在部门群里说明原因并抄送主管', keywords: '周报', links: 'reference_report_template', confirm_new: true });
    ok(/saved to memory/.test(t2), 'confirm_new 仍可放行(真是另一件事时)');
  }

  console.log('\n[6] op=superseded: 按关键词列历史, 带被谁取代、什么时候、为什么, 头一行写明是历史');
  {
    const { g, id } = setup();
    const call = tools(g);
    const a = await call('memory_admin', { op: 'arbitrate', winner: 'reference_report_deadline_thursday', loser: 'reference_report_deadline_friday', reason: '公司改了规定' });
    ok(/normal recall returns/.test(a) && !/still be recalled/.test(a), 'arbitrate 回执不再说「旧结论仍可被召回」');
    g.upsert({ slug: 'reference_coffee_beans', claim: '咖啡豆放冰箱冷冻保存', status: 'superseded' });
    const t = await call('memory_admin', { op: 'superseded', q: '周报 截止' });
    ok(/^⛔ HISTORY ONLY/.test(t), '头一行: 只是历史');
    ok(t.includes('reference_report_deadline_friday') && t.includes('replaced by: #' + id('reference_report_deadline_thursday')) && t.includes('why: 公司改了规定') && /superseded 20\d\d-/.test(t), '被谁取代 · 何时 · 为什么');
    ok(!t.includes('reference_coffee_beans'), '只列跟关键词有关的');
    const all = await call('memory_admin', { op: 'superseded' });
    ok(all.includes('reference_coffee_beans') && all.includes('retired, no successor'), '不给 q 全列, 退休的写明没有接替者');
    const none = await call('memory_admin', { op: 'superseded', q: '火星' });
    ok(/no superseded memory/.test(none), '查不到时说查不到');
    const u = await call('memory_admin', { op: 'arbitrate', winner: 'reference_report_deadline_thursday', loser: 'reference_report_deadline_friday', undo: true });
    ok(/restored to active/.test(u) && g.query('下午五点', { minTier: 'low' }).some((r) => r.id === id('reference_report_deadline_friday')), '撤销后旧的回到普通召回');
  }

  console.log('\n[7] 动作钩子(index-guard 走 graph.query): 检索词正好命中作废记忆时, 递出去的是接替者');
  {
    const { g, id } = setup();
    g.supersede({ winner: 'reference_report_deadline_thursday', loser: 'reference_report_deadline_friday' });
    const cfg = { json: () => ({ enabled: true, max_hits: 3, header: 'idx:', hooks: [{ key: 'report', trigger: 'Bash:send_report', query: '周五 下午五点' }] }) };
    const guard = new IndexGuard(g, { cfg, log: () => {} });
    const note = guard.decide('Bash', { command: 'send_report --now' }) || '';
    ok(note.includes('reference_report_deadline_thursday') && !note.includes('reference_report_deadline_friday'), `钩子递出接替者 (${note.replace(/\n/g, ' | ').slice(0, 120)})`);
  }

  console.log('\n[8] 记忆窗口的人工搜索看得见作废的(状态照实标)');
  {
    const { g } = setup();
    g.supersede({ winner: 'reference_report_deadline_thursday', loser: 'reference_report_deadline_friday' });
    const rows = g.query('周五 下午五点', { k: 20, minTier: 'low', superseded: true });
    const r = rows.find((x) => x.slug === 'reference_report_deadline_friday');
    ok(r && r.status === 'superseded' && r.overturned_by.length === 1, 'superseded:true 原样给, 带 overturned_by');
  }

  console.log(`\n${fail ? '❌' : '✅'} test-superseded-recall: ${pass} 过 / ${fail} 失败`);
  process.exit(fail ? 1 : 0);
})();
