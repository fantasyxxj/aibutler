// test-llm-primitive.js — 插件原语 llm(core/primitive-llm.js + core/llm-oneshot.js 的纯函数)。跑法: node test-llm-primitive.js
// 守: 档位只认声明 · 只给人按且不通知 · 入参限长 · 每包限频 · 没有 ctx.llm 时如实说 · 档位到型号的映射 · 多轮压成一条。
'use strict';

require('./host-wiring');
const commands = require('../core/commands.js');
const prim = require('../core/primitive-llm.js');
const oneshot = require('../core/llm-oneshot.js');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ✓ ${m}`); } else { fail++; console.log(`  ✗ ${m}`); } };

(async () => {
  console.log('\n[登记] 档位只认声明 · 只给人按 · 默认不通知');
  commands.pkgCommandsReset();
  const r = commands.registerPackageCommands('talk', {
    next: { primitive: 'llm', tier: 'fast', ai: true, notify_ai: undefined },
    deep: { primitive: 'llm', tier: 'standard' },
    bad: { primitive: 'llm', tier: 'opus' },
  });
  ok(r.added.includes('talk.next') && r.added.includes('talk.deep'), 'fast / standard 两档都收');
  ok(r.rejected.some((x) => x.name === 'bad'), '🔴 认不出的档(opus)登记时就拒');
  const d = commands.catalog()['talk.next'];
  ok(d.ai === false, '🔴 包写了 ai:true 也只给人按');
  ok(commands.notifyAi('talk.next') === false, '生成结果不叫醒人格');
  ok(commands.aiCommands('talk').length === 0, 'plugin_find 列不出它');

  console.log('\n[执行] 入参 · 回执 · 档位来自声明');
  let seen = null;
  const ctx = { llm: async (q) => { seen = q; return { ok: true, text: 'こんにちは', model: 'm-fast' }; } };
  let x = await commands.run('talk.next', { system: '日本語で', messages: [{ role: 'user', content: 'hi' }], tier: 'standard' }, ctx);
  ok(x.ok && x.data.text === 'こんにちは' && x.message === '', '回执 data.text, message 为空(不进对话)');
  ok(seen.tier === 'fast', '🔴 界面传 tier:standard 不算数, 用声明的 fast');
  ok(seen.pkg === 'talk' && seen.system === '日本語で' && seen.maxTokens === 1024, 'pkg / system / 默认输出上限交给宿主');
  x = await commands.run('talk.deep', { text: 'こんにちは' }, ctx);
  ok(x.ok && seen.tier === 'standard' && seen.messages[0].role === 'user', 'text 简写 = 一条 user; standard 档照声明');
  x = await commands.run('talk.next', { messages: [] }, ctx);
  ok(!x.ok && x.code === 'bad_param', '空 messages 拒');
  x = await commands.run('talk.next', { messages: [{ role: 'system', content: 'x' }] }, ctx);
  ok(!x.ok && x.code === 'bad_param', 'role 只认 user / assistant');
  x = await commands.run('talk.next', { messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }] }, ctx);
  ok(!x.ok && x.code === 'bad_param', '最后一条得是 user');
  x = await commands.run('talk.next', { text: 'a'.repeat(30000) }, ctx);
  ok(!x.ok && x.code === 'bad_param', '超长拒');
  x = await commands.run('talk.next', { text: 'hi', max_tokens: 99999 }, ctx);
  ok(x.ok && seen.maxTokens === 1024, 'max_tokens 封顶 1024');
  x = await commands.run('talk.next', { text: 'hi' }, {});
  ok(!x.ok && x.code === 'no_llm', '没有 ctx.llm(人格 plugin_call / 行业版)如实说借不到');
  x = await commands.run('talk.next', { text: 'hi' }, { llm: async () => ({ ok: false, code: 'not_allowed', message: '用户没有允许' }) });
  ok(!x.ok && x.code === 'not_allowed' && /用户没有允许/.test(x.message), '宿主拒了原样带回');

  console.log('\n[限频] 每包每分钟上限');
  prim._resetRate();
  let last;
  for (let i = 0; i <= prim.PER_MINUTE; i++) last = await commands.run('talk.next', { text: 'hi' }, ctx);
  ok(!last.ok && last.code === 'rate_limited', `第 ${prim.PER_MINUTE + 1} 次拒`);
  prim._resetRate();

  console.log('\n[llm-oneshot] 型号与提示');
  ok(oneshot.modelFor({ accessMode: 'subscription' }, 'claude-code', 'fast') === 'haiku', '订阅 + CC: fast → haiku');
  ok(oneshot.modelFor({ accessMode: 'subscription' }, 'claude-code', 'standard') === 'sonnet', '订阅 + CC: standard → sonnet');
  ok(/^chatgpt\//.test(oneshot.modelFor({ accessMode: 'chatgpt', preferredModel: 'gpt-5' }, 'butler', 'fast')), 'ChatGPT 订阅用人格自己的型号');
  ok(oneshot.promptOf([{ role: 'user', content: 'hi' }]) === 'hi', '单条原样');
  const p = oneshot.promptOf([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }]);
  ok(/\[user\]\na[\s\S]*\[assistant\]\nb[\s\S]*\[user\]\nc/.test(p), '多轮按顺序压成一条');

  commands.pkgCommandsReset();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
