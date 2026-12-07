// test-rule-ledger.js — 1.2.0 错题账: memory_upsert 带 corrected 记一笔, 到门槛请助手给触发, 带 hook 挂成动作钩子。
// 跑法: node personal/test-rule-ledger.js
//
// 为什么程序记: 助手要是记得住自己错在哪, 一开始就不会犯(11-28 关闭按钮 A/B: 规矩只存记忆已够的占多数,
// 只有反复犯的才值得升力度 —— 所以门槛按次数, 不按「被纠正过」)。
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const z = require('zod');
const { MemoryGraphV2 } = require('../core/memory-v2');
const { registerMemoryToolsV2 } = require('../core/memory-tools-v2');
const L = require('../core/rule-ledger');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-rule-ledger-'));
const g = new MemoryGraphV2(dir);
let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };

g.upsert({ slug: 'ui_close_button', type: 'feedback', keywords: '小工具 插件 关闭按钮 右上角', claim: '做的小工具右上角都放关闭按钮' });
const tools = registerMemoryToolsV2({ tool: (name, desc, schema, handler) => ({ name, handler }), z, graph: g,
  agent: { model: 'haiku-test', _turnSeq: 1, _turnQueried: { seq: 1, ids: new Set(), solid: ['ui_close_button'] } } });
const up = tools.find((t) => t.name === 'memory_upsert');
const save = async (extra) => (await up.handler({ id: 'ui_close_button', claim: '做的小工具右上角都放关闭按钮', ...extra })).content[0].text;

(async () => {
  console.log('\n[1] 没带 corrected 不记账; 没到门槛的 hook 不挂');
  await save({});
  ok(L.read(dir).length === 0, '普通改写不进账本');
  const t0 = await save({ hook: 'Write:packages\\.local' });
  ok(t0.includes('Hook not attached') && !fs.existsSync(path.join(dir, 'hooks.json')), '教规矩那一轮就传 hook → 不挂, 等账上次数');

  console.log('\n[2] 第一次被纠正: 记一笔, 不催');
  const t1 = await save({ corrected: '又忘了放关闭按钮' });
  const e = L.read(dir);
  ok(e.length === 1 && e[0].slug === 'ui_close_button' && e[0].model === 'haiku-test' && e[0].what === '又忘了放关闭按钮', `记下 哪条 · 错在哪 · 哪个模型 (${JSON.stringify(e[0])})`);
  ok(!t1.includes('📕'), '第一次不催挂钩子');

  console.log('\n[3] 第二次被纠正: 到门槛, 回执请它给出触发');
  const t2 = await save({ corrected: '关闭按钮放到左边了' });
  ok(t2.includes('📕') && t2.includes("hook='<tool>:<regex>'"), '回执要它给 hook');

  console.log('\n[4] 带 hook: 程序写进 hooks.json, 我们的工具补前缀');
  const t3 = await save({ hook: 'Write,plugin_open:packages\\.local' });
  const hooks = JSON.parse(fs.readFileSync(path.join(dir, 'hooks.json'), 'utf8')).hooks;
  const h = hooks.find((x) => x.key === 'rule_ui_close_button');
  ok(h && h.trigger === 'Write,mcp__butler__plugin_open,Bash:packages\\.local' && h.from === 'ledger', `钩子写对 (${JSON.stringify(h)})`);
  ok(h && h.query.includes('关闭按钮'), '查询词取这条的 keywords');
  ok(t3.includes('🪝'), '回执说明已挂上');
  const t4 = await save({ corrected: '第三次' });
  ok(!t4.includes('📕'), '已挂钩子的不再催');

  console.log('\n[4b] 挂了钩子还被纠正到 redline_at(3)次: 程序用同一触发升成红线, 替代动作是这条规矩');
  const nid = g.resolve('ui_close_button');
  const rl = g.store.redline(nid);
  ok(t4.includes('🔴') && t4.includes(h.trigger), `回执说明已升红线 (${t4.slice(-160)})`);
  ok(rl && rl.trigger_pattern === h.trigger && rl.level === 'block' && rl.correct_action === '做的小工具右上角都放关闭按钮', `红线写对 (${JSON.stringify(rl)})`);
  const { matchRedlines } = require('../core/redline-guard');
  ok(matchRedlines(g.redlines(), 'Write', { file_path: 'C:\\Users\\x\\packages.local\\a.json' }).length === 1, '红线拦得住同类调用(Windows 路径也中)');
  const t4b = await save({ corrected: '第四次' });
  ok(!t4b.includes('🔴'), '已是红线的不再升');

  console.log('\n[5] 写坏的触发不挂, 回执说清怎么改');
  const t5 = await save({ hook: 'Write packages' });
  ok(t5.includes('Hook not attached'), '少冒号 → 退回');
  ok(L.normalizeTrigger('Bash:(') === null, '正则写坏 → 不挂');
  ok(L.normalizeTrigger('Edit:x') === 'Edit,Bash:x' && L.normalizeTrigger('Read:x') === 'Read:x', '写文件的触发自动补 Bash, 别的工具不补');

  console.log('\n[5b] 管回复内容的规矩: hook=none 记下不挂, 之后不再催, 也不算一次纠正');
  const ren = (k, v) => `${k}:${v.slug}`;
  const conf = { enabled: true, escalate_at: 2 };
  const nh = (a) => L.afterUpsert({ dir, a, r: { slug: 'reply_no_jargon' }, model: 'm', conf, render: ren });
  nh({ corrected: '又用了术语' });
  ok(nh({ corrected: '还是有术语' }).includes('main/rule_ledger_escalate'), '到门槛照常请它给触发');
  ok(fs.readFileSync(path.join(__dirname, '../core/config/main/rule_ledger_escalate.md'), 'utf8').includes("hook='none'"), '催挂文案给出 hook=none 这条路');
  const tn = nh({ hook: 'none' });
  ok(tn.includes('main/rule_ledger_no_hook') && L.saidNoHook(dir, 'reply_no_jargon'), '回执说明不挂, 账上记下');
  ok(!(JSON.parse(fs.readFileSync(path.join(dir, 'hooks.json'), 'utf8')).hooks || []).some((x) => x.key === 'rule_reply_no_jargon'), '没写进 hooks.json');
  ok(L.countFor(dir, 'reply_no_jargon') === 2, `不挂那笔不算纠正 (${L.countFor(dir, 'reply_no_jargon')})`);
  ok(!nh({ corrected: '第三次' }).includes('main/rule_ledger_escalate'), '答过 none 之后不再催');

  console.log('\n[6] 体检点名反复被纠正的');
  const d = g.doctor({ raw: true });
  const p = d.problems.find((x) => x.kind === 'rules corrected repeatedly');
  ok(p && p.sample[0].startsWith('ui_close_button ×4 (hooked)'), `体检报出 (${p && p.sample[0]})`);

  console.log('\n[7] 开关: core 出厂开, 行业版 / 企业版 / 教育版覆盖成关');
  const read = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
  ok(read('core/config/main/memory_ledger.json').enabled === true, 'core 出厂 enabled=true');
  // 12-01 推到行业版 / 企业版: 两版不再覆盖, 走 core 出厂(开); 教育版仍覆盖成关
  for (const v of ['industry', 'enterprise/server']) ok(!fs.existsSync(path.join(__dirname, '..', `${v}/config/main/memory_ledger.json`)), `${v} 不覆盖(随 core 开)`);
  ok(read('education/config/main/memory_ledger.json').enabled === false, 'education 覆盖 enabled=false');

  g.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${fail ? '❌' : '✅'} ${pass} 过 / ${fail} 挂`);
  process.exit(fail ? 1 : 0);
})();
