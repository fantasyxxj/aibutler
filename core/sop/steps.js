'use strict';
// SOP step table (1.3 SOP formalization, docs/design/plan_1.3_sop_bus.html section 2): a fixed-format table in an SOP node's body ↔ structured steps.
// Only sequential steps are supported, no branching or diagramming; a jump is written as one line within a step:
//
//   ## 步骤
//   1. 步骤名 | 完成: 一句可核对的话 | 人来做(可空)
//   2. 步骤名 | 完成: … | 没过: 回到第 1 步, 最多 3 次
//   3. 步骤名 | 完成: … | 如果: 这次没改界面 → 到第 5 步
//   4. 步骤名 | 完成: … | 如果: 用户说不做了 → 终止
//
// English keywords are also recognized: ## Steps · Done: · Human · Fail: back to step N, max K · If: … → step N · If: … → stop.
// 🔴 No 拦 (decided 12-12 21:46): steps are enforced only by order — command interception belongs to a dev persona's hooks, not to SOPs.
// 🔴 A jump ("step M 如果: condition → to step N") = when the condition holds at step M, steps M..N-1 not yet done are recorded as skipped, with that condition as the reason.
// 🔴 A stop ("step M 如果: condition → 终止", decided 12-12 21:31) = when the condition holds at step M, the whole run ends as aborted with that
//    condition as the reason. A step may carry one jump and one stop. Giving up for a reason the SOP didn't foresee is runs.end without a step.
// 🔴 A loop ("没过: back to step N, max K times"): K = the max number of times it can go back; if K is omitted, the program defaults to 3 and marks it as default.

const DEFAULT_LOOP_MAX = 3;
const HEAD_RE = /^\s*#{2,3}\s*(步骤|步驟|手順|steps?)\s*$/i;
const ANY_HEAD_RE = /^\s*#{1,3}\s+\S/;
const ROW_RE = /^\s*(\d+)\s*[.、)）]\s*(.*)$/;
// Leading keyword in a segment → field. Both full-width and half-width colons are recognized.
const KEYS = [
  ['done', /^(完成条件|完成|done|done when)\s*[:：]\s*/i],
  ['fail', /^(没过|沒過|不过|fail|failed|if failed)\s*[:：]\s*/i],
  ['jump', /^(如果|if)\s*[:：]\s*/i],
];
const HUMAN_RE = /^(人来做|人來做|human|by human|owner)$/i;
const LOOP_RE = /^(?:回到|退回|back to|go back to)?\s*(?:第\s*)?(?:step\s*)?(\d+)\s*(?:步)?\s*(?:[,，;；]\s*(?:最多|至多|max|at most)\s*(\d+)\s*(?:次|times)?)?\s*$/i;
const STOP_RE = /^(.+?)\s*(?:→|->|=>)\s*(?:就\s*)?(?:终止|終止|结束|結束|放弃|放棄|中止|停止|terminate|stop|abort|end)\s*$/i;
const JUMP_RE = /^(.+?)\s*(?:→|->|=>)\s*(?:到|跳到|去)?\s*(?:第\s*)?(?:step\s*)?(\d+)\s*(?:步)?\s*$/i;

