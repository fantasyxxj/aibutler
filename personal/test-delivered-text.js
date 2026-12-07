// test-delivered-text.js — the reply handed out is only the last step's words, like the Claude Code CLI result
// 运行: node test-delivered-text.js
require('./host-wiring');
const { deliveredText, BOOKKEEPING_TOOLS } = require('../core/agent/util');

let pass = 0, fail = 0;
const t = (name, ok, extra = '') => { if (ok) { pass++; console.log(`  ✅ ${name}${extra ? ' · ' + extra : ''}`); } else { fail++; console.error(`  ❌ ${name}${extra ? ' · ' + extra : ''}`); } };

const narr = '让我先查一下。';
const cur = `${narr}\n\n本周有 1 件预约。`;
t('有工具调用: 只交最后一步', deliveredText(cur, narr.length, 0) === '本周有 1 件预约。', JSON.stringify(deliveredText(cur, narr.length, 0)));
t('没有工具调用: 整段交, 去掉开头空白', deliveredText('\n\n\n只有一段', 0, 0) === '只有一段');
const hint = '接下来要用手机收验证码。';
t('最后一步只有按钮: 带上前一步的说明', deliveredText(`${hint}\n\n{{btn:接入 LINE}}`, hint.length, 0) === `${hint}\n\n{{btn:接入 LINE}}`);
const three = 'A 过程。B 说明。{{btn:x}}';
t('只带前一步, 不带更早的', deliveredText(three, 'A 过程。B 说明。'.length, 'A 过程。'.length) === 'B 说明。\n\n{{btn:x}}', JSON.stringify(deliveredText(three, 'A 过程。B 说明。'.length, 'A 过程。'.length)));
t('重试撤回后边界越界: 不交空回复', deliveredText('abc', 10, 5) === 'abc');
t('最后以工具调用收尾、没有新话: 交出过程那句, 不交空', deliveredText(narr, narr.length, 0) === narr);

// 记账类工具不切段(consume.js 遇到它不挪 segStart): 写完回复再存一笔, 回复仍是回复(12-05 老师考前总结被降成过程)
for (const n of ['mcp__butler__memory_upsert', 'mcp__butler__memory_write', 'mcp__butler__memory_touch', 'mcp__butler__task', 'mcp__butler__reminder'])
  t(`${n.replace('mcp__butler__', '')} 是记账工具`, BOOKKEEPING_TOOLS.test(n));
for (const n of ['mcp__butler__memory_query', 'mcp__butler__memory_section', 'mcp__butler__plugin_open', 'Bash', 'mcp__butler__send_message', 'mcp__butler__task_x'])
  t(`${n.replace('mcp__butler__', '')} 不是记账工具(带回信息或对外动作, 照旧切段)`, !BOOKKEEPING_TOOLS.test(n));
const summary = '三、明天考场提醒 ……今晚就到这里。{{btn:晚安，明天加油}}';
t('回复后只调了记账工具: 整份回复照交', deliveredText(summary, 0, 0) === summary);

console.log(`\n${fail ? '❌' : '✅'} test-delivered-text: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
