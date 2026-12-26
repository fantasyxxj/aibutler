// ChatGPT 订阅登录失败时给人看的那句(personal/chatgpt-errors.js): 认码 · 跟着代理状态给修法 · 四语都有 ·
// 登录整圈撞上 403 地区码时, core 回的结果带原话、浏览器那页显示的是翻好的那句。不起 electron, 不连网。
'use strict';
const http = require('http');
const { explain, kindOf } = require('./chatgpt-errors');
const { create } = require('../core/chatgpt-auth');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (得到 ${JSON.stringify(a)}, 要 ${JSON.stringify(b)})`}`);

const UI = { 'zh-CN': {}, 'zh-TW': {}, en: {}, ja: {} };
require('./i18n-chatgpt')(UI);
const S = UI['zh-CN'];
const REGION = { error: 'unsupported_country_region_territory', status: 403, detail: 'unsupported_country_region_territory: Country, region, or territory not supported' };
const OFF = { on: false, mode: 'off', url: null, system: { url: null, socks: false } };

(async () => {
  console.log('\n[认码]');
  eq(kindOf(REGION), 'region', '403 地区码 → 地区被拒');
  eq(kindOf({ error: 'fetch failed', detail: 'ECONNRESET' }), 'network', 'fetch failed / ECONNRESET → 连不上');
  eq(kindOf({ error: 'timeout' }), 'timeout', '等浏览器超时');
  eq(kindOf({ error: '3p_login_workspace_scope_denied' }), 'workspace', '工作区不允许');
  eq(kindOf({ error: 'access_denied' }), 'denied', '浏览器里没同意');
  eq(kindOf({ error: 'invalid_grant', detail: 'code expired' }), 'expired', '授权失效');
  eq(kindOf({ error: 'account_mismatch' }), 'mismatch', '登回来的是另一个号');
  eq(kindOf({ error: 'cancelled' }), null, '用户自己点取消: 不提示');
  eq(kindOf({ error: 'weird_new_code', detail: 'something' }), 'other', '认不出的码 → 其他');

  console.log('\n[跟着代理状态给修法]');
  const off = explain(REGION, OFF, S);
  ok(/不支持你现在网络所在的地区/.test(off) && /直连/.test(off) && /使用系统代理/.test(off), `直连: 说清地区被拒 + 去开系统代理 (${off})`);
  ok(/没有开代理/.test(explain(REGION, { ...OFF, mode: 'system' }, S)), '设了系统代理但系统里没开: 叫他先开代理软件');
  ok(/SOCKS/.test(explain(REGION, { ...OFF, mode: 'system', system: { socks: true } }, S)), '系统只有 SOCKS: 叫他改手动填 HTTP 端口');
  const on = explain(REGION, { on: true, mode: 'manual', url: 'http://127.0.0.1:7890' }, S);
  ok(/127\.0\.0\.1:7890/.test(on) && /换一个/.test(on), `已走代理仍被拒: 报出代理地址 + 换节点 (${on})`);
  ok(/运行/.test(explain({ error: 'fetch failed' }, { on: true, mode: 'manual', url: 'http://127.0.0.1:7890' }, S)), '走代理连不上: 叫他看代理软件在不在跑');
  ok(!/代理/.test(explain({ error: 'timeout' }, OFF, S)), '超时不扯代理');
  const other = explain({ error: 'weird_new_code', detail: 'weird_new_code: boom' }, OFF, S);
  ok(/weird_new_code/.test(other) && /boom/.test(other), `认不出的码原样带上 (${other})`);

  console.log('\n[四语都有]');
  const keys = Object.keys(S).filter((k) => k.startsWith('cg_err_'));
  ok(keys.length >= 14, `简中 ${keys.length} 条`);
  for (const loc of ['zh-TW', 'en', 'ja']) eq(keys.filter((k) => !UI[loc][k]), [], `${loc} 一条不缺`);
  for (const loc of Object.keys(UI)) ok(explain(REGION, OFF, UI[loc]).length > 40, `${loc} 地区被拒那句拼得出来`);

  console.log('\n[登录整圈撞上 403 地区]');
  const fetchImpl = async (url) => {
    if (String(url).includes('/oauth/token')) return new Response(JSON.stringify({ error: { code: 'unsupported_country_region_territory', message: 'Country, region, or territory not supported' } }), { status: 403, headers: { 'content-type': 'application/json' } });
    throw new Error(`unexpected fetch ${url}`);
  };
  const m = {};
  const auth = create({ secrets: { get: (k) => m[k] || '', set: (k, v) => { m[k] = v; return { ok: true }; }, available: () => true }, settings: { read: () => ({}), write: () => {} }, fetchImpl, log: () => {} });
  const hit = (u) => new Promise((resolve) => http.get(u, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, body: b })); }));
  let page = null;
  const r = await auth.login({ texts: { fail_title: '登录没有完成' }, explain: (x) => explain(x, OFF, S), openExternal: async (url) => {
    const q = new URL(url).searchParams;
    hit(`${q.get('redirect_uri')}?code=CODE&state=${q.get('state')}&client_id=oaiapp_123`).then((x) => { page = x; });
  } });
  eq([r.ok, r.error, r.status], [false, 'unsupported_country_region_territory', 403], 'core 回: 地区码 + HTTP 403');
  ok(/not supported/.test(r.detail || ''), '带着服务端原话');
  await new Promise((res) => setTimeout(res, 50));
  ok(page && page.status === 400 && /不支持你现在网络所在的地区/.test(page.body) && /使用系统代理/.test(page.body), '浏览器那页显示翻好的原因和修法');

  console.log(`\n${pass} 过 / ${fail} 挂`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
