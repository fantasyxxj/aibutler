// memory-mcp.js — memory MCP (1.3 · decided Q8 12-10): the butler main process opens an MCP service on 127.0.0.1,
// letting external clients (Claude Desktop / Cursor / Claude Code ...) query this machine's persona memory.
//
//   address   POST http://127.0.0.1:<port>/mcp/<persona id>      (streamable HTTP, stateless, returns JSON)
//   auth      Authorization: Bearer <that persona's access key>
//
// (1) Per-persona on/off: every connection must name a persona in the path; only an enabled persona can be connected to, one key per persona.
//     "Enabled" = this key exists in secrets (memory_mcp_key:<persona id>); there's no second switch — revoke = delete the key = off.
//     The key is encrypted to disk via personal/secrets.js, never goes into plaintext settings.json / the registry.
// (2) Reads go straight to the DB: reuses the memory window's read-only backend memory-viz-ipc.js (persona open = the store in its session, closed = a read-only connection),
//     doesn't wake the persona and costs no tokens. 🔴 no step of the read path may ever write to memory.v2.db.
// (2b) Asking the persona is the core use (12-12 18:13): the persona is the memory hub, many systems may ask it at once.
//      ask_persona returns a question id at once; the host delivers the question on the built-in "mcp" channel; the persona answers
//      with send_message(channel=mcp, to=<id>); get_answer(id) collects it. Records and matching by id: personal/mcp-questions.js.
//      The direct reads in (2) are for debugging and auditing what the persona knows.
//      🔴 Persona offline (memory-edit freeze, or its tab closed by the user) → ask_persona / tell_persona fail at once with
//      persona_offline; nothing is queued or replayed later (12-12 20:38 decided: a pile of backlog would swamp it on return).
//      Online, a burst is held off by personal/mcp-flood.js: at most MAX_OPEN unanswered → persona_busy · questions merged into one turn ·
//      the reminder only goes out when the persona is idle (12-12 20:51).
// (3) Writes always go through the persona: tell_persona goes via main.js pokePersona (the same path as the local wake-up API) — only while
//     the persona is online (see 2b); it's dropped into the inbox and the persona decides for itself whether to memory_upsert (still goes through the full write checks).
// (4) Process-wide singleton: a port opens once any persona is enabled, and stops once the last one is revoked. Port is settings.mcpPort, default prod 8797 / dev 8798.
//
// 🔴 must also be requireable under plain node (the gate test-memory-mcp.js doesn't start Electron): ipcMain is guarded behind an if, secrets can be injected.
'use strict';

const http = require('http');
const crypto = require('crypto');

let electron = {};
try { electron = require('electron') || {}; } catch (_) { electron = {}; }
const ipcMain = electron && typeof electron.ipcMain === 'object' ? electron.ipcMain : null;

const registry = require('../core/registry');
const viz = require('./memory-viz-ipc');
const Q = require('./mcp-questions');
const { resolveMemoryDir } = require('../core/persona');

const KEY_PREFIX = 'memory_mcp_key:';
const MAX_BODY = 1024 * 1024;
const PORT_PROD = 8797, PORT_DEV = 8798;

const H = {
  secrets: null,                 // { get(name), set(name, value|'') } — lazily pulls in ./secrets by default (needs Electron safeStorage)
  poke: null,                    // main.js pokePersona({persona, text, from})
  deliver: null,                 // main.js: hand a question envelope to the persona ({persona, text, rawText, from}) → {ok}
  online: null,                  // main.js: (personaId) → {ok:true} | {ok:false, reason:'memory_editing'|'closed'}; null = always online
  idle: null,                    // main.js: (personaId) → true when nothing is running or waiting (mcp-flood.js idle); null = always idle
  envelope: null,                // ({id, from, question}) → the text the persona sees (config inbox/channel_single)
  log: (m) => { try { console.log(m); } catch (_) {} },
  port: null,                    // () => port; reads settings.mcpPort by default
  onChange: () => {},            // service start/stop / enabled-state change → tray refresh
  beforeChange: null,            // (homeDir, op) 加载/卸载前：存档并清空上下文。没有开着的人格就什么都不做。
};
const secrets = () => H.secrets || (H.secrets = require('./secrets'));
function defaultPort() {
  try { const p = Number(require('./settings').read().mcpPort); if (Number.isInteger(p) && p >= 1024 && p <= 65535) return p; } catch (_) {}
  try { return require('./paths').isPackaged() ? PORT_PROD : PORT_DEV; } catch (_) { return PORT_DEV; }
}
const wantPort = () => (H.port ? H.port() : defaultPort());

