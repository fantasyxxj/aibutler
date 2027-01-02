// 思考开关: options.thinking 按协议译成请求参数, setThinking 运行中换、下一次请求生效。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../dist/index.js';
import { lockedReasoning, thinkingOptions } from '../dist/providers/thinking.js';
import { anthropicStep, fakeFetch, userMsg, queue, GATEWAY_ENV } from './helpers.mjs';

// OpenAI Chat Completions 的一步流式回复(只回一句话)
function chatStep(text) {
  const chunk = (delta, finish = null) => `data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'x', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  return chunk({ role: 'assistant', content: text }) + chunk({}, 'stop')
    + `data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'x', choices: [], usage: { prompt_tokens: 5, completion_tokens: 2 } })}\n\n` + 'data: [DONE]\n\n';
}

async function untilResult(q) {
  for (;;) { const { value, done } = await q.next(); if (done || value.type === 'result') return; }
}

test('映射: 各协议的开/关写法, 不认识的组合不发', () => {
  assert.deepEqual(thinkingOptions('compat', { mode: 'on', style: 'template' }), { compat: { chat_template_kwargs: { thinking: true, enable_thinking: true } } });
  assert.deepEqual(thinkingOptions('compat', { mode: 'off', style: 'template' }), { compat: { chat_template_kwargs: { thinking: false, enable_thinking: false } } });
  assert.deepEqual(thinkingOptions('compat', { mode: 'on', style: 'effort' }), { compat: { reasoningEffort: 'high' } });
  assert.equal(thinkingOptions('anthropic', { mode: 'off' }).anthropic.thinking.type, 'disabled');
  assert.equal(thinkingOptions('anthropic', { mode: 'on' }).anthropic.thinking.type, 'enabled');
  assert.equal(thinkingOptions('compat', { mode: 'on' }), undefined, '没测出写法 → 不发');
  assert.equal(thinkingOptions('compat', { style: 'template' }), undefined, '没开没关 → 跟随服务端默认');
  assert.equal(thinkingOptions('deepseek', { mode: 'on', style: 'template' }), undefined);
});

test('compat: chat_template_kwargs 进请求体, setThinking 下一轮换掉, null 回到不发', async () => {
  const f = fakeFetch([chatStep('一'), chatStep('二'), chatStep('三')]);
  const p = queue();
  const q = query({ prompt: p, options: { model: 'compat/deepseek-v41-flash', env: { OPENAI_BASE_URL: 'http://gw.test/v1', OPENAI_API_KEY: 'k' }, fetch: f, systemPrompt: 'SYS',
    thinking: { mode: 'on', style: 'template' } } });
  p.push(userMsg('a')); await untilResult(q);
  assert.deepEqual(f.calls[0].body.chat_template_kwargs, { thinking: true, enable_thinking: true });
  await q.setThinking({ mode: 'off', style: 'template' });
  p.push(userMsg('b')); await untilResult(q);
  assert.deepEqual(f.calls[1].body.chat_template_kwargs, { thinking: false, enable_thinking: false });
  await q.setThinking(null);
  p.push(userMsg('c')); await untilResult(q);
  assert.equal(f.calls[2].body.chat_template_kwargs, undefined);
  p.close();
});

test('官网表 efforts 压过内置兜底，从最低档起', () => {
  assert.deepEqual(lockedReasoning('compat/grok-4.7', 'compat', ['none', 'low']), { compat: { reasoningEffort: 'none' } });
  assert.deepEqual(lockedReasoning('openai/gpt-6.2-sol', 'openai', ['minimal', 'low'], 1), { openai: { reasoningEffort: 'low' } });
});

test('最低档: Grok 认 none 才发 none，否则 low；GPT 认 none 才发 none，否则 minimal', () => {
  assert.deepEqual(lockedReasoning('compat/grok-4.3', 'compat'), { compat: { reasoningEffort: 'none' } });
  assert.deepEqual(lockedReasoning('compat/grok-4.7', 'compat'), { compat: { reasoningEffort: 'low' } });
  assert.deepEqual(lockedReasoning('openai/gpt-5.4', 'openai'), { openai: { reasoningEffort: 'none' } });
  assert.deepEqual(lockedReasoning('openai/gpt-6.2-sol', 'openai'), { openai: { reasoningEffort: 'minimal' } });
  assert.deepEqual(lockedReasoning('compat/gpt-6.2-astra', 'compat'), { compat: { reasoningEffort: 'minimal' } });
  assert.deepEqual(lockedReasoning('openai/gpt-6.1-sol', 'openai'), { openai: { reasoningEffort: 'low' } });
  assert.equal(lockedReasoning('claude-haiku-4-5', 'anthropic'), undefined);
});

test('grok-4.7: 不传思考开关也发 reasoning_effort=low，开关改不成别的档', async () => {
  const f = fakeFetch([chatStep('一'), chatStep('二')]);
  const p = queue();
  const q = query({ prompt: p, options: { model: 'compat/grok-4.7', env: { OPENAI_BASE_URL: 'http://gw.test/v1', OPENAI_API_KEY: 'k' }, fetch: f, systemPrompt: 'SYS' } });
  p.push(userMsg('a')); await untilResult(q);
  assert.equal(f.calls[0].body.reasoning_effort, 'low');
  await q.setThinking({ mode: 'on', style: 'effort' });
  p.push(userMsg('b')); await untilResult(q);
  assert.equal(f.calls[1].body.reasoning_effort, 'low');
  p.close();
});

test('compat: 请求头带会话 id(x-grok-conv-id 让 xAI 路由到同一台机器, 缓存才命中), 整场不变', async () => {
  const f = fakeFetch([chatStep('一'), chatStep('二')]);
  const p = queue();
  const q = query({ prompt: p, options: { model: 'compat/grok-4.7', env: { OPENAI_BASE_URL: 'http://gw.test/v1', OPENAI_API_KEY: 'k' }, fetch: f, systemPrompt: 'SYS' } });
  p.push(userMsg('a')); await untilResult(q);
  p.push(userMsg('b')); await untilResult(q);
  const h = (i) => new Headers(f.calls[i].headers);
  assert.ok(h(0).get('x-grok-conv-id'));
  assert.equal(h(0).get('x-grok-conv-id'), h(0).get('x-session-id'));
  assert.equal(h(1).get('x-grok-conv-id'), h(0).get('x-grok-conv-id'));
  p.close();
});

test('推理档被点名拒绝时升一档再发', async () => {
  const denied = { status: 400, body: { error: { message: "The following tools cannot be used with reasoning.effort 'minimal': web_search.", type: 'invalid_request_error', param: 'tools' } } };
  const f = fakeFetch([denied, chatStep('过了')]);
  const p = queue();
  const q = query({ prompt: p, options: { model: 'openai/gpt-6.2-sol', env: { OPENAI_API_KEY: 'k' }, fetch: f, systemPrompt: 'SYS',
    reasoningEfforts: ['minimal', 'low'] } });
  p.push(userMsg('a')); await untilResult(q);
  assert.equal(f.calls[0].body.reasoning.effort, 'minimal');
  assert.equal(f.calls[1].body.reasoning.effort, 'low');
  p.close();
});

test('anthropic: 关 → thinking disabled 进请求体', async () => {
  const f = fakeFetch([anthropicStep([{ text: 'ok' }])]);
  const p = queue();
  const q = query({ prompt: p, options: { model: 'claude-haiku-5-5', env: GATEWAY_ENV, fetch: f, systemPrompt: 'SYS', thinking: { mode: 'off', style: 'anthropic' } } });
  p.push(userMsg('a')); await untilResult(q);
  assert.deepEqual(f.calls[0].body.thinking, { type: 'disabled' });
  p.close();
});