// body → { found, steps, errors:[{line, msg}] }. line is the line number within the body (starting at 1); errors carry a line number so a human can find them.
function parseSteps(body) {
  const lines = String(body || '').split(/\r?\n/);
  const start = lines.findIndex((l) => HEAD_RE.test(l));
  if (start < 0) return { found: false, steps: [], errors: [] };
  const steps = []; const errors = [];
  const err = (line, msg, code = 'other', step = 0) => errors.push({ line, msg, code, step });   // code/step let the UI translate this into the four languages
  let blank = false;
  for (let i = start + 1; i < lines.length; i++) {
    const raw = lines[i]; const ln = i + 1;
    if (ANY_HEAD_RE.test(raw)) break;            // next section heading: table ends
    if (!raw.trim()) { blank = true; continue; }
    const m = ROW_RE.exec(raw);
    if (!m && steps.length && blank) break;      // a blank line after the table followed by descriptive text: table ends
    if (!m) { err(ln, 'not a step row: write "N. name | 完成: …"'); continue; }
    const n = Number(m[1]);
    const parts = m[2].split(/\s*[|｜]\s*/).map((s) => s.trim());
    const step = { n, name: parts[0] || '', done: '', human: false, loop: null, jump: null, stopIf: null, line: ln };
    if (!step.name) err(ln, `step ${n}: name is empty`, 'name', n);
    for (const seg of parts.slice(1)) {
      if (!seg) continue;
      if (HUMAN_RE.test(seg)) { step.human = true; continue; }
      const hit = KEYS.find(([, re]) => re.test(seg));
      if (!hit) { err(ln, `step ${n}: unknown part "${seg}" — parts are 完成: / 没过: / 如果: / 人来做`, 'other', n); continue; }
      const [key, re] = hit; const val = seg.replace(re, '').trim();
      if (key === 'done') step.done = val;
      else if (key === 'fail') {
        const lm = LOOP_RE.exec(val);
        if (!lm) { err(ln, `step ${n}: 没过 must read "回到第 N 步, 最多 K 次"`, 'loop', n); continue; }
        const max = lm[2] != null ? Number(lm[2]) : DEFAULT_LOOP_MAX;
        step.loop = { to: Number(lm[1]), max, defaulted: lm[2] == null };
      } else if (key === 'jump') {
        const sm = STOP_RE.exec(val);
        if (sm) {
          if (step.stopIf) { err(ln, `step ${n}: only one 如果 … → 终止 per step`, 'jump', n); continue; }
          step.stopIf = { cond: sm[1].trim() };
          continue;
        }
        if (step.jump) { err(ln, `step ${n}: only one 如果 … → 到第 N 步 per step`, 'jump', n); continue; }
        const jm = JUMP_RE.exec(val);
        if (!jm) { err(ln, `step ${n}: 如果 must read "条件 → 到第 N 步" or "条件 → 终止"`, 'jump', n); continue; }
        step.jump = { cond: jm[1].trim(), to: Number(jm[2]) };
      }
    }
    steps.push(step);
  }
  // Whole-table checks happen after the line-by-line ones: numbering is sequential · loops go backward · jumps go forward
  steps.forEach((s, i) => {
    if (s.n !== i + 1) err(s.line, `step numbers must run 1, 2, 3 … — expected ${i + 1}, got ${s.n}`, 'other', s.n);
    if (!s.done && !s.human) err(s.line, `step ${s.n}: missing 完成: (one sentence someone can check)`, 'done', s.n);
    if (s.loop) {
      if (!(s.loop.to >= 1 && s.loop.to <= s.n)) err(s.line, `step ${s.n}: 没过 can only go back to step 1–${s.n}`, 'loop', s.n);
      if (!(s.loop.max >= 1)) err(s.line, `step ${s.n}: 最多 K 次 needs K ≥ 1`, 'loop', s.n);
    }
    if (s.jump && !(s.jump.to > s.n && s.jump.to <= steps.length + 1)) {
      err(s.line, `step ${s.n}: 如果 can only jump forward, to step ${s.n + 1}–${steps.length + 1}`, 'jump', s.n);
    }
  });
  if (!steps.length) err(start + 1, 'the 步骤 section has no steps');
  return { found: true, steps, errors };
}

// steps → table text (the Chinese keywords are the canonical form). The editor's save goes through here; reading it back must parse out the same table.
function formatSteps(steps) {
  const rows = (steps || []).map((s, i) => {
    const parts = [String(s.name || '').trim()];
    if (s.done) parts.push(`完成: ${s.done}`);
    if (s.loop && s.loop.to) parts.push(`没过: 回到第 ${s.loop.to} 步${s.loop.max && !s.loop.defaulted ? `, 最多 ${s.loop.max} 次` : ''}`);   // if no count was given, don't write one; reading it back still marks it as default
    if (s.jump && s.jump.cond && s.jump.to) parts.push(`如果: ${s.jump.cond} → 到第 ${s.jump.to} 步`);
    if (s.stopIf && s.stopIf.cond) parts.push(`如果: ${s.stopIf.cond} → 终止`);
    if (s.human) parts.push('人来做');
    return `${i + 1}. ${parts.map((p) => p.replace(/[|｜\n]/g, ' ')).join(' | ')}`;
  });
  return `## 步骤\n${rows.join('\n')}`;
}

// Replace the step section in the body with the new table; if there isn't one, append it at the end. Every other paragraph stays untouched, character for character.
function replaceSteps(body, steps) {
  const lines = String(body || '').split(/\r?\n/);
  const start = lines.findIndex((l) => HEAD_RE.test(l));
  const table = formatSteps(steps);
  if (start < 0) return `${String(body || '').replace(/\s+$/, '')}${body && body.trim() ? '\n\n' : ''}${table}\n`;
  let end = start + 1; let blank = false; let rows = 0;
  while (end < lines.length && !ANY_HEAD_RE.test(lines[end])) {
    const l = lines[end];
    if (!l.trim()) blank = true;
    else if (ROW_RE.test(l)) rows++;
    else if (rows && blank) break;
    end++;
  }
  while (end > start + 1 && !lines[end - 1].trim()) end--;
  const after = lines.slice(end);
  while (after.length && !after[0].trim()) after.shift();
  return [...lines.slice(0, start), ...table.split('\n'), ...(after.length ? ['', ...after] : [])].join('\n');
}


module.exports = { parseSteps, formatSteps, replaceSteps, DEFAULT_LOOP_MAX };