// ── keys ───────────────────────────────────────────────────────────
const keyOf = (id) => (id ? secrets().get(KEY_PREFIX + id) || '' : '');
const isEnabled = (id) => !!keyOf(id);
const anyEnabled = () => registry.list().some((p) => isEnabled(p.id));
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();

function issueKey(id) {
  if (!registry.get(id)) return { ok: false, error: 'unknown_persona' };
  const key = 'bmk_' + crypto.randomBytes(24).toString('base64url');
  const r = secrets().set(KEY_PREFIX + id, key);
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'save_failed' };
  H.log(`[memory-mcp] 人格 ${id} 开通 / 换了新密钥`);
  return { ok: true, key };
}
function revokeKey(id) {
  const r = secrets().set(KEY_PREFIX + id, '');
  H.log(`[memory-mcp] 人格 ${id} 吊销密钥(关闭 MCP)`);
  return r && r.ok === false ? r : { ok: true };
}

// Auth: does the persona exist → is it enabled → was a key sent → is the key correct. Each step has its own error code, so a client misconfiguration shows exactly which step failed.
function authorize(personaId, authHeader) {
  const entry = personaId ? registry.get(personaId) : null;
  if (!entry) return { ok: false, status: 404, error: 'unknown_persona' };
  const key = keyOf(entry.id);
  if (!key) return { ok: false, status: 403, error: 'persona_not_enabled' };
  const m = /^Bearer\s+(\S+)\s*$/i.exec(String(authHeader || ''));
  if (!m) return { ok: false, status: 401, error: 'missing_key' };
  if (!crypto.timingSafeEqual(sha(m[1]), sha(key))) return { ok: false, status: 401, error: 'wrong_key' };
  return { ok: true, entry };
}

