// mcp-flood.js — keeps a burst of memory-MCP questions from swamping an online persona (1.3 · decided 12-12 20:51).
//   ① cap      memory-mcp.js refuses ask_persona with persona_busy once MAX_OPEN questions to this persona are still unanswered
//              (only questions asked within OPEN_WINDOW_MS count, so one the persona never answered can't block it for good).
//   ② merge    questions are not submitted one turn each: they wait here while the persona is mid-turn (or a batch it was handed
//              hasn't finished), then everything waiting goes in as ONE turn — one envelope for a single question, inbox/mcp_batch
//              listing every id for several. The persona answers each by id with send_message(channel=mcp).
//   ③ nudge    memory-mcp.js only sends its "still unanswered" reminder when idle() says the persona has nothing running or waiting;
//              the reminder itself goes through deliver() too, so it merges like any question.
// main.js wires it: deliverMcpQuestion → deliver(s, item) · the session's onTurnEnd → turnEnd(s) · memory-mcp online/idle hooks → idle(s).
'use strict';

const MAX_OPEN = 5;
const OPEN_WINDOW_MS = 30 * 60 * 1000;
const SETTLE_MS = 200;                   // a burst arriving together lands in the same turn
const STUCK_MS = 10 * 60 * 1000;         // a handed-over batch whose turn end never came stops blocking after this

let host = { submit: async () => {}, render: (_n, v) => v.lines, sidOf: (s) => s && s.butler && s.butler.homeDir };
const state = new Map();   // sid -> { s, items: [{qid, from, question, envelope, nudge}], busy: bool, timer, stuck }

function init(h) { host = { ...host, ...h }; return module.exports; }
const stOf = (s) => {
  const sid = host.sidOf(s);
  let st = state.get(sid);
  if (!st) { st = { s, items: [], busy: false, timer: null, stuck: null }; state.set(sid, st); }
  st.s = s;
  return st;
};
const schedule = (st) => { if (st.timer) clearTimeout(st.timer); st.timer = setTimeout(() => { st.timer = null; flush(st); }, SETTLE_MS); };

function deliver(s, item) { const st = stOf(s); st.items.push(item); schedule(st); }

function flush(st) {
  if (!st.items.length || st.busy || st.s.butler.isRunning()) return;   // turnEnd() comes back for it
  const take = st.items.splice(0);
  const text = take.length === 1 ? take[0].envelope : host.render('inbox/mcp_batch', {
    count: take.length,
    lines: take.map((it) => `[${it.qid}] from ${it.from || 'an external app'}${it.nudge ? ' (reminder — asked earlier, still unanswered)' : ''}:\n${it.question}`).join('\n\n'),
  });
  st.busy = true;
  st.stuck = setTimeout(() => { st.busy = false; schedule(st); }, STUCK_MS);
  if (st.stuck.unref) st.stuck.unref();
  Promise.resolve(host.submit(st.s, text, take.map((it) => it.question).join('\n'))).catch((e) => {
    console.error('[mcp-flood]', e && e.message);
    release(st);
  });
}
function release(st) { st.busy = false; if (st.stuck) { clearTimeout(st.stuck); st.stuck = null; } if (st.items.length) schedule(st); }

// Any turn of this persona ended (its own, the owner's, a muted one) — hand over whatever waited meanwhile.
// Keep the session current: a persona closed and reopened (memory-edit mode does that) is a new object,
// and queued questions must go to it, not to the disposed one (12-15 review L1).
function turnEnd(s) { const st = state.get(host.sidOf(s)); if (st) { st.s = s; release(st); } }

// Nothing running, nothing handed over, nothing waiting — safe to send a reminder.
function idle(s) {
  const st = state.get(host.sidOf(s));
  return !s.butler.isRunning() && !(st && (st.busy || st.items.length));
}

module.exports = { init, deliver, turnEnd, idle, MAX_OPEN, OPEN_WINDOW_MS, _state: state };
