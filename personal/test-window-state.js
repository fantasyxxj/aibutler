'use strict';
// test-window-state.js — the main window reopens at its last size and place (personal/window-state.js).
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const ws = require('./window-state');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-'));
const main = { id: 1, workArea: { x: 0, y: 25, width: 1512, height: 920 } };
const ext = { id: 2, workArea: { x: 1512, y: 0, width: 2560, height: 1440 } };
const screen = (ds) => ({ getAllDisplays: () => ds, getPrimaryDisplay: () => ds[0] });
const FB = { width: 980, height: 780 };
const put = (s) => fs.writeFileSync(path.join(dir, ws.FILE), JSON.stringify(s));
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };

t('nothing saved → fallback', () => assert.deepStrictEqual(ws.load(dir, screen([main]), FB), { bounds: FB, maximized: false }));
t('first launch: 1280×820 fits a laptop screen as is (wide enough for side-by-side)', () => {
  const b = ws.load(dir, screen([main]), { width: 1280, height: 820 }).bounds;
  assert.deepStrictEqual(b, { width: 1280, height: 820 }); assert.ok(b.width >= 1100);
});
t('first launch on a small screen → clamped to 90% of the work area', () => {
  const small = { id: 3, workArea: { x: 0, y: 25, width: 1280, height: 775 } };
  assert.deepStrictEqual(ws.load(dir, screen([small]), { width: 1280, height: 820 }).bounds, { width: 1152, height: 697 });
});
t('first launch never below the window minimum', () => {
  const tiny = { id: 4, workArea: { x: 0, y: 0, width: 600, height: 400 } };
  assert.deepStrictEqual(ws.firstSize({ width: 1280, height: 820 }, tiny.workArea), { width: 640, height: 480 });
});
t('saved on main screen → same bounds', () => {
  put({ x: 100, y: 60, width: 1200, height: 800, maximized: false });
  assert.deepStrictEqual(ws.load(dir, screen([main]), FB).bounds, { x: 100, y: 60, width: 1200, height: 800 });
});
t('saved on external screen that is gone → centred on main, shrunk to fit', () => {
  put({ x: 2000, y: 100, width: 2000, height: 1200, maximized: true });
  const r = ws.load(dir, screen([main]), FB);
  assert.deepStrictEqual(r.bounds, { x: 0, y: 25, width: 1512, height: 920 }); assert.strictEqual(r.maximized, true);
});
t('external screen still there → kept', () => {
  put({ x: 2000, y: 100, width: 1400, height: 900 });
  assert.strictEqual(ws.load(dir, screen([main, ext]), FB).bounds.x, 2000);
});
t('collapsed size in file → raised to min', () => {
  put({ x: 100, y: 60, width: 0, height: 0 });
  const b = ws.load(dir, screen([main]), FB).bounds; assert.ok(b.width >= 640 && b.height >= 480);
});
t('broken file → fallback', () => { fs.writeFileSync(path.join(dir, ws.FILE), '{'); assert.deepStrictEqual(ws.load(dir, screen([main]), FB).bounds, FB); });
t('saved bounds win over the first-launch size (existing users keep theirs)', () => {
  put({ x: 100, y: 60, width: 980, height: 780 });
  assert.deepStrictEqual(ws.load(dir, screen([main]), { width: 1280, height: 820 }).bounds, { x: 100, y: 60, width: 980, height: 780 });
});
t('track skips a collapsed window, saves a normal one', () => {
  fs.rmSync(path.join(dir, ws.FILE), { force: true });
  const h = {}; let b = { x: 1, y: 30, width: 0, height: 0 };
  const win = { on: (e, f) => { h[e] = f; }, isDestroyed: () => false, isFullScreen: () => false, isMaximized: () => false, getNormalBounds: () => b };
  ws.track(win, dir).save();
  assert.ok(!fs.existsSync(path.join(dir, ws.FILE)));
  b = { x: 1, y: 30, width: 900, height: 700 }; h.close();
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, ws.FILE), 'utf8')), { ...b, maximized: false });
});
fs.rmSync(dir, { recursive: true, force: true });
console.log(`window-state: ${n} passed`);
