// tray.js — system tray (1.3 · decided Q8 12-10): stay in the tray after closing the window and keep running, persona stays online as usual, memory MCP keeps answering as usual.
//
//   menu  Memory MCP: running · 127.0.0.1:port / not enabled / won't start (port in use)   (display only, not clickable)
//         Open main window
//         ─────
//         Quit
//
// What × does is decided here (onClose, called from main.js's main-window close handler), decided 12-12 16:09:
//   setting closeToTray on  → hide the window without asking (persona stays online, memory MCP keeps answering — nothing to lose)
//   off (default)           → dialog: Go to tray · Quit · Cancel, and do what the person picked
// Still in first-run setup (no persona yet, the empty-state screen): × / tray Quit / ⌘Q only ask "setup isn't finished, quit? next time starts here" (Quit · Cancel) —
//   no tray offer, closeToTray ignored: with no persona there is nothing to keep running (decided 12-12 16:12).
// Quitting always needs a person's yes: tray menu Quit, ⌘Q and app menu Quit ask "Quit?" (Quit · Cancel), never offering the tray.
// ⌘Q / app menu reach us through main.js's before-quit: it holds the quit, calls quitRequested() and closes the main window. Quit → main.js runQuitFlow sediments (personal/quit-sediment.js).
// macOS works as usual: the Dock icon stays, clicking the Dock reopens the window (main.js activate); the tray is just an extra entry point.
'use strict';

const path = require('path');
const { app, Tray, Menu, nativeImage, ipcMain, dialog } = require('electron');
const settings = require('./settings');

let tray = null, quitting = false, asking = false, H = null, toldOnce = false;

const closeToTray = () => settings.read().closeToTray === true;
const inSetup = () => { try { return !!(H && H.inSetup && H.inSetup()); } catch (_) { return false; } };
const S = () => { try { return H.strings(); } catch (_) { return {}; } };

function showWindow() {
  const w = H && H.win();
  if (!w || w.isDestroyed()) return;
  if (w.isMinimized()) w.restore();
  w.show(); w.focus();
}

function mcpLabel(s) {
  const st = (H.mcpStatus && H.mcpStatus()) || {};
  if (st.running) return (s.tray_mcp_on || 'MCP: on · {addr}').replace('{addr}', `127.0.0.1:${st.port}`);
  if (st.error) return (s.tray_mcp_err || 'MCP: failed ({port})').replace('{port}', String(st.port));
  return s.tray_mcp_off || 'MCP: off';
}

// Tray "Quit" → confirm → main.js quitApp → runQuitFlow (sediment). Brings the window up first: the dialog's parent and the sediment overlay are both the main window
async function quitFromTray() {
  console.log('[tray] 托盘菜单: 退出'); showWindow();
  if (await confirmQuit(H.win()) === 0) H.quit();
}

function refresh() {
  if (!tray) return;
  const s = S();
  tray.setToolTip(s.tray_tip || app.getName());
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: mcpLabel(s), enabled: false },
    { label: s.tray_open || 'Open', click: showWindow },
    { type: 'separator' },
    { label: s.tray_quit || 'Quit', click: quitFromTray },
  ]));
}

function init(host) {
  H = host;
  if (tray) { refresh(); return module.exports; }
  try {
    const img = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png'));   // nativeImage picks tray@2x.png itself
    tray = new Tray(img);
    if (process.platform !== 'darwin') tray.on('click', showWindow);   // Windows/Linux: clicking the icon = open the window; mac click pops the menu
    refresh();
  } catch (e) { tray = null; console.error('[tray] 建托盘失败:', e && e.message); }
  return module.exports;
}

// On Windows without a tray, hiding would mean the window can never be found again, so going to the tray needs the tray to actually exist; macOS has the Dock as a fallback, but the behavior is kept consistent.
function toTray(win) {
  win.hide();
  console.log('[tray] 关窗 → 藏进托盘(人格照常在线)');
  if (process.platform === 'win32' && !toldOnce && tray.displayBalloon) {
    toldOnce = true;
    const s = S();
    try { tray.displayBalloon({ title: s.tray_tip || app.getName(), content: s.tray_balloon || '' }); } catch (_) {}
  }
  refresh();
}
function quitRequested() { quitting = true; }   // main.js before-quit: ⌘Q / app menu Quit is an explicit quit → quit confirm, not the × handling

