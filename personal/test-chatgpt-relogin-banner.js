// ChatGPT 订阅重新登录(含换账号)成功后(personal/chatgpt-ipc.js 的 signed-in 回调): 挂起的人格重放并给界面发 auth-ok 摘它那条横幅,
// 没挂起的不发。12-29 Jane 换账号: 中间那一条请求报 401 被挂起, 登上后人格已能用, 横幅却一直挂着。不起 electron, 不连网。
'use strict';
const Module = require('module');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

const sent = [];
const fakeElectron = {
  ipcMain: { handle: () => {} },
  shell: { openExternal: () => {} },
  BrowserWindow: { getAllWindows: () => [{ webContents: { send: (ch, d) => sent.push([ch, d]) } }] },
};
const listeners = [];
const fakeAuth = { instance: () => ({ onChange: (f) => listeners.push(f), status: () => ({}) }) };
const origLoad = Module._load;
Module._load = function (req, parent, isMain) {
  if (req === 'electron') return fakeElectron;
  if (/core[\\/]chatgpt-auth$/.test(req)) return fakeAuth;
  return origLoad.apply(this, arguments);
};

const mk = (name, blocked) => {
  const b = { name, accessMode: 'chatgpt', _authBlocked: blocked, replayed: 0, torn: 0, _q: {}, _busy: false };
  b.replayAfterRelogin = async () => { b.replayed++; b._authBlocked = false; return { ok: true }; };
  b._teardownStream = async () => { b.torn++; };
  return b;
};
const blocked = mk('管家', true), fine = mk('经营总监', false);
const other = { ...mk('Claude 那位', true), accessMode: 'subscription' };
const sessions = new Map([['/p/管家', { butler: blocked }], ['/p/经营总监', { butler: fine }], ['/p/claude', { butler: other }]]);

require('./chatgpt-ipc').init({ host: () => ({ sessions }), texts: () => ({}) });
Module._load = origLoad;

(async () => {
  console.log('\n[重新登录成功]');
  sent.length = 0;
  for (const f of listeners) await f('signed-in');
  ok(blocked.replayed === 1, '挂起的 ChatGPT 人格重放了一次');
  const okSent = sent.filter(([ch]) => ch === 'auth-ok');
  ok(okSent.length === 1 && okSent[0][1].sid === '/p/管家', '🔴 只给挂起的那位发 auth-ok, 带它的 sid(界面按 sid 摘横幅)');
  ok(fine.torn === 1 && fine.replayed === 0, '没挂起的只拆流, 不重放');
  ok(other.replayed === 0, '别的接入方式的人格不碰');

  console.log('\n[不是登上(如退出)]');
  sent.length = 0;
  blocked._authBlocked = true;
  for (const f of listeners) await f('signed-out');
  ok(!sent.some(([ch]) => ch === 'auth-ok'), '退出不发 auth-ok');
  ok(blocked.replayed === 1, '退出不重放');

  console.log(`\n结果: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
