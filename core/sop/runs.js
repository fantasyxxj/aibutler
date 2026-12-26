'use strict';
// SOP run instance (1.3): starting something that has an SOP copies a step table; after that, each step's state is recorded only in this copy — editing the SOP doesn't affect a run already in progress, only the next run.
// Saved to disk at <memoryDir>/sop-runs/<sop-slug>-<timestamp>.json:
//   { id, sop, title, status: running|stopped|done|aborted, steps:[copied step + state todo|done|skipped · evidence · reason · by · fails[]],
//     loops:{step number: times gone back}, extra:{step number: extra tries granted by a human}, stop:null|{step, reasons[]}, log:[…] }
// aborted = the run was ended early: run.ended = { by: 'ai'|'owner', step (0 = not tied to a step), reason, at } — by the AI through a step's
//   "如果 … → 终止" rule or on its own with a reason (the owner asked, or something else rules it out), or by the owner on the card (12-12 21:31).
// stopped = the loop exceeded its limit K; it stops at that step for the owner to decide on the progress card (more tries · skip · edit the SOP · abort).
// Steps go top-down: a step can be checked / failed / jumped from / ticked by a human only once every step above it is done or skipped (skipping is how an SOP says a step may be left out).
// Who can act on which step: the AI goes through check / fail / jump; 人来做 steps and decisions after exceeding the limit can only be clicked by a human (human / decide, called by the host via IPC).
// Each change emits 'change' via events; the host redraws the progress card in chat from that (personal/sop-ipc.js).
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { parseSteps } = require('./steps');

const DIR = 'sop-runs';
const ACTIVE = new Set(['running', 'stopped']);
const events = new EventEmitter();
events.setMaxListeners(50);

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d = new Date()) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const iso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const runsDir = (memDir) => path.join(memDir, DIR);

// Read cache: every tool call has to pass through the block check, so staleness is judged by mtime instead of JSON.parse-ing every time
const _cache = new Map();   // file -> { mtimeMs, run }
function readRun(file) {
  let st; try { st = fs.statSync(file); } catch (_) { _cache.delete(file); return null; }
  const c = _cache.get(file);
  if (c && c.mtimeMs === st.mtimeMs) return c.run;
  try { const run = JSON.parse(fs.readFileSync(file, 'utf8')); _cache.set(file, { mtimeMs: st.mtimeMs, run }); return run; } catch (_) { return null; }
}
function save(memDir, run, kind = 'update') {
  const dir = runsDir(memDir);
  fs.mkdirSync(dir, { recursive: true });
  run.updated = iso();
  const file = path.join(dir, `${run.id}.json`);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(run, null, 1));
  fs.renameSync(tmp, file);
  _cache.delete(file);
  try { events.emit('change', { memoryDir: memDir, run, kind }); } catch (e) { console.error('[sop] change listener:', e && e.message); }
  return run;
}

function listRuns(memDir, { active = false } = {}) {
  let names = [];
  try { names = fs.readdirSync(runsDir(memDir)).filter((f) => f.endsWith('.json')); } catch (_) { return []; }
  const out = [];
  for (const f of names.sort()) {
    const r = readRun(path.join(runsDir(memDir), f));
    if (r && (!active || ACTIVE.has(r.status))) out.push(r);
  }
  return out;
}
const load = (memDir, id) => (id && /^[\w.-]+$/.test(id) ? readRun(path.join(runsDir(memDir), `${id}.json`)) : null);

// ref: run id · SOP slug · omitted (the one run in progress, if there's exactly one)
function pickRun(memDir, ref) {
  if (ref) {
    const exact = load(memDir, String(ref));
    if (exact) return { run: exact };
    const bySop = listRuns(memDir, { active: true }).filter((r) => r.sop === String(ref));
    if (bySop.length) return { run: bySop[bySop.length - 1] };
    return { error: `No run "${ref}". sop(op="status") lists the runs in progress.` };
  }
  const act = listRuns(memDir, { active: true });
  if (act.length === 1) return { run: act[0] };
  if (!act.length) return { error: 'No SOP run in progress. sop(op="start", sop=<slug>) starts one.' };
  return { error: `${act.length} runs in progress — pass run=<id>: ${act.map((r) => r.id).join(', ')}` };
}