// The ask is a card drawn in the main window (renderer/quit-card.js: one big button per choice, its consequence inside the button — decided 12-12 16:39).
// The page must ack within 1.5 s; no ack (still loading, hung) → the native dialog below, so quitting always stays possible.
// Both return 0 = quit (caller runs the sediment chain) · 1 = went to the tray · 2 = cancelled. One ask at a time: a second × while one is open counts as cancel.
let cardSeq = 0;
const cardWait = new Map();   // id → { ack, done }
ipcMain.on('quit-card-ack', (_e, { id } = {}) => { const w = cardWait.get(id); if (w) w.ack(); });
ipcMain.on('quit-card-result', (_e, { id, choice } = {}) => { const w = cardWait.get(id); if (w) { cardWait.delete(id); w.done(choice); } });
function askCard(win, kind) {
  return new Promise((resolve) => {
    if (!win || win.isDestroyed() || win.webContents.isCrashed()) { resolve(null); return; }
    const id = ++cardSeq, wc = win.webContents;
    // 🔴 After the ack the only way out used to be a click on the card. A reload (⌘R) or a crashed page
    // never answers, the promise never settled, `asking` stayed true, and every later ×, ⌘Q and tray
    // Quit counted as cancel — the app could not be closed (12-15 review M2). Losing the page now
    // falls back to the native dialog, like a page that never acked.
    const gone = () => { if (!cardWait.has(id)) return; cardWait.delete(id); clearTimeout(t); unhook(); console.log('[quit] 确认卡片所在页面重载或崩溃 → 用系统对话框'); resolve(null); };
    const unhook = () => { try { wc.removeListener('did-start-loading', gone); wc.removeListener('render-process-gone', gone); wc.removeListener('destroyed', gone); } catch (_) {} };
    wc.on('did-start-loading', gone); wc.on('render-process-gone', gone); wc.on('destroyed', gone);
    const t = setTimeout(() => { cardWait.delete(id); unhook(); console.log('[quit] 确认卡片没应答 → 用系统对话框'); try { wc.send('quit-card-drop', { id }); } catch (_) {} resolve(null); }, 1500);   // drop: a page that wakes up late must not show a second ask
    cardWait.set(id, { ack: () => clearTimeout(t), done: (c) => { clearTimeout(t); unhook(); resolve([0, 1, 2].includes(c) ? c : 2); } });
    const s = S(); const strings = {};
    for (const k of Object.keys(s)) if (k.startsWith('qc_')) strings[k] = s[k];
    wc.send('quit-card', { id, kind, strings });
  });
}
async function onClose(win) {
  const explicit = quitting; quitting = false;
  if (inSetup()) return confirmQuit(win);
  if (!explicit && tray && closeToTray()) { toTray(win); return 1; }
  return explicit || !tray ? confirmQuit(win) : askClose(win);
}
async function askClose(win) {
  if (asking) return 2;
  asking = true; const s = S();
  try {
    if (win && !win.isDestroyed() && !win.isVisible()) win.show();
    let choice = await askCard(win, 'close');
    if (choice == null) {
      const r = await dialog.showMessageBox(win, { type: 'question', buttons: [s.quit_btn_tray || 'Go to tray', s.quit_btn_quit || 'Quit', s.quit_btn_cancel || 'Cancel'],
        defaultId: 0, cancelId: 2, title: s.quit_title || 'Quit', message: s.close_msg || 'Close the window', detail: s.quit_detail_tray || '' });
      choice = [1, 0, 2][r.response];
    }
    console.log(`[quit] 关窗确认: ${['退出', '进托盘', '取消'][choice]}`);
    if (choice === 1) toTray(win);
    return choice;
  } finally { asking = false; }
}
async function confirmQuit(win) {
  if (asking) return 2;
  asking = true; const s = S();
  try {
    if (win && !win.isDestroyed() && !win.isVisible()) win.show();
    const setup = inSetup();
    let choice = await askCard(win, setup ? 'setup' : 'quit');
    if (choice == null) {
      const r = await dialog.showMessageBox(win, { type: 'question', buttons: [s.quit_btn_quit || 'Quit', s.quit_btn_cancel || 'Cancel'],
        defaultId: 1, cancelId: 1, title: s.quit_title || 'Quit', message: (setup ? s.setup_quit_msg : s.quit_msg) || 'Quit?', detail: (setup ? s.setup_quit_detail : s.quit_detail) || '' });
      choice = r.response === 0 ? 0 : 2;
    }
    console.log(`[quit] 退出确认${setup ? '(设置没完成)' : ''}: ${choice === 0 ? '退出' : '取消'}`);
    return choice === 0 ? 0 : 2;
  } finally { asking = false; }
}

app.on('will-quit', () => { try { tray && tray.destroy(); } catch (_) {} tray = null; });

ipcMain.handle('tray-get', () => ({ on: closeToTray() }));
ipcMain.handle('tray-set', (_e, { on } = {}) => { settings.write({ closeToTray: !!on }); return { ok: true, on: !!on }; });

const bounds = () => (tray ? tray.getBounds() : null);   // diagnostics: whether the icon is actually placed in the menu bar/notification area (used for dev verification)

module.exports = { onClose, confirmQuit, quitRequested, init, refresh, showWindow, quitFromTray, bounds };
