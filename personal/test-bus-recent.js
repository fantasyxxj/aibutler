// bus 回信直通(core/bus-recent.js + personal/plugins/bothub-native.js): 我 30 分钟内给对方发过, 对方的回信不攒批、立即唤醒。
// 这里只测记账 —— 谁发给谁、多久之内算数; 收件那头把 debounce 改成 immediate 的接线看 bothub-native.js 的 sentWithin 调用。
'use strict';
const fs = require('fs');
const path = require('path');
const recent = require('../core/bus-recent');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const MIN = 60 * 1000, WIN = 30 * MIN, T0 = 1_000_000_000_000;

recent._reset();
recent.noteSent('agent-me', 'agent-teacher2', T0);
ok(recent.sentWithin('agent-me', 'agent-teacher2', WIN, T0 + 29 * MIN), '29 分钟后对方回信: 算直通');
ok(!recent.sentWithin('agent-me', 'agent-teacher2', WIN, T0 + 31 * MIN), '31 分钟后: 不算, 照常攒批');
ok(!recent.sentWithin('agent-me', 'agent-other', WIN, T0 + MIN), '没发过的人: 不算');
ok(!recent.sentWithin('agent-teacher2', 'agent-me', WIN, T0 + MIN), '方向不能反: 对方发给我不等于我发给过对方');
recent.noteSent('agent-me', ' agent-teacher2 ', T0 + 40 * MIN);
ok(recent.sentWithin('agent-me', 'agent-teacher2', WIN, T0 + 50 * MIN), '再发一次刷新时间, 名字两头空格不影响');
recent.noteSent('', 'x'); recent.noteSent('a', '');
ok(!recent.sentWithin('', 'x', WIN) && !recent.sentWithin('a', '', WIN), '缺发件人或收件人不记');

const native = fs.readFileSync(path.join(__dirname, 'plugins', 'bothub-native.js'), 'utf8');
ok(/c === 'debounce' && recent\.sentWithin\(ep\.agent, m\.from_agent, WAKE_FILTER\.replyWindowMs\)/.test(native) && /c = 'immediate'/.test(native),
  '收件那头只把攒批档改成立即(静默档 [ACK]/[REPLY] 不动)');
ok(/replyWindowMs: 30 \* 60 \* 1000/.test(native), '窗口 30 分钟');
const bus = fs.readFileSync(path.join(__dirname, '..', 'core', 'bus.js'), 'utf8');
ok(/require\('\.\/bus-recent'\)\.noteSent\(this\.agent, String\(to\)\.trim\(\)\)/.test(bus), '发件那头每次发都记一笔');

console.log(`\n结果: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
