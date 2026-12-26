// sop-ipc.js — the main-process side of SOP (1.3), self-registers, main.js just requires + inits it once.
//   In chat: core/sop events (execution started/changed · list · draft) → push a `sop-event` for the main window to draw the card, and record one in the session history (kind sop-card / sop-list / sop-draft);
//          what the human clicks on the card (a human-performed step · a decision after hitting a limit · save/discard a draft) → modifies execution/writes memory, then tells the persona (config/main/sop_owner_acted · sop_draft_decided).
//   Memory window's SOP tab: sop-list / sop-get / sop-check / sop-save. While the persona is open, writes go through its own memory engine; while closed, a temporary write connection is opened and closed right after.
// This file must also be requireable under plain node without Electron (the gate personal/test-sop.js calls the handlers directly).
'use strict';

const path = require('path');
let electron = {};
try { electron = require('electron') || {}; } catch (_) { electron = {}; }
const ipcMain = electron && typeof electron.ipcMain === 'object' ? electron.ipcMain : null;

const runs = require('../core/sop/runs');
const lib = require('../core/sop/library');
const { parseSteps, replaceSteps } = require('../core/sop/steps');

let host = () => ({ sessions: new Map(), sidOf: (d) => path.resolve(d), sendUI: () => {}, cfg: null });

const sessionByMem = (memDir) => { for (const s of host().sessions.values()) if (s && s.butler && s.butler.memoryDir === memDir) return s; return null; };
const sessionBySid = (sid) => host().sessions.get(sid) || null;
const sidOfSession = (s) => host().sidOf(s.butler.homeDir);

// Memory graph: while the persona is open, use its own; while closed, open a temporary write connection (first letting go of the memory window's read-only connection)
function withGraph(homeDir, fn) {
  const s = host().sessions.get(host().sidOf(homeDir));
  if (s && s.butler && s.butler.memory) return fn(s.butler.memory, s.butler.memoryDir, s);
  const memDir = require('../core/persona').resolveMemoryDir(path.resolve(homeDir));
  try { require('./memory-viz-ipc').closeAllCached(); } catch (_) {}
  const { MemoryGraphV2 } = require('../core/memory-v2');
  const g = new MemoryGraphV2(memDir);
  try { return fn(g, memDir, null); } finally { try { g.close(); } catch (_) {} }
}

function note(s, entry) {
  if (!s || !Array.isArray(s.convo)) return;
  s.convo.push({ role: 'system', ts: Date.now(), ...entry });
  try { s.persist(); } catch (_) {}
}
// A human clicked a button → tell the persona (it's the one running this, it needs to know what to do next)
function tell(s, key, vars) {
  const C = host().cfg;
  if (!s || !s.butler || !C) return;
  try { s.butler.submit(C.render(key, vars), undefined, { sourceKind: 'auto' }).catch(() => {}); } catch (_) {}
}
const draftView = (d) => { const p = parseSteps(d.body || ''); return { slug: d.slug, title: d.title, claim: d.claim, steps: p.steps }; };

// ── core events → cards ───────────────────────────────────────────
runs.events.on('change', ({ memoryDir, run, kind }) => {
  const s = sessionByMem(memoryDir); if (!s) return;
  if (kind === 'start') note(s, { kind: 'sop-card', sopRun: run.id, text: `SOP · ${run.title}` });
  host().sendUI('sop-event', { sid: sidOfSession(s), type: 'run', run });
});
runs.events.on('list', ({ memoryDir, sops, active }) => {
  const s = sessionByMem(memoryDir); if (!s) return;
  const list = sops.map((x) => ({ slug: x.slug, title: x.title, n: x.steps.length, ok: x.found && !x.errors.length, factory: x.factory, mine: !!x.override_of, hidden: !!x.overridden_by }))
    .filter((x) => !x.hidden);
  const act = (active || []).map((r) => ({ id: r.id, sop: r.sop, status: r.status }));
  note(s, { kind: 'sop-list', sopList: list, sopActive: act, text: `SOP × ${list.length}` });
  host().sendUI('sop-event', { sid: sidOfSession(s), type: 'list', list, active: act, homeDir: s.butler.homeDir });
});
runs.events.on('draft', ({ memoryDir, draft, approved, rejected }) => {
  const s = sessionByMem(memoryDir); if (!s) return;
  if (!approved && !rejected) note(s, { kind: 'sop-draft', sopDraft: draft.slug, text: `SOP · ${draft.title}` });
  host().sendUI('sop-event', { sid: sidOfSession(s), type: 'draft', draft: draftView(draft), state: approved ? 'approved' : rejected ? 'rejected' : 'pending' });
});

