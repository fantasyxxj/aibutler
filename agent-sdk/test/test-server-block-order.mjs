// A server-run search in the same step as the answer: its blocks go to the host the moment they finish, before the
// step's closing message, like Claude Code does. Reported with the rest at step end, the search lands after the
// streamed answer, and the host reads it as "tool called after the answer" — the whole reply gets greyed (12-12).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../dist/index.js';
import { sse, fakeFetch, userMsg, queue, GATEWAY_ENV } from './helpers.mjs';

function searchThenAnswer() {
  const ev = [{ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], usage: { input_tokens: 10, output_tokens: 1 } } }];
  ev.push({ type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: {} } });
  ev.push({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"query":"tokyo weather"}' } });
  ev.push({ type: 'content_block_stop', index: 0 });
  ev.push({ type: 'content_block_start', index: 1, content_block: { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [{ type: 'web_search_result', url: 'https://example.com', title: 't', encrypted_content: 'e', page_age: null }] } });
  ev.push({ type: 'content_block_stop', index: 1 });
  ev.push({ type: 'content_block_start', index: 2, content_block: { type: 'text', text: '' } });
  ev.push({ type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: '晴れです' } });
  ev.push({ type: 'content_block_stop', index: 2 });
  ev.push({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 20 } });
  ev.push({ type: 'message_stop' });
  return sse(ev);
}

test('server search blocks are handed out before the step-closing message, which carries only the rest', async () => {
  const f = fakeFetch([searchThenAnswer()]);
  const p = queue();
  const q = query({ prompt: p, options: { model: 'claude-haiku-4-5', env: GATEWAY_ENV, fetch: f, systemPrompt: 'SYS' } });
  p.push(userMsg('天気は?'));
  const assistants = []; let result;
  for await (const m of q) {
    if (m.type === 'assistant') assistants.push(m);
    if (m.type === 'result') { result = m; break; }
  }
  q.close?.();
  const kinds = assistants.map((m) => m.message.content.map((b) => b.type).join('+'));
  assert.ok(kinds.indexOf('server_tool_use') >= 0, kinds.join(' | '));
  const last = assistants[assistants.length - 1].message;
  assert.ok(!last.content.some((b) => b.type === 'server_tool_use' || b.type === 'web_search_tool_result'), 'closing message does not repeat the search');
  assert.ok(last.content.some((b) => b.type === 'text'), 'closing message has the answer');
  assert.ok(kinds.indexOf('server_tool_use') < assistants.length - 1, 'search goes out before the closing message');
  assert.equal(new Set(assistants.map((m) => m.message.id)).size, 1, 'one step = one message id, so the host counts one API call');
  assert.ok(last.usage && last.usage.input_tokens > 0, 'usage rides on the closing message');
  assert.equal(result.result, '晴れです');
});
