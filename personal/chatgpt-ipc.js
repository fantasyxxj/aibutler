// chatgpt-ipc.js — 系统设置「ChatGPT 订阅」那张卡片的主进程口。登录态本身在 core/chatgpt-auth.js, 这里只接线:
//   chatgpt-status        → { signedIn, email, planEnabled, needsLogin, reason, loggingIn, showWelcome, keychain }
//   chatgpt-login         → 起本机回调 + 开系统浏览器, 等用户在浏览器里授权完 → { ok, email?, planEnabled?, error? }
//   chatgpt-logout        → 远端吊销 + 清本地 token → { ok, revoked }
//   chatgpt-ack-welcome   → 第一次登录后那条「在用你的 ChatGPT 额度」点过「知道了」
//   chatgpt-usage         → 用系统浏览器开 ChatGPT 的用量设置页
// 登录态一变就推 chatgpt-changed 给所有窗口; 登录成功后, 开着的「ChatGPT 订阅」人格重建流(建流那刻没登录的, 流里带着「没登录」)。
// main.js 只 init 一下(它已超行数上限)。
'use strict';

const { ipcMain, shell, BrowserWindow } = require('electron');
const auth = require('../core/chatgpt-auth');

const USAGE_URL = 'https://chatgpt.com/#settings';

// host: () => ({ sessions }) · texts: () => 回调页文案(按当前界面语言)
function init({ host, texts }) {
  const a = auth.instance();
  const push = () => {
    const st = a.status();
    for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send('chatgpt-changed', st); } catch (_) {} }
  };
  a.onChange(async (why) => {
    push();
    if (why !== 'signed-in') return;
    for (const s of host().sessions.values()) {
      const b = s && s.butler;
      if (!b || b.accessMode !== 'chatgpt') continue;
      try {
        if (b._authBlocked) await b.replayAfterRelogin();
        else if (b._q && !b._busy) await b._teardownStream();   // 下一句话 ensureStream 按新登录态重建
        console.log(`[chatgpt] ${b.name} 已按新登录态重建`);
      } catch (e) { console.error(`[chatgpt] ${b.name} 重建失败: ${e && e.message}`); }
    }
  });
  ipcMain.handle('chatgpt-status', async () => a.status());
  ipcMain.handle('chatgpt-login', async () => {
    await require('./proxy').refreshSystem();   // 选了「使用系统代理」的人常常装完才开代理软件: 登录前现读一次
    return a.login({ openExternal: (url) => shell.openExternal(url), texts: texts() });
  });
  ipcMain.handle('chatgpt-logout', async () => a.logout());
  ipcMain.handle('chatgpt-ack-welcome', async () => { const r = a.ackWelcome(); push(); return r; });
  ipcMain.handle('chatgpt-usage', async () => { await shell.openExternal(USAGE_URL); return { ok: true }; });
  return a;
}

module.exports = { init, USAGE_URL };