const log = (run, op, step, text) => { run.log.push({ at: iso(), op, step, text: String(text || '').slice(0, 300) }); if (run.log.length > 200) run.log.splice(0, run.log.length - 200); };
function finishIfDone(run) {
  if (run.status === 'running' && run.steps.every((s) => s.state !== 'todo')) { run.status = 'done'; log(run, 'done', 0, ''); }
}
function stepOf(run, n) {
  const k = Number(n);
  const s = Number.isInteger(k) ? run.steps[k - 1] : null;
  return s || null;
}
const terminal = (run) => (!ACTIVE.has(run.status) ? `This run is already ${run.status}.` : '');

// sop = { slug, title, body }. If that same SOP already has a run in progress, return that one instead of starting a new one.
function start(memDir, sop) {
  const p = parseSteps(sop.body);
  if (!p.found || !p.steps.length) return { ok: false, error: 'no_table', errors: p.errors };
  if (p.errors.length) return { ok: false, error: 'bad_table', errors: p.errors };
  const existing = listRuns(memDir, { active: true }).find((r) => r.sop === sop.slug);
  if (existing) return { ok: true, run: existing, existing: true };
  const run = {
    id: `${sop.slug}-${stamp()}`, sop: sop.slug, title: sop.title || sop.slug, status: 'running', started: iso(), updated: iso(),
    steps: p.steps.map((s) => ({ ...s, state: 'todo', evidence: '', reason: '', by: '', at: '', fails: [] })),
    loops: {}, extra: {}, stop: null, log: [],
  };
  log(run, 'start', 0, '');
  return { ok: true, run: save(memDir, run, 'start') };
}

// Steps run top-down: the first step before s still todo (a skipped step counts as handled). check · fail · jump · a human's 完成 on s wait for it.
const pending = (run, s) => run.steps.find((x) => x.n < s.n && x.state === 'todo');

// AI marks a step done; evidence is required
function check(memDir, ref, n, evidence) {
  const { run, error } = pickRun(memDir, ref); if (error) return { ok: false, error };
  const t = terminal(run); if (t) return { ok: false, error: t, run };
  const s = stepOf(run, n); if (!s) return { ok: false, error: `Step ${n} does not exist (1–${run.steps.length}).`, run };
  if (s.human) return { ok: false, error: 'human', run, step: s };
  if (run.stop && s.n >= run.stop.step) return { ok: false, error: 'stopped', run };
  if (s.state === 'skipped') return { ok: false, error: `Step ${s.n} was skipped (${s.reason}); nothing to check.`, run };
  const p = pending(run, s); if (p) return { ok: false, error: 'order', run, step: s, missing: p };
  if (!String(evidence || '').trim()) return { ok: false, error: 'evidence', run, step: s };
  Object.assign(s, { state: 'done', evidence: String(evidence).trim(), by: 'ai', at: iso() });
  log(run, 'check', s.n, evidence);
  finishIfDone(run);
  return { ok: true, run: save(memDir, run), step: s };
}

// A step fails: record the reason; follow the loop if it has one, stop and wait for a human decision once the limit is exceeded
function fail(memDir, ref, n, reason) {
  const { run, error } = pickRun(memDir, ref); if (error) return { ok: false, error };
  const t = terminal(run); if (t) return { ok: false, error: t, run };
  const s = stepOf(run, n); if (!s) return { ok: false, error: `Step ${n} does not exist (1–${run.steps.length}).`, run };
  if (run.stop) return { ok: false, error: 'stopped', run };
  if (s.state === 'skipped') return { ok: false, error: `Step ${s.n} was skipped; it cannot fail.`, run };
  const p = pending(run, s); if (p) return { ok: false, error: 'order', run, step: s, missing: p };
  if (!String(reason || '').trim()) return { ok: false, error: 'reason', run, step: s };
  s.fails.push({ reason: String(reason).trim(), at: iso() });
  log(run, 'fail', s.n, reason);
  if (!s.loop) {
    Object.assign(s, { state: 'todo', evidence: '' });
    return { ok: true, run: save(memDir, run), step: s, outcome: 'retry' };
  }
  const used = run.loops[s.n] || 0;
  const allowed = s.loop.max + (run.extra[s.n] || 0);
  if (used >= allowed) {
    run.status = 'stopped';
    run.stop = { step: s.n, reasons: s.fails.map((f) => f.reason) };
    Object.assign(s, { state: 'todo', evidence: '' });
    log(run, 'stop', s.n, `over limit ${allowed}`);
    return { ok: true, run: save(memDir, run), step: s, outcome: 'stopped', used, allowed };
  }
  goBack(run, s);
  return { ok: true, run: save(memDir, run), step: s, outcome: 'back', used: used + 1, allowed };
}
function goBack(run, s) {
  run.loops[s.n] = (run.loops[s.n] || 0) + 1;
  for (let k = s.loop.to; k <= s.n; k++) {
    const x = run.steps[k - 1];
    if (x.state === 'done') Object.assign(x, { state: 'todo', evidence: '', by: '', at: '' });
  }
  if (s.state !== 'skipped') Object.assign(s, { state: 'todo', evidence: '' });
}