// ── tools (pure functions, called directly by the gate) ──────────────────────────────────────
function memoryQuery(entry, { query, limit } = {}) {
  const r = viz.searchHandler({ homeDir: entry.homeDir, q: query });
  if (!r.ok) return r;
  const n = Math.max(1, Math.min(Number(limit) || 10, 40));
  return {
    ok: true, persona: entry.name, live: r.live,
    results: r.results.slice(0, n).map((x) => ({ slug: x.slug, title: x.title, claim: x.claim, type: x.type || undefined, importance: x.importance, status: x.status, last_used: x.last_used || undefined })),
  };
}
function memorySection(entry, { slug } = {}) {
  const r = viz.nodeHandler({ homeDir: entry.homeDir, slug: String(slug || '') });
  if (!r.ok) return r;
  const { id, links, history, ...node } = r.node;   // internal id and revision history are of no use externally; relations go through memory_neighbors
  return { ok: true, persona: entry.name, node: { ...node, links: links.length } };
}
function memoryNeighbors(entry, { slug } = {}) {
  const r = viz.nodeHandler({ homeDir: entry.homeDir, slug: String(slug || '') });
  if (!r.ok) return r;
  return {
    ok: true, persona: entry.name, slug: r.node.slug,
    neighbors: r.node.links.map((l) => ({ slug: l.slug, title: l.title, claim: l.claim, type: l.type, rel: l.rel, direction: l.out ? 'out' : 'in' })),
  };
}
function offline(entry) {
  const r = H.online ? H.online(entry.id) : { ok: true };
  if (r && r.ok !== false) return null;
  return { ok: false, error: 'persona_offline', persona: entry.name, reason: r.reason || undefined,
    note: `The persona "${entry.name}" is offline${r.reason === 'memory_editing' ? ' (its memory is being edited)' : ''}. Nothing was queued — try again once it is back online.` };
}
async function tellPersona(entry, { message, from } = {}) {
  const text = String(message || '').trim();
  if (!text) return { ok: false, error: 'empty_message' };
  if (!H.poke) return { ok: false, error: 'poke_unavailable' };
  const off = offline(entry); if (off) return off;
  const r = await H.poke({ persona: entry.id, text, from: `MCP${from ? ' · ' + String(from).slice(0, 60) : ''}` });
  return { ok: r.ok !== false, persona: entry.name, delivered: !!r.delivered, note: r.note || undefined, error: r.error || undefined };
}
const NUDGE_MS = 3 * 60 * 1000;
const NUDGE_TRIES = 5;   // busy at reminder time → look again NUDGE_MS later, at most this many times; at most one reminder is ever sent
const { MAX_OPEN, OPEN_WINDOW_MS } = require('./mcp-flood');
const WAIT_MAX = 50;   // seconds get_answer may hold the request — under the usual 60 s MCP client timeout
async function askPersona(entry, { question, from } = {}) {
  const text = String(question || '').trim();
  if (!text) return { ok: false, error: 'empty_question' };
  if (!H.deliver) return { ok: false, error: 'ask_unavailable' };
  const off = offline(entry); if (off) return off;
  const memDir = resolveMemoryDir(entry.homeDir);
  if (Q.openCount(memDir, OPEN_WINDOW_MS) >= MAX_OPEN) return { ok: false, error: 'persona_busy', persona: entry.name,
    note: `The persona "${entry.name}" already has ${MAX_OPEN} questions waiting for an answer. Nothing was queued — collect those with get_answer, then ask again.` };
  const rec = Q.create(memDir, { question: text, from });
  const envelope = H.envelope ? H.envelope(rec) : `${text}\n\nTo reply, call the send_message tool: channel=mcp to=${rec.id}.`;
  const r = await H.deliver({ persona: entry.id, text: envelope, rawText: text, from: rec.from, qid: rec.id });
  if (r && r.ok === false) { Q.drop(memDir, rec.id); return { ok: false, error: r.error || 'deliver_failed', id: rec.id }; }
  // One reminder if it is still unanswered after NUDGE_MS (the persona replied in plain text, or got side-tracked) — only once the
  // persona is idle: while it is still working through questions, "unanswered" just means "not reached yet".
  let tries = 0;
  const check = () => {
    const now = Q.get(memDir, rec.id);
    if (!now || now.status !== 'pending') return;
    if (H.idle && !H.idle(entry.id)) { if (++tries < NUDGE_TRIES) arm(); return; }
    void H.deliver({ persona: entry.id, rawText: text, from: rec.from, qid: rec.id, nudge: true,
      text: `(System auto) MCP question ${rec.id} from ${rec.from || 'an external app'} is still unanswered: "${text.slice(0, 200)}". Answer it with send_message: channel=mcp to=${rec.id}.` });
  };
  const arm = () => { const t = setTimeout(check, NUDGE_MS); if (t.unref) t.unref(); };
  arm();
  return { ok: true, persona: entry.name, id: rec.id, status: 'pending',
    next: 'Call get_answer with this id. The persona answers in its own time; several questions can be open at once.' };
}
async function getAnswer(entry, { id, wait_seconds } = {}) {
  if (!Q.validId(id)) return { ok: false, error: 'bad_id' };
  const memDir = resolveMemoryDir(entry.homeDir);
  const w = wait_seconds == null ? 20 : Math.max(0, Math.min(Number(wait_seconds) || 0, WAIT_MAX));
  const rec = await Q.wait(memDir, id, w * 1000);
  if (!rec) return { ok: false, error: 'unknown_id' };
  return rec.status === 'answered'
    ? { ok: true, id, status: 'answered', answer: rec.answer, answered_at: new Date(rec.answered_at).toISOString() }
    : { ok: true, id, status: 'pending', asked_at: new Date(rec.asked_at).toISOString(), next: 'Not answered yet — call get_answer again later.' };
}
const TOOLS = { ask_persona: askPersona, get_answer: getAnswer, memory_query: memoryQuery, memory_section: memorySection, memory_neighbors: memoryNeighbors, tell_persona: tellPersona };
async function callTool(entry, name, args) {
  const fn = TOOLS[name];
  if (!fn) return { ok: false, error: 'unknown_tool' };
  try { return await fn(entry, args || {}); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
}

// ── MCP service (official SDK, one stateless server+transport per request) ───────────
function buildServer(entry) {
  const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
  const { z } = require('zod');
  const server = new McpServer({ name: 'butler-memory', version: '1.3.0' }, {
    instructions: `The butler persona "${entry.name}" is a memory hub. Ask it with ask_persona (you get a question id at once) and collect the answer with get_answer(id); the persona searches its own memory, reasons and replies. Use tell_persona to hand it facts to remember (one-way). memory_query / memory_section / memory_neighbors read the raw memory directly, for debugging and auditing.`,
  });
  const wrap = (name) => async (args) => {
    const r = await callTool(entry, name, args);
    return { content: [{ type: 'text', text: JSON.stringify(r, null, 1) }], isError: r.ok === false };
  };
  const ro = { readOnlyHint: true, openWorldHint: false };
  server.registerTool('ask_persona', {
    description: 'Ask the persona a question. Returns a question id immediately; the persona looks through its memory, thinks, and answers. Collect the answer with get_answer.',
    inputSchema: { question: z.string(), from: z.string().optional().describe('who is asking, e.g. your app name') },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, wrap('ask_persona'));
  server.registerTool('get_answer', {
    description: `The persona's answer to an ask_persona question. Waits up to wait_seconds (default 20, max ${WAIT_MAX}) for it; status pending = not answered yet, ask again later.`,
    inputSchema: { id: z.string().describe('the id ask_persona returned'), wait_seconds: z.number().min(0).max(WAIT_MAX).optional() }, annotations: ro,
  }, wrap('get_answer'));
  server.registerTool('memory_query', {
    description: 'Debug/audit: search the persona\'s raw memory directly, without the persona. Returns matching nodes (slug, title, claim). Empty query = most used nodes.',
    inputSchema: { query: z.string().describe('keywords'), limit: z.number().int().min(1).max(40).optional() }, annotations: ro,
  }, wrap('memory_query'));
  server.registerTool('memory_section', {
    description: 'Full detail of one memory node by slug: claim, body, keywords, anchors, status.',
    inputSchema: { slug: z.string() }, annotations: ro,
  }, wrap('memory_section'));
  server.registerTool('memory_neighbors', {
    description: 'Nodes linked to the given node (one hop), with relation and direction.',
    inputSchema: { slug: z.string() }, annotations: ro,
  }, wrap('memory_neighbors'));
  server.registerTool('tell_persona', {
    description: 'Deliver a message into the persona\'s inbox (one-way). The persona reads it, decides, and saves memory itself. Use this to report facts or ask it to remember something.',
    inputSchema: { message: z.string(), from: z.string().optional().describe('who is speaking, e.g. your app name') },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, wrap('tell_persona'));
  return server;
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new Error('too_large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handle(req, res) {
  const m = /^\/mcp\/([^/?#]+)\/?(?:[?#].*)?$/.exec(req.url || '');
  if (!m) return sendJson(res, 404, { error: 'use /mcp/<persona id>' });
  let id; try { id = decodeURIComponent(m[1]); } catch (_) { id = ''; }
  const a = authorize(id, req.headers.authorization);
  if (!a.ok) {
    H.log(`[memory-mcp] 拒绝 ${req.method} ${id}: ${a.error}`);
    return sendJson(res, a.status, { jsonrpc: '2.0', id: null, error: { code: -32001, message: a.error } });
  }
  let body;
  if (req.method === 'POST') {
    try { const raw = await readBody(req); body = raw ? JSON.parse(raw) : undefined; }
    catch (e) { return sendJson(res, e.message === 'too_large' ? 413 : 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse_error' } }); }
  }
  const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
  const server = buildServer(a.entry);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { try { transport.close(); } catch (_) {} try { server.close(); } catch (_) {} });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (e) {
    H.log(`[memory-mcp] 处理失败: ${e && e.message}`);
    if (!res.headersSent) sendJson(res, 500, { jsonrpc: '2.0', id: null, error: { code: -32603, message: 'internal_error' } });
  }
}

// ── start/stop ───────────────────────────────────────────────────────────
let srv = null, starting = null, state = { running: false, port: 0, error: '' };
const changed = () => { try { H.onChange(status()); } catch (_) {} };
function start() {
  if (srv) return Promise.resolve(status());
  // Two sync() calls before the first listen() finishes used to start a second server: it failed with
  // EADDRINUSE and nulled srv while the first kept listening, untracked and unstoppable (12-15 review L4).
  if (starting) return starting;
  const port = wantPort();
  starting = new Promise((resolve) => {
    const s = http.createServer((req, res) => { handle(req, res).catch(() => {}); });
    s.on('error', (e) => {
      H.log(`[memory-mcp] 起不来(端口 ${port}): ${e && e.message}`);
      srv = null; state = { running: false, port, error: (e && e.code) || 'error' }; changed(); resolve(status());
    });
    s.listen(port, '127.0.0.1', () => {
      srv = s; state = { running: true, port: s.address().port, error: '' };
      H.log(`[memory-mcp] ✅ 记忆 MCP 就绪 · http://127.0.0.1:${state.port}/mcp/<人格 id>`);
      changed(); resolve(status());
    });
  }).finally(() => { starting = null; });
  return starting;
}
function stop() {
  if (srv) { try { srv.close(); srv.closeAllConnections && srv.closeAllConnections(); } catch (_) {} }
  srv = null; state = { ...state, running: false };
  changed();
}
// starts once anyone is enabled, stops once nobody is — a new channel shouldn't hold a port open without explicit opt-in
function sync() { return anyEnabled() ? start() : (stop(), Promise.resolve(status())); }
function status() { return { ...state, port: state.port || wantPort() }; }

// ── for the settings panel: status + client config snippets ─────────────────────────────
function urlFor(id) { return `http://127.0.0.1:${status().port}/mcp/${encodeURIComponent(id)}`; }
function snippets(entry, key) {
  const slugId = String(entry.id).replace(/[^A-Za-z0-9_-]/g, '');
  const name = slugId ? 'butler-' + slugId : 'butler-memory';
  const url = urlFor(entry.id);
  return {
    // Cursor / clients that take url+headers (~/.cursor/mcp.json, etc.)
    http: JSON.stringify({ mcpServers: { [name]: { url, headers: { Authorization: `Bearer ${key}` } } } }, null, 2),
    // Claude Desktop's config file only understands stdio, so route through mcp-remote (needs Node)
    desktop: JSON.stringify({ mcpServers: { [name]: { command: 'npx', args: ['-y', 'mcp-remote', url, '--header', 'Authorization:${AUTH}'], env: { AUTH: `Bearer ${key}` } } } }, null, 2),
    // Claude Code
    cli: `claude mcp add --transport http ${name} ${url} --header "Authorization: Bearer ${key}"`,
  };
}
function panelState(homeDir) {
  const entry = registry.getByDir(homeDir);
  if (!entry) return { ok: false, error: 'unknown_persona' };
  const key = keyOf(entry.id);
  return { ok: true, id: entry.id, enabled: !!key, key, url: urlFor(entry.id), server: status(), snippets: key ? snippets(entry, key) : null };
}
async function panelAction(homeDir, op, opts = {}) {
  const entry = registry.getByDir(homeDir);
  if (!entry) return { ok: false, error: 'unknown_persona' };
  if (!opts.skipArchive && typeof H.beforeChange === 'function') {
    try { await H.beforeChange(homeDir, op); }
    catch (e) { return { ok: false, error: 'archive_failed', message: e && e.message }; }
  }
  const r = op === 'revoke' ? revokeKey(entry.id) : issueKey(entry.id);
  if (r.ok === false) return r;
  await sync();
  if (typeof H.afterChange === 'function') {
    try { await H.afterChange(homeDir, op); }
    catch (e) { return { ok: false, error: 'start_failed', message: e && e.message, ...panelState(homeDir) }; }
  }
  return panelState(homeDir);
}

if (ipcMain) {
  ipcMain.handle('mcp-status', (_e, { homeDir } = {}) => panelState(homeDir));
  ipcMain.handle('mcp-issue', (_e, { homeDir } = {}) => panelAction(homeDir, 'issue'));     // enable / issue a new key (the old one is invalidated immediately)
  ipcMain.handle('mcp-revoke', (_e, { homeDir } = {}) => panelAction(homeDir, 'revoke'));   // revoke = turn off this persona's MCP
}
if (electron.app && typeof electron.app.on === 'function') electron.app.on('will-quit', () => stop());

module.exports = {
  init(h = {}) { Object.assign(H, h); return module.exports; },
  start, stop, sync, status, authorize, callTool, issueKey, revokeKey, isEnabled, panelState, panelAction, snippets, urlFor,
  KEY_PREFIX,
};
