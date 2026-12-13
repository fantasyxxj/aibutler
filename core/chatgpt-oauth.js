// chatgpt-oauth.js — 「用 ChatGPT 登录」的协议层: PKCE · 授权地址 · 换 token · 续期 · 吊销 · 验 ID token · 拉型号清单。
// 不存东西也不碰 Electron(存取、单飞、回调服务器在 chatgpt-auth.js), 所以测试进程里能直接测。
//
// 全部照官方文档(developers.openai.com/siwc/token-sharing-open-source, 2026-12-10 核):
//   - 开源/本机应用自助接入, 不要 client_secret。第一次用 client_id=dynamic_agent_client + ext_agent_host_id
//     (每台机器一个、稳定、不透明) + agent_name_hint(应用真名, 只在首次注册时带), 回调给出发下来的 client_id(oaiapp_…),
//     之后的登录、换 token、续期、吊销都用它, 绝不存 dynamic_agent_client
//   - 回调只能是 http://127.0.0.1:<端口>/auth/callback(不许 localhost); 端口每次可以不同, 但同一次授权里
//     授权请求和换 token 必须是一模一样的那个地址
//   - 每次授权都要新的 state / nonce / PKCE(S256); 换完要验 ID token(签名 · iss · aud · exp · nonce),
//     还要看授权范围里有没有 chatgpt.tokens.use.direct —— 光有 ID token 不代表能用订阅额度
//   - 🔴 不许借用 Codex CLI 的 client_id, 也不许碰 chatgpt.com/backend-api
'use strict';

const crypto = require('crypto');

const ISSUER = 'https://auth.openai.com';
const AUTHORIZE_URL = `${ISSUER}/api/accounts/authorize`;
const TOKEN_URL = `${ISSUER}/api/accounts/oauth/token`;
const REVOKE_URL = `${ISSUER}/api/accounts/oauth/revoke`;     // openid-configuration 的 revocation_endpoint
const JWKS_URL = `${ISSUER}/.well-known/jwks.json`;
const RESOURCE = 'https://api.openai.com/v1';
const MODELS_URL = `${RESOURCE}/models`;
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const SCOPE = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
const DYNAMIC_CLIENT = 'dynamic_agent_client';
const AGENT_NAME = 'aibutler';
const CALLBACK_PATH = '/auth/callback';
const PREFERRED_PORT = 1455;          // 文档示例端口; 被占就换一个(文档允许端口变, 路径不许变)

// 续期失败里「这把续期 token 废了, 只能重新登录」的那几种(文档 Refresh errors)
const TERMINAL_REFRESH = new Set(['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused']);

class OAuthError extends Error {
  // code = 服务端给的机器可读码(invalid_grant …); status = HTTP 状态; transient = 断网 / 5xx 这类过会儿再试就好的
  constructor(code, message, { status = null, transient = false } = {}) {
    super(message || code);
    this.code = code; this.status = status; this.transient = transient;
  }
}

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomToken = (n = 32) => b64url(crypto.randomBytes(n));

function newPkce() {
  const verifier = randomToken(48);
  return { verifier, challenge: b64url(crypto.createHash('sha256').update(verifier).digest()) };
}

// 每台机器一个, 第一次登录前定下来就一直用它。文档推荐 urn:uuid: 这种不透明写法, 不许带邮箱之类认得出人的东西
const newHostId = () => `urn:uuid:${crypto.randomUUID()}`;

const redirectUriFor = (port) => `http://127.0.0.1:${port}${CALLBACK_PATH}`;

// 授权地址。clientId 空 = 第一次注册(dynamic_agent_client + agent_name_hint); 有 = 用发下来的那个重新授权(不带 agent_name_hint)。
// consent = 上次没给订阅额度权限、用户在设置里明说要开: 带 prompt=consent 让授权页重新问一遍(文档: force_reconsent 要等官方确认部署后才用)
function authorizeUrl({ clientId, hostId, redirectUri, state, nonce, challenge, loginHint, idTokenHint, consent }) {
  const fresh = !clientId || clientId === DYNAMIC_CLIENT;
  const q = new URLSearchParams({
    client_id: fresh ? DYNAMIC_CLIENT : clientId,
    ...(fresh ? { agent_name_hint: AGENT_NAME } : {}),
    ext_agent_host_id: hostId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: SCOPE,
    resource: RESOURCE,
    state, nonce,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    ...(!fresh && idTokenHint ? { id_token_hint: idTokenHint } : {}),
    ...(!fresh && loginHint ? { login_hint: loginHint } : {}),
    ...(consent ? { prompt: 'consent' } : {}),
  });
  return `${AUTHORIZE_URL}?${q.toString()}`;
}

