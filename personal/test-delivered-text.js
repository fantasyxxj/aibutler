// test-delivered-text.js — the reply handed out is only the last step's words, like the Claude Code CLI result
// 运行: node test-delivered-text.js
require('./host-wiring');
const fs = require('fs'), path = require('path');
const { deliveredText, replyPlan, isFormattedSeg, SHORT_TAIL_CHARS, BOOKKEEPING_TOOLS, NON_BOUNDARY_TOOLS } = require('../core/agent/util');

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
for (const n of ['mcp__butler__memory_query', 'mcp__butler__memory_section', 'Bash', 'mcp__butler__send_message', 'mcp__butler__task_x'])
  t(`${n.replace('mcp__butler__', '')} 不是记账工具(带回信息或对外动作, 照旧切段)`, !BOOKKEEPING_TOOLS.test(n));

// Not a paragraph boundary = bookkeeping tools + plugin_open (the panel is itself the reply; the line before it, "the form is open", is also an answer). Both tool-name versions are recognized
for (const n of ['mcp__butler__memory_upsert', 'mcp__butler__task', 'mcp__butler__plugin_open', 'plugin_open'])
  t(`${n} 不是段落边界`, NON_BOUNDARY_TOOLS.test(n));
for (const n of ['mcp__butler__memory_query', 'mcp__butler__plugin_find', 'mcp__butler__plugin_call', 'Bash', 'mcp__butler__plugin_open_x', 'mcp__butler__task_x'])
  t(`${n} 照旧是段落边界`, !NON_BOUNDARY_TOOLS.test(n));
const src = fs.readFileSync(path.join(__dirname, '../core/agent/consume.js'), 'utf8');
t('consume.js 切段用 NON_BOUNDARY_TOOLS, onTool 带 boundary/keep, onResult 带 withPrev(两版屏幕照内核判)',
  /NON_BOUNDARY_TOOLS\.test\(b\.name/.test(src) && /'onTool', \{[^}]*boundary, keep \}/.test(src) && /'onResult', \{ finalText, interrupted, withPrev \}/.test(src)
  && /isFormattedSeg\(this\._cur\.slice/.test(src) && /deliveredText\(this\._cur, this\._segStart, this\._prevSegStart, this\._keptSegs\)/.test(src));

// Short tail: the last segment, controls stripped, is ≤ SHORT_TAIL_CHARS chars and the previous segment is longer than it — the answer is in the previous segment, deliver both together (12-11: the time only "Done." was delivered)
const ans = '现在 12:11, 下载文件夹里一共 44 个文件, 最大的是 setup.dmg。';
const done = `${ans}\n\nDone.`;
t('短收尾 Done.: 带上前一段的答案', deliveredText(done, ans.length, 0) === done, JSON.stringify(deliveredText(done, ans.length, 0)));
t('短收尾: replyPlan.withPrev = true', replyPlan(done, ans.length, 0).withPrev === true);
const longTail = `让我先查一下。\n\n${'本周一共有三件预约, 分别在周二上午、周四下午和周六晚上, 都已确认。'}`;
t('最后一段够长(> SHORT_TAIL_CHARS): 只交最后一段', deliveredText(longTail, '让我先查一下。'.length, 0) === '本周一共有三件预约, 分别在周二上午、周四下午和周六晚上, 都已确认。' && !replyPlan(longTail, '让我先查一下。'.length, 0).withPrev);
const shortBoth = '查一下。\n\n有 3 件预约, 都在周末。';
t('最后一段短但前一段更短(纯过程): 只交最后一段', deliveredText(shortBoth, '查一下。'.length, 0) === '有 3 件预约, 都在周末。');
const ctl = `${ans}\n\n{{btn:好}} {{btn:再查}}`;
t('最后一段只有控件: withPrev = true, 带上前一段', replyPlan(ctl, ans.length, 0).withPrev === true && deliveredText(ctl, ans.length, 0) === ctl);
t('没有工具调用: withPrev = false', replyPlan('只有一段', 0, 0).withPrev === false);
const edge = 'x'.repeat(SHORT_TAIL_CHARS);
t('阈值按控件拿掉后的字数算: 正好 SHORT_TAIL_CHARS 字仍算短', replyPlan(`${ans}\n\n${edge}{{btn:好}}`, ans.length, 0).withPrev === true && !replyPlan(`${ans}\n\n${edge}x`, ans.length, 0).withPrev);

const summary = '三、明天考场提醒 ……今晚就到这里。{{btn:晚安，明天加油}}';
t('回复后只调了记账工具: 整份回复照交', deliveredText(summary, 0, 0) === summary);

// A formatted segment (table/list/chart/control) written before a tool call is also a result; deliver it, don't grey it out (the author 12-11: an item-by-item progress report's intermediate results)
t('Markdown 列表算格式', isFormattedSeg('第一项查完:\n- 配置正常\n- 端口 8080'));
t('有序列表算格式', isFormattedSeg('1. 配置正常\n2. 测试通过'));
t('表格算格式', isFormattedSeg('| 项 | 结果 |\n|---|---|\n| 配置 | 正常 |'));
t('svg / mermaid 图算格式', isFormattedSeg('```svg\n<svg></svg>\n```') && isFormattedSeg('```mermaid\ngraph TD\n```'));
t('控件算格式', isFormattedSeg('选一个 {{btn:好}}') && isFormattedSeg('{{pick:a|b}}'));
t('纯文字「第一、第二」不算', !isFormattedSeg('第一项配置正常, 第二项测试通过, 再看第三项。'));
t('代码块里的「- 」「|」行不算', !isFormattedSeg('跑一下:\n```\n- a\n| x | y |\n|---|---|\n```'));
t('分隔线 --- 和 *强调* 不算', !isFormattedSeg('看下\n---\n*注意*这里'));
const p1 = '第 1 项:\n- 配置正常', p2 = '再查第 2 项。', fin = '全部查完, 第 2 项也正常。';
const multi = `${p1}\n\n${p2}\n\n${fin}`;
const a2 = p1.length + 2, a3 = a2 + p2.length + 2;
t('工具前带格式的段排在最终回复前一起交, 纯文字过程段不交',
  deliveredText(multi, a3, a2, [[0, p1.length]]) === `${p1}\n\n${fin}`, JSON.stringify(deliveredText(multi, a3, a2, [[0, p1.length]])));
const shortFin = `${p1}\n\n${ans}\n\nDone.`, b2 = p1.length + 2, b3 = b2 + ans.length + 2;
t('格式段 + 短收尾带前一段: 三段都交、不重复',
  deliveredText(shortFin, b3, b2, [[0, p1.length]]) === shortFin, JSON.stringify(deliveredText(shortFin, b3, b2, [[0, p1.length]])));
t('前一段本身是格式段又被 withPrev 带上: 只出现一次',
  deliveredText(`${p1}\n\nDone.`, p1.length + 2, 0, [[0, p1.length]]) === `${p1}\n\nDone.`);
const r = fs.readFileSync(path.join(__dirname, 'renderer/renderer.js'), 'utf8'), ib = fs.readFileSync(path.join(__dirname, '../industry/app/renderer/renderer.js'), 'utf8');
t('两版屏幕按 onTool 的 keep 不退灰', /tool && tool\.keep/.test(r) && /demoteToNarration\(t\.keep\)/.test(ib));

console.log(`\n${fail ? '❌' : '✅'} test-delivered-text: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
