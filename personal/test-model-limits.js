// 人格 AI 页的两样: 上下文上限的写法换算 / 查表, 思考开关的实测判定。不起 electron。
'use strict';
const { parseTokens, fmtTokens, limitOf } = require('../core/window-limit');
const { probeThinking, skipReason } = require('../core/thinking-probe');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const eq = (a, b, m) => ok(Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b), `${m}${Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b) ? '' : ` (得到 ${JSON.stringify(a)}, 要 ${JSON.stringify(b)})`}`);

console.log('\n[上下文上限: 写法换算]');
eq(parseTokens('1M'), 1000000, '1M');
eq(parseTokens('200K'), 200000, '200K');
eq(parseTokens('200kb'), 200000, '200kb 的 B 容忍, 按 token 算');
eq(parseTokens('1.5m'), 1500000, '1.5m');
eq(parseTokens(' 128,000 '), 128000, '带逗号空格的纯数字');
eq(parseTokens(''), null, '空 = 删掉, 回到默认判定');
ok(Number.isNaN(parseTokens('abc')), '认不出 → NaN');
ok(Number.isNaN(parseTokens('5')), '小得离谱(5 token) → NaN');
eq(fmtTokens(1000000), '1M', '显示 1M');
eq(fmtTokens(200000), '200K', '显示 200K');
eq(fmtTokens(131072), '131072', '不整的原样显示');

console.log('\n[上下文上限: 查表]');
const t = { nova: { 'deepseek-v41-flash': 1000000 }, wucur: { 'compat/glm-5': 128000 }, 'claude-x': 500000 };
eq(limitOf(t, 'nova', 'deepseek-v41-flash'), 1000000, '凭据下原名');
eq(limitOf(t, 'nova', 'compat/deepseek-v41-flash'), 1000000, '带协议前缀的型号也认原名');
eq(limitOf(t, 'wucur', 'glm-5'), 128000, '表里是旧的带前缀写法也认');
eq(limitOf(t, '', 'claude-x'), 500000, '订阅(没凭据)查顶层');
eq(limitOf(t, 'nova', 'nova-pro'), null, '没填 → null');

console.log('\n[思考开关: 不用测就不露的]');
eq(skipReason({ accessMode: 'subscription', model: 'claude-opus-5-5' }), 'cc', '订阅走 cc 引擎');
eq(skipReason({ accessMode: 'api', model: 'claude-haiku-5-5' }), 'adaptive', '新一代 Claude 自己按需想');
eq(skipReason({ accessMode: 'api', model: 'claude-sonnet-4-6' }), 'adaptive', 'sonnet 4.6 也算');
eq(skipReason({ accessMode: 'api', model: 'claude-haiku-4-5-20251001' }), '', '老 Claude 要测');
eq(skipReason({ accessMode: 'api', model: 'deepseek-v41-flash' }), '', '第三方要测');

// 假服务端: think(body) 决定这次回多少思考 token
function fakeChat(think) {
  const calls = [];
  const f = async (url, init) => {
    const body = JSON.parse(init.body); calls.push(body);
    const n = think(body);
    return new Response(JSON.stringify({ choices: [{ message: { content: '4.8' } }], usage: { completion_tokens_details: { reasoning_tokens: n } } }), { status: 200 });
  };
  f.calls = calls; return f;
}

(async () => {
  console.log('\n[思考开关: 实测判定]');
  {
    // nova 的样子: 默认不想, 只认 chat_template_kwargs
    const f = fakeChat((b) => (b.chat_template_kwargs && b.chat_template_kwargs.thinking ? 80 : 0));
    const r = await probeThinking({ family: 'compat', url: 'http://x/v1/chat/completions', key: 'k', id: 'm', fetchImpl: f });
    eq([r.show, r.default, r.style], [true, 'off', 'template'], '默认不想 + 模板参数能开 → 露开关, 写法 template');
  }
  {
    // opencode 那种: 默认想, reasoning_effort=low 能压到 0
    const f = fakeChat((b) => (b.reasoning_effort === 'low' ? 0 : 300));
    const r = await probeThinking({ family: 'compat', url: 'http://x', key: 'k', id: 'm', fetchImpl: f });
    eq([r.show, r.default, r.style], [true, 'on', 'effort'], '默认想 + effort 能关 → 露开关, 写法 effort');
  }
  {
    // 智谱那种: 怎么都在想
    const f = fakeChat(() => 200);
    const r = await probeThinking({ family: 'compat', url: 'http://x', key: 'k', id: 'm', fetchImpl: f });
    eq([r.show, r.default, r.reason], [false, 'on', 'no_effect'], '参数扳不动 → 不露');
  }
  {
    const f = async () => new Response('nope', { status: 401 });
    const r = await probeThinking({ family: 'compat', url: 'http://x', key: 'k', id: 'm', fetchImpl: f });
    eq([r.ok, r.reason, r.status], [false, 'request_failed', 401], '请求失败 → ok:false(不缓存, 下次再测)');
  }
  {
    const r = await probeThinking({ family: 'openai', url: 'http://x', key: 'k', id: 'm', fetchImpl: fakeChat(() => 0) });
    eq([r.show, r.reason], [false, 'protocol'], '没有可试写法的协议 → 不露');
  }
  console.log(`\n${fail ? '❌' : '✅'} test-model-limits: ${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
