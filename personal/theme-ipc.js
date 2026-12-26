// theme-ipc.js — the main-process half of appearance settings, self-registers (main.js just requires it once): UI light/dark (follow system / light / dark) · UI font
// · 顶栏「key · 模型 ▾」快速切换显不显示(settings.quickModelSwitch, 默认关, 作者 11-07)
// · 对话里显不显示工具调用条(settings.showToolCalls, 默认关, 作者 11-09)
// · 没切过布局的人格按哪种排(settings.defaultLayout, 'lr' | 'tb', 出厂左右 作者 12-15; side-state.js 读)。
// 1.3 首启「常用设置」(renderer/first-prefs.js)按设计把前两样预选成显示, 写进来; 它们的全局默认不动, 老用户不变。
//
// 不往页面里挂 class: 改 nativeTheme.themeSource, 所有窗口连同插件 iframe 的
// prefers-color-scheme 当场跟着变, theme.css 两套 token 靠媒体查询切 —— 新开的窗口、
// 启动小窗、第三方插件都不用各自接一遍 IPC。系统弹框与右键菜单也跟着同一个值。
'use strict';

const { app, ipcMain, nativeTheme, BrowserWindow } = require('electron');
const settings = require('./settings');

const MODES = ['system', 'light', 'dark'];
const BG = { dark: '#1e1e28', light: '#f5f6fa' };   // 与 theme.css 的 --bg 同值: 窗口没画出来前那一帧的底色

function mode() { const m = settings.read().theme; return MODES.includes(m) ? m : 'system'; }
function apply(m) { nativeTheme.themeSource = m; }
function windowBg() { return nativeTheme.shouldUseDarkColors ? BG.dark : BG.light; }

apply(mode());

ipcMain.handle('get-theme', async () => ({ theme: mode() }));
ipcMain.handle('set-theme', async (_e, { theme } = {}) => {
  if (!MODES.includes(theme)) return { ok: false, error: 'unsupported_theme' };
  settings.write({ theme });
  apply(theme);
  for (const w of BrowserWindow.getAllWindows()) { try { w.setBackgroundColor(windowBg()); } catch (_) {} }
  return { ok: true, theme };
});

// 快捷切换(12-25 起管顶栏三个按钮: 模型 · 授权 · 代理): 默认显示 —— 授权档位作者 12-25 定要挂在主界面直接调。
// 存新键 quickSwitch, 老的 quickModelSwitch(只管模型按钮, 首启默认藏)不再读, 免得把授权按钮跟着藏掉。改了广播给所有窗口, 主界面当场显隐。
ipcMain.handle('get-quick-switch', async () => ({ on: settings.read().quickSwitch !== false }));
ipcMain.handle('set-quick-switch', async (_e, { on } = {}) => {
  settings.write({ quickSwitch: !!on });
  for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send('quick-switch-changed', { on: !!on }); } catch (_) {} }
  return { ok: true, on: !!on };
});

// 对话里的工具调用条(✔ 🔧 memory_query · 完成)默认藏着: 状态栏已经显示正在跑哪个工具, 条目堆在对话里
// 挡正文(作者 11-09)。条目照常生成, 只是 CSS 不画, 打开开关当场全显示回来。
ipcMain.handle('get-tool-rows', async () => ({ on: settings.read().showToolCalls === true }));
ipcMain.handle('set-tool-rows', async (_e, { on } = {}) => {
  settings.write({ showToolCalls: !!on });
  for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send('tool-rows-changed', { on: !!on }); } catch (_) {} }
  return { ok: true, on: !!on };
});

// 默认版式: 只管「没存过布局的人格」, 存过的(顶栏 ◫ 切过)照旧。不广播: 开着的人格已经排好了, 下次打开才按新默认。
const LAYOUTS = ['tb', 'lr'];
ipcMain.handle('get-default-layout', async () => ({ layout: LAYOUTS.includes(settings.read().defaultLayout) ? settings.read().defaultLayout : 'lr' }));
ipcMain.handle('set-default-layout', async (_e, { layout } = {}) => {
  if (!LAYOUTS.includes(layout)) return { ok: false, error: 'unsupported_layout' };
  settings.write({ defaultLayout: layout });
  return { ok: true, layout };
});

