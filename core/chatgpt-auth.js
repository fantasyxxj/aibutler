// chatgpt-auth.js — 「ChatGPT 订阅」登录态的唯一主人: 登录(本机回调服务器 + 系统浏览器) · 存 · 续期 · 退出 · 给引擎发 token。
// 协议细节在 chatgpt-oauth.js; 这里管状态和时序。
//
// 🔴 为什么续期归这里(主进程), 不归引擎:
//   人格全在主进程里跑(Butler 引擎是进程内 import, 不是子进程), 同一时刻可能有好几个人格、外加它们的子代理在用同一个登录。
//   续期 token 每续一次就换一把、旧的立刻作废(文档: 同一会话的续期要串行, 两边抢着续会互相作废)。
//   所以只能有一个地方续: 本模块一个进程内单飞锁, 续完先落盘(加密的 secrets.json)再把新 token 交出去。
//   引擎那边每次请求都来这里现取(options.chatgptToken), 自己不存 token —— 会话跑多久都拿得到最新的那把。
// 🔴 不在后台定时续: 只在有请求要发、token 快到期时才续(文档要求后台使用先取得用户明示同意, 没有请求就没有理由续)。
// 存的东西(一条记录, key = chatgpt_oauth): client_id(发下来的 oaiapp_…) · ext_agent_host_id · 邮箱 · sub · 三把 token · 到期 · 权限。
// 退出只清三把 token, client_id / 邮箱 / 本机 host id 留着, 下次登录同一账号不会再注册一个新应用(文档 Sign out)。
// 用过的每个账号的注册另存一份(key = chatgpt_oauth_accounts, 只有 client_id · 账号 · 邮箱, 没有 token):
//   换账号时选老账号就用它原来的 client_id 再授权, 只有选「用新账号」才走首次注册 —— 否则每换一次, 用户 ChatGPT 设置里就多一条同名应用。
'use strict';

const http = require('http');
const o = require('./chatgpt-oauth');

const SECRET_KEY = 'chatgpt_oauth';
const ACCOUNTS_KEY = 'chatgpt_oauth_accounts';
const HOST_ID_SETTING = 'chatgptHostId';    // 本机 host id 不是凭据(文档: 不透明标识, 不是身份证明), 放明文设置
const REFRESH_SKEW_MS = 5 * 60 * 1000;      // 离到期不到 5 分钟就续
const FORCE_COOLDOWN_MS = 30 * 1000;        // 被 401 逼着强制续: 30 秒内刚续过就不再续(防一批并发请求把续期打成风暴)
const LOGIN_TIMEOUT_MS = 10 * 60 * 1000;

// 该不该续(纯函数, 测试直接调)。快到期才续; 服务端给了 earliest_refresh_at 而 token 还没真过期时, 不早于它续
function needsRefresh(rec, now = Date.now(), skew = REFRESH_SKEW_MS) {
  if (!rec || !rec.access_token) return true;
  const exp = Number(rec.expires_at) || 0;
  if (now < exp - skew) return false;
  if (now < exp && Number(rec.earliest_refresh_at) > now) return false;
  return true;
}

