// ChatGPT 订阅(chatgpt/<slug>): 请求体按官方限制改写 · token 每次现取 · 401 强制续一次 · 专用错误码按文档处置。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { query, tool, createSdkMcpServer } from '../dist/index.js';
import { rewriteChatgptBody, chatgptErrorOf, withChatgptAuth, TOOL_NAMESPACE } from '../dist/providers/chatgpt.js';
import { classify } from '../dist/errors.js';
import { modelInfo } from '../dist/providers/models.js';
import { userMsg, queue } from './helpers.mjs';

// 一步 Responses SSE: parts = [{text}] | [{tool:{id,name,input}}]
function responsesStep(parts) {
  const ev = [{ type: 'response.created', sequence_number: 0, response: { id: 'resp_1', created_at: 1, model: 'gpt-x' } }];
  parts.forEach((p, i) => {
    if (p.text != null) {
      ev.push({ type: 'response.output_item.added', output_index: i, item: { type: 'message', id: `msg_${i}` } });
      ev.push({ type: 'response.output_text.delta', item_id: `msg_${i}`, output_index: i, delta: p.text });
      ev.push({ type: 'response.output_item.done', output_index: i, item: { type: 'message', id: `msg_${i}`, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: p.text, annotations: [] }] } });
    } else if (p.tool) {
      const item = { type: 'function_call', id: `fc_${i}`, call_id: p.tool.id, name: p.tool.name, namespace: TOOL_NAMESPACE, arguments: '' };
      ev.push({ type: 'response.output_item.added', output_index: i, item });
      ev.push({ type: 'response.output_item.done', output_index: i, item: { ...item, arguments: JSON.stringify(p.tool.input), status: 'completed' } });
    }
  });
  ev.push({ type: 'response.completed', response: { usage: { input_tokens: 10, output_tokens: 5, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } } });
  return ev.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
}

function fake(script) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body), auth: new Headers(init.headers).get('authorization') });
    const item = script.shift();
    if (item == null) throw new Error('fake: script exhausted');
    if (typeof item === 'object' && item.status) return new Response(JSON.stringify(item.body), { status: item.status, headers: { 'content-type': 'application/json' } });
    return new Response(item, { headers: { 'content-type': 'text/event-stream' } });
  };
  fn.calls = calls;
  return fn;
}

async function runOnce(opts, text = 'hi') {
  const q = queue();
  const out = [];
  const it = query({ prompt: q, options: { model: 'chatgpt/gpt-x', env: {}, systemPrompt: 'SYS PROMPT', ...opts } });
  q.push(userMsg(text));
  for await (const m of it) { out.push(m); if (m.type === 'result') break; }
  q.close();
  return out;
}

test('改写: 禁用字段删光 · store/stream 强制 · system/developer 合成 input 开头一条 developer 消息(不用顶层 instructions, 才进得了提示缓存) · 工具装进 namespace', () => {
  const src = {
    model: 'gpt-x', stream: false, store: true, max_output_tokens: 2000, temperature: 0.2, top_p: 1, user: 'u', metadata: {},
    truncation: 'auto', previous_response_id: 'r', safety_identifier: 's', prompt_cache_retention: '24h', background: false,
    instructions: 'A',
    input: [
      { role: 'system', content: 'B' },
      { role: 'developer', content: [{ type: 'input_text', text: 'C' }] },
      { role: 'user', content: [{ type: 'input_text', text: 'hi' }] },
      { type: 'function_call', call_id: 'c1', name: 'Read', arguments: '{}' },
      { type: 'function_call_output', call_id: 'c1', output: 'ok' },
    ],
    tools: [{ type: 'function', name: 'Read', parameters: {} }, { type: 'web_search' }],
    tool_choice: { type: 'function', name: 'Read' },
  };
  const b = rewriteChatgptBody(src);
  for (const k of ['max_output_tokens', 'temperature', 'top_p', 'user', 'metadata', 'truncation', 'previous_response_id', 'safety_identifier', 'prompt_cache_retention', 'background']) {
    assert.equal(k in b, false, `${k} 应删掉`);
  }
  assert.equal(b.store, false);
  assert.equal(b.stream, true);
  assert.equal('instructions' in b, false, '顶层 instructions 不发');
  assert.deepEqual(b.input[0], { role: 'developer', content: [{ type: 'input_text', text: 'A\n\nB\n\nC' }] });
  assert.ok(b.input.slice(1).every((it) => it.role !== 'system' && it.role !== 'developer'));
  assert.equal(b.input.find((it) => it.type === 'function_call').namespace, TOOL_NAMESPACE);
  assert.deepEqual(b.tools.map((t) => t.type), ['namespace'], '托管工具(web_search)摘掉, 函数装进 namespace');
  assert.equal(b.tools[0].tools[0].name, 'Read');
  assert.equal(b.tool_choice, 'auto');
  assert.equal(src.store, true, '原对象不改');
  // 字符串 input 包成一条用户消息
  assert.deepEqual(rewriteChatgptBody({ input: 'yo' }).input, [{ role: 'user', content: 'yo' }]);
});

