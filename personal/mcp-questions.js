// mcp-questions.js — asking a persona through the memory MCP (1.3 · decided 12-12 18:13): the persona is the memory hub, many
// external systems may ask the same persona at once, so every question gets its own id the moment it is asked and the answer
// is matched back by that id — never by arrival order.
//
//   ask        ask_persona → create() appends the question to today's log; the host delivers it to the persona as a message on the
//              built-in "mcp" channel: "Answer with send_message: channel=mcp to=<id>".
//   answer     the persona calls send_message(channel=mcp, to=<id>, text) → channel().send → answer() appends to that question's day.
//   collect    get_answer(id, wait) → wait() resolves as soon as it is answered, or returns the pending record at the deadline.
//
// Storage (12-12 18:52 · built for many questions a day): <memoryDir>/mcp-questions/YYYY-MM-DD.jsonl, append-only, one line per
// event — {t:'ask', id, from, question, at} · {t:'answer', id, text, at}. The id carries its day (qYYYYMMDD-HHMMSS-xxxx), so get()
// reads one day's file; an answer is appended to the file of the day the question was asked. Day files older than KEEP_DAYS go.
// The persona answers through the send_message tool it already has, so this adds no tool schema to every turn.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const DIR = 'mcp-questions';
const KEEP_DAYS = 30;
const DAY_FILE = /^\d{4}-\d{2}-\d{2}\.jsonl$/;
const events = new EventEmitter();
events.setMaxListeners(200);

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d = new Date()) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const dayOf = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dirOf = (memDir) => path.join(memDir, DIR);
const validId = (id) => /^q\d{8}-\d{6}-[a-z0-9]{4}$/.test(String(id || ''));
const dayOfId = (id) => `${id.slice(1, 5)}-${id.slice(5, 7)}-${id.slice(7, 9)}`;

function append(memDir, day, ev) {
  fs.mkdirSync(dirOf(memDir), { recursive: true });
  fs.appendFileSync(path.join(dirOf(memDir), `${day}.jsonl`), JSON.stringify(ev) + '\n');
}
// One day's file folded into records, in the order asked
function readDay(memDir, day) {
  let lines; try { lines = fs.readFileSync(path.join(dirOf(memDir), `${day}.jsonl`), 'utf8').split('\n'); } catch (_) { return []; }
  const by = new Map();
  for (const ln of lines) {
    if (!ln) continue;
    let e; try { e = JSON.parse(ln); } catch (_) { continue; }   // a bad line doesn't spoil the day
    if (e.t === 'ask') by.set(e.id, { id: e.id, from: e.from || '', question: e.question || '', status: 'pending', asked_at: e.at, answer: '', answered_at: 0 });
    else if (e.t === 'answer' && by.has(e.id)) {
      const r = by.get(e.id);
      r.answer = r.answer ? `${r.answer}\n\n${e.text}` : e.text;
      if (r.status !== 'answered') { r.status = 'answered'; r.answered_at = e.at; }
    } else if (e.t === 'drop' && by.has(e.id) && by.get(e.id).status === 'pending') by.get(e.id).status = 'undelivered';
  }
  return [...by.values()];
}
const days = (memDir) => { try { return fs.readdirSync(dirOf(memDir)).filter((f) => DAY_FILE.test(f)).map((f) => f.slice(0, 10)).sort(); } catch (_) { return []; } };

function get(memDir, id) {
  if (!validId(id)) return null;
  return readDay(memDir, dayOfId(id)).find((r) => r.id === id) || null;
}
function prune(memDir, now = Date.now()) {
  const cut = dayOf(now - KEEP_DAYS * 24 * 3600 * 1000);
  for (const d of days(memDir)) if (d < cut) { try { fs.unlinkSync(path.join(dirOf(memDir), `${d}.jsonl`)); } catch (_) {} }
}

function create(memDir, { question, from } = {}) {
  prune(memDir);
  const now = new Date();
  const rec = { id: `q${stamp(now)}-${crypto.randomBytes(3).toString('hex').slice(0, 4)}`, from: String(from || '').slice(0, 60), question: String(question || ''),
    status: 'pending', asked_at: now.getTime(), answer: '', answered_at: 0 };
  append(memDir, dayOfId(rec.id), { t: 'ask', id: rec.id, from: rec.from, question: rec.question, at: rec.asked_at });
  return rec;
}

