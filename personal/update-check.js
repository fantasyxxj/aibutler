// update-check.js — personal-edition update check: if there's a new version, show a banner line at the top of the window, and only download once the user clicks it (no silent auto-install, decided by the author 11-10).
// 启动 1 分钟后查一次, 之后每 6 小时查一次。查 GitHub 最新 release 的版本号:
// 先问 API, 不通再看 releases/latest 跳转到哪个 tag(两条路都走 Electron 的 net.fetch, 跟 app 的代理设置)。
// "Ignore this version" is recorded in <control dir>/update-check.json.
//
// "Download" happens in-app (1.3, proposed by the author 12-09): downloads into the system "Downloads" folder, banner shows progress (update-progress). Connects to the origin first,
// and switches to the gh-proxy mirror on error or if the first 15 seconds don't reach 512KB (same approach as the official download page). Computes SHA-256 while downloading, compares against the GitHub asset's digest
// (if there is none, looks for the line naming this same file in the release notes); on mismatch, deletes it and errors; a package from the mirror that can't be verified is simply not used. Only once verified does it get renamed to disk, then the install package is opened for the user
// (mac mounts the dmg, Windows runs the installer) — whether to actually install is up to the user clicking. On failure, the banner offers "retry" and "download in browser" (opens the direct link / mirror).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO = 'fantasyxxj/aibutler';
const FIRST_DELAY = 60 * 1000;
const EVERY = 6 * 60 * 60 * 1000;
const TIMEOUT = 10 * 1000;
const STALL = 20 * 1000;                              // 20 seconds with not a single byte arriving = stalled
const SLOW_AFTER = 15 * 1000, SLOW_MIN = 512 * 1024;  // origin hasn't reached 512KB in the first 15 seconds = too slow, switch to mirror

// '1.1.10' > '1.1.9'; 带 v 前缀、预发布后缀都按数字段比
function newer(a, b) {
  const p = (v) => String(v || '').replace(/^v/i, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
}

// 安装包文件名与 scripts/dist.js 产物、官网下载区一致
function assetName(ver, platform = process.platform, arch = process.arch) {
  if (platform === 'win32') return `aibutler-${ver}-setup.exe`;
  if (platform === 'darwin') return `aibutler-${ver}-${arch === 'arm64' ? 'arm64' : 'x64'}.dmg`;
  return null;
}

function links(ver) {
  const page = `https://github.com/${REPO}/releases/tag/v${ver}`;
  const a = assetName(ver);
  const direct = a ? `https://github.com/${REPO}/releases/download/v${ver}/${a}` : page;
  return { page, direct, mirror: `https://gh-proxy.com/${direct}` };
}

// SHA-256 of the file (checks whether an already-downloaded copy can be used as-is)
function fileSha(file) {
  return new Promise((res) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', () => res(null));
  });
}
const rm = (f) => { try { fs.unlinkSync(f); } catch (_) {} };