// UI font (proposed by the author 12-08, 1.3): settings.font = { preset, custom }. Assembled into a full font-family and handed to each window's --font-ui,
// always with the system-default string appended at the end — if the chosen font isn't installed on this machine, the browser falls back on its own instead of landing on a serif default.
// Doesn't go through the nativeTheme path (fonts have no media query); changes broadcast font-changed, and preload applies it itself in each window.
const FONT_DEFAULT = '-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
const FONT_PRESETS = {
  system: '', pingfang: '"PingFang SC"', sourcehan: '"Source Han Sans SC", "Noto Sans CJK SC", "Noto Sans SC"',
  song: '"Songti SC", "SimSun", "STSong"', kai: '"Kaiti SC", "KaiTi", "STKaiti"',
};
// Custom entry: comma-separated for multiple, each one stripped of its outer quotes and any characters that could break out of the CSS value, then uniformly re-quoted
const quoteFamilies = (s) => String(s || '').split(',').map((x) => x.trim().replace(/^["']|["']$/g, '').replace(/["'\\;{}<>]/g, '').trim())
  .filter(Boolean).map((x) => `"${x}"`).join(', ');
function fontPick() {
  const f = settings.read().font || {};
  const preset = f.preset === 'custom' || Object.prototype.hasOwnProperty.call(FONT_PRESETS, f.preset) ? f.preset : 'system';
  return { preset, custom: preset === 'custom' ? String(f.custom || '').trim() : '' };
}
function fontCss(f = fontPick()) {
  const head = f.preset === 'custom' ? quoteFamilies(f.custom) : FONT_PRESETS[f.preset];
  return head ? `${head}, ${FONT_DEFAULT}` : FONT_DEFAULT;
}
// Font size: doesn't change a CSS variable — there are hundreds of hard-coded px values in the styles, and changing only the body text would clash with button labels. Scales the whole window instead (same approach as VS Code),
// so the UI · conversation · plugins all change proportionally together. 14 is the standard. The startup splash window is fixed-size and doesn't scale. Newly opened windows get it applied in did-finish-load.
const FONT_SIZES = [12, 13, 14, 15, 16, 18, 20];
const fontSize = () => { const n = Number(settings.read().fontSize); return FONT_SIZES.includes(n) ? n : 14; };
function zoomWin(w) { try { if (!/booting\.html/.test(w.webContents.getURL())) w.webContents.setZoomFactor(fontSize() / 14); } catch (_) {} }
app.on('browser-window-created', (_e, w) => { w.webContents.on('did-finish-load', () => zoomWin(w)); });
ipcMain.handle('set-font-size', async (_e, { size } = {}) => {
  const n = Number(size);
  if (!FONT_SIZES.includes(n)) return { ok: false, error: 'unsupported_size' };
  settings.write({ fontSize: n });
  for (const w of BrowserWindow.getAllWindows()) zoomWin(w);
  return { ok: true, size: n };
});
ipcMain.handle('get-font', async () => ({ ...fontPick(), css: fontCss(), size: fontSize(), sizes: FONT_SIZES }));
ipcMain.handle('set-font', async (_e, { preset, custom } = {}) => {
  if (preset !== 'custom' && !(Object.prototype.hasOwnProperty.call(FONT_PRESETS, preset))) return { ok: false, error: 'unsupported_font' };
  const f = { preset, custom: preset === 'custom' ? String(custom || '').trim().slice(0, 200) : '' };
  if (preset === 'custom' && !quoteFamilies(f.custom)) return { ok: false, error: 'empty_font' };
  settings.write({ font: f });
  const css = fontCss(f);
  for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send('font-changed', { css }); } catch (_) {} }
  return { ok: true, ...f, css };
});

// 启动小贴士(renderer/tips.js): hideTips=true 不再自动弹, tipsSeen 记看过第一条(之后随机)。
// show-tips 是系统设置里「现在看一条」: 广播给各窗口, 只有主窗口挂了 tips.js, 顺手把它叫到前面。
ipcMain.handle('get-tips', async () => { const s = settings.read(); return { on: s.hideTips !== true, seen: s.tipsSeen === true }; });
ipcMain.handle('set-tips', async (_e, p = {}) => {
  const w = {};
  if (p.on !== undefined) w.hideTips = !p.on;
  if (p.seen) w.tipsSeen = true;
  settings.write(w);
  return { ok: true };
});
ipcMain.handle('show-tips', async () => {
  for (const w of BrowserWindow.getAllWindows()) {
    try { if (/renderer\/index\.html/.test(w.webContents.getURL())) { w.show(); w.focus(); } w.webContents.send('tips-show'); } catch (_) {}
  }
  return { ok: true };
});

module.exports = { windowBg, fontCss, quoteFamilies, FONT_DEFAULT, FONT_PRESETS, FONT_SIZES };
