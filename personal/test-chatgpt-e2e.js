// 「ChatGPT 订阅」整条链路的离线演练(没有 ChatGPT 账号也能跑): 本机起一个假的 auth.openai.com + api.openai.com,
// 走一遍 登录(浏览器 → 授权页 302 → 本机回调) → 换 token → 验 ID token → 拉型号 → 引擎发 Responses 流式请求(中途续期一次) →
// 用量满报错。假服务端按官方文档的规矩**验请求**, 不合规就按官方错误码拒, 所以这里过了 = 我们发出去的请求形状对。
// 真服务端的行为(尤其工具 namespace 的回包形状)只有真账号能验, 见交付说明里给测试者的步骤。不起 electron。
'use strict';
const crypto = require('crypto');
const http = require('http');
const o = require('../core/chatgpt-oauth');
const { create } = require('../core/chatgpt-auth');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'mock', alg: 'RS256', use: 'sig' };
const sign = (payload) => {
  const h = o.b64url(JSON.stringify({ alg: 'RS256', kid: 'mock' })), p = o.b64url(JSON.stringify(payload));
  return `${h}.${p}.${o.b64url(crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`), privateKey))}`;
};

// ── 假服务端 ──
const S = { codes: new Map(), access: new Set(), refresh: new Set(), seen: [], mode: 'ok' };
const SCOPE = 'chatgpt.tokens.use.direct email offline_access openid profile resource.invoke';
function issue(clientId, nonce, expiresIn) {
  const at = `at_${crypto.randomBytes(6).toString('hex')}`, rt = `rt_${crypto.randomBytes(6).toString('hex')}`;
  S.access.add(at); S.refresh.add(rt);
  return { access_token: at, refresh_token: rt, token_type: 'Bearer', expires_in: expiresIn, scope: SCOPE,
    ...(nonce !== undefined ? { id_token: sign({ iss: o.ISSUER, aud: clientId, sub: 'sub-e2e', email: 'tester@example.com', nonce, exp: Math.floor(Date.now() / 1000) + 600 }) } : {}) };
}
const sse = (events) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const textStep = (text) => sse([
  { type: 'response.created', sequence_number: 0, response: { id: 'resp_e2e', created_at: 1, model: 'gpt-mock' } },
  { type: 'response.output_item.added', output_index: 0, item: { type: 'message', id: 'msg_0' } },
  { type: 'response.output_text.delta', item_id: 'msg_0', output_index: 0, delta: text },
  { type: 'response.output_item.done', output_index: 0, item: { type: 'message', id: 'msg_0', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] } },
  { type: 'response.completed', response: { usage: { input_tokens: 12, output_tokens: 3, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } } },
]);
const FORBIDDEN = ['background', 'conversation', 'max_output_tokens', 'max_tool_calls', 'metadata', 'moderation', 'multi_agent', 'prompt', 'prompt_cache_retention', 'safety_identifier', 'temperature', 'top_logprobs', 'top_p', 'truncation', 'user', 'previous_response_id'];

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  let body = ''; for await (const c of req) body += c;
  const send = (status, obj, type = 'application/json', headers = {}) => { res.writeHead(status, { 'content-type': type, 'x-request-id': `req_${S.seen.length}`, ...headers }); res.end(typeof obj === 'string' ? obj : JSON.stringify(obj)); };
  S.seen.push(`${req.method} ${u.pathname}`);
  if (u.pathname === '/api/accounts/authorize') {
    const q = Object.fromEntries(u.searchParams);
    const bad = !q.state || !q.nonce || q.code_challenge_method !== 'S256' || !q.code_challenge || q.response_type !== 'code'
      || !/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/.test(q.redirect_uri) || q.resource !== o.RESOURCE || !q.scope.split(' ').includes('chatgpt.tokens.use.direct')
      || !q.ext_agent_host_id || (q.client_id === 'dynamic_agent_client' && !q.agent_name_hint);
    if (bad) return send(400, { error: 'invalid_request' });
    const code = `code_${crypto.randomBytes(4).toString('hex')}`;
    S.codes.set(code, { ...q, clientId: q.client_id === 'dynamic_agent_client' ? 'oaiapp_e2e' : q.client_id });
    const cb = new URL(q.redirect_uri);
    cb.search = new URLSearchParams({ code, state: q.state, scope: SCOPE, ...(q.client_id === 'dynamic_agent_client' ? { client_id: 'oaiapp_e2e' } : {}) }).toString();
    return send(302, '', 'text/plain', { location: cb.toString() });
  }
  if (u.pathname === '/api/accounts/oauth/token') {
    const f = Object.fromEntries(new URLSearchParams(body));
    if (f.resource !== o.RESOURCE || f.client_id === 'dynamic_agent_client') return send(400, { error: 'invalid_request' });
    if (f.grant_type === 'authorization_code') {
      const c = S.codes.get(f.code); S.codes.delete(f.code);
      const challenge = o.b64url(crypto.createHash('sha256').update(f.code_verifier || '').digest());
      if (!c || c.redirect_uri !== f.redirect_uri || c.code_challenge !== challenge || c.clientId !== f.client_id) return send(400, { error: 'invalid_grant' });
      return send(200, issue(f.client_id, c.nonce, 200));   // 200 秒: 不到 5 分钟, 第一次推理前就该续一次
    }
    if (f.grant_type === 'refresh_token') {
      if ('scope' in f) return send(400, { error: 'invalid_request', error_description: 'omit scope' });
      if (!S.refresh.delete(f.refresh_token)) return send(400, { error: 'refresh_token_reused' });   // 轮换: 旧的只能用一次
      return send(200, issue(f.client_id, undefined, 3600));
    }
    return send(400, { error: 'unsupported_grant_type' });
  }
  if (u.pathname === '/.well-known/jwks.json') return send(200, { keys: [jwk] });
  const bearer = String(req.headers.authorization || '').replace(/^Bearer /, '');
  if (u.pathname === '/v1/models') {
    if (!S.access.has(bearer)) return send(401, { error: { code: 'invalid_token', message: 'bad token' } });
    return send(200, { models: [{ slug: 'gpt-mock', display_name: 'GPT Mock', visibility: 'list' }, { slug: 'gpt-internal', display_name: 'X', visibility: 'hide' }] });
  }
  if (u.pathname === '/v1/responses') {
    if (!S.access.has(bearer)) return send(401, { error: { code: 'subscription_sharing_invalid_user', message: 'bad token' } });
    const b = JSON.parse(body);
    S.lastBody = b; S.lastToken = bearer;
    const why = b.store !== false ? 'store' : b.stream !== true ? 'stream' : !Array.isArray(b.input) ? 'input'
      : FORBIDDEN.find((k) => k in b) || (b.input.some((i) => i.role === 'system') ? 'input.system' : '')
      || ((b.tools || []).some((t) => t.type !== 'namespace') ? 'tools' : '');
    if (why) return send(400, { error: { code: 'subscription_sharing_unsupported_capability', param: why, message: `unsupported: ${why}` } });
    if (S.mode === 'limit') return send(429, { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'Usage limit reached' } });
    return send(200, textStep('hello from mock'), 'text/event-stream');
  }
  send(404, { error: 'not_found' });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const MOCK = `http://127.0.0.1:${server.address().port}`;
  // 真地址 → 假服务端(只换主机, 路径不动): 登录和引擎两头都经它, 代码里的官方地址一个都不用改
  const toMock = (url) => String(url && url.url ? url.url : url).replace(/^https:\/\/(auth|api)\.openai\.com/, MOCK);
  const fetchImpl = (url, init) => fetch(toMock(url), init);

  const secrets = (() => { const m = {}; return { m, get: (k) => m[k] || '', set: (k, v) => { if (v) m[k] = v; else delete m[k]; return { ok: true }; }, available: () => true }; })();
  const settings = (() => { let s = {}; return { read: () => s, write: (p) => { s = { ...s, ...p }; } }; })();
  const logs = [];
  const auth = create({ secrets, settings, fetchImpl, log: (s) => logs.push(s) });

  console.log('\n[登录: 浏览器 → 假授权页 302 → 本机回调]');
  const r = await auth.login({ openExternal: async (url) => {
    const res = await fetch(toMock(url), { redirect: 'manual' });
    ok(res.status === 302, `授权页认了我们的参数(${res.status})`);
    fetch(res.headers.get('location'));   // 浏览器跟着跳回本机回调
  } });
  ok(r.ok && r.planEnabled && r.email === 'tester@example.com', `登录成功 ${JSON.stringify(r)}`);
  ok(JSON.parse(secrets.m.chatgpt_oauth).client_id === 'oaiapp_e2e', '存的是发下来的 client_id');

  console.log('\n[型号清单]');
  const models = await auth.listModelOptions([]);
  ok(models.source === 'live' && models.options.map((m) => m.id).join() === 'chatgpt/gpt-mock', '只给 visibility=list 的那个');

  console.log('\n[引擎: Responses 流式请求, 中途续期]');
  const { query } = await import('../agent-sdk/dist/index.js');
  const sdkLogs = [];
  const runOnce = async (text) => {
    const it = query({ prompt: text, options: { model: 'chatgpt/gpt-mock', env: {}, systemPrompt: 'You are a test.', chatgptToken: auth.tokenSource(), fetch: fetchImpl, logger: (s) => sdkLogs.push(s) } });
    let result = null;
    for await (const m of it) if (m.type === 'result') result = m;
    return result;
  };
  const before = S.seen.filter((x) => x.endsWith('/oauth/token')).length;
  const res1 = await runOnce('hi');
  ok(res1 && !res1.is_error && res1.result === 'hello from mock', `一问一答走通: ${res1 && res1.result}`);
  ok(S.seen.filter((x) => x.endsWith('/oauth/token')).length === before, 'token 还有 200 秒 → 拉型号那次已经续过, 这次不再续');
  ok(S.lastBody.store === false && S.lastBody.stream === true && !('instructions' in S.lastBody) && S.lastBody.input && S.lastBody.input[0] && S.lastBody.input[0].role === 'developer' && /You are a test/.test(JSON.stringify(S.lastBody.input[0].content)), '假服务端按规矩验过请求体(store/stream · 系统提示在开头 developer 消息)');
  ok(sdkLogs.some((l) => /\[chatgpt\] POST \/v1\/responses → HTTP 200 · \d+ms · request_id=req_\d+/.test(l)), '每个请求一行诊断(状态 · 耗时 · request_id)');

  console.log('\n[用量满: 按官方错误码停下, 不重试]');
  S.mode = 'limit';
  const n0 = S.seen.filter((x) => x.endsWith('/v1/responses')).length;
  const res2 = await runOnce('again');
  ok(res2 && res2.is_error, '这一轮报错');
  ok(S.seen.filter((x) => x.endsWith('/v1/responses')).length - n0 === 1, '只发一次');
  ok(sdkLogs.some((l) => /HTTP 429 .*code=subscription_sharing_usage_limit_exceeded/.test(l)), '诊断行带错误码');
  S.mode = 'ok';

  console.log('\n[日志不漏 token / code]');
  const all = [...logs, ...sdkLogs].join('\n');
  const secretsSeen = [...S.access, ...S.refresh].filter((t) => all.includes(t));
  ok(!secretsSeen.length && !/code_[0-9a-f]{8}/.test(all) && !/tester@example\.com/.test(all), '日志里没有 token、授权码和完整邮箱');
  ok(/回调到了 · 参数=client_id,code,scope,state/.test(all) && /换 token HTTP 200/.test(all) && /续期 HTTP 200/.test(all) && /GET \/v1\/models · visibility=list 的 1 个/.test(all), 'OAuth 每一步都留了诊断');

  console.log('\n[退出]');
  const lo = await auth.logout();
  ok(lo.ok && lo.revoked === false, '假服务端没实现吊销 → 如实报「远端没确认」, 本地照样清掉');
  ok(!auth.status().signedIn, '退出了');

  server.close();
  console.log(`\n${pass} 过 / ${fail} 挂`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
