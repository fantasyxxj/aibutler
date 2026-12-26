// test-bus-contacts.js — bus conversation authorization (1.3), client side: a hub contact request is intercepted and shown as a banner (never reaches the persona) ·
// the shape of accept/reject calls back to the hub · the real-DOM banner is clickable · the persona has no tool to accept · the factory hub address no longer carries a plaintext-IP fallback. Run with: node personal/test-bus-contacts.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { JSDOM } = require('jsdom');

const busContacts = require('./bus-contacts');
const { BothubNativeChannel } = require('./plugins/bothub-native');
const i18n = require('./i18n');

let pass = 0, fail = 0;
const cases = [];
const t = (name, fn) => cases.push([name, fn]);
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const reqMsg = (id, from, first) => ({
  id, from_agent: 'hub', to_agent: 'me', text: `【对话请求】${from} …`,
  payload: { type: 'contact.request', from_agent: from, from_owner: '小高', from_display: '助手A', to_agent: 'me', first_text: first },
});

// Fake hub: records every request, replies per path
function fakeHub(handler) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: body ? JSON.parse(body) : null });
      const [code, j] = handler(req.url, body ? JSON.parse(body) : null);
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(j));
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, seen, base: `http://127.0.0.1:${srv.address().port}/api/v1/agent-bus` })));
}

t('请求件被截下: 不落收件箱、不唤醒人格, 但游标照推; 横幅那份带人格名和第一句', () => {
  busContacts._reset();
  const pushed = [];
  busContacts.onChange((l) => pushed.push(l));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-'));
  const EP = { url: 'http://127.0.0.1:9', agent: 'me', token: 'agb_x' };
  const wakes = [];
  const c = new BothubNativeChannel({ endpoints: [EP], _offsetDir: dir, _tuning: { debounceMs: 60000, debounceMax: 1 } }, '管家', () => {}, (e) => wakes.push(e));
  c._process(EP, 0, [reqMsg(41, 'gao-a', '你好, 我是小高的助手'), { id: 42, from_agent: 'peer', text: '普通' }]);
  const inbox = JSON.parse(fs.readFileSync(path.join(dir, '.bothub_inbox.json'), 'utf8')).items;
  assert.deepStrictEqual(inbox.map((i) => i.msg.text), ['普通']);
  assert.ok(wakes.every((w) => w.msgs.every((m) => m.from_agent !== 'hub')), '请求没进人格');
  assert.strictEqual(c.offsets.get(0), 42);
  const l = busContacts.list();
  assert.strictEqual(l.length, 1);
  assert.strictEqual(l[0].persona, '管家');
  assert.strictEqual(l[0].from_agent, 'gao-a');
  assert.strictEqual(l[0].first_text, '你好, 我是小高的助手');
  assert.strictEqual(pushed.length, 1);
  // A repeat request from the same person does not add a duplicate banner entry
  busContacts.take([reqMsg(43, 'gao-a', 'again')], EP, '管家');
  assert.strictEqual(busContacts.list().length, 1);
  assert.strictEqual(pushed.length, 1);
  // A rejection notice (contact.rejected) is not a request, so it's delivered to the persona as usual
  const rest = busContacts.take([{ id: 44, from_agent: 'hub', text: '【对方未接受】', payload: { type: 'contact.rejected' } }], EP, '管家');
  assert.strictEqual(rest.length, 1);
});

t('同意 / 拒绝打回 hub: POST {url}/contacts/decide, Bearer 用这个号的 token, body {sender, decision}', async () => {
  busContacts._reset();
  const hub = await fakeHub((url, body) => (url.endsWith('/contacts/decide')
    ? [200, { ok: true, status: body.decision === 'accept' ? 'accepted' : 'rejected', delivered: 2 }]
    : [200, { pending: [{ from_agent: 'gao-b', from_owner: '小高', from_display: '助手B', first_text: 'B 来了' }] }]));
  try {
    const EP = { url: hub.base, agent: 'me', token: 'agb_tok' };
    busContacts.take([reqMsg(1, 'gao-a', 'hi')], EP, '管家');
    const k = busContacts.list()[0].key;
    const r = await busContacts.decide(k, 'accept');
    assert.ok(r.ok && r.delivered === 2, JSON.stringify(r));
    const last = hub.seen[hub.seen.length - 1];
    assert.strictEqual(last.method, 'POST');
    assert.strictEqual(last.url, '/api/v1/agent-bus/contacts/decide');
    assert.strictEqual(last.auth, 'Bearer agb_tok');
    assert.deepStrictEqual(last.body, { sender: 'gao-a', decision: 'accept' });
    assert.strictEqual(busContacts.list().length, 0, '办成后横幅那条消失');
    // Catch up after reopening: GET {url}/contacts
    const rr = await busContacts.refresh(EP, '管家');
    assert.ok(rr.ok && rr.count === 1);
    assert.strictEqual(hub.seen[hub.seen.length - 1].url, '/api/v1/agent-bus/contacts');
    const k2 = busContacts.list()[0].key;
    assert.ok((await busContacts.decide(k2, 'reject')).ok);
    assert.deepStrictEqual(hub.seen[hub.seen.length - 1].body, { sender: 'gao-b', decision: 'reject' });
    // A garbage decision does not send a request
    busContacts.take([reqMsg(2, 'gao-c', 'x')], EP, '管家');
    const n = hub.seen.length;
    assert.strictEqual((await busContacts.decide(busContacts.list()[0].key, 'maybe')).ok, false);
    assert.strictEqual(hub.seen.length, n);
  } finally { hub.srv.close(); }
});

