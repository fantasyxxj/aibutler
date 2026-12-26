// test-reaction-gate.js — 用户反应: 真人回合首查要带 reaction, 漏填打回一次, 一回合记一条账。
// 跑法: node personal/test-reaction-gate.js
require('./host-wiring');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { check } = require('../core/memory-v2/reaction-gate');
const { cfg } = require('../core/host');

let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reaction-'));
const agent = { memoryDir: dir, model: 'grok-test', _turnSourceKind: 'user', _turnSeq: 1, _turnUserText: '你说的都是废话' };
const rows = () => { try { return fs.readFileSync(path.join(dir, 'reactions.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse); } catch (_) { return []; } };

console.log('\n[1] 真人回合带了 reaction → 放行并记账');
ok(check(agent, 'unhappy', cfg) === null, '带合法值放行');
ok(rows().length === 1 && rows()[0].reaction === 'unhappy' && rows()[0].model === 'grok-test', '记一条: reaction + model');
ok(rows()[0].said === '你说的都是废话', '账里带对方原话(事后对答案用)');
ok(check(agent, undefined, cfg) === null, '同回合后面的查询不再要求');
ok(rows().length === 1, '一回合只记一条');

console.log('\n[2] 漏填 → 打回一次, 再漏就放行并记 missing');
agent._turnSeq = 2;
const r = check(agent, undefined, cfg);
ok(typeof r === 'string' && r.includes('reaction') && !r.includes('{{'), '🔴 第一次漏填打回, 文案占位已填');
ok(check(agent, '', cfg) === null, '第二次照样放行(不是不让干活)');
ok(rows().length === 2 && rows()[1].reaction === 'missing', '记 missing, 体检能数出漏填');

console.log('\n[3] 填了不存在的值 → 打回并点名');
agent._turnSeq = 3;
const bad = check(agent, 'angry', cfg);
ok(typeof bad === 'string' && bad.includes('angry'), '点出填错的值');
ok(check(agent, 'Corrected ', cfg) === null && rows()[2].reaction === 'corrected', '大小写、空格容错');

console.log('\n[4] 不是真人回合 → 不要求');
agent._turnSeq = 4; agent._turnSourceKind = 'auto';
ok(check(agent, undefined, cfg) === null, 'auto 轮放行');
ok(rows().length === 3, 'auto 轮不记账');
ok(check(null, undefined, cfg) === null, '没有 agent(离线工具)放行');

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