// 日志里的授权地址: id_token_hint 必须抹掉(文档), state / nonce / code_challenge / login_hint 也一并抹 ——
// 日志要发给远端测试者, 只留看得出「参数对不对」的那些(client_id · host id · redirect_uri · scope · resource)
const REDACT = ['id_token_hint', 'login_hint', 'state', 'nonce', 'code_challenge'];
const redactUrl = (u) => REDACT.reduce((s, k) => s.replace(new RegExp(`([?&]${k}=)[^&]+`), '$1[redacted]'), String(u));
// 邮箱只留首字母和域名(日志要外传)
const maskEmail = (e) => (e ? String(e).replace(/^(.)[^@]*(@.*)$/, '$1***$2') : '');

async function postForm(fetchImpl, url, form, timeoutMs = 20000) {
  let res;
  try {
    res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams(form).toString(), signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new OAuthError('network_error', `network: ${e && e.message}`, { transient: true });
  }
  const text = await res.text().catch(() => '');
  let j = null;
  try { j = text ? JSON.parse(text) : {}; } catch (_) { j = null; }
  if (!res.ok) {
    const code = (j && (typeof j.error === 'string' ? j.error : j.error && j.error.code)) || `http_${res.status}`;
    const desc = (j && (j.error_description || (j.error && j.error.message))) || text.slice(0, 200);
    throw new OAuthError(code, `${code}: ${desc}`, { status: res.status, transient: res.status >= 500 || res.status === 429 });
  }
  return j || {};
}

// 授权码 → token。redirect_uri 必须与授权那一步一字不差; resource 同样要带
function exchangeCode({ fetchImpl = fetch, clientId, code, verifier, redirectUri }) {
  return postForm(fetchImpl, TOKEN_URL, { grant_type: 'authorization_code', client_id: clientId, code, code_verifier: verifier, redirect_uri: redirectUri, resource: RESOURCE });
}

// 续期: 不带 scope(文档: 省略才保留原授权); 成功会发一把新的续期 token, 旧的作废
function refreshTokens({ fetchImpl = fetch, clientId, refreshToken }) {
  return postForm(fetchImpl, TOKEN_URL, { grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken, resource: RESOURCE });
}

// 吊销续期会话。200 空响应 = 成功(token 本来就失效了也回 200)
async function revoke({ fetchImpl = fetch, clientId, refreshToken }) {
  await postForm(fetchImpl, REVOKE_URL, { token: refreshToken, token_type_hint: 'refresh_token', client_id: clientId });
  return true;
}