// Conditional jump: the AI judges the condition, the program jumps as the SOP's line says — steps n..N-1 not yet done are recorded as skipped, with that condition as the reason
function jump(memDir, ref, n, note) {
  const { run, error } = pickRun(memDir, ref); if (error) return { ok: false, error };
  const t = terminal(run); if (t) return { ok: false, error: t, run };
  const s = stepOf(run, n); if (!s) return { ok: false, error: `Step ${n} does not exist (1–${run.steps.length}).`, run };
  if (!s.jump) return { ok: false, error: `Step ${s.n} has no 如果 rule; only the SOP decides where to jump.`, run };
  if (run.stop && run.stop.step >= s.n) return { ok: false, error: 'stopped', run };
  const p = pending(run, s); if (p) return { ok: false, error: 'order', run, step: s, missing: p };
  const skipped = [];
  for (let k = s.n; k < s.jump.to && k <= run.steps.length; k++) {
    const x = run.steps[k - 1];
    if (x.state !== 'todo') continue;
    Object.assign(x, { state: 'skipped', reason: s.jump.cond, by: 'jump', at: iso(), evidence: String(note || '').trim() });
    skipped.push(x.n);
  }
  log(run, 'jump', s.n, `→ ${s.jump.to} (${s.jump.cond}) ${note || ''}`);
  finishIfDone(run);
  return { ok: true, run: save(memDir, run), step: s, skipped };
}

// End the run early (aborted). With a step: that step's "如果 … → 终止" condition holds — reached in order like a jump, the condition is the reason
// (note = what the AI saw). Without a step: the AI gives up for a reason the SOP didn't foresee — the owner asked, or something else rules it out.
function end(memDir, ref, n, reason) {
  const { run, error } = pickRun(memDir, ref); if (error) return { ok: false, error };
  const t = terminal(run); if (t) return { ok: false, error: t, run };
  const note = String(reason || '').trim();
  let s = null;
  if (n != null && String(n).trim() !== '') {
    s = stepOf(run, n); if (!s) return { ok: false, error: `Step ${n} does not exist (1–${run.steps.length}).`, run };
    if (!s.stopIf) return { ok: false, error: 'no_stop', run, step: s };
    const p = pending(run, s); if (p) return { ok: false, error: 'order', run, step: s, missing: p };
  } else if (!note) return { ok: false, error: 'reason', run };
  const why = s ? `${s.stopIf.cond}${note ? ` — ${note}` : ''}` : note;
  run.status = 'aborted'; run.stop = null;
  run.ended = { by: 'ai', step: s ? s.n : 0, reason: why.slice(0, 300), at: iso() };
  log(run, 'end', s ? s.n : 0, why);
  return { ok: true, run: save(memDir, run), step: s };
}

// A human clicking a 人来做 step on the progress card: done · skip (reason required)
function human(memDir, ref, n, action, reason) {
  const { run, error } = pickRun(memDir, ref); if (error) return { ok: false, error };
  const t = terminal(run); if (t) return { ok: false, error: t, run };
  const s = stepOf(run, n); if (!s) return { ok: false, error: `no step ${n}`, run };
  if (!s.human) return { ok: false, error: `step ${n} is not a human step`, run };
  if (action === 'skip') {
    if (!String(reason || '').trim()) return { ok: false, error: 'reason', run };
    Object.assign(s, { state: 'skipped', reason: String(reason).trim(), by: 'owner', at: iso() });
  } else if (action === 'done') {
    const p = pending(run, s); if (p) return { ok: false, error: 'order', run, step: s, missing: p };
    Object.assign(s, { state: 'done', evidence: String(reason || '').trim(), by: 'owner', at: iso() });
  } else return { ok: false, error: `unknown action ${action}`, run };
  if (run.stop && run.stop.step === s.n && s.state === 'skipped') { run.stop = null; run.status = 'running'; }
  log(run, `owner_${action}`, s.n, reason);
  finishIfDone(run);
  return { ok: true, run: save(memDir, run, 'owner'), step: s };
}