t('hub 拒了(HTTP 非 200)就留着那条, 回错误原因', async () => {
  busContacts._reset();
  const hub = await fakeHub(() => [400, { detail: 'bad sender' }]);
  try {
    const EP = { url: hub.base, agent: 'me', token: 'agb_tok' };
    busContacts.take([reqMsg(1, 'gao-a', 'hi')], EP, '管家');
    const r = await busContacts.decide(busContacts.list()[0].key, 'accept');
    assert.ok(!r.ok && /400 bad sender/.test(r.error), r.error);
    assert.strictEqual(busContacts.list().length, 1);
  } finally { hub.srv.close(); }
});

t('横幅真 DOM: 写出人格名和第一句, 点「同意」调 busContactDecide(key, accept)', async () => {
  const dom = new JSDOM('<!doctype html><body><div id="authBanner"></div></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  const S = i18n.UI['zh-CN'];
  const calls = [];
  let push;
  w.t = (k, vars) => String(S[k]).replace(/\{(\w+)\}/g, (m, n) => (vars && vars[n] != null ? String(vars[n]) : m));
  w.butler = {
    onBusContacts: (cb) => { push = cb; },
    busContactsGet: async () => ({ items: [] }),
    busContactDecide: async (key, decision) => { calls.push([key, decision]); return { ok: true }; },
  };
  w.eval(fs.readFileSync(path.join(__dirname, 'renderer', 'contact-banner.js'), 'utf8'));
  push({ items: [{ key: 'me|gao-a', agent: 'me', persona: '管家', from_agent: 'gao-a', from_owner: '小高', from_display: '助手A', first_text: '你好呀' }] });
  const bar = w.document.getElementById('contactBar');
  assert.ok(bar.textContent.includes('小高 的「助手A」 想跟你的「管家」说话'), bar.textContent);
  assert.ok(bar.textContent.includes('第一句: 你好呀'));
  const [no, yes] = bar.querySelectorAll('button');
  assert.strictEqual(no.textContent, '拒绝');
  assert.strictEqual(yes.textContent, '同意');
  yes.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepStrictEqual(calls, [['me|gao-a', 'accept']]);
  push({ items: [] });
  assert.strictEqual(bar.children.length, 0);
});

t('文案: bc_* 四语齐全, 横幅里 t() 用的都是字面键且都在字典里', () => {
  const src = fs.readFileSync(path.join(__dirname, 'renderer', 'contact-banner.js'), 'utf8');
  const used = [...src.matchAll(/\bt\(\s*'([a-z_]+)'/g)].map((m) => m[1]);
  assert.ok(used.length >= 6);
  for (const loc of ['zh-CN', 'zh-TW', 'en', 'ja']) for (const k of used) assert.ok(i18n.UI[loc][k], `${loc}.${k}`);
  assert.ok(!/\bt\(\s*[^'\s)]/.test(src), '不许拼键');
});

t('人格没有同意的路: 只有 bus-contacts.js 打 contacts/decide, core/ 的工具里没有', () => {
  const hits = execFileSync('grep', ['-rl', 'contacts/decide', 'core', 'personal', '--include=*.js'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').filter(Boolean).filter((f) => !/test-/.test(f));
  assert.deepStrictEqual(hits, ['personal/bus-contacts.js']);
  assert.ok(!/bus-contacts/.test(read('core/agent/mcp-tools.js') + read('core/agent/mcp-channels.js')));
});

t('出厂 hub 地址只有 https 域名, 没有明文 IP 兜底; BUTLER_HUB_URL 只给开发覆盖', () => {
  const src = read('core/hub-join.js');
  assert.ok(!/160\.251\.231\.68|:8012/.test(src), '源码里不许再有那个 IP');
  const out = (env) => execFileSync(process.execPath, ['-e', "console.log(JSON.stringify(require('./core/hub-join').ENDPOINTS))"],
    { cwd: ROOT, env: { ...process.env, BUTLER_HUB_URL: '', ...env }, encoding: 'utf8' }).trim();
  const def = JSON.parse(out({}));
  assert.deepStrictEqual(def, ['https://hub.aicreditup.com']);
  assert.ok(def.every((u) => u.startsWith('https://')));
  assert.deepStrictEqual(JSON.parse(out({ BUTLER_HUB_URL: 'http://127.0.0.1:18099/' })), ['http://127.0.0.1:18099']);
});

t('发给还没同意的人: send 回 held 时告诉人格「对方同意后才送到」', async () => {
  const { BusEndpoint } = require('../core/bus');
  const hub = await fakeHub(() => [200, { ok: true, id: null, held: true, status: 'pending' }]);
  try {
    const ep = new BusEndpoint({ id: 'hub', kind: 'bothub', base_url: hub.base, token: 'agb_t', agent: 'me' });
    const r = await ep.send({ to: 'gao-a', text: 'hi' });
    assert.ok(r.ok && /对方还没同意/.test(r.text), JSON.stringify(r));
  } finally { hub.srv.close(); }
});

(async () => {
  for (const [name, fn] of cases) {
    try { await fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}\n    ${e && e.stack}`); }
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
