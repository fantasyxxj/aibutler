'use strict';
// window-state.js — the main window opens where it was last closed, at the size it had.
//
// 作者 11-13: every launch was a fixed 980×780 in the middle of the main screen. Now the last normal
// bounds and the maximized flag are kept in <controlDir>/window-state.json:
//   - a saved spot that no longer lies on any screen (the external display is gone) → same size,
//     centred on the main screen, shrunk to fit if needed
//   - closed maximized → opens maximized; un-maximizing goes back to the size it had before
// Normal bounds (getNormalBounds) are what is saved, so a maximized or minimized window never
// overwrites the size to come back to.
// 1.3: nothing saved yet (first launch) → 1280×820, at most 90% of the main screen's work area —
// wide enough that layout.js (top/bottom below 1100px) opens side-by-side. Saved bounds win as before.
const fs = require('fs');
const path = require('path');

const FILE = 'window-state.json';
const MIN_VISIBLE = 80;   // this much of the title bar must be on a screen to count as reachable
const MIN_W = 640, MIN_H = 480;   // the window's own minWidth/minHeight; a collapsed 0x0 (window-guard) is never saved
const FIRST_FIT = 0.9;            // first-launch size may take at most this share of the main screen's work area

function read(dir) {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8'));
    if (![s.x, s.y, s.width, s.height].every(Number.isFinite)) return null;
    return s;
  } catch (_) { return null; }
}

// Is the top strip of the window (where you grab it) on some screen's work area?
function reachable(b, displays) {
  return displays.some(({ workArea: a }) => {
    const w = Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x);
    return w >= MIN_VISIBLE && b.y >= a.y && b.y < a.y + a.height - MIN_VISIBLE / 2;
  });
}

/** First-launch size: the wanted size, shrunk to 90% of the main screen when that is smaller (never below the window's minimum). */
function firstSize(want, area) {
  return { ...want,
    width: Math.max(MIN_W, Math.min(want.width, Math.floor(area.width * FIRST_FIT))),
    height: Math.max(MIN_H, Math.min(want.height, Math.floor(area.height * FIRST_FIT))) };
}

/** Bounds and maximized flag to open with; { bounds: {width,height} } when nothing usable is saved. */
function load(dir, screen, fallback) {
  const s = read(dir);
  if (!s) return { bounds: firstSize(fallback, screen.getPrimaryDisplay().workArea), maximized: false };
  const b = { x: Math.round(s.x), y: Math.round(s.y), width: Math.max(MIN_W, Math.round(s.width)), height: Math.max(MIN_H, Math.round(s.height)) };
  if (reachable(b, screen.getAllDisplays())) return { bounds: b, maximized: !!s.maximized };
  const a = screen.getPrimaryDisplay().workArea;
  const width = Math.min(b.width, a.width), height = Math.min(b.height, a.height);
  return {
    bounds: { width, height, x: Math.round(a.x + (a.width - width) / 2), y: Math.round(a.y + (a.height - height) / 2) },
    maximized: !!s.maximized,
  };
}

/** Keep the file current while the window moves, resizes, maximizes and closes. */
function track(win, dir, log = () => {}) {
  let timer = null;
  const save = () => {
    clearTimeout(timer); timer = null;
    if (!win || win.isDestroyed() || win.isFullScreen()) return;
    const b = win.getNormalBounds();
    if (b.width < MIN_W || b.height < MIN_H) return;
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, FILE), JSON.stringify({ ...b, maximized: win.isMaximized() }));
    } catch (e) { log(`[window-state] save failed: ${e.message}`); }
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(save, 500); };
  for (const ev of ['resize', 'move']) win.on(ev, later);
  for (const ev of ['maximize', 'unmaximize', 'close']) win.on(ev, save);
  return { save };
}

/** What createWindow spreads in. A verify instance placed on a screen (BUTLER_DEV_SCREEN) opens there and leaves the file alone. */
function open(dir, width, height) {
  const dev = require('../core/dev-window-place')(width, height);
  if (dev.x !== undefined) return { bounds: dev, maximized: false, dev: true };
  return { ...load(dir, require('electron').screen, dev), dev: false };
}

/** After the window exists: maximize if it was closed maximized, then keep the file current. */
function attach(win, st, dir, log) {
  if (st.maximized) win.maximize();
  if (!st.dev) track(win, dir, log);
}

module.exports = { open, attach, load, track, reachable, firstSize, FILE };