// 回调页(用户浏览器里那一页)。texts 由宿主按界面语言给; 没给用英文
function page(ok, texts = {}, detail = '') {
  const title = ok ? (texts.ok_title || 'Signed in to aibutler') : (texts.fail_title || 'Sign-in did not complete');
  const body = ok ? (texts.ok_body || 'You can close this tab and go back to aibutler.') : (texts.fail_body || 'Go back to aibutler and try again.');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title>`
    + '<style>body{font:15px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;display:flex;align-items:center;justify-content:center;height:90vh;margin:0;background:#f6f6f4;color:#222}'
    + '@media(prefers-color-scheme:dark){body{background:#1d1d1b;color:#eee}}div{text-align:center;max-width:420px}h1{font-size:20px;margin:0 0 10px}p{opacity:.75;margin:0}</style>'
    + `<div><h1>${ok ? '✓ ' : ''}${esc(title)}</h1><p>${esc(body)}</p>${detail ? `<p style="margin-top:10px;font-size:12px">${esc(detail)}</p>` : ''}</div>`;
}

function notSignedIn(msg) { const e = new Error(msg || 'not signed in with ChatGPT'); e.code = 'not_signed_in'; return e; }
function transient(msg) { const e = new Error(msg); e.transient = true; return e; }

// deps: secrets(get/set/available) · settings(read/write) · fetchImpl · now · log
function create(deps = {}) {
  const fetchImpl = deps.fetchImpl || ((...a) => fetch(...a));
  const now = deps.now || (() => Date.now());
  const log = deps.log || ((s) => console.log(s));
  const listeners = new Set();
  let _rec;                 // 内存里那份(undefined = 还没读过盘); 写盘时一并换
  let _refreshing = null;   // 续期单飞
  let _login = null;        // 登录单飞
  let _cancelLogin = null;  // 正在等浏览器时: 调它就停等(用户点了「取消」)
  let _lastRefreshAt = 0;     // 上次续成功的时刻(强制续的冷却用)
  let lastAuthorizeUrl = '';

  function read() {
    if (_rec !== undefined) return _rec;
    try { const raw = deps.secrets.get(SECRET_KEY); _rec = raw ? JSON.parse(raw) : null; }
    catch (_) { _rec = null; }
    return _rec;
  }
  function write(rec) {
    const r = deps.secrets.set(SECRET_KEY, rec ? JSON.stringify(rec) : '');
    if (r && r.ok === false) throw new Error(r.error === 'encryption_unavailable' ? 'keychain_unavailable' : (r.error || 'save_failed'));
    _rec = rec || null;
  }
  // 用过的账号(注册): 按账号(sub)去重, 同一账号以最新的注册为准。当前这份记录没进过清单的(1.3 之前登的)读的时候补进来
  function accountsRaw() {
    let list = [];
    try { const raw = deps.secrets.get(ACCOUNTS_KEY); list = raw ? JSON.parse(raw) : []; } catch (_) { list = []; }
    if (!Array.isArray(list)) list = [];
    const rec = read();
    if (rec && rec.client_id && rec.subject && !list.some((a) => a.subject === rec.subject)) list.push(slim(rec));
    return list;
  }
  const slim = (rec) => ({ client_id: rec.client_id, subject: rec.subject, email: rec.email || '' });
  function remember(rec) {
    if (!rec || !rec.client_id || !rec.subject) return;
    const list = accountsRaw().filter((a) => a.subject !== rec.subject && a.client_id !== rec.client_id);
    deps.secrets.set(ACCOUNTS_KEY, JSON.stringify([...list, slim(rec)]));
  }
  // 给界面: 邮箱 + 是不是当前这个(不给 client_id 之外的东西; client_id 不是凭据, 拿它当选择的键)
  function accounts() {
    const cur = read();
    return accountsRaw().map((a) => ({ id: a.client_id, email: a.email, current: !!(cur && cur.client_id === a.client_id) }));
  }

  const emit = (why) => { for (const f of listeners) { try { f(why); } catch (_) {} } };

  function hostId() {
    const s = deps.settings.read() || {};
    if (s[HOST_ID_SETTING]) return s[HOST_ID_SETTING];
    const id = o.newHostId();
    deps.settings.write({ [HOST_ID_SETTING]: id });
    return id;
  }

  // 只留「这个账号在本机注册过」那部分, 三把 token 清掉
  const mappingOnly = (rec, extra = {}) => ({ client_id: rec.client_id, ext_agent_host_id: rec.ext_agent_host_id, email: rec.email || '',
    subject: rec.subject || '', issuer: rec.issuer || o.ISSUER, welcomed: !!rec.welcomed, ...extra });

  function status() {
    const rec = read();
    const signedIn = !!(rec && rec.refresh_token);
    return {
      signedIn, email: (rec && rec.email) || '', planEnabled: signedIn ? rec.plan_enabled !== false : false,
      needsLogin: !!(rec && !rec.refresh_token && rec.reason), reason: (rec && rec.reason) || '',
      loggingIn: !!_login, showWelcome: signedIn && rec.plan_enabled !== false && !rec.welcomed,
      keychain: deps.secrets.available ? deps.secrets.available() : true,
      accounts: accounts(),
    };
  }
  const usable = () => { const s = status(); return s.signedIn && s.planEnabled; };

  // ── 给引擎的 token ──
  async function getAccessToken({ force = false } = {}) {
    const rec = read();
    if (!rec || !rec.refresh_token) throw notSignedIn(rec && rec.reason ? `ChatGPT sign-in ended (${rec.reason})` : '');
    if (rec.plan_enabled === false) throw notSignedIn('ChatGPT plan usage was not granted at sign-in');
    if (!force && !needsRefresh(rec, now())) return rec.access_token;
    if (force && now() - _lastRefreshAt < FORCE_COOLDOWN_MS && !needsRefresh(rec, now())) return rec.access_token;
    return refreshOnce();
  }

  function refreshOnce() {
    if (_refreshing) return _refreshing;
    _refreshing = (async () => {
      const rec = read();
      if (!rec || !rec.refresh_token) throw notSignedIn();
      log(`[chatgpt] 续期开始 · client_id=${rec.client_id} · access token ${Number(rec.expires_at) > now() ? `还剩 ${Math.round((Number(rec.expires_at) - now()) / 1000)}s` : '已过期'}`);
      try {
        const tok = await o.refreshTokens({ fetchImpl, clientId: rec.client_id, refreshToken: rec.refresh_token });
        if (!tok.access_token) throw new o.OAuthError('bad_token_response', 'refresh returned no access_token');
        // 文档: access / 到期 / 权限 / 续期 token 一起换, 先落盘再交出去
        const next = { ...rec, ...o.tokenFields(tok, now()) };
        if (!next.scopes.includes(o.PLAN_SCOPE)) next.plan_enabled = false;
        write(next);
        _lastRefreshAt = now();
        log(`[chatgpt] 续期 HTTP 200 · 新 token 到 ${new Date(next.expires_at).toISOString()} · 续期 token ${tok.refresh_token ? '已轮换并落盘' : '未轮换'} · 授权范围=${next.scopes.join(' ')}`);
        return next.access_token;
      } catch (e) {
        if (e instanceof o.OAuthError && o.TERMINAL_REFRESH.has(e.code)) {
          // 续期 token 废了: 清掉 token, 留注册信息, 等用户重新登录(文档 Refresh errors)
          write(mappingOnly(rec, { reason: e.code }));
          log(`[chatgpt] 续期失败 HTTP ${e.status} ${e.message} → 登录已失效, 清掉 token, 等重新登录`);
          emit('expired');
          throw notSignedIn(`ChatGPT sign-in expired (${e.code})`);
        }
        if (e instanceof o.OAuthError && e.code === 'invalid_client') {
          log('[chatgpt] 续期被拒 invalid_client(客户端配置问题), token 原样留着');
          throw notSignedIn('ChatGPT client registration was rejected (invalid_client)');
        }
        // 断网 / 5xx: 凭据留着; 手上那把还没真过期就先接着用
        log(`[chatgpt] 续期暂时失败 HTTP ${(e && e.status) || '-'} ${e && e.message}(凭据保留)`);
        if (rec.access_token && now() < Number(rec.expires_at)) return rec.access_token;
        throw transient(`ChatGPT token refresh failed: ${e && e.message}`);
      }
    })().finally(() => { _refreshing = null; });
    return _refreshing;
  }

  // ── 登录 ──
  // 本机回调服务器: 先 1455, 被占就让系统给一个空端口(文档: 端口可以变, 路径与 127.0.0.1 不许变)
  function listen(handler) {
    return new Promise((resolve, reject) => {
      const tryPort = (port) => {
        const srv = http.createServer(handler);
        srv.once('error', (e) => { if (e.code === 'EADDRINUSE' && port !== 0) tryPort(0); else reject(e); });
        srv.listen(port, '127.0.0.1', () => resolve({ server: srv, port: srv.address().port }));
      };
      tryPort(o.PREFERRED_PORT);
    });
  }

  // openExternal(url) 由宿主给(Electron shell.openExternal); texts = 回调页文案; explain(r) = 把失败结果翻成给人看的一句(回调页用, 宿主给)。
  // 返回 { ok, email?, planEnabled?, error?, status?, detail? } —— 失败时 detail 是服务端原话 / 异常原文, 界面拿它说清原因
  function login({ openExternal, texts = {}, timeoutMs = LOGIN_TIMEOUT_MS, explain = null } = {}) {
    // 已经在等浏览器了: 不另起一次(两个 state 只有一个能回来), 把同一个授权页再打开一遍, 免得用户关掉那页就卡十分钟
    if (_login) { if (openExternal && lastAuthorizeUrl) Promise.resolve(openExternal(lastAuthorizeUrl)).catch(() => {}); return _login; }
    _login = run().finally(() => { _login = null; emit('login-end'); });
    emit('login-start');
    return _login;

    async function run() {
      const prev = read() || {};
      const savedClient = prev.client_id || '';
      const { verifier, challenge } = o.newPkce();
      const state = o.randomToken(24), nonce = o.randomToken(24);
      let server = null, timer = null, settle, answer = null;
      const done = new Promise((r) => { settle = r; });
      _cancelLogin = () => settle({ cancelled: true });
      try {
        const handler = (req, res) => {
          const u = new URL(req.url, 'http://127.0.0.1');
          if (u.pathname !== o.CALLBACK_PATH) { res.writeHead(404).end(); return; }
          const q = Object.fromEntries(u.searchParams);
          // state 对不上: 不是这次授权的回跳(旧标签页 / 别人捣乱), 不理它, 继续等真的那个
          if (q.state !== state) { res.writeHead(400, { 'content-type': 'text/html; charset=utf-8' }).end(page(false, texts, 'state mismatch')); return; }
          settle({ q, res });
        };
        ({ server } = await listen(handler));
        const redirectUri = o.redirectUriFor(server.address().port);
        const url = o.authorizeUrl({ clientId: savedClient, hostId: prev.ext_agent_host_id || hostId(), redirectUri, state, nonce, challenge,
          loginHint: prev.email, idTokenHint: prev.id_token, consent: prev.plan_enabled === false });
        lastAuthorizeUrl = url;
        log(`[chatgpt] 开始登录(${savedClient ? `再授权 client_id=${savedClient}` : '首次注册 dynamic_agent_client'}) · 回调 ${redirectUri}${server.address().port === o.PREFERRED_PORT ? '' : '(1455 被占, 换了端口)'} · ${o.redactUrl(url)}`);
        timer = setTimeout(() => settle({ timeout: true }), timeoutMs);
        await openExternal(url);
        const got = await done;
        if (got.timeout) { log('[chatgpt] 登录超时: 10 分钟内没等到浏览器回调'); return { ok: false, error: 'timeout' }; }
        if (got.cancelled) { log('[chatgpt] 登录已取消(用户在管家里点了取消)'); return { ok: false, error: 'cancelled' }; }
        const { q, res } = got;
        log(`[chatgpt] 回调到了 · 参数=${Object.keys(q).sort().join(',')} · client_id=${q.client_id || '(没带)'}${q.error ? ` · error=${q.error} ${q.error_description || ''}` : ''}`);
        answer = (ok, detail) => { try { res.writeHead(ok ? 200 : 400, { 'content-type': 'text/html; charset=utf-8' }).end(page(ok, texts, detail)); } catch (_) {} };
        const fail = (r) => { let why = ''; try { why = explain ? explain(r) : ''; } catch (_) {} answer(false, why || r.detail || r.error); return { ok: false, ...r }; };
        if (q.error) return fail({ error: q.error, detail: q.error_description || '' });
        // 新注册: 回调必须带发下来的 client_id; 重新授权: 回调可以不带, 带了就必须是原来那个
        const issued = savedClient || q.client_id || '';
        if (!issued) { answer(false, 'registration incomplete'); return { ok: false, error: 'registration_incomplete' }; }
        if (savedClient && q.client_id && q.client_id !== savedClient) { answer(false, 'client mismatch'); return { ok: false, error: 'client_mismatch' }; }
        if (issued === o.DYNAMIC_CLIENT) { answer(false, 'registration incomplete'); return { ok: false, error: 'registration_incomplete' }; }
        if (!q.code) { answer(false, 'no code'); return { ok: false, error: 'no_code' }; }
        let tok, claims;
        try {
          tok = await o.exchangeCode({ fetchImpl, clientId: issued, code: q.code, verifier, redirectUri });
          log(`[chatgpt] 换 token HTTP 200 · client_id=${issued} · 授权范围=${o.grantedScopes(tok).join(' ') || '(空)'} · 有续期 token=${!!tok.refresh_token} · expires_in=${tok.expires_in}`);
          claims = await o.verifyIdToken(tok.id_token, { clientId: issued, nonce, fetchImpl, now: now() });
          log(`[chatgpt] ID token 验过(签名 · iss · aud · exp · nonce) · ${o.maskEmail(claims.email)}`);
        } catch (e) {
          log(`[chatgpt] ${tok ? '验 ID token' : '换 token'}失败 · HTTP ${(e && e.status) || '-'} · ${e && e.message}`);
          return fail({ error: (e && e.code) || String(e && e.message), status: (e && e.status) || null, detail: String((e && e.message) || ''), transient: !!(e && e.transient) });
        }
        // 同一个注册回来的却是另一个人: 不拿新 token 盖掉原账号的, 也不留这个注册(下次点登录就按新账号注册; 原账号的注册在用过的清单里, 换账号还能选回去)
        if (savedClient && prev.subject && claims.sub !== prev.subject) {
          remember(prev);
          write(null);
          log('[chatgpt] 登回来的账号与注册时不同 → 丢掉旧注册, 让用户重新登录');
          return fail({ error: 'account_mismatch' });
        }
        const fields = o.tokenFields(tok, now());
        const planEnabled = fields.scopes.includes(o.PLAN_SCOPE);
        write({ ...fields, client_id: issued, ext_agent_host_id: prev.ext_agent_host_id || hostId(), issuer: o.ISSUER,
          subject: claims.sub, email: claims.email || prev.email || '', plan_enabled: planEnabled, welcomed: !!prev.welcomed });
        try { remember(read()); } catch (e) { log(`[chatgpt] 用过的账号清单没存上: ${e && e.message}`); }
        answer(true);
        log(`[chatgpt] ✅ 已登录 ${o.maskEmail(claims.email) || '(无邮箱)'} · client_id=${issued} · 套餐额度权限(${o.PLAN_SCOPE})=${planEnabled}`);
        emit('signed-in');
        return { ok: true, email: claims.email || '', planEnabled };
      } catch (e) {
        log(`[chatgpt] 登录出错: ${e && e.message}`);
        // The callback arrived but something after it failed: still send a page back to the browser, otherwise finally closes the connection and the user just sees "connection refused"
        const r = { error: String((e && e.message) || e), detail: String((e && e.cause && (e.cause.code || e.cause.message)) || '') };
        if (answer) { let why = ''; try { why = explain ? explain(r) : ''; } catch (_) {} answer(false, why || r.error); }
        return { ok: false, ...r };
      } finally {
        _cancelLogin = null;
        clearTimeout(timer);
        if (server) { try { server.close(); server.closeAllConnections && server.closeAllConnections(); } catch (_) {} }
      }
    }
  }

  // 等浏览器期间: 用户关了那页 → 再打开同一个授权页; 不想登了 → 取消(停等、关回调口, 登录返回 error:'cancelled')
  function reopenLogin(openExternal) {
    if (!_login || !lastAuthorizeUrl) return { ok: false };
    Promise.resolve(openExternal(lastAuthorizeUrl)).catch(() => {});
    return { ok: true };
  }
  function cancelLogin() {
    if (!_cancelLogin) return { ok: false };
    _cancelLogin();
    return { ok: true };
  }

  // ── 退出: 先吊销续期会话(断网 / 5xx 退避重试两次), 再清本地 token。吊销没确认也照样清, 返回 revoked:false 让界面说清 ──
  async function logout() {
    const rec = read();
    if (!rec) return { ok: true, revoked: true };
    let revoked = !rec.refresh_token;
    for (let i = 0; i < 3 && !revoked; i++) {
      try { await o.revoke({ fetchImpl, clientId: rec.client_id, refreshToken: rec.refresh_token }); revoked = true; }
      catch (e) {
        log(`[chatgpt] 吊销第 ${i + 1} 次失败 · HTTP ${(e && e.status) || '-'} · ${e && e.message}`);
        if (!(e && e.transient)) break;
        await new Promise((r) => setTimeout(r, 500 * 3 ** i));
      }
    }
    write(mappingOnly(rec));
    log(`[chatgpt] 已退出(远端吊销${revoked ? '已确认' : '未确认'})`);
    emit('signed-out');
    return { ok: true, revoked };
  }

  // ── 换账号: 退出(吊销) → 换上要用的那个注册 → 登录。
  // opts.account = 用过的账号的 id(client_id): 用它原来的注册再授权(带它的 login_hint), 不新增应用;
  // 没给 = 用新账号: 只留本机 host id, 按第一次登录打开授权页(不带 login_hint / id_token_hint)。
  // 注册是绑在账号上的(文档: client stays bound to its registered workspace), 新账号必须重新注册; 只退出再登会被 hint 引回原账号。
  async function switchAccount(opts = {}) {
    if (_login) return login(opts);
    const pick = opts.account ? accountsRaw().find((a) => a.client_id === opts.account) : null;
    if (opts.account && !pick) return { ok: false, error: 'unknown_account' };
    const out = await logout();
    const rec = read() || {};
    remember(rec);
    const base = { ext_agent_host_id: rec.ext_agent_host_id || hostId(), issuer: rec.issuer || o.ISSUER, welcomed: !!rec.welcomed };
    write(pick ? { ...base, ...slim(pick) } : base);
    log(pick ? `[chatgpt] 换账号: 已退出, 换回用过的账号 ${o.maskEmail(pick.email)} · client_id=${pick.client_id}` : '[chatgpt] 换账号: 已退出, 用新账号 → 按第一次登录打开授权页');
    const r = await login(opts);
    // 中途取消: 换回原来那个账号的注册(token 已在 logout 时吊销, 点「使用 ChatGPT 继续」按原账号再授权, 不新增应用)
    if (r.error === 'cancelled' && rec.client_id) { write(mappingOnly(rec)); log('[chatgpt] 换账号已取消: 换回原账号的注册'); }
    return { ...r, revoked: out.revoked };
  }

  function ackWelcome() { const rec = read(); if (rec && !rec.welcomed) write({ ...rec, welcomed: true }); return { ok: true }; }

  // 型号下拉: 现拉这个账号的清单(只留 visibility=list), 拉不到才用出厂兜底
  async function listModelOptions(fallback = []) {
    try {
      const rows = await o.listModels({ fetchImpl, accessToken: await getAccessToken() });
      log(`[chatgpt] GET /v1/models · visibility=list 的 ${rows.length} 个${rows.length ? `: ${rows.map((m) => m.slug).join(', ')}` : ''}`);
      if (rows.length) {
        return { options: rows.map((m) => ({ id: `chatgpt/${m.slug}`, label: m.display_name && m.display_name !== m.slug ? `${m.display_name} (${m.slug})` : m.slug })),
          source: 'live', from: 'ChatGPT' };
      }
    } catch (e) { log(`[chatgpt] 拉型号清单失败: ${e && e.message}`); }
    return { options: fallback, source: 'fallback', from: 'ChatGPT' };
  }

  return {
    status, usable, accounts, getAccessToken, login, reopenLogin, cancelLogin, logout, switchAccount, ackWelcome, listModelOptions,
    tokenSource: () => (opts) => getAccessToken(opts || {}),
    onChange: (f) => { listeners.add(f); return () => listeners.delete(f); },
    lastAuthorizeUrl: () => lastAuthorizeUrl,
    _reset: () => { _rec = undefined; },
  };
}

// 宿主装好 secrets / settings 之后才能用; 第一次取时才建
let _inst = null;
function instance() {
  if (!_inst) {
    const host = require('./host');
    _inst = create({ secrets: host.secrets, settings: host.settings });
  }
  return _inst;
}

module.exports = { create, instance, needsRefresh, page, SECRET_KEY, ACCOUNTS_KEY, HOST_ID_SETTING, REFRESH_SKEW_MS };