function create({ fetch, current, stateFile, sendUI, openExternal, downloadsDir, openPath = () => {}, revealPath = () => {}, log = () => {} }) {
  let latest = null;          // 查到的比当前新的版本号; 没有就是 null
  let timer = null;
  let dl = { state: 'idle' }; // idle · downloading · verifying · done · failed
  let dlAbort = null;
  let cancelAsked = false;   // Cancel pressed before there was a request to abort (checksum lookup phase)
  const setDl = (p) => { dl = { ...dl, ...p }; sendUI('update-progress', { ...dl }); };

  const readState = () => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')) || {}; } catch (_) { return {}; } };
  const writeState = (s) => { try { fs.mkdirSync(path.dirname(stateFile), { recursive: true }); fs.writeFileSync(stateFile, JSON.stringify(s, null, 2)); } catch (_) {} };

  async function get(url, opts = {}) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), TIMEOUT);
    try { return await fetch(url, { ...opts, signal: ac.signal, headers: { 'User-Agent': 'aibutler-update-check', ...(opts.headers || {}) } }); }
    finally { clearTimeout(t); }
  }

  async function lookup() {
    try {
      const r = await get(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
      if (r.ok) { const j = await r.json(); if (j && j.tag_name) return String(j.tag_name).replace(/^v/i, ''); }
    } catch (_) { /* 换下一条路 */ }
    const r = await get(`https://github.com/${REPO}/releases/latest`, { redirect: 'manual' });
    const m = /\/releases\/tag\/v?([\w.-]+)/.exec(r.headers.get('location') || r.url || '');
    return m ? m[1] : null;
  }

  // 给界面的: 有就带版本号和链接, 被忽略的那版不报
  function view() {
    if (!latest || readState().ignored === latest) return { latest: null };
    return { latest, current, ...links(latest), dl: { ...dl } };
  }

  async function check() {
    try {
      const v = await lookup();
      latest = v && newer(v, current) ? v : null;
      log(`[update-check] 当前 ${current} · 最新 ${v || '查不到'}${latest ? ' · 有新版' : ''}`);
    } catch (e) { log(`[update-check] 查不到: ${e && e.message}`); }
    sendUI('update-available', view());
  }

  // The SHA-256 the asset should have: the API's asset.digest ("sha256:..."), or if absent, the 64-char hex found in the release notes line that mentions this filename
  async function expectedSha(ver, name) {
    try {
      const r = await get(`https://api.github.com/repos/${REPO}/releases/tags/v${ver}`, { headers: { Accept: 'application/vnd.github+json' } });
      if (!r.ok) return null;
      const j = await r.json();
      const a = (j.assets || []).find((x) => x.name === name);
      const d = a && /^sha256:([0-9a-f]{64})$/i.exec(a.digest || '');
      if (d) return d[1].toLowerCase();
      const line = String(j.body || '').split('\n').find((x) => x.includes(name) && /[0-9a-f]{64}/i.test(x));
      return line ? /[0-9a-f]{64}/i.exec(line)[0].toLowerCase() : null;
    } catch (_) { return null; }
  }

  // Downloads one source to a part file, computing the hash and reporting progress along the way. Stalled / too slow / user-cancelled are all interrupted via abort, with the reason put in `reason`.
  async function fetchTo(url, part, watchSlow) {
    const ac = new AbortController(); dlAbort = ac;
    let got = 0, last = Date.now(), pct = -1;
    const t0 = Date.now();
    const watch = setInterval(() => {
      const now = Date.now();
      if (now - last > STALL) ac.abort(new Error('stalled'));
      else if (watchSlow && now - t0 > SLOW_AFTER && got < SLOW_MIN) ac.abort(new Error('slow'));
    }, 1000);
    const h = crypto.createHash('sha256');
    const out = fs.createWriteStream(part);
    // 🔴 The Downloads folder may refuse the file (no permission, disk full): without this listener the
    // error was unhandled and the loop sat on 'drain' forever — state stuck at downloading, Cancel and
    // Retry both dead until restart (12-15 review M1). A write error aborts like any other failure.
    out.on('error', (e) => { if (!ac.signal.aborted) ac.abort(e); });
    try {
      const r = await fetch(url, { signal: ac.signal, headers: { 'User-Agent': 'aibutler-update' } });
      if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
      const total = Number(r.headers.get('content-length')) || 0;
      const reader = r.body.getReader();
      // Cancel the reader too on abort: not every source ends the read because of the signal, and without cancelling it would hang on read(); after cancelling, read() returns done, and we check `aborted` from there
      ac.signal.addEventListener('abort', () => { reader.cancel().catch(() => {}); }, { once: true });
      for (;;) {
        const { done, value } = await reader.read();
        if (ac.signal.aborted) throw ac.signal.reason;
        if (done) break;
        got += value.length; last = Date.now(); h.update(value);
        if (!out.write(Buffer.from(value))) {
          await new Promise((res) => { out.once('drain', res); ac.signal.addEventListener('abort', res, { once: true }); });
          if (ac.signal.aborted) throw ac.signal.reason;
        }
        const p = total ? Math.floor((got * 100) / total) : null;
        if (p !== pct) { pct = p; setDl({ pct, got, total }); }
      }
      await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
      return h.digest('hex');
    } catch (e) {
      out.destroy();
      throw (ac.signal.aborted && ac.signal.reason instanceof Error) ? ac.signal.reason : e;
    } finally { clearInterval(watch); dlAbort = null; }
  }

  async function download() {
    const v = view();
    const name = v.latest && assetName(v.latest);
    if (!name || !downloadsDir || dl.state === 'downloading' || dl.state === 'verifying') return { ok: false };
    const file = path.join(downloadsDir, name), part = `${file}.part`;
    setDl({ state: 'downloading', ver: v.latest, pct: 0, got: 0, total: 0, mirror: false, file: null, error: null });
    cancelAsked = false;
    const want = await expectedSha(v.latest, name);
    // The banner already offers Cancel while the checksum is fetched and an old copy hashed (up to ~10 s),
    // when there is no request to abort yet: honour it here (12-15 review L2).
    if (cancelAsked) { setDl({ state: 'idle' }); return { ok: false, cancelled: true }; }
    if (want && fs.existsSync(file) && (await fileSha(file)) === want) {   // a copy was already downloaded last time
      setDl({ state: 'done', file, pct: 100, verified: true });
      openPath(file);
      return { ok: true, file };
    }
    let err = null;
    for (const src of [{ url: v.direct, mirror: false }, { url: v.mirror, mirror: true }]) {
      if (cancelAsked) { setDl({ state: 'idle' }); return { ok: false, cancelled: true }; }
      if (src.mirror && !want) { err = new Error(err ? 'no_checksum' : 'failed'); break; }   // a third-party mirror's package can't be verified without a hash, so don't use it
      setDl({ state: 'downloading', mirror: src.mirror, pct: 0, got: 0 });
      try {
        const sha = await fetchTo(src.url, part, !src.mirror);
        setDl({ state: 'verifying' });
        if (want && sha !== want) { rm(part); err = new Error('checksum_mismatch'); log(`[update] ${src.mirror ? '镜像' : '原址'}下的包 SHA-256 对不上, 已删`); continue; }
        rm(file); fs.renameSync(part, file);
        log(`[update] 已下载 ${file}(${src.mirror ? '镜像' : '原址'} · ${want ? 'SHA-256 核过' : '没有可核的哈希'})`);
        setDl({ state: 'done', file, pct: 100, verified: !!want });
        openPath(file);
        return { ok: true, file };
      } catch (e) {
        rm(part);
        if (e && e.message === 'cancelled') { setDl({ state: 'idle' }); return { ok: false, cancelled: true }; }
        err = e; log(`[update] ${src.mirror ? '镜像' : '原址'}下载失败: ${e && e.message}`);
      }
    }
    setDl({ state: 'failed', error: (err && err.message) || 'failed' });
    return { ok: false };
  }

  function act({ action } = {}) {
    const v = view();
    if (!v.latest) return { ok: false };
    if (action === 'ignore') { writeState({ ...readState(), ignored: v.latest }); sendUI('update-available', view()); return { ok: true }; }
    if (action === 'download') { download().catch((e) => setDl({ state: 'failed', error: e && e.message })); return { ok: true }; }
    if (action === 'cancel') { cancelAsked = true; if (dlAbort) dlAbort.abort(new Error('cancelled')); return { ok: true }; }
    if (action === 'open' && dl.file) { openPath(dl.file); return { ok: true }; }
    if (action === 'reveal' && dl.file) { revealPath(dl.file); return { ok: true }; }
    if (action === 'browser' || action === 'mirror') { openExternal(action === 'mirror' ? v.mirror : v.direct); return { ok: true }; }   // the fallback for when it can't be downloaded in-app
    return { ok: false };
  }

  function start() {
    if (timer) return;
    timer = setTimeout(function tick() { check(); timer = setTimeout(tick, EVERY); }, FIRST_DELAY);
  }
  function stop() { clearTimeout(timer); timer = null; }

  return { start, stop, check, view, act, download };
}

// 主进程一行接上: 建起来、挂两个 IPC(update-get / update-act)、开始定时查
function wire({ ipcMain, sendUI, controlDir, log }) {
  const { app, net, shell } = require('electron');
  const u = create({ fetch: (url, o) => net.fetch(url, o), current: process.env.BUTLER_UPDATE_FROM || app.getVersion(),   // the former is only for dev to test the update flow
    stateFile: path.join(controlDir, 'update-check.json'), sendUI, openExternal: (url) => shell.openExternal(url), log,
    downloadsDir: process.env.BUTLER_DOWNLOADS_DIR || app.getPath('downloads'), openPath: (f) => shell.openPath(f), revealPath: (f) => shell.showItemInFolder(f) });
  ipcMain.handle('update-get', async () => u.view());
  ipcMain.handle('update-act', async (_e, a) => u.act(a));
  return u;
}

module.exports = { create, wire, newer, assetName, links, fileSha };
