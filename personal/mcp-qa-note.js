// mcp-qa-note.js — what the owner sees of memory-MCP questions (1.3 · decided 12-12 18:44). The persona's turn for a question is
// muted (main.js deliverMcpQuestion submits with _mute + _allowEmptyTurn), so the chat shows only one grey line the program writes:
// "<from> asked: … → answered", click to read the full question and answer. The full log is the MCP log window (log-windows.js).
//   main → renderer   mcp-qa {sid, rec}            (asked · answered; renderer/mcp-qa-note.js draws / updates the line)
//   renderer → main   mcp-qa-get {sid, id}
// History keeps one entry per question (role system · kind mcp-qa · mcpQ id); repainting fetches the current record.
'use strict';
const path = require('path');
let electron = {};
try { electron = require('electron') || {}; } catch (_) { electron = {}; }
const ipcMain = electron && typeof electron.ipcMain === 'object' ? electron.ipcMain : null;
const Q = require('./mcp-questions');

let host = () => ({ sessions: new Map(), sidOf: (d) => path.resolve(d), sendUI: () => {} });
const sessionByMem = (memDir) => { for (const s of host().sessions.values()) if (s && s.butler && s.butler.memoryDir === memDir) return s; return null; };
const view = (r) => r && { id: r.id, from: r.from, question: r.question, status: r.status, answer: r.answer, asked_at: r.asked_at, answered_at: r.answered_at };

// main.js calls this once the question is in the persona's queue
function asked(s, id) {
  const rec = Q.get(s.butler.memoryDir, id);
  if (!rec) return;
  s.convo.push({ role: 'system', kind: 'mcp-qa', mcpQ: id, ts: Date.now(), text: `MCP · ${rec.from || '-'}: ${rec.question.slice(0, 80)}` });
  try { s.persist(); } catch (_) {}
  host().sendUI('mcp-qa', { sid: host().sidOf(s.butler.homeDir), rec: view(rec) });
}
Q.events.on('answered', ({ memDir, rec }) => {
  const s = sessionByMem(memDir);
  if (s) host().sendUI('mcp-qa', { sid: host().sidOf(s.butler.homeDir), rec: view(rec) });
});

function getHandler({ sid, id } = {}) {
  const s = host().sessions.get(sid);
  const rec = s ? Q.get(s.butler.memoryDir, id) : null;
  return rec ? { ok: true, rec: view(rec) } : { ok: false, error: 'gone' };
}
if (ipcMain) {
  ipcMain.handle('mcp-qa-get', (_e, a) => getHandler(a || {}));
}

module.exports = { init(h) { host = h; return module.exports; }, asked, getHandler };
