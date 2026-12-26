// 「ChatGPT 订阅」登录态: PKCE / state · 授权地址两种形态 · 本机回调走一整圈 · 续期时机与单飞 · 续期失败分两类 ·
// 退出留注册 · 换账号重新注册 · 型号清单只留 visibility=list · 引擎那头拿 token / 续不上时的报错形状。不起 electron, 不连网。
'use strict';
const crypto = require('crypto');
const http = require('http');
const o = require('../core/chatgpt-oauth');
const { create, needsRefresh } = require('../core/chatgpt-auth');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (得到 ${JSON.stringify(a)}, 要 ${JSON.stringify(b)})`}`);

// 假的加密仓库 / 设置
function fakeSecrets() { const m = {}; return { m, get: (k) => m[k] || '', set: (k, v) => { if (v) m[k] = v; else delete m[k]; return { ok: true }; }, available: () => true }; }
function fakeSettings() { let s = {}; return { read: () => s, write: (p) => { s = { ...s, ...p }; } }; }

// 签 ID token 用的 RSA 钥匙, JWKS 由假 fetch 回
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
function signJwt(payload) {
  const h = o.b64url(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' }));
  const p = o.b64url(JSON.stringify(payload));
  return `${h}.${p}.${o.b64url(crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`), privateKey))}`;
}
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

(async () => {
  console.log('\n[PKCE · state · 授权地址]');
  const pk = o.newPkce();
  ok(/^[A-Za-z0-9_-]{43,128}$/.test(pk.verifier), 'verifier 是 43~128 位 base64url');
  eq(pk.challenge, o.b64url(crypto.createHash('sha256').update(pk.verifier).digest()), 'challenge = base64url(sha256(verifier))');
  ok(!/=/.test(pk.challenge), 'challenge 不带补位 =');
  ok(o.newPkce().verifier !== pk.verifier && o.randomToken() !== o.randomToken(), '每次都是新的随机值');
  ok(/^urn:uuid:[0-9a-f-]{36}$/.test(o.newHostId()), 'host id 是 urn:uuid:');
  eq(o.redirectUriFor(1455), 'http://127.0.0.1:1455/auth/callback', '回调地址: 127.0.0.1 + /auth/callback');
  const first = new URL(o.authorizeUrl({ clientId: '', hostId: 'urn:uuid:h', redirectUri: o.redirectUriFor(1455), state: 'S', nonce: 'N', challenge: 'C' }));
  eq(first.origin + first.pathname, 'https://auth.openai.com/api/accounts/authorize', '授权端点');
  const fq = Object.fromEntries(first.searchParams);
  eq([fq.client_id, fq.agent_name_hint, fq.ext_agent_host_id, fq.response_type, fq.code_challenge_method], ['dynamic_agent_client', 'aibutler', 'urn:uuid:h', 'code', 'S256'], '第一次: dynamic_agent_client + agent_name_hint + host id');
  eq(fq.scope, 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct', 'scope 全套');
  eq(fq.resource, 'https://api.openai.com/v1', 'resource');
  ok(!('prompt' in fq) && !('id_token_hint' in fq), '第一次不带 prompt / id_token_hint');
  const again = Object.fromEntries(new URL(o.authorizeUrl({ clientId: 'oaiapp_x', hostId: 'h', redirectUri: 'r', state: 's', nonce: 'n', challenge: 'c', loginHint: 'a@b.c', idTokenHint: 'ID', consent: true })).searchParams);
  eq([again.client_id, 'agent_name_hint' in again, again.login_hint, again.id_token_hint, again.prompt], ['oaiapp_x', false, 'a@b.c', 'ID', 'consent'], '再登录: 用发下来的 client_id, 不带 agent_name_hint, 带 hint; 没给过额度权限时 prompt=consent');
  ok(!/app_EMoamEEZ73f0CkXaXp7hrann/.test(require('fs').readFileSync(require.resolve('../core/chatgpt-oauth'), 'utf8')), '🔴 不借用 Codex CLI 的 client_id');
  ok(!/backend-api/.test(require('fs').readFileSync(require.resolve('../core/chatgpt-oauth'), 'utf8').replace(/\/\/.*$/gm, '')), '🔴 不碰 chatgpt.com/backend-api');
  ok(/id_token_hint=\[redacted\]/.test(o.redactUrl('https://x/?a=1&id_token_hint=SECRET&b=2')), '日志里的授权地址抹掉 id_token_hint');

  console.log('\n[续期时机]');
  const T = 1_000_000_000_000;
  ok(!needsRefresh({ access_token: 'a', expires_at: T + 3600_000 }, T), '还有一小时: 不续');
  ok(needsRefresh({ access_token: 'a', expires_at: T + 4 * 60_000 }, T), '不到 5 分钟: 续');
  ok(needsRefresh({ access_token: 'a', expires_at: T - 1 }, T), '已过期: 续');
  ok(!needsRefresh({ access_token: 'a', expires_at: T + 60_000, earliest_refresh_at: T + 30_000 }, T), '没过期且没到 earliest_refresh_at: 先不续');
  ok(needsRefresh({ access_token: 'a', expires_at: T - 1, earliest_refresh_at: T + 30_000 }, T), '真过期了就不管 earliest_refresh_at');
  ok(needsRefresh(null, T) && needsRefresh({}, T), '没 token: 要续');
  eq(o.tokenFields({ access_token: 'a', expires_in: 3600, scope: 'b a', earliest_refresh_at: 2_000_000_000 }, T).earliest_refresh_at, 2_000_000_000_000, 'earliest_refresh_at 按秒换成毫秒');

  console.log('\n[登录: 本机回调走一整圈]');
  const sec = fakeSecrets(), set = fakeSettings();
  const posts = [];
  let scope = 'chatgpt.tokens.use.direct email offline_access openid profile resource.invoke';
  let nonceSeen = '';
  let who = { sub: 'user-1', email: 'me@example.com' };   // 授权页上登的是谁
  const fetchImpl = async (url, init = {}) => {
    url = String(url);
    if (url === o.JWKS_URL) return json(200, { keys: [jwk] });
    if (url === o.TOKEN_URL) {
      const f = Object.fromEntries(new URLSearchParams(init.body));
      posts.push(f);
      if (f.grant_type === 'authorization_code') {
        return json(200, { access_token: 'AT1', refresh_token: 'RT1', expires_in: 3600, scope, token_type: 'Bearer',
          id_token: signJwt({ iss: o.ISSUER, aud: f.client_id, sub: who.sub, email: who.email, nonce: nonceSeen, exp: Math.floor(Date.now() / 1000) + 600 }) });
      }
      if (f.grant_type === 'refresh_token') {
        await new Promise((r) => setTimeout(r, 30));
        if (f.refresh_token === 'DEAD') return json(400, { error: 'invalid_grant', error_description: 'refresh token reused' });
        if (f.refresh_token === 'FLAKY') return json(503, { error: 'server_error' });
        return json(200, { access_token: `AT-${posts.length}`, refresh_token: `RT-${posts.length}`, expires_in: 3600, scope });
      }
    }
    if (url === o.REVOKE_URL) { posts.push({ revoke: Object.fromEntries(new URLSearchParams(init.body)) }); return new Response('', { status: 200 }); }
    if (url === o.MODELS_URL) {
      return json(200, { models: [{ slug: 'gpt-a', display_name: 'GPT A', visibility: 'list' }, { slug: 'gpt-hidden', display_name: 'H', visibility: 'hide' }, { slug: 'gpt-b', display_name: 'gpt-b', visibility: 'list' }] });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  const logs = [];
  const auth = create({ secrets: sec, settings: set, fetchImpl, log: (s) => logs.push(s) });
  eq(auth.status().signedIn, false, '初始: 没登录');
  let opened = '';
  const hit = (u) => new Promise((resolve) => http.get(u, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, body: b })); }));
  let stray = null, page = null;
  const r = await auth.login({ texts: { ok_title: '登录成功' }, openExternal: async (url) => {
    opened = url;
    const q = new URL(url).searchParams;
    nonceSeen = q.get('nonce');
    const cb = new URL(q.get('redirect_uri'));
    stray = await hit(`${cb}?code=X&state=WRONG&client_id=oaiapp_evil`);   // 别处来的回跳: 不理
    hit(`${cb}?code=CODE&state=${q.get('state')}&client_id=oaiapp_123&scope=${encodeURIComponent(scope)}`).then((x) => { page = x; });
  } });
  eq(r, { ok: true, email: 'me@example.com', planEnabled: true }, '登录成功, 拿到邮箱和额度权限');
  ok(/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/.test(new URL(opened).searchParams.get('redirect_uri')), '回调监听在 127.0.0.1');
  eq(stray && stray.status, 400, 'state 对不上的回跳被拒, 不影响真的那次');
  await new Promise((res) => setTimeout(res, 50));
  ok(page && page.status === 200 && /登录成功/.test(page.body), '浏览器那页显示成功(按界面语言)');
  const code = posts.find((p) => p.grant_type === 'authorization_code');
  eq([code.client_id, code.redirect_uri, code.resource, !!code.code_verifier], ['oaiapp_123', new URL(opened).searchParams.get('redirect_uri'), 'https://api.openai.com/v1', true], '换 token: 用发下来的 client_id + 同一个回调地址 + resource + verifier');
  const saved = JSON.parse(sec.m.chatgpt_oauth);
  eq([saved.client_id, saved.email, saved.subject, saved.refresh_token, saved.plan_enabled], ['oaiapp_123', 'me@example.com', 'user-1', 'RT1', true], '加密仓库里存好: client_id · 邮箱 · sub · token');
  ok(/^urn:uuid:/.test(saved.ext_agent_host_id) && saved.ext_agent_host_id === set.read().chatgptHostId, 'host id 落在设置里, 记录里同一个');
  ok(!logs.join('\n').includes('AT1') && !logs.join('\n').includes('RT1'), '日志里没有 token');
  eq(auth.status().showWelcome, true, '第一次登录: 要显示一次「在用你的 ChatGPT 额度」');
  auth.ackWelcome();
  eq(auth.status().showWelcome, false, '点过「知道了」就不再显示');

  console.log('\n[续期: 单飞 · 轮换落盘 · 两类失败]');
  eq(await auth.getAccessToken(), 'AT1', '没到期: 直接给手上那把');
  // 拨到快过期: 两个人格同时要 → 只续一次, 两边拿到同一把
  const rec = JSON.parse(sec.m.chatgpt_oauth); rec.expires_at = Date.now() + 60_000; sec.m.chatgpt_oauth = JSON.stringify(rec); auth._reset();
  const before = posts.filter((p) => p.grant_type === 'refresh_token').length;
  const [a1, a2] = await Promise.all([auth.getAccessToken(), auth.getAccessToken()]);
  const refreshes = posts.filter((p) => p.grant_type === 'refresh_token');
  eq(refreshes.length - before, 1, '并发两次只续一次(单飞)');
  ok(a1 === a2 && a1.startsWith('AT-'), '两边拿到同一把新 token');
  const last = refreshes[refreshes.length - 1];
  eq([last.client_id, last.refresh_token, last.resource, 'scope' in last], ['oaiapp_123', 'RT1', 'https://api.openai.com/v1', false], '续期: 发下来的 client_id + 旧续期 token + resource, 不带 scope');
  ok(JSON.parse(sec.m.chatgpt_oauth).refresh_token.startsWith('RT-'), '轮换后的续期 token 落盘了');
  eq(await auth.getAccessToken({ force: true }), a1, '刚续过又被强制: 30 秒内不再续(防风暴)');
  // 临时失败: token 还没过期就先接着用, 凭据不丢
  const r2 = JSON.parse(sec.m.chatgpt_oauth); r2.refresh_token = 'FLAKY'; r2.expires_at = Date.now() + 60_000; sec.m.chatgpt_oauth = JSON.stringify(r2); auth._reset();
  eq(await auth.getAccessToken(), r2.access_token, '5xx: 手上那把没过期就接着用');
  r2.expires_at = Date.now() - 1; sec.m.chatgpt_oauth = JSON.stringify(r2); auth._reset();
  let err = null; try { await auth.getAccessToken(); } catch (e) { err = e; }
  ok(err && err.transient === true, '5xx 且已过期: 抛 transient(引擎按 503 有限退避)');
  ok(JSON.parse(sec.m.chatgpt_oauth).refresh_token === 'FLAKY', '临时失败不清凭据');
  // 终局失败: 清 token 留注册
  r2.refresh_token = 'DEAD'; sec.m.chatgpt_oauth = JSON.stringify(r2); auth._reset();
  const events = []; const off = auth.onChange((w) => events.push(w));
  err = null; try { await auth.getAccessToken(); } catch (e) { err = e; }
  ok(err && !err.transient && err.code === 'not_signed_in', 'invalid_grant: 抛「没登录」');
  const after = JSON.parse(sec.m.chatgpt_oauth);
  eq([after.client_id, after.email, 'refresh_token' in after, 'access_token' in after, after.reason], ['oaiapp_123', 'me@example.com', false, false, 'invalid_grant'], '清掉 token, 留 client_id 和邮箱');
  eq([auth.status().signedIn, auth.status().needsLogin], [false, true], '状态: 要重新登录');
  ok(events.includes('expired'), '通知宿主(界面刷新)');
  off();

  console.log('\n[引擎那头: token 源 → fetch 包装]');
  const { withChatgptAuth } = await import('../agent-sdk/dist/providers/chatgpt.js');
  const sent = [];
  const base = async (u, init) => { sent.push(new Headers(init.headers).get('authorization')); return new Response('{}', { status: 200 }); };
  const w1 = withChatgptAuth(base, auth.tokenSource());
  const notIn = await w1('https://api.openai.com/v1/responses', { method: 'POST', body: '{"input":[]}' });
  eq([notIn.status, sent.length], [401, 0], '登录失效: 回 401 chatgpt_not_signed_in, 不发请求');
  const w2 = withChatgptAuth(base, async () => { const e = new Error('net'); e.transient = true; throw e; });
  const flaky = await w2('https://api.openai.com/v1/responses', { method: 'POST', body: '{"input":[]}' });
  ok(flaky.status === 503 && /chatgpt_token_unavailable/.test(await flaky.text()), '临时续不上: 回 503(可重试), 不让人去重新登录');

  console.log('\n[退出 · 再登录 · 型号清单]');
  // 重新登录一次(同一账号, 用存着的 client_id)
  const r3 = await auth.login({ openExternal: async (url) => {
    const q = new URL(url).searchParams;
    ok(q.get('client_id') === 'oaiapp_123' && !q.has('agent_name_hint') && q.get('login_hint') === 'me@example.com', '再登录用存着的 client_id + login_hint');
    nonceSeen = q.get('nonce');
    hit(`${q.get('redirect_uri')}?code=C2&state=${q.get('state')}`);   // 再登录的回调可以不带 client_id
  } });
  eq(r3.ok, true, '再登录成功(回调没带 client_id 也行)');
  const m = await auth.listModelOptions([{ id: 'chatgpt/fallback', label: 'f' }]);
  eq(m.options.map((x) => x.id), ['chatgpt/gpt-a', 'chatgpt/gpt-b'], '型号: 只留 visibility=list, 加 chatgpt/ 前缀, 保持顺序');
  eq([m.source, m.options[0].label], ['live', 'GPT A (gpt-a)'], '现拉的, 显示名带 slug');
  const lo = await auth.logout();
  eq(lo, { ok: true, revoked: true }, '退出: 远端吊销确认');
  const rv = posts.find((p) => p.revoke).revoke;
  eq([rv.token_type_hint, rv.client_id, !!rv.token], ['refresh_token', 'oaiapp_123', true], '吊销: refresh_token + 发下来的 client_id');
  const kept = JSON.parse(sec.m.chatgpt_oauth);
  eq([kept.client_id, kept.email, 'id_token' in kept, 'refresh_token' in kept], ['oaiapp_123', 'me@example.com', false, false], '退出后只留注册信息, id_token 也清(下次不带 id_token_hint)');
  const fb = await auth.listModelOptions([{ id: 'chatgpt/fallback', label: 'f' }]);
  eq([fb.source, fb.options[0].id], ['fallback', 'chatgpt/fallback'], '拉不到才用兜底清单');

  console.log('\n[没给额度权限]');
  scope = 'email openid profile offline_access';
  const r4 = await auth.login({ openExternal: async (url) => {
    const q = new URL(url).searchParams; nonceSeen = q.get('nonce');
    hit(`${q.get('redirect_uri')}?code=C3&state=${q.get('state')}`);
  } });
  eq([r4.ok, r4.planEnabled, auth.usable()], [true, false, false], '登录留着, 但标成不能用订阅额度');
  err = null; try { await auth.getAccessToken(); } catch (e) { err = e; }
  ok(err && err.code === 'not_signed_in', '这时不给 token');
  const r5 = auth.login({ openExternal: async (url) => { ok(new URL(url).searchParams.get('prompt') === 'consent', '再点登录: 带 prompt=consent 重新征求'); const q = new URL(url).searchParams; hit(`${q.get('redirect_uri')}?error=access_denied&state=${q.get('state')}`); } });
  eq((await r5).error, 'access_denied', '用户拒绝: 停下, 不换 token');

  console.log('\n[换完 token 存不进去]');
  // 12-11 tester's note: the personal wiring only exposed secrets.get, so the token-save step throws → the browser page gets cut off, which looks like "connection refused"
  const realSet = sec.set; sec.set = undefined;
  let failPage = null;
  const r6 = await auth.login({ openExternal: async (url) => {
    const q = new URL(url).searchParams; nonceSeen = q.get('nonce');
    hit(`${q.get('redirect_uri')}?code=C4&state=${q.get('state')}`).then((x) => { failPage = x; });
  } });
  sec.set = realSet;
  await new Promise((res) => setTimeout(res, 50));
  eq(r6.ok, false, '存不进去: 登录算失败');
  eq(failPage && failPage.status, 400, '浏览器那页收到失败页, 不是连接被掐断');

  console.log('\n[换账号]');
  scope = 'chatgpt.tokens.use.direct email offline_access openid profile resource.invoke';
  const host0 = JSON.parse(sec.m.chatgpt_oauth).ext_agent_host_id;
  const revokesBefore = posts.filter((p) => p.revoke).length;
  who = { sub: 'user-2', email: 'other@example.com' };
  let swq = null;
  const r7 = await auth.switchAccount({ openExternal: async (url) => {
    swq = Object.fromEntries(new URL(url).searchParams); nonceSeen = swq.nonce;
    hit(`${swq.redirect_uri}?code=C5&state=${swq.state}&client_id=oaiapp_456`);
  } });
  eq([swq.client_id, 'agent_name_hint' in swq, 'login_hint' in swq, 'id_token_hint' in swq, swq.ext_agent_host_id],
    ['dynamic_agent_client', true, false, false, host0], '换账号: 按第一次登录注册, 不带上个账号的 hint, 本机 host id 不变');
  eq(posts.filter((p) => p.revoke).length - revokesBefore, 1, '换账号: 先吊销原账号的会话');
  eq([r7.ok, r7.email, r7.revoked], [true, 'other@example.com', true], '换成另一个账号一次登上');
  const sw = JSON.parse(sec.m.chatgpt_oauth);
  eq([sw.client_id, sw.subject, sw.email, sw.plan_enabled], ['oaiapp_456', 'user-2', 'other@example.com', true], '存的是新账号和新注册');
  eq([auth.status().signedIn, auth.status().email, auth.usable()], [true, 'other@example.com', true], '状态: 新账号已登录可用');

  console.log('\n[换回用过的账号: 用原来的注册, 不新增应用]');
  eq(auth.status().accounts, [{ id: 'oaiapp_123', email: 'me@example.com', current: false }, { id: 'oaiapp_456', email: 'other@example.com', current: true }], '用过的两个账号都记着, 标出当前这个');
  ok(!JSON.stringify(JSON.parse(sec.m.chatgpt_oauth_accounts)).match(/RT|AT/), '用过的账号清单里没有 token');
  who = { sub: 'user-1', email: 'me@example.com' };
  let bq = null;
  const r8 = await auth.switchAccount({ account: 'oaiapp_123', openExternal: async (url) => {
    bq = Object.fromEntries(new URL(url).searchParams); nonceSeen = bq.nonce;
    hit(`${bq.redirect_uri}?code=C6&state=${bq.state}`);
  } });
  eq([bq.client_id, 'agent_name_hint' in bq, bq.login_hint, bq.ext_agent_host_id], ['oaiapp_123', false, 'me@example.com', host0], '选老账号: 用它原来的 client_id 再授权, 不带 agent_name_hint(不注册新应用)');
  eq([r8.ok, r8.email, JSON.parse(sec.m.chatgpt_oauth).client_id], [true, 'me@example.com', 'oaiapp_123'], '换回老账号一次登上');
  eq(auth.status().accounts.map((x) => [x.id, x.current]), [['oaiapp_456', false], ['oaiapp_123', true]], '清单还是两个, 没多出来');
  eq((await auth.switchAccount({ account: 'oaiapp_nope', openExternal: async () => {} })).error, 'unknown_account', '不认识的账号 id: 不退出, 直接报错');
  eq(auth.status().signedIn, true, '报错时原登录还在');

  console.log('\n[等浏览器时: 重新打开 · 取消]');
  eq([auth.cancelLogin().ok, auth.reopenLogin(() => {}).ok], [false, false], '没在等浏览器: 取消 / 重新打开都不做事');
  const opens = [];
  const pend = auth.login({ openExternal: async (url) => { opens.push(url); } });
  await new Promise((res) => setTimeout(res, 30));
  eq(auth.status().loggingIn, true, '点了登录: 在等浏览器');
  eq(auth.reopenLogin((url) => { opens.push(url); }).ok, true, '重新打开登录页');
  eq([opens.length, opens[0] === opens[1]], [2, true], '再开的是同一个授权页(state 不变, 浏览器回来照样认)');
  const cbPort = new URL(new URL(opens[0]).searchParams.get('redirect_uri')).port;
  eq(auth.cancelLogin().ok, true, '点取消');
  eq((await pend).error, 'cancelled', '等着的登录立刻返回 cancelled');
  eq(auth.status().loggingIn, false, '不再显示「在等浏览器」');
  const refused = await new Promise((res) => http.get(`http://127.0.0.1:${cbPort}/auth/callback`, () => res(false)).on('error', () => res(true)));
  eq(refused, true, '本机回调口已关');
  eq([auth.status().signedIn, auth.status().email], [true, 'me@example.com'], '普通登录取消: 原来的登录不受影响');
  const pend2 = auth.switchAccount({ openExternal: async () => {} });
  await new Promise((res) => setTimeout(res, 30));
  auth.cancelLogin();
  eq((await pend2).error, 'cancelled', '换账号中途取消');
  const back = JSON.parse(sec.m.chatgpt_oauth);
  eq([back.client_id, back.email, 'refresh_token' in back], ['oaiapp_123', 'me@example.com', false], '换回原账号的注册(已退出, 再点登录按原账号授权、不新增应用)');
  // 1.3 之前登的: 只有 chatgpt_oauth, 没有清单 → 读的时候把它算进去
  const old = fakeSecrets(); old.m.chatgpt_oauth = JSON.stringify({ client_id: 'oaiapp_old', subject: 'user-9', email: 'old@example.com', refresh_token: 'R' });
  eq(create({ secrets: old, settings: fakeSettings(), fetchImpl, log: () => {} }).status().accounts, [{ id: 'oaiapp_old', email: 'old@example.com', current: true }], '老版本留下的登录也算一个用过的账号');

  console.log('\n[接入方式 chatgpt 的接线]');
  const env = require('../core/agent/env');
  eq([env.chatgptModel('gpt-x'), env.chatgptModel('chatgpt/gpt-x'), env.chatgptModel('openai/gpt-x'), env.chatgptModel('')], ['chatgpt/gpt-x', 'chatgpt/gpt-x', 'chatgpt/gpt-x', ''], '型号补 chatgpt/ 前缀, 别家前缀换掉, 空的不猜');
  eq(env.classifySdkError('authentication_failed', 'chatgpt', 401).kind, 'chatgpt_auth', '认证失败 → chatgpt_auth(不给 Claude 重登按钮)');
  eq(env.classifySdkError('authentication_failed', 'subscription', 401).kind, 'oauth_expired', 'Claude 订阅照旧 oauth_expired');
  eq(env.classifySdkError('authentication_failed', 'api', 401).kind, 'key_bad', 'key 照旧 key_bad');
  eq(env.classifySdkError('billing_error', 'chatgpt', 429).kind, 'quota', '套餐用量满 → quota 横幅(原文带去哪查用量)');
  eq(env.classifySdkError('server_error', 'chatgpt', 503), null, '503 暂时不可用不算接入故障');
  eq(env.classifyAccessError('API Error: 401 chatgpt_not_signed_in', 'chatgpt').kind, 'chatgpt_auth', '正文兜底也归 chatgpt_auth');
  require('./host-wiring');   // util.js 一加载就要宿主的 paths
  const { resolveSdkKind } = require('../core/agent/util');
  process.env.BUTLER_AGENT_SDK = 'claude-code';
  eq(await resolveSdkKind({ accessMode: 'chatgpt' }), 'butler', '🔴 ChatGPT 订阅恒走 Butler 引擎(整台强制 claude-code 也一样)');
  delete process.env.BUTLER_AGENT_SDK;
  const list = require('../core/config/models/list.json');
  const rule = list.windowRules.find((r) => new RegExp(r.pattern, 'i').test('chatgpt/gpt-6.2-sol'));
  eq(rule && rule.window, 200000, '窗口: chatgpt/ 型号先被保守 200K 那条认走, 不掉进 1M 兜底');
  ok(Array.isArray(list.chatgpt) && list.chatgpt.every((o) => /^chatgpt\//.test(o.id)), '兜底清单都带 chatgpt/ 前缀');

  console.log(`\n${pass} 过 / ${fail} 挂`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