// Questions still unanswered that were asked within the last windowMs (the cap in memory-mcp.js · mcp-flood.js)
function openCount(memDir, windowMs, now = Date.now()) {
  const since = now - windowMs;
  let n = 0;
  for (const d of new Set([dayOf(since), dayOf(now)])) for (const r of readDay(memDir, d)) if (r.status === 'pending' && r.asked_at >= since) n++;
  return n;
}

// The persona's reply. Answering twice appends (it may send a follow-up); the waiter is released on the first one.
function answer(memDir, id, text) {
  if (!get(memDir, id)) return { ok: false, error: `no MCP question "${id}". Reply with the id from the message, e.g. to=q20261212-181500-ab12.` };
  const t = String(text || '').trim();
  if (!t) return { ok: false, error: 'empty answer' };
  append(memDir, dayOfId(id), { t: 'answer', id, text: t, at: Date.now() });
  const rec = get(memDir, id);
  events.emit(`answered:${memDir}:${id}`, rec);
  events.emit('answered', { memDir, rec });
  return { ok: true, note: `answer delivered to ${rec.from || 'the caller'} (question ${id})` };
}

// The question never reached the persona (it went offline between the checks, delivery threw): no longer
// pending, so it stops holding one of the MAX_OPEN slots for 30 minutes (12-15 review L3).
function drop(memDir, id) { if (get(memDir, id)) append(memDir, dayOfId(id), { t: 'drop', id, at: Date.now() }); }

// Resolve as soon as it's answered, or with the current record at the deadline
function wait(memDir, id, ms) {
  const rec = get(memDir, id);
  if (!rec || rec.status === 'answered' || !(ms > 0)) return Promise.resolve(rec);
  return new Promise((resolve) => {
    const ev = `answered:${memDir}:${id}`;
    const done = (r) => { clearTimeout(timer); events.removeListener(ev, done); resolve(r || get(memDir, id)); };
    const timer = setTimeout(() => done(null), ms);
    events.on(ev, done);
  });
}

// The MCP log window: newest first, filtered, a page at a time. after = id of the last row shown — an id, not a time, so two
// questions asked in the same millisecond on either side of a page break are neither skipped nor repeated.
//   { from, day: 'YYYY-MM-DD', q, status: 'pending'|'answered', after, limit } → { items, more, froms (first page only) }
function list(memDir, opts = {}) {
  const limit = Math.max(1, Math.min(Number(opts.limit) || 50, 200));
  const after = validId(opts.after) ? opts.after : null;
  const q = String(opts.q || '').toLowerCase().trim();
  const all = days(memDir).reverse();
  const scan = opts.day ? all.filter((d) => d === opts.day) : all.filter((d) => !after || d <= dayOfId(after));
  const out = []; let more = false; let passed = !after;
  for (const d of scan) {
    const rows = readDay(memDir, d).reverse();
    for (const r of rows) {
      if (!passed) { if (r.id === after) passed = true; continue; }
      if (opts.from && r.from !== opts.from) continue;
      if (opts.status && r.status !== opts.status) continue;
      if (q && !`${r.question}\n${r.answer}`.toLowerCase().includes(q)) continue;
      if (out.length >= limit) { more = true; break; }
      out.push(r);
    }
    if (more) break;
  }
  const res = { items: out, more };
  if (!after) {
    const froms = new Set();
    for (const d of all) for (const r of readDay(memDir, d)) froms.add(r.from || '');
    res.froms = [...froms].sort();
  }
  return res;
}

// The built-in channel the persona answers on (ChannelHost.addBuiltin)
const channel = (memDir) => ({ typeName: 'MCP question', send: ({ to, text }) => Promise.resolve(answer(memDir, to, text)) });

module.exports = { create, answer, drop, get, list, wait, prune, openCount, channel, validId, events, DIR, KEEP_DAYS };
