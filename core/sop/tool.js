'use strict';
// The `sop` tool (1.3, part of the memory-tool family, shared by both versions): work through a saved SOP step by step — steps, loops, jumps, and 拦 are all tracked by the program; the host draws the progress card.
// The tool description (sop in config/tools/descriptions.json) costs tokens every turn, so it only says when to reach for this; all the details are in the receipts and error messages here.
const { cfg } = require('../host');
const { opsShape, gather } = require('../agent/flat-args');
const runs = require('./runs');
const lib = require('./library');

const RUN_HINT = 'run = the run id from start/status; omit it when only one run is in progress.';
const OPS = {
  list: { req: [], opt: [], hint: 'No params. Shows every saved SOP to the owner as a card and gives you their ids.' },
  start: { req: ['sop'], opt: [], hint: 'sop = the SOP id (slug) or its exact title. Copies its step table into a new run; later edits to the SOP apply to the next run.' },
  check: { req: ['step', 'evidence'], opt: ['run'], hint: `Mark a step done. evidence = one checkable sentence of what shows it is done (a command result, a file, a number). ${RUN_HINT}` },
  fail: { req: ['step', 'reason'], opt: ['run'], hint: `The step did not pass. reason = what went wrong. If the step has a 没过 rule the app sends you back and counts the tries. ${RUN_HINT}` },
  jump: { req: ['step'], opt: ['cond', 'run'], hint: `The step's 如果 condition holds: the app jumps as the SOP says and records the skipped steps with that condition as the reason. cond = what you saw that makes it hold. ${RUN_HINT}` },
  end: { req: [], opt: ['step', 'reason', 'run'], hint: `End the run early; the remaining steps are not done. Two cases: a step's 如果 … → 终止 condition holds → step = that step (reason = what you saw, optional); or you must give up for another reason — the owner asked to stop, or something else rules it out → no step, reason = why (required). ${RUN_HINT}` },
  status: { req: [], opt: ['run'], hint: `Where a run stands. ${RUN_HINT}` },
  format: { req: [], opt: [], hint: 'No params. How to write an SOP step table.' },
};

const txt = (t) => ({ content: [{ type: 'text', text: String(t) }] });
const CARD = '\n(The progress card on the owner\'s screen updates by itself — do not redraw the steps in your reply.)';

function paramsHelp(op) {
  const s = OPS[op];
  return `sop(op="${op}") params — required: ${s.req.join(', ') || '(none)'}${s.opt.length ? ` · optional: ${s.opt.join(', ')}` : ''}\n${s.hint}`;
}

function sopOp(agent, op, a = {}) {
  const memDir = agent.memoryDir; const g = agent.memory;
  if (!OPS[op]) return `Unknown op "${op}". ops: ${Object.keys(OPS).join(' · ')}`;
  const miss = OPS[op].req.filter((k) => a[k] == null || String(a[k]).trim() === '');
  if (miss.length) return `Missing ${miss.join(', ')}.\n${paramsHelp(op)}`;
  if (op === 'format') return cfg.render('main/sop_format', {});
  if (op === 'list') {
    const sops = lib.listSops(g);
    runs.events.emit('list', { memoryDir: memDir, sops, active: runs.listRuns(memDir, { active: true }) });
    const rows = sops.map((s) => `- ${s.slug} · "${s.title}" · ${s.found && !s.errors.length ? `${s.steps.length} steps` : 'no step table, cannot start'}${s.overridden_by ? ` · owner's copy: ${s.overridden_by}` : ''}${s.factory ? ' · factory' : ''}`);
    return cfg.render('main/sop_list_shown', { n: sops.length, rows: rows.join('\n') || '(none)' });
  }
  if (op === 'start') {
    const sop = lib.findSop(g, a.sop);
    if (!sop) return `No SOP "${a.sop}". sop(op="list") shows the saved ones.`;
    const r = runs.start(memDir, sop);
    if (!r.ok) {
      return r.error === 'no_table'
        ? `SOP ${sop.slug} has no step table, so it cannot run step by step. Follow its text as before.`
        : `SOP ${sop.slug}'s step table has errors:\n${lib.errorLines(r.errors)}`;
    }
    return `${r.existing ? 'Already in progress — continuing it.' : '✅ Started.'}\n${runs.statusText(r.run)}${CARD}`;
  }
  if (op === 'status') {
    if (!a.run) {
      const act = runs.listRuns(memDir, { active: true });
      if (!act.length) return 'No SOP run in progress.';
      return act.map(runs.statusText).join('\n\n');
    }
    const { run, error } = runs.pickRun(memDir, a.run);
    return error || runs.statusText(run);
  }
  const res = op === 'check' ? runs.check(memDir, a.run, a.step, a.evidence)
    : op === 'fail' ? runs.fail(memDir, a.run, a.step, a.reason)
      : op === 'end' ? runs.end(memDir, a.run, a.step, a.reason)
        : runs.jump(memDir, a.run, a.step, a.cond);
  if (!res.ok) {
    if (res.error === 'human') return cfg.render('main/sop_human_step', { n: res.step.n, name: res.step.name });
    if (res.error === 'order') return `Refused: steps go top-down — do step ${res.missing.n} "${res.missing.name}" first (check it, fail it, or take its 如果 jump).${res.missing.human ? ' It is a human step: only the owner can tick it on the card — ask them.' : ''}\n${runs.statusText(res.run)}`;
    if (res.error === 'stopped') return `Refused: this run is stopped, waiting for the owner's decision on the card.\n${runs.statusText(res.run)}`;
    if (res.error === 'evidence') return `Refused: check needs evidence — one checkable sentence of what shows step ${res.step.n} is done.`;
    if (res.error === 'reason') return op === 'end' ? 'Refused: end without a step needs reason — why the run is given up (the owner asked, or what rules it out).' : 'Refused: fail needs reason — what went wrong.';
    if (res.error === 'no_stop') return `Refused: step ${res.step.n} has no 如果 … → 终止 rule. To give up for another reason, call end without step and give the reason.`;
    return `Refused: ${res.error}${res.run ? `\n${runs.statusText(res.run)}` : ''}`;
  }
  let head = '';
  if (op === 'check') head = `✅ Step ${res.step.n} done.`;
  else if (op === 'end') head = `⏹ Run ended${res.step ? ` at step ${res.step.n}` : ''}.`;
  else if (op === 'jump') head = `↪ Jumped from step ${res.step.n} to step ${res.step.jump.to}; skipped ${res.skipped.length ? res.skipped.join(', ') : 'nothing'} (reason: ${res.step.jump.cond}).`;
  else if (res.outcome === 'back') head = `↩ Step ${res.step.n} failed — back to step ${res.step.loop.to} (try ${res.used} of ${res.allowed}).`;
  else if (res.outcome === 'stopped') head = cfg.render('main/sop_over_limit', { n: res.step.n, allowed: res.allowed });
  else head = `Step ${res.step.n} failed and stays open. Fix it and check it again, or tell the owner why it cannot pass.`;
  return `${head}\n${runs.statusText(res.run)}${res.run.status === 'done' ? '\n🎉 All steps finished.' : ''}${CARD}`;
}

function mcpTool(agent, { tool, z, D }) {
  return tool('sop', D.sop || 'Run a saved SOP step by step.', opsShape(z, OPS),
    async (input) => txt(sopOp(agent, input.op, gather(input, ['op']) || {})));
}


module.exports = { OPS, sopOp, mcpTool };