function decodeJwt(t) {
  const parts = String(t || '').split('.');
  if (parts.length !== 3) throw new OAuthError('bad_id_token', 'id_token is not a JWT');
  const dec = (s) => JSON.parse(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  return { header: dec(parts[0]), payload: dec(parts[1]), signed: `${parts[0]}.${parts[1]}`, sig: Buffer.from(parts[2].replace(/-/g, '+').replace(/_/g, '/'), 'base64') };
}

let _jwks = null, _jwksAt = 0;
async function fetchJwks(fetchImpl) {
  if (_jwks && Date.now() - _jwksAt < 3600_000) return _jwks;
  const res = await fetchImpl(JWKS_URL, { signal: AbortSignal.timeout(15000) }).catch((e) => { throw new OAuthError('network_error', `jwks: ${e && e.message}`, { transient: true }); });
  if (!res.ok) throw new OAuthError('jwks_unavailable', `jwks HTTP ${res.status}`, { transient: true });
  _jwks = await res.json(); _jwksAt = Date.now();
  return _jwks;
}

// 验 ID token: RS256 签名对得上 OpenAI 公布的公钥 · iss · aud 含发下来的 client_id · 没过期 · nonce 是这次授权的
async function verifyIdToken(idToken, { clientId, nonce, fetchImpl = fetch, jwks = null, now = Date.now() }) {
  const { header, payload, signed, sig } = decodeJwt(idToken);
  if (header.alg !== 'RS256') throw new OAuthError('bad_id_token', `unexpected alg ${header.alg}`);
  const keys = ((jwks || await fetchJwks(fetchImpl)).keys || []);
  const jwk = keys.find((k) => k.kid === header.kid) || (keys.length === 1 ? keys[0] : null);
  if (!jwk) throw new OAuthError('bad_id_token', `no JWKS key for kid ${header.kid}`);
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  if (!crypto.verify('RSA-SHA256', Buffer.from(signed), key, sig)) throw new OAuthError('bad_id_token', 'id_token signature mismatch');
  if (payload.iss !== ISSUER) throw new OAuthError('bad_id_token', `iss ${payload.iss}`);
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(clientId)) throw new OAuthError('bad_id_token', 'aud does not match the issued client_id');
  if (!(Number(payload.exp) * 1000 > now - 60_000)) throw new OAuthError('bad_id_token', 'id_token expired');
  if (nonce && payload.nonce !== nonce) throw new OAuthError('bad_id_token', 'nonce mismatch');
  return payload;
}

// 实际给了哪些权限: 先看 token 响应的 scope, 没有再看 access token 里的 scope 声明
function grantedScopes(tok) {
  let s = tok && typeof tok.scope === 'string' ? tok.scope : '';
  if (!s && tok && tok.access_token) { try { s = decodeJwt(tok.access_token).payload.scope || ''; } catch (_) {} }
  return String(s).split(/\s+/).filter(Boolean).sort();
}

// token 响应 → 落盘那条记录里随 token 一起换的几个字段(文档: access / 到期 / 权限 / 续期 token 一起换)
function tokenFields(tok, now = Date.now()) {
  const ttl = Number(tok.expires_in) > 0 ? Number(tok.expires_in) : 3600;
  const earliest = Number(tok.earliest_refresh_at);
  return {
    access_token: tok.access_token,
    ...(tok.refresh_token ? { refresh_token: tok.refresh_token } : {}),
    ...(tok.id_token ? { id_token: tok.id_token } : {}),
    token_type: tok.token_type || 'Bearer',
    expires_at: now + ttl * 1000,
    // earliest_refresh_at: 文档列在 token 响应里, 没写单位 —— 按 Unix 秒读, 量级像毫秒就当毫秒
    ...(Number.isFinite(earliest) && earliest > 0 ? { earliest_refresh_at: earliest > 1e12 ? earliest : earliest * 1000 } : {}),
    scopes: grantedScopes(tok),
    saved_at: new Date(now).toISOString(),
  };
}

// 这个账号能选哪些型号: 同一把 access token 问 /v1/models, 只留 visibility=list 的, 保持服务端给的顺序
async function listModels({ fetchImpl = fetch, accessToken }) {
  const res = await fetchImpl(MODELS_URL, { headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new OAuthError(`http_${res.status}`, `models HTTP ${res.status}`, { status: res.status, transient: res.status >= 500 });
  const j = await res.json();
  const rows = Array.isArray(j.models) ? j.models : (Array.isArray(j.data) ? j.data : []);
  return rows.filter((m) => m && (m.visibility == null ? true : m.visibility === 'list'))
    .map((m) => ({ slug: m.slug || m.id, display_name: m.display_name || m.slug || m.id }))
    .filter((m) => m.slug);
}

module.exports = {
  ISSUER, AUTHORIZE_URL, TOKEN_URL, REVOKE_URL, JWKS_URL, RESOURCE, MODELS_URL, SCOPE, PLAN_SCOPE, DYNAMIC_CLIENT, AGENT_NAME,
  CALLBACK_PATH, PREFERRED_PORT, TERMINAL_REFRESH, OAuthError,
  b64url, randomToken, newPkce, newHostId, redirectUriFor, authorizeUrl, redactUrl, maskEmail,
  exchangeCode, refreshTokens, revoke, decodeJwt, verifyIdToken, grantedScopes, tokenFields, listModels,
};