// The human's decision after a loop exceeds its limit: more (grant k more tries) · skip (skip, with a reason) · edit (go edit the SOP; this run stays stopped) · abort (terminate)
function decide(memDir, ref, action, { more = 2, reason = '' } = {}) {
  const { run, error } = pickRun(memDir, ref); if (error) return { ok: false, error };
  if (action === 'abort') {
    if (!ACTIVE.has(run.status)) return { ok: false, error: terminal(run), run };
    run.status = 'aborted'; run.stop = null;
    run.ended = { by: 'owner', step: 0, reason: String(reason || '').trim().slice(0, 300), at: iso() };
    log(run, 'abort', 0, reason);
    return { ok: true, run: save(memDir, run, 'owner') };
  }
  if (run.status !== 'stopped' || !run.stop) return { ok: false, error: 'This run is not waiting for a decision.', run };
  const s = stepOf(run, run.stop.step);
  if (action === 'more') {
    const k = Math.max(1, Math.min(20, Number(more) || 2));
    run.extra[s.n] = (run.extra[s.n] || 0) + k;
    run.stop = null; run.status = 'running';
    goBack(run, s);
    log(run, 'owner_more', s.n, `+${k}`);
  } else if (action === 'skip') {
    if (!String(reason || '').trim()) return { ok: false, error: 'reason', run };
    Object.assign(s, { state: 'skipped', reason: String(reason).trim(), by: 'owner', at: iso() });
    run.stop = null; run.status = 'running';
    log(run, 'owner_skip', s.n, reason);
    finishIfDone(run);
  } else if (action === 'edit') {
    log(run, 'owner_edit', s.n, '');
    return { ok: true, run };   // stays stopped; the host opens the editor
  } else return { ok: false, error: `unknown action ${action}`, run };
  return { ok: true, run: save(memDir, run, 'owner'), step: s };
}


// One line per active run, put in front of every real turn (core/agent/stream.js): steps are only enforced by order, so the persona must
// not lose track of a run after a compaction or clear (12-12 21:46). Empty when nothing is in progress.
function runNote(memDir) {
  const act = listRuns(memDir, { active: true });
  if (!act.length) return '';
  const lines = act.map((run) => {
    if (run.status === 'stopped' && run.stop) return `- "${run.title}" (run ${run.id}) is stopped at step ${run.stop.step}, waiting for the owner's decision on the card.`;
    const next = run.steps.find((s) => s.state === 'todo');
    if (!next) return '';
    return `- "${run.title}" (run ${run.id}): next is step ${next.n} "${next.name}"${next.human ? ' — a human step, only the owner ticks it on the card' : ''}.`;
  }).filter(Boolean);
  return lines.length ? `(SOP in progress — report each step with the sop tool: check / fail / jump / end)\n${lines.join('\n')}\n\n` : '';
}

// A status snapshot shown to the AI (used by receipts and status)
function statusText(run) {
  const icon = (s) => (s.state === 'done' ? '✅' : s.state === 'skipped' ? '➖' : s.human ? '👤' : '⬜');
  const next = run.steps.find((s) => s.state === 'todo');
  const lines = run.steps.map((s) => {
    let tail = '';
    if (s.state === 'done') tail = ` — ${s.by === 'owner' ? 'owner: ' : ''}${s.evidence}`;
    else if (s.state === 'skipped') tail = ` — skipped: ${s.reason}`;
    else if (s.human) tail = ' (human step: only the owner ticks it, on the card)';
    if (s.loop && run.loops[s.n]) tail += ` [back ${run.loops[s.n]}/${s.loop.max + (run.extra[s.n] || 0)}]`;
    return ` ${icon(s)} ${s.n}. ${s.name}${tail}${next === s && run.status === 'running' ? '  ← next' : ''}`;
  });
  const head = `SOP run ${run.id} · "${run.title}" · ${run.status}`;
  const ended = run.status === 'aborted' && run.ended
    ? `\n⏹ ended by ${run.ended.by === 'owner' ? 'the owner' : 'you'}${run.ended.step ? ` at step ${run.ended.step}` : ''}${run.ended.reason ? `: ${run.ended.reason}` : ''}. The remaining steps are not done.` : '';
  const stop = run.stop ? `\n⛔ stopped at step ${run.stop.step}: it failed more times than the SOP allows. The owner decides on the card (more tries · skip · edit SOP · abort); wait for that.` : '';
  return `${head}\n${lines.join('\n')}${stop}${ended}`;
}

module.exports = { start, check, fail, jump, end, human, decide, runNote, listRuns, load, pickRun, statusText, events, runsDir, ACTIVE };
