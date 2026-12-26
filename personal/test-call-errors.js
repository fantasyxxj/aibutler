// ChatGPT 以外另三处连外网失败时给人看的那句(personal/call-errors.js): Claude 订阅登录 · API key「测试」· 拉模型清单。
// 认原因 · 连不上 / 地区被拒接代理状态 · 四语都有; 再用假 fetch / 假 spawn 走一遍 core 那几跳, 看原因码真的传得上来。不起 electron, 不连网。
'use strict';
require('./host-wiring');   // 个人版宿主接线: 直接 require core 模块的进程都得先接
const { EventEmitter } = require('events');
const { claudeLogin, claudeLoginKind, keyTest, modelList } = require('./call-errors');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (得到 ${JSON.stringify(a)}, 要 ${JSON.stringify(b)})`}`);

const UI = { 'zh-CN': {}, 'zh-TW': {}, en: {}, ja: {} };
require('./i18n-chatgpt')(UI); require('./i18n-callerr')(UI);
const S = UI['zh-CN'];
const OFF = { on: false, mode: 'off', url: null, system: { url: null, socks: false } };
const ON = { on: true, mode: 'manual', url: 'http://127.0.0.1:7890', system: {} };
const realFetch = global.fetch;
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body), json: async () => body });

(async () => {
  console.log('\n[Claude 订阅登录]');
  eq(claudeLoginKind({ ok: false, error: 'cancelled' }), null, '自己点取消: 不提示');
  eq(claudeLoginKind({ ok: true }), null, '登上了: 不提示');
  eq(claudeLoginKind({ ok: false, code: 'timeout', error: '登录超时(10 分钟)' }), 'timeout', '10 分钟没完成 → 超时');
  eq(claudeLoginKind({ ok: false, code: 'spawn', error: 'spawn claude ENOENT' }), 'spawn', '程序起不来 → spawn(ENOENT 不当成连不上)');
  eq(claudeLoginKind({ ok: false, code: 'incomplete', error: '登录未完成 (CLI exit 1)', detail: 'Error: getaddrinfo ENOTFOUND claude.ai' }), 'network', 'CLI 吐了 ENOTFOUND → 连不上');
  eq(claudeLoginKind({ ok: false, code: 'incomplete', error: '登录未完成 (CLI exit 1)', detail: 'unsupported_country_region_territory' }), 'region', 'CLI 吐了地区码 → 地区被拒');
  eq(claudeLoginKind({ ok: false, code: 'incomplete', error: '登录未完成 (CLI exit 0)', detail: '' }), 'incomplete', '没吐原因就退了 → 浏览器里没授权完');
  const net = claudeLogin({ ok: false, code: 'incomplete', error: 'x', detail: 'ECONNREFUSED' }, OFF, S);
  ok(/连不上 Claude/.test(net) && /直连/.test(net), `连不上: 原因 + 直连该去开代理 (${net})`);
  ok(/127\.0\.0\.1:7890/.test(claudeLogin({ ok: false, code: 'incomplete', detail: 'ETIMEDOUT' }, ON, S)), '走代理仍连不上: 报出代理地址');
  ok(!/代理/.test(claudeLogin({ ok: false, code: 'timeout' }, OFF, S)), '超时不扯代理');
  ok(/ENOENT/.test(claudeLogin({ ok: false, code: 'spawn', error: 'spawn claude ENOENT' }, OFF, S)), '起不来: 带上原话便于截图排查');

  console.log('\n[API key「测试」]');
  const kn = keyTest({ ok: false, reason: 'network', host: 'gw.example.com' }, OFF, S);
  ok(/连不上 gw\.example\.com/.test(kn) && /使用系统代理/.test(kn), `连不上: 说出主机 + 代理修法 (${kn})`);
  ok(/不对你现在网络所在的地区开放/.test(keyTest({ ok: false, reason: 'region', host: 'api.anthropic.com' }, ON, S)), '地区被拒');
  const ka = keyTest({ ok: false, reason: 'auth' }, OFF, S);
  ok(/key 被拒/.test(ka) && !/代理/.test(ka), 'key 不对: 叫他核对 key, 不扯代理');
  ok(/充值/.test(keyTest({ ok: false, reason: 'quota' }, OFF, S)), '没额度: 叫他充值或换 key');
  eq(keyTest({ ok: false, reason: 'no_model' }, OFF, S), '', '没有明确修法的几类返回空, 界面用原来的短原因');
  eq(keyTest({ ok: true }, OFF, S), '', '通过: 不提示');

  console.log('\n[拉模型清单]');
  eq(modelList({ source: 'fallback', from: 'gw.example.com', error: null }, OFF, S), '', '端点回了空清单: 原来那行就够了');
  eq(modelList({ source: 'live', from: 'x' }, OFF, S), '', '拉到了: 不提示');
  const mn = modelList({ source: 'fallback', from: 'gw.example.com', error: { status: 0, network: true, detail: 'fetch failed' } }, OFF, S);
  ok(/没拉到模型清单/.test(mn) && /gw\.example\.com/.test(mn) && /代理/.test(mn), `连不上: 主机 + 代理修法 (${mn})`);
  ok(/key 被拒\(401\)/.test(modelList({ source: 'fallback', from: 'x', error: { status: 401 } }, OFF, S)), '401: 叫他去测这把 key');
  ok(/回了 404/.test(modelList({ source: 'fallback', from: 'x', error: { status: 404 } }, OFF, S)), '其它状态码: 报码 + 可以手填');

  console.log('\n[四语都有]');
  const keys = Object.keys(UI['zh-CN']).filter((k) => /^ce_|^tier_why_region$/.test(k));
  for (const loc of ['zh-TW', 'en', 'ja']) {
    const miss = keys.filter((k) => !UI[loc][k]);
    ok(!miss.length, `${loc} 全有 (${keys.length} 条)${miss.length ? ' 缺 ' + miss.join(',') : ''}`);
  }

  console.log('\n[core: key 测试把原因码传上来]');
  const { test } = require('../core/credentials');
  const env = { settings: { read: () => ({ credentials: [] }) }, secrets: { get: () => '' } };
  global.fetch = async () => { throw new TypeError('fetch failed'); };
  let r = await test(env, { apiKey: 'sk-gw-test', base_url: 'https://gw.example.com', protocol: 'anthropic' });
  eq([r.ok, r.reason, r.host], [false, 'network', 'gw.example.com'], '网关连不上 → 红 · network · 带主机(原先报绿「端点不给清单」)');
  global.fetch = async (url) => (/models/.test(url) ? res(200, { data: [{ id: 'claude-sonnet-4-5' }] })
    : res(403, { type: 'error', error: { type: 'forbidden', message: 'Request not allowed' } }));
  r = await test(env, { apiKey: 'sk-gw-test', base_url: 'https://gw.example.com', protocol: 'anthropic' });
  eq([r.ok, r.reason], [false, 'region'], '403 Request not allowed → 地区被拒(不说成 key 不对)');
  global.fetch = async (url) => (/models/.test(url) ? res(200, { data: [{ id: 'claude-sonnet-4-5' }] }) : res(401, { error: { message: 'invalid x-api-key' } }));
  r = await test(env, { apiKey: 'sk-gw-test', base_url: 'https://gw.example.com', protocol: 'anthropic' });
  eq([r.ok, r.reason], [false, 'auth'], '401 → key 被拒');
  const sent = [];
  global.fetch = async (url, o) => { if (!/models/.test(url)) sent.push(JSON.parse(o.body).model); return res(401, { error: { message: 'invalid x-api-key' } }); };
  r = await test(env, { apiKey: 'sk-ant-fake', base_url: '' });
  eq([r.ok, r.reason, sent[0]], [false, 'auth', 'claude-haiku-4-5'], '官方端点清单也 401: 拿官方型号真发一条 → key 被拒(原先报绿「端点不给清单」)');
  global.fetch = async () => { throw new TypeError('fetch failed'); };
  r = await test(env, { apiKey: 'sk-test', vendor: 'openai', base_url: 'https://api.openai.com/v1' });
  eq([r.ok, r.reason, r.host], [false, 'network', 'api.openai.com'], '厂家卡片那条路连不上 → network(原先笼统 list_failed)');

  console.log('\n[core: 拉模型清单带上没拉到的原因]');
  const { listModelOptions } = require('../core/model-options');
  global.fetch = async () => { throw new TypeError('fetch failed'); };
  let m = await listModelOptions({ builtin: [{ id: '', label: '跟随默认' }], access: { key: 'sk-gw', base_url: 'https://gw.example.com' } });
  ok(m.source === 'fallback' && m.error && m.error.network, '连不上 → error.network');
  global.fetch = async () => res(401, { error: 'bad key' });
  m = await listModelOptions({ builtin: [], access: { key: 'sk-gw', base_url: 'https://gw.example.com' } });
  eq(m.error && m.error.status, 401, '401 → error.status');
  global.fetch = realFetch;

  console.log('\n[Claude 登录子进程把 CLI 的话带回来]');
  const fake = (out, code) => () => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => {}; c.pid = 1;
    setTimeout(() => { c.stderr.emit('data', out); c.emit('exit', code); }, 5); return c; };
  const login = require('./claude-login').create({ bin: 'claude', readStamp: () => 'same', log: () => {}, spawn: fake('Error: getaddrinfo ENOTFOUND claude.ai', 1) });
  const lr = await login.run();
  eq([lr.ok, lr.code, /ENOTFOUND/.test(lr.detail)], [false, 'incomplete', true], '没登上: code=incomplete, detail 是 CLI 原话');
  eq(claudeLoginKind(lr), 'network', '→ 认成连不上');

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
