// 请求出错时把现场交给宿主: 400 交请求头(key 打码)+完整请求体+网关原文; 429 不交; 流中途报错补交一份; 正常请求不交
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../dist/index.js';
import { anthropicStep, fakeFetch, queue, userMsg, GATEWAY_ENV } from './helpers.mjs';

const ENV = { ...GATEWAY_ENV, ANTHROPIC_AUTH_TOKEN: 'sk-secret-abcd1234', ANTHROPIC_API_KEY: 'sk-secret-abcd1234' };
async function take(q) {
  const got = [];
  for (;;) { const { value, done } = await q.next(); if (done) return got; got.push(value); if (value.type === 'result') return got; }
}
async function run(script, text = '你好') {
  const recs = [];
  const p = queue();
  const q = query({ prompt: p, options: { model: 'm', env: ENV, fetch: fakeFetch(script), onRequestFailure: (r) => recs.push(r) } });
  p.push(userMsg(text));
  const m = await take(q);
  p.close && p.close();
  return { recs, m };
}

test('400: 交一份, 请求体完整, key 打码, 带网关原文', async () => {
  const { recs, m } = await run([{ status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: 'messages.3: bad structure' } } }], '找出坏在哪');
  assert.ok(m.at(-1).is_error);
  assert.equal(recs.length, 1);
  const r = recs[0];
  assert.equal(r.reason, 'http'); assert.equal(r.status, 400);
  assert.match(JSON.stringify(r.requestBody.messages), /找出坏在哪/);
  assert.match(r.responseBody, /bad structure/);
  const h = JSON.stringify(r.requestHeaders);
  assert.ok(!h.includes('sk-secret'), 'key 不能明文出现');
  assert.match(h, /\*\*\*1234/);
});

test('429 不交(限流跟内容无关), 重试成功后也不交', async () => {
  const { recs, m } = await run([{ status: 429 }, anthropicStep([{ text: '好' }])]);
  assert.equal(m.at(-1).result, '好');
  assert.equal(recs.length, 0);
});

test('200 但流到一半报错: 按 stream 补交一份', async () => {
  const bad = 'event: message_start\ndata: {"type":"message_start","message":{"id":"x","type":"message","role":"assistant","content":[],"model":"m","usage":{"input_tokens":1,"output_tokens":0}}}\n\nevent: error\ndata: {"type":"error","error":{"type":"invalid_request_error","message":"midstream boom"}}\n\n';
  const { recs, m } = await run([bad, bad, bad, bad, bad]);
  assert.ok(m.at(-1).is_error);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].reason, 'stream');
  assert.match(JSON.stringify(recs[0].requestBody.messages), /你好/);
});

test('不给 onRequestFailure: 照常跑, 什么都不做', async () => {
  const p = queue();
  const q = query({ prompt: p, options: { model: 'm', env: ENV, fetch: fakeFetch([{ status: 400 }]) } });
  p.push(userMsg('hi'));
  const m = await take(q);
  assert.ok(m.at(-1).is_error);
});
