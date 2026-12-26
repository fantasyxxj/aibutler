// memory-edit-ipc.js — the main-process side of memory-edit mode (1.3, decided by the author 12-09). Read-only browsing lives in memory-viz-ipc.js;
// this is the only place on the window's side that opens a persona's memory store in read-write mode, and only after the persona has gone offline and frozen.
//   memedit-status        {homeDir} → { ok, editing, since, deleted, updated, isFactory? }
//   memedit-begin         {homeDir} → if the persona has unsaved state, wrap it up and save first, then go offline + freeze (persona-freeze.js) → { ok } | { ok:false, error }
//   memedit-apply         {homeDir, ops} → full backup first, then one transaction executes the whole pending-changes list (core/store-v2/purge.js)
//                         → { ok, backup, deleted, updated, isolated } | { ok:false, error }
//   memedit-end           {homeDir} → unfreeze → reopen the persona → send the repair notice first (only if something was deleted), then the messages queued during the freeze
//   memedit-backups       {homeDir} → { ok, backups:[{name, at, size}] }  —— never auto-deleted (Q9), the user deletes them themselves
//   memedit-backup-delete {homeDir, name}
// main.js wires in host capabilities with one init call: closeForEdit(homeDir) wraps up and goes offline · reopen(homeDir) opens it and brings up the tab · submit(s, text) submits into the session ·
// broadcast(ch, data) pushes to all windows (the main window uses it to switch this persona's tab label to "editing memory").
// 🔴 like memory-viz-ipc.js, this must also be requireable under plain node without Electron (the gate calls the handler directly).
'use strict';

const fs = require('fs');
const path = require('path');

let electron = {};
try { electron = require('electron') || {}; } catch (_) { electron = {}; }
const ipcMain = electron && typeof electron.ipcMain === 'object' ? electron.ipcMain : null;

const persona = require('../core/persona');
const registry = require('../core/registry');
const freeze = require('./persona-freeze');
const { applyEdits } = require('../core/store-v2/purge');
const { DB_FILE } = require('../core/store-v2/consts');

let host = {
  closeForEdit: async () => ({ ok: true }), reopen: () => null, submit: async () => {}, broadcast: () => {},
  cfg: null, log: () => {},
};

const memDir = (homeDir) => persona.resolveMemoryDir(path.resolve(homeDir));
const backupDir = (homeDir) => path.join(memDir(homeDir), 'backups');
const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
const fail = (e) => ({ ok: false, error: String((e && e.message) || e) });
const nameOf = (homeDir) => { const e = registry.getByDir ? registry.getByDir(homeDir) : null; return (e && e.name) || path.basename(homeDir); };

function statusHandler({ homeDir } = {}) {
  if (!homeDir) return { ok: false, error: 'no_homeDir' };
  const m = freeze.info(homeDir);
  return { ok: true, editing: !!m, since: m && m.since, deleted: m ? m.deleted.length : 0, updated: m ? m.updated.length : 0 };
}

async function beginHandler({ homeDir } = {}) {
  if (!homeDir) return { ok: false, error: 'no_homeDir' };
  if (freeze.isFrozen(homeDir)) return { ok: true, already: true };
  try {
    const r = await host.closeForEdit(homeDir);   // if open: wrap up and save + stop plugins + release the session; if not open, skip straight through
    if (r && r.ok === false) return r;
    freeze.mark(homeDir, { name: nameOf(homeDir) });
    host.broadcast('persona-frozen', { homeDir: path.resolve(homeDir), name: nameOf(homeDir), frozen: true });
    host.log(`[memedit] ${nameOf(homeDir)} 进入编辑模式, 已下线冻结`);
    return { ok: true };
  } catch (e) { return fail(e); }
}