test('错误码 → 处置: 限额满不重试 · 没资格不重试 · 暂时不可用有限退避 · 不支持带 param', () => {
  const body = (code, extra = {}) => JSON.stringify({ error: { message: 'x', code, ...extra } });
  const c429 = classify({ statusCode: 429, message: 'Too Many', responseBody: body('subscription_sharing_usage_limit_exceeded') });
  assert.equal(c429.kind, 'billing_error'); assert.equal(c429.retryable, false); assert.match(c429.message, /ChatGPT Settings/);
  const c403 = classify({ statusCode: 403, message: 'no', responseBody: body('subscription_sharing_user_not_eligible') });
  assert.equal(c403.kind, 'authentication_failed'); assert.equal(c403.retryable, false);
  const c503 = classify({ statusCode: 503, message: 'busy', responseBody: body('subscription_sharing_usage_unavailable') });
  assert.equal(c503.retryable, true);
  const c400 = classify({ statusCode: 400, message: 'bad', responseBody: body('subscription_sharing_unsupported_capability', { param: 'tools[0]' }) });
  assert.equal(c400.kind, 'invalid_request'); assert.equal(c400.retryable, false); assert.match(c400.message, /param: tools\[0\]/);
  assert.equal(chatgptErrorOf('plain 429 rate limit'), null, '别家的报错不认');
  assert.equal(classify({ statusCode: 429, message: 'rate limit', responseBody: '{}' }).kind, 'rate_limit', '别家照旧');
});

test('模型表: chatgpt/ 前缀给保守窗口, 不被 gpt-5 那条抢走', () => {
  const i = modelInfo('chatgpt/gpt-5.1');
  assert.equal(i.known, true);
  assert.equal(i.contextWindow, 200_000);
});

test('端到端: token 现取进 Authorization · 请求体是改写后的样子 · 工具调用能跑通一圈', async () => {
  let n = 0;
  const token = async () => `tok-${++n}`;
  const f = fake([responsesStep([{ tool: { id: 'call_1', name: 'mcp__app__ping', input: { x: 1 } } }]), responsesStep([{ text: 'done' }])]);
  let pinged = null;
  const app = createSdkMcpServer({ name: 'app', tools: [tool('ping', 'ping', { x: z.number() }, async (a) => { pinged = a; return { content: [{ type: 'text', text: 'pong' }] }; })] });
  const out = await runOnce({ fetch: f, chatgptToken: token, mcpServers: { app } });
  const result = out.find((m) => m.type === 'result');
  assert.equal(result.is_error, false, JSON.stringify(result));
  assert.equal(result.result, 'done');
  assert.deepEqual(pinged, { x: 1 });
  assert.equal(f.calls.length, 2);
  assert.match(f.calls[0].url, /^https:\/\/api\.openai\.com\/v1\/responses$/);
  assert.equal(f.calls[0].auth, 'Bearer tok-1');
  assert.equal(f.calls[1].auth, 'Bearer tok-2', '每次请求都现取一次');
  for (const c of f.calls) {
    assert.equal(c.body.store, false); assert.equal(c.body.stream, true);
    assert.equal('max_output_tokens' in c.body, false);
    assert.equal('instructions' in c.body, false);
    assert.equal(c.body.input[0].role, 'developer'); assert.match(c.body.input[0].content[0].text, /SYS PROMPT/);
    assert.ok(Array.isArray(c.body.input) && c.body.input.every((it) => it.role !== 'system'));
    assert.equal(c.body.tools[0].type, 'namespace');
  }
  const back = f.calls[1].body.input;
  assert.ok(back.some((it) => it.type === 'function_call' && it.namespace === TOOL_NAMESPACE && it.name === 'mcp__app__ping'), '回放的工具调用带 namespace');
  assert.ok(back.some((it) => it.type === 'function_call_output' && it.call_id === 'call_1'));
  assert.ok(!back.some((it) => it.type === 'item_reference'), 'store:false 时历史不能写成 item_reference');
});