// ── buttons on chat cards ─────────────────────────────────────────────
function runGet({ sid, id }) {
  const s = sessionBySid(sid); if (!s) return { ok: false, error: 'no_session' };
  const run = runs.load(s.butler.memoryDir, id);
  return run ? { ok: true, run } : { ok: false, error: 'gone' };
}
function draftGet({ sid, slug }) {
  const s = sessionBySid(sid); if (!s) return { ok: false, error: 'no_session' };
  const d = lib.readDraft(s.butler.memoryDir, slug);
  if (d) return { ok: true, draft: draftView(d), state: 'pending' };
  const saved = lib.findSop(s.butler.memory, slug);
  return { ok: true, draft: saved ? draftView(saved) : { slug, title: slug, steps: [] }, state: saved ? 'approved' : 'rejected' };
}
const stepName = (run, n) => { const x = run && run.steps[n - 1]; return x ? `step ${n} "${x.name}"` : `step ${n}`; };
function human({ sid, id, step, action, reason }) {
  const s = sessionBySid(sid); if (!s) return { ok: false, error: 'no_session' };
  const r = runs.human(s.butler.memoryDir, id, step, action, reason);
  if (r.ok) tell(s, 'main/sop_owner_acted', { what: action === 'done' ? `ticked ${stepName(r.run, step)} as done` : `skipped ${stepName(r.run, step)} (reason: ${reason})`, status: runs.statusText(r.run) });
  return { ok: r.ok, error: r.error, run: r.run };
}
function decide({ sid, id, action, more, reason }) {
  const s = sessionBySid(sid); if (!s) return { ok: false, error: 'no_session' };
  const r = runs.decide(s.butler.memoryDir, id, action, { more, reason });
  if (!r.ok) return { ok: false, error: r.error, run: r.run };
  const n = r.run.stop ? r.run.stop.step : (r.step && r.step.n);
  if (action === 'edit') {
    require('./memory-viz-ipc').openHandler(null, { homeDir: s.butler.homeDir, sop: r.run.sop });
    return { ok: true, run: r.run };
  }
  const what = action === 'more' ? `gave ${stepName(r.run, n)} ${more || 2} more tries — you are back at step ${r.step.loop.to}`
    : action === 'skip' ? `skipped ${stepName(r.run, n)} (reason: ${reason})` : 'aborted this SOP run — stop working on it';
  tell(s, 'main/sop_owner_acted', { what, status: runs.statusText(r.run) });
  return { ok: true, run: r.run };
}
function draftAct({ sid, slug, action }) {
  const s = sessionBySid(sid); if (!s) return { ok: false, error: 'no_session' };
  const r = action === 'approve' ? lib.approveDraft(s.butler.memory, s.butler.memoryDir, slug) : lib.rejectDraft(s.butler.memoryDir, slug);
  if (r.ok) {
    tell(s, 'main/sop_draft_decided', { what: action === 'approve' ? 'approved and saved' : 'turned down', slug,
      tail: action === 'approve' ? ` It is in memory now as \`${r.slug || slug}\`; sop(op="start", sop="${r.slug || slug}") runs it.` : ' It was not saved. Ask what they want changed if it is unclear.' });
  }
  return r;
}

// ── memory window's SOP tab ─────────────────────────────────────────
function listForWindow({ homeDir }) {
  if (!homeDir) return { ok: false, error: 'no_persona' };
  try {
    return withGraph(homeDir, (g, memDir) => ({ ok: true,
      sops: lib.listSops(g).map((x) => ({ slug: x.slug, title: x.title, claim: x.claim, factory: x.factory, override_of: x.override_of, overridden_by: x.overridden_by, n: x.steps.length, ok: x.found && !x.errors.length, found: x.found })),
      active: runs.listRuns(memDir, { active: true }).map((r) => ({ id: r.id, sop: r.sop, status: r.status })) }));
  } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
}
function getForWindow({ homeDir, slug }) {
  try {
    return withGraph(homeDir, (g) => {
      const id = g.resolve(slug); const node = id ? g.store.node(id) : null;
      if (!node || node.type !== 'sop') return { ok: false, error: 'not_found' };
      const body = g.store.bodiesOf([id]).get(id) || '';
      const p = parseSteps(body);
      return { ok: true, slug: node.slug, title: node.title || node.slug, claim: node.claim, factory: !!node.is_factory, found: p.found, steps: p.steps, errors: p.errors };
    });
  } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
}
// The editor asks this once per cell edit: the table it reads back · errors (with line numbers)
function checkSteps({ steps }) {
  const text = replaceSteps('', steps || []);
  const p = parseSteps(text);
  return { ok: !p.errors.length, text, errors: p.errors };
}
function saveForWindow({ homeDir, slug, title, steps }) {
  try { return withGraph(homeDir, (g) => lib.saveFromEditor(g, { slug, title, steps })); }
  catch (e) { return { ok: false, errors: [{ line: 0, msg: String((e && e.message) || e) }] }; }
}

if (ipcMain) {
  ipcMain.handle('sop-run-get', (_e, a) => runGet(a || {}));
  ipcMain.handle('sop-draft-get', (_e, a) => draftGet(a || {}));
  ipcMain.handle('sop-human', (_e, a) => human(a || {}));
  ipcMain.handle('sop-decide', (_e, a) => decide(a || {}));
  ipcMain.handle('sop-draft-act', (_e, a) => draftAct(a || {}));
  ipcMain.handle('sop-list', (_e, a) => listForWindow(a || {}));
  ipcMain.handle('sop-get', (_e, a) => getForWindow(a || {}));
  ipcMain.handle('sop-check', (_e, a) => checkSteps(a || {}));
  ipcMain.handle('sop-save', (_e, a) => saveForWindow(a || {}));
}

module.exports = {
  init(fn) { host = fn; },
  runGet, draftGet, human, decide, draftAct, listForWindow, getForWindow, checkSteps, saveForWindow,
};