// Full backup before executing: VACUUM INTO produces a consistent snapshot (also picks up anything not yet flushed from the WAL); falls back to copying the file if the old SQLite doesn't recognize it
function backup(store, homeDir) {
  fs.mkdirSync(backupDir(homeDir), { recursive: true });
  const to = path.join(backupDir(homeDir), `memory.v2.${stamp()}.db`);
  try { store.db.run(`VACUUM INTO '${to.replace(/'/g, "''")}'`); }
  catch (_) { try { store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch (__) {} fs.copyFileSync(path.join(memDir(homeDir), DB_FILE), to); }
  return to;
}

function applyHandler({ homeDir, ops } = {}) {
  if (!homeDir) return { ok: false, error: 'no_homeDir' };
  if (!freeze.isFrozen(homeDir)) return { ok: false, error: 'not_editing' };
  if (!Array.isArray(ops) || !ops.length) return { ok: false, error: 'no_ops' };
  try { require('./memory-viz-ipc').closeAllCached(); } catch (_) {}   // close the read-only window's cached connections first, reopen them once the write is done
  const { MemoryStoreV2 } = require('../core/memory-store-v2');
  const store = new MemoryStoreV2(memDir(homeDir));
  try {
    const bak = backup(store, homeDir);
    const r = applyEdits(store, ops, { actor: 'user' });
    freeze.recordApply(homeDir, r);
    host.log(`[memedit] ${nameOf(homeDir)} 执行: 删 ${r.deleted.length} · 改 ${r.updated.length} · 孤点 ${r.isolated.length} · 备份 ${path.basename(bak)}`);
    return { ok: true, backup: path.basename(bak), deleted: r.deleted.map((d) => d.slug), updated: r.updated, isolated: r.isolated };
  } catch (e) { return { ...fail(e), code: e && e.code }; }
  finally { try { store.close(); } catch (_) {} }
}

async function endHandler({ homeDir } = {}) {
  if (!homeDir) return { ok: false, error: 'no_homeDir' };
  const m = freeze.finish(homeDir);
  if (!m) return { ok: true, already: true };
  let s;
  try { s = host.reopen(homeDir); } catch (e) { s = null; host.log(`[memedit] ${m.name} 重开失败: ${e && e.message}`); }
  if (!s) {   // still frozen, nothing lost: the queue is on disk and "leave edit mode" can be pressed again
    freeze.refreeze(homeDir, m);
    return { ok: false, error: 'reopen_failed' };
  }
  host.broadcast('persona-frozen', { homeDir: path.resolve(homeDir), name: m.name, frozen: false });
  try {
    const repair = host.cfg ? freeze.repairText(host.cfg, m) : null;
    // order matters here: fix the graph first, then handle messages queued during the freeze — a message might ask about exactly what was just deleted
    if (repair) await host.submit(s, repair, { sourceKind: 'auto' });
    let failed = 0;
    for (const q of m.queued) {
      const text = q.kind === 'peer' ? `[${q.from} · talk_peer one-way async · held while memory was being edited]\n${q.text}\n→ To reply, call talk_peer back to "${q.from}"`
        : q.kind === 'poke' ? `[From "${q.from}" · external program · held while memory was being edited]\n${q.text}`
          : q.text;
      // one message that fails to go in must not take the rest of the queue with it
      try { await host.submit(s, text, { sourceKind: q.kind === 'self' ? 'auto' : 'inbox', rawText: q.text }); }
      catch (e) { failed++; host.log(`[memedit] ${m.name} 排队来信送不进去(来自 ${q.from || q.kind}): ${e && e.message}`); }
    }
    freeze.clearQueued(homeDir);
    host.log(`[memedit] ${m.name} 退出编辑模式: 删 ${m.deleted.length} · 改 ${m.updated.length} · 修复说明 ${repair ? '已送' : '不用'} · 排队来信 ${m.queued.length}${failed ? ` (送失败 ${failed})` : ''}`);
    return { ok: true, repaired: !!repair, queued: m.queued.length, failed };
  } catch (e) { return fail(e); }
}

function backupsHandler({ homeDir } = {}) {
  if (!homeDir) return { ok: false, error: 'no_homeDir' };
  try {
    const dir = backupDir(homeDir);
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^memory\.v2\.\d{8}-\d{6}\.db$/.test(f)) : [];
    return { ok: true, backups: files.sort().reverse().map((f) => ({ name: f, at: f.slice(10, 25), size: fs.statSync(path.join(dir, f)).size })) };
  } catch (e) { return fail(e); }
}

function backupDeleteHandler({ homeDir, name } = {}) {
  if (!homeDir || !/^memory\.v2\.\d{8}-\d{6}\.db$/.test(String(name || ''))) return { ok: false, error: 'bad_name' };   // only this exact shape is accepted, so a crafted name can't escape the backup directory
  try { fs.unlinkSync(path.join(backupDir(homeDir), name)); return { ok: true }; } catch (e) { return fail(e); }
}

if (ipcMain) {
  ipcMain.handle('memedit-status', (_e, a) => statusHandler(a));
  ipcMain.handle('memedit-begin', (_e, a) => beginHandler(a));
  ipcMain.handle('memedit-apply', (_e, a) => applyHandler(a));
  ipcMain.handle('memedit-end', (_e, a) => endHandler(a));
  ipcMain.handle('memedit-backups', (_e, a) => backupsHandler(a));
  ipcMain.handle('memedit-backup-delete', (_e, a) => backupDeleteHandler(a));
}

module.exports = {
  init(h) { host = { ...host, ...h }; },
  statusHandler, beginHandler, applyHandler, endHandler, backupsHandler, backupDeleteHandler,
};