test('401: 宿主强制续一次再发 · 限额满(429)只发一次不重试', async () => {
  const forced = [];
  const token = async (o) => { forced.push(!!(o && o.force)); return o && o.force ? 'fresh' : 'stale'; };
  const f = fake([{ status: 401, body: { error: { message: 'expired', code: 'invalid_token' } } }, responsesStep([{ text: 'ok' }])]);
  const out = await runOnce({ fetch: f, chatgptToken: token });
  assert.equal(out.find((m) => m.type === 'result').result, 'ok');
  assert.deepEqual(forced, [false, true]);
  assert.deepEqual(f.calls.map((c) => c.auth), ['Bearer stale', 'Bearer fresh']);

  const g = fake([{ status: 429, body: { error: { message: 'limit', code: 'subscription_sharing_usage_limit_exceeded' } } }]);
  const out2 = await runOnce({ fetch: g, chatgptToken: async () => 't' });
  const r2 = out2.find((m) => m.type === 'result');
  assert.equal(r2.is_error, true);
  assert.equal(g.calls.length, 1, '限额满不重试');
  const retry = out2.find((m) => m.type === 'system' && m.subtype === 'api_retry');
  assert.equal(retry.error, 'billing_error');
});

test('没登录: 不发请求, 报 authentication_failed', async () => {
  const f = fake([]);
  const out = await runOnce({ fetch: f });
  const retry = out.find((m) => m.type === 'system' && m.subtype === 'api_retry');
  assert.equal(retry.error, 'authentication_failed');
  assert.equal(f.calls.length, 0);
  assert.match(out.find((m) => m.type === 'result').result || '', /Not signed in with ChatGPT/);
});

test('fetch 包装: 宿主续不上 token 就回同形 401, 不抛到 AI SDK 外面', async () => {
  const w = withChatgptAuth(async () => { throw new Error('should not send'); }, async () => { throw new Error('refresh_token_expired'); });
  const r = await w('https://api.openai.com/v1/responses', { method: 'POST', body: '{"input":[]}' });
  assert.equal(r.status, 401);
  assert.match(await r.text(), /chatgpt_not_signed_in.*refresh_token_expired|refresh_token_expired/);
});


test('OpenAI direct key: next request changes model without a new conversation', async () => {
  const prompt = queue(), env = { OPENAI_API_KEY: 'fixture' };
  const fetch = fake(['first', 'second'].map(text => responsesStep([{ text }])));
  const q = query({ prompt, options: { model: 'openai/old', env, fetch, systemPrompt: 'old instructions' } });
  async function turn(text) {
    prompt.push(userMsg(text));
    for (;;) {
      const { value, done } = await q.next();
      assert.ok(!done);
      if (value.type === 'result') { assert.equal(value.is_error, false); return value; }
    }
  }
  try {
    const a = await turn('remember-this');
    await q.switchModel({ model: 'openai/new', env, systemPrompt: 'new instructions' });
    const b = await turn('continue');
    assert.equal(a.session_id, b.session_id);
    assert.deepEqual(fetch.calls.map(c => c.body.model), ['old', 'new']);
    assert.match(JSON.stringify(fetch.calls[1].body), /remember-this/);
    assert.match(JSON.stringify(fetch.calls[1].body), /new instructions/);
    await assert.rejects(q.switchModel({ model: 'deepseek/other', env: { DEEPSEEK_API_KEY: 'fixture' } }), /provider changed/);
  } finally { prompt.close(); await q.return(); }
});
