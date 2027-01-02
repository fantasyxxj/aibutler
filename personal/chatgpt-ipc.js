// chatgpt-ipc.js — 系统设置「ChatGPT 订阅」那张卡片的主进程口。登录态本身在 core/chatgpt-auth.js, 这里只接线:
//   chatgpt-status        → { signedIn, email, planEnabled, needsLogin, reason, loggingIn, showWelcome, keychain, accounts:[{ id, email, current }], lastError }
//                           lastError = 上一次登录失败给人看的那句(chatgpt-errors.js 按当前代理状态拼), 下次开始登录或登上了就清掉
//   chatgpt-login         → 起本机回调 + 开系统浏览器, 等用户在浏览器里授权完 → { ok, email?, planEnabled?, error?, why? }(why = 失败原因那句)
//   chatgpt-login-reopen  → 等浏览器期间再打开同一个授权页(用户把那页关了) → { ok }
//   chatgpt-login-cancel  → 停止等浏览器, 正在等的 chatgpt-login / chatgpt-switch-account 返回 error:'cancelled' → { ok }
//   chatgpt-logout        → 远端吊销 + 清本地 token → { ok, revoked }
//   chatgpt-switch-account(account?) → 退出 → account = 用过的账号 id 就用它原来的注册再授权, 没给就按第一次登录注册新账号 → { ok, email?, planEnabled?, error?, revoked }
//   chatgpt-ack-welcome   → 第一次登录后那条「在用你的 ChatGPT 额度」点过「知道了」
//   chatgpt-usage         → 用系统浏览器开 ChatGPT 的用量设置页
// 登录态一变就推 chatgpt-changed 给所有窗口; 登录成功后, 开着的「ChatGPT 订阅」人格重建流(建流那刻没登录的, 流里带着「没登录」)。
// main.js 只 init 一下(它已超行数上限)。
'use strict';

const { ipcMain, shell, BrowserWindow } = require('electron');
const auth = require('../core/chatgpt-auth');
const { explain } = require('./chatgpt-errors');

const USAGE_URL = 'https://chatgpt.com/#settings';

// host: () => ({ sessions }) · texts: () => 回调页文案 · strings: () => 当前界面语言的全部文案(拼失败原因用)
function init({ host, texts, strings = () => ({}) }) {
  const a = auth.instance();
  let lastError = '';
  const why = (r) => explain(r, require('./proxy').current(), strings());
  const status = () => ({ ...a.status(), lastError });
  // 登录 / 换账号都走这里: 开始前清掉上次的原因, 失败就记下这次的(界面常驻显示, 不靠一闪而过的提示)
  const run = async (call) => {
    lastError = ''; push();
    await require('./proxy').refreshSystem();   // 选了「使用系统代理」的人常常装完才开代理软件: 登录前现读一次
    const r = await call({ openExternal: (url) => shell.openExternal(url), texts: texts(), explain: why });
    if (r && !r.ok) { lastError = why(r); if (lastError) console.log(`[chatgpt] 告诉用户: ${lastError}`); }
    push();
    return { ...r, why: lastError };
  };
  function push() {
    const st = status();
    for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send('chatgpt-changed', st); } catch (_) {} }
  }
  a.onChange(async (ev) => {
    if (ev === 'signed-in') lastError = '';
    push();
    if (ev !== 'signed-in') return;
    for (const [sid, s] of host().sessions) {
      const b = s && s.butler;
      if (!b || b.accessMode !== 'chatgpt') continue;
      try {
        if (b._authBlocked) {
          await b.replayAfterRelogin();
          // 跟 Claude 重登(main.js reloginAll)一样摘掉它那条接入故障横幅: 人格已经活了, 横幅还挂着就成了「报登录失败但又能用」
          for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send('auth-ok', { sid }); } catch (_) {} }
        } else if (b._q && !b._busy) await b._teardownStream();   // 下一句话 ensureStream 按新登录态重建
        console.log(`[chatgpt] ${b.name} 已按新登录态重建`);
      } catch (e) { console.error(`[chatgpt] ${b.name} 重建失败: ${e && e.message}`); }
    }
  });
  ipcMain.handle('chatgpt-status', async () => status());
  ipcMain.handle('chatgpt-login', async () => run((o) => a.login(o)));
  ipcMain.handle('chatgpt-login-reopen', async () => a.reopenLogin((url) => shell.openExternal(url)));
  ipcMain.handle('chatgpt-login-cancel', async () => a.cancelLogin());
  ipcMain.handle('chatgpt-logout', async () => a.logout());
  ipcMain.handle('chatgpt-switch-account', async (_e, account) => run((o) => a.switchAccount({ ...o, account: account || '' })));
  ipcMain.handle('chatgpt-ack-welcome', async () => { const r = a.ackWelcome(); push(); return r; });
  ipcMain.handle('chatgpt-usage', async () => { await shell.openExternal(USAGE_URL); return { ok: true }; });
  return a;
}

module.exports = { init, USAGE_URL };
