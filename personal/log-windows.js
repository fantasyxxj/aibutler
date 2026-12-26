// log-windows.js — the two record windows opened from a persona card in "Manage personas" (1.3 · decided 12-12 18:53),
// next to its "Memory" button: "MCP log" (questions external apps asked and the persona's answers) and "Chat log" (the whole
// conversation, across clears). One window per kind; clicking another persona's button switches that window to it.
//   logwin-open   {kind: 'mcp'|'chat', homeDir}
//   mcplog-query  {homeDir, from, day, q, status, after}          → mcp-questions.js list() (after = id of the last row shown)
//   chatlog-page  {homeDir, before, limit}                       → the 'limit' messages before the cursor (core/chat-store.js)
//   chatlog-search {homeDir, q, before}                          → keyword hits with the message before and after
// Both read files only (memoryDir/mcp-questions · memoryDir/history), whether the persona is open or not; nothing here writes.
// Must also be requireable under plain node (the gate test-log-windows.js calls the handlers directly).
'use strict';
const path = require('path');
let electron = {};
try { electron = require('electron') || {}; } catch (_) { electron = {}; }
const ipcMain = electron && typeof electron.ipcMain === 'object' ? electron.ipcMain : null;
const registry = require('../core/registry');
const { resolveMemoryDir } = require('../core/persona');
const Q = require('./mcp-questions');
const store = require('../core/chat-store');

let host = () => ({ mainWin: null, currentLocale: () => 'zh-CN' });
const memOf = (homeDir) => resolveMemoryDir(path.resolve(homeDir));
const nameOf = (homeDir) => { const e = registry.getByDir(path.resolve(homeDir)); return e ? e.name : path.basename(homeDir); };

function mcpQuery({ homeDir, from, day, q, status, after } = {}) {
  if (!homeDir) return { ok: false, error: 'no_homeDir' };
  return { ok: true, name: nameOf(homeDir), ...Q.list(memOf(homeDir), { from, day, q, status, after, limit: 50 }) };
}
function chatPage({ homeDir, before, limit } = {}) {
  if (!homeDir) return { ok: false, error: 'no_homeDir' };
  const n = Math.max(1, Math.min(Number(limit) || 100, 300));
  const msgs = store.readHistoryBefore(path.join(memOf(homeDir), 'history'), Number(before) || 0, n + 1);
  const more = msgs.length > n;
  return { ok: true, name: nameOf(homeDir), more, msgs: (more ? msgs.slice(1) : msgs).map((m) => ({ ts: m.ts, role: m.role, text: typeof m.text === 'string' ? m.text : '' })) };
}
function chatSearch({ homeDir, q, before } = {}) {
  if (!homeDir) return { ok: false, error: 'no_homeDir' };
  const terms = String(q || '').split(/\s+/).filter(Boolean);
  const r = store.searchHistory(path.join(memOf(homeDir), 'history'), { terms, limit: 50, before: Number(before) || undefined, clip: 600 });
  return { ok: true, name: nameOf(homeDir), ...r };
}

const wins = { mcp: null, chat: null };
const PAGE = { mcp: 'mcp-log.html', chat: 'chat-log.html' };
function open({ kind, homeDir } = {}) {
  if (!PAGE[kind] || !homeDir) return { ok: false, error: 'bad_args' };
  const w = wins[kind];
  if (w && !w.isDestroyed()) { w.webContents.send('logwin-persona', { homeDir }); w.focus(); return { ok: true }; }
  if (!electron.BrowserWindow) return { ok: false, error: 'no_electron' };
  const { BrowserWindow, app } = electron;
  const { windowBg } = require('./theme-ipc');
  const { mainWin } = host();
  const win = new BrowserWindow({
    width: 900, height: 720, minWidth: 560, minHeight: 420, backgroundColor: windowBg(),
    parent: typeof mainWin === 'function' ? mainWin() : mainWin, fullscreenable: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, additionalArguments: [`--butler-version=${app.getVersion()}`] },
  });
  wins[kind] = win;
  win.on('closed', () => { wins[kind] = null; });
  require('../core/renderer-diagnostics').attachRendererDiagnostics(win, `${kind}log-win`);
  require('./window-guard').attachEscClose(win);
  win.loadFile(path.join(__dirname, 'renderer', PAGE[kind]), { query: { homeDir } });
  return { ok: true };
}

if (ipcMain) {
  ipcMain.handle('logwin-open', (_e, a) => open(a || {}));
  ipcMain.handle('mcplog-query', (_e, a) => mcpQuery(a || {}));
  ipcMain.handle('chatlog-page', (_e, a) => chatPage(a || {}));
  ipcMain.handle('chatlog-search', (_e, a) => chatSearch(a || {}));
}

module.exports = { init(h) { host = h; return module.exports; }, mcpQuery, chatPage, chatSearch, open };
