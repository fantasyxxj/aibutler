// test-memory-params.js — 记忆的参数与说明文字能调、能热更新(1.3.11 增补)。
// 跑法: node personal/test-memory-params.js
//
// 锁住五件事:
//   [1] 召回带时间由调参表 recall_show_time 开关, 文案模板来自 main/memory_query_output.json
//   [2] 做法位由调参表 rule_slots 定条数, 0 = 关
//   [3] 调参三层: 出厂 ← 热更新推下来的 rules-update/live/main/memory_tuning.json ← 本机覆盖
//   [4] 规矩热更新白名单收 main/memory_*.json
//   [5] 记忆工具的说明文字全在 main/memory_tool_text.json, 代码里不再写死; 写入提示可被 main/memory_messages.json 盖过
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { MemoryGraphV2 } = require('../core/memory-v2');
const { reloadTuning, setDataDir, tune } = require('../core/memory-v2/tuning');
const { recallTime } = require('../core/memory-v2/recall-time');
const { ruleSlots } = require('../core/memory-v2/rule-slots');
const { cfg } = require('../core/host');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-mem-params-'));
const g = new MemoryGraphV2(dir);
let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };
const setOv = (o) => { fs.writeFileSync(path.join(dir, 'memory-tuning.json'), JSON.stringify(o)); reloadTuning(); };
setDataDir(dir);

console.log('\n[1] 召回带时间');
const r1 = g.upsert({ slug: 'user_commute', type: 'user', keywords: 'commute subway', claim: 'The user takes the subway to work' });
const T = cfg.json('main/memory_query_output');
ok(tune('recall_show_time') === 1, '出厂默认开');
ok(/🕒 written \d{4}-\d{2}-\d{2}/.test(recallTime(g, r1.id, null, T)), '开着时带写入日期');
ok(/happened 2026-12-25/.test(recallTime(g, r1.id, '2026-12-25', T)), '有发生日期就一起带');
setOv({ recall_show_time: 0 });
ok(recallTime(g, r1.id, '2026-12-25', T) === '', '🔴 本机覆盖写 0 就不带');
setOv({});

console.log('\n[2] 做法位');
g.upsert({ slug: 'feedback_quote_cc_finance', type: 'feedback', keywords: 'quote email cc finance', claim: 'Quote emails cc the finance team' });
ok(tune('rule_slots') === 0 && ruleSlots(g, 'quote email').length === 0, '出厂默认 0 = 关');
setOv({ rule_slots: 2 });
ok(ruleSlots(g, 'quote email').some((r) => r.slug === 'feedback_quote_cc_finance'), '🔴 写 2 就把教过的做法单列出来');
setOv({});

console.log('\n[3] 调参三层');
const live = path.join(dir, 'rules-update', 'live', 'main');
fs.mkdirSync(live, { recursive: true });
fs.writeFileSync(path.join(live, 'memory_tuning.json'), JSON.stringify({ graph_slots: 1, rule_slots: 3 }));
reloadTuning();
ok(tune('graph_slots') === 1 && tune('rule_slots') === 3, '🔴 热更新推下来的默认值盖过出厂');
setOv({ rule_slots: 0 });
ok(tune('rule_slots') === 0 && tune('graph_slots') === 1, '本机覆盖再盖过热更新, 没写的键照热更新');
fs.rmSync(path.join(dir, 'rules-update'), { recursive: true, force: true });
setOv({});
ok(tune('graph_slots') === 2, '热更新那份撤掉就回到出厂');

console.log('\n[4] 热更新白名单');
const { ALLOWED } = require('../core/rules-update');
ok(ALLOWED.test('main/memory_tuning.json') && ALLOWED.test('main/memory_tool_text.json') && ALLOWED.test('main/memory_messages.json'), '收 main/memory_*.json');
ok(!ALLOWED.test('main/compact_templates.json') && !ALLOWED.test('../core/x.json'), '别的 json 和越界路径照旧不收');

console.log('\n[5] 说明文字在配置里');
const src = fs.readFileSync(path.join(__dirname, '../core/memory-tools-v2.js'), 'utf8');
ok(!/\.describe\(\s*['"`]/.test(src), '🔴 memory-tools-v2.js 里没有写死的参数说明');
const TT = cfg.json('main/memory_tool_text');
ok(Object.keys(TT.desc || {}).length >= 7 && Object.keys(TT.params || {}).length >= 40, '7 个工具说明、40 条参数说明都在 memory_tool_text.json');
ok(/how your work is to be done/.test(TT.params['memory_upsert.type'] || ''), 'memory_upsert 的 type 说明是新写法(规矩按「讲的是怎么做活」定)');
const M = require('../core/memory-v2/messages');
const key = Object.keys(M.MESSAGES).find((k) => typeof M.MESSAGES[k] === 'string');
ok(M.msg(key, {}) !== '' && !/missing message key/.test(M.msg(key, {})), '没覆盖时用代码里的默认文案');

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${fail ? '💥' : '✅'} test-memory-params: ${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
