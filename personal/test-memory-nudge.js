// test-memory-nudge.js — 动态记忆提醒: 有沉淀特征却零 memory_* → 下一条真人消息前 prepend 提醒。
// 跑: node test-memory-nudge.js
require('./host-wiring');   // 个人版宿主接线: 直接 require core 模块的进程都得先接
const fs = require('fs');
const os = require('os');
const path = require('path');
const cfg = require('./config-loader');
const { Butler } = require('../core/agent');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS ' + m); } else { fail++; console.log('  FAIL ' + m); } };

// 不起流: 直接拿实例调纯判定/取用方法(不碰 submit 的 SDK 路径)
const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-nudge-'));
const b = new Butler(tmpHome, { name: '测试人格' });

console.log('=== T1: 不看原话字面 —— 说了「不对」「记住」也不按词发提醒 ===');
for (const s of ['这里不对，改回去', '记住这个规矩', '30dae0f0 这个「提交」是什么？']) {
  b._turnsSinceMemoryOp = 0; b._memoryNudgeStreak = 0; b._turnMemoryOps = 0; b._turnMemoryWrites = 0; b._turnUserText = s;
  b._evalMemoryNudge();
  ok(b._takeMemoryNudge('user') === '', `不按字面提醒: 「${s}」`);
}

console.log('=== T6: 配置里没有词表 ===');
const c = cfg.json('main/memory_nudge');
ok(!('patterns' in c) && !('template' in c), 'memory_nudge.json 不再有 patterns / template');
ok(!/memory_append/.test(c.streak_template), '🔴 streak_template 没写死已撤的 memory_append');

// 第三格: 平静的技术讨论 —— 撞不上情绪词表, 也够不着 force_sediment 的外部来源判据。
// 判据换成「连续几个真人回合零 memory_*」, 这个维度才和"有没有漏存"直接相关
// (idle 时长和 ctx 胖瘦都不是: 讨论进行中 idle 恒为 0, 而刚压完的会话可以很瘦却已经定了三件事)。
const TH = Number(c.streak_threshold);
const quiet = (n) => { for (let i = 0; i < n; i++) { b._turnMemoryOps = 0; b._turnMemoryWrites = 0; b._turnUserText = '那这里改成按轮数算'; b._evalMemoryNudge(); } };
const reset = () => { b._turnsSinceMemoryOp = 0; b._memoryNudgeStreak = 0; b._turnMemoryOps = 0; b._turnMemoryWrites = 0; };

console.log('=== T8: 连续零 memory_* 的平静讨论 ===');
ok(Number.isInteger(TH) && TH > 0, `streak_threshold 是正整数(${TH})`);
ok(typeof c.streak_template === 'string' && c.streak_template.includes('{n}'), 'streak_template 有 {n} 占位');
// 🔴 作者 9-12 原话「没形成更要存啊, 没形成的, 下次肯定要讨论的」—— 没定论的那半必须写进模板,
// 只说"存结论"会让人格把讨论到一半的中间状态默认排除在外, 而那恰恰是清空后唯一找不回的东西。
ok(/provisional/.test(c.streak_template), '🔴 streak_template 交代了没定论的怎么存(provisional)');
ok(!/memory_append/.test(c.streak_template), '🔴 streak_template 没写死已撤的 memory_append');

reset(); quiet(TH - 1);
ok(b._memoryNudgeStreak === 0, `差一轮到阈值不挂(${TH - 1}/${TH})`);
quiet(1);
ok(b._memoryNudgeStreak === TH, `满 ${TH} 轮挂上`);

console.log('=== T9: 只有真写库才清零, 查不算 ===');
reset(); quiet(TH - 1);
b._turnMemoryOps = 1; b._turnMemoryWrites = 1; b._turnUserText = '那这条存一下'; b._evalMemoryNudge();
ok(b._turnsSinceMemoryOp === 0, 'memory_upsert/write → 计数清零');
ok(b._memoryNudgeStreak === 0, '清零后不挂');

// 🔴 这一条是整个机制的命门。查记忆是每轮必做的动作(硬规矩 1), 所以 _turnMemoryOps 几乎轮轮非零 ——
// 拿它当判据的话连续计数永远数不到 1, 提醒一次都发不出来, 而代码看上去完全正常。
// 漏存真正的样子就是【查了一堆、一条没存】: 2026-09-12 活样本, 一整程十几次 query、零 upsert。
reset();
for (let i = 0; i < TH; i++) { b._turnMemoryOps = 9; b._turnMemoryWrites = 0; b._turnUserText = '再查查看'; b._evalMemoryNudge(); }
ok(b._turnsSinceMemoryOp === TH, '🔴 查了一堆但一条没存 → 计数照常涨');
ok(b._memoryNudgeStreak === TH, '🔴 查了一堆但一条没存 → 照样催');

console.log('=== T10: auto 轮不参与计数 ===');
reset(); quiet(TH - 1);
const before = b._turnsSinceMemoryOp;
b._turnMemoryOps = 0; b._turnUserText = null; b._evalMemoryNudge();
ok(b._turnsSinceMemoryOp === before, 'auto 轮(心跳/唤醒/沉淀)不推进计数');

console.log('=== T12: streak 提醒的注入 ===');
reset(); quiet(TH);
ok(b._takeMemoryNudge('auto') === '', 'auto 轮不注入');
const inj = b._takeMemoryNudge('user');
ok(inj.includes(String(TH)), `注入文本带上了轮数(${TH})`);
ok(inj.includes('memory_upsert'), '给了可执行动作');
ok(inj.endsWith('\n\n'), '与正文之间留空行');
ok(b._memoryNudgeStreak === 0, '注入后标志清空(一次性)');
// 🔴 送出去才清零: 不清的话下一轮计数仍在阈值之上, 会变成每轮都催 —— 催成背景噪音就等于没催。
ok(b._turnsSinceMemoryOp === 0, '🔴 注入后连续计数归零, 不会每轮复发');
ok(b._takeMemoryNudge('user') === '', '不重复注入');

console.log('=== T13: 一键关 ===');
ok(c.streak_enabled === true, '当前默认开启');
const saved = c.streak_enabled;
c.streak_enabled = false;
reset(); quiet(TH + 2);
ok(b._memoryNudgeStreak === 0, 'streak_enabled=false 时不挂');
c.streak_enabled = saved;

console.log(`\n结果: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
