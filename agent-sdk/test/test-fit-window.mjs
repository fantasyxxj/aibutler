// 发送前估 token: 超过模型窗口就先截最长的工具结果再发, 不等服务商回 400(有的网关超长只回 upstream_invalid_request, 认不出)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { query, tool, createSdkMcpServer } from '../dist/index.js';
import { anthropicStep, fakeFetch, queue, GATEWAY_ENV } from './helpers.mjs';

const textMsg = (text) => ({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] }, parent_tool_use_id: null, uuid: `u-${Math.random()}` });
async function take(q) {
  const got = [];
  for (;;) { const { value, done } = await q.next(); if (done) return got; got.push(value); if (value.type === 'result') return got; }
}
const bodyOf = (f, i) => JSON.stringify(f.calls[i].body.messages);

async function run(model, chars) {
  const srv = createSdkMcpServer({ name: 'butler', version: '0.0.1', tools: [
    tool('dump', 'returns a big blob', { n: z.number().optional() }, async () => ({ content: [{ type: 'text', text: 'Q'.repeat(chars) }] }), { alwaysLoad: true }),
  ] });
  const f = fakeFetch([anthropicStep([{ tool: { id: 't1', name: 'mcp__butler__dump', input: {} } }]), anthropicStep([{ text: '完' }])]);
  const p = queue();
  const q = query({ prompt: p, options: { model, env: GATEWAY_ENV, fetch: f, mcpServers: { butler: srv } } });
  p.push(textMsg('搜一下'));
  const m = await take(q);
  return { f, m };
}

test('认不出的型号按 100 万算: 563 万字的工具结果发出去之前就截掉, 只发一次、不报错', async () => {
  const { f, m } = await run('xingshi', 5_638_782);
  assert.equal(f.calls.length, 2, '截完直接发, 没有先撞一次 400');
  const b = bodyOf(f, 1);
  assert.ok(b.length < 100_000, `第二次请求该很小, 实际 ${b.length}`);
  assert.match(b, /would not fit the model context window/);
  assert.match(b, /5638782 characters/);
  assert.equal(m.at(-1).result, '完'); assert.ok(!m.at(-1).is_error);
});

test('认不出的型号: 30 万字的正常大结果不动(兜底窗口 20 万不拿来截)', async () => {
  const { f } = await run('xingshi', 300_000);
  assert.ok(bodyOf(f, 1).includes('Q'.repeat(300_000)));
  assert.doesNotMatch(bodyOf(f, 1), /would not fit/);
});

test('认得的小窗口型号按真窗口截: haiku 20 万窗口, 100 万字结果截掉', async () => {
  const { f } = await run('claude-haiku-4-5', 1_000_000);
  assert.ok(!bodyOf(f, 1).includes('Q'.repeat(300_000)));
  assert.match(bodyOf(f, 1), /would not fit/);
});
