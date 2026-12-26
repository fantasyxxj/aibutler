// bus-contacts.js — the client-side half of conversation authorization (1.3): requests like "X wants to talk to your so-and-so" from the hub are intercepted here and shown to the owner.
//
// The server (bus-server/app/services/contact_service.py) holds onto a stranger's first message and sends the recipient a
// from_agent='hub' · payload.type='contact.request' item. This item is **never handed to the persona** — the persona approving on the owner's behalf would mean
// the owner's token is at someone else's mercy, so no tool can approve it either. The owner clicks "accept · reject" on the banner, which calls decide() back to the server.
// This file never touches electron (the gate personal/test-bus-contacts.js requires it directly): pushing to the UI and IPC live in bus-contacts-ipc.js.
'use strict';

const SYSTEM_SENDER = 'hub';
const items = new Map();          // `${agent}|${from_agent}` → a request awaiting approval
const endpoints = new Map();      // agent → { url, token }  which key to use when deciding
const listeners = new Set();

const keyOf = (agent, from) => `${agent}|${from}`;
const emit = () => { const l = list(); for (const fn of listeners) { try { fn(l); } catch (_) { /* a UI push failure should not block receiving mail */ } } };

function list() { return [...items.values()].sort((a, b) => String(a.at).localeCompare(String(b.at))); }
function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

function isRequest(m) {
  return !!m && m.from_agent === SYSTEM_SENDER && m.payload && m.payload.type === 'contact.request';
}

function put(ep, persona, r) {
  const from = String(r.from_agent || '');
  if (!from) return false;
  const k = keyOf(ep.agent, from);
  if (items.has(k)) return false;
  items.set(k, {
    key: k, agent: ep.agent, persona: persona || ep.agent, from_agent: from,
    from_owner: r.from_owner || '', from_display: r.from_display || '',
    first_text: String(r.first_text || ''), at: r.requested_at || new Date().toISOString(),
  });
  return true;
}

// For a batch pulled by the inbox loop: requests get picked out and put on the banner, everything else goes back to the persona unchanged. ep = { url, agent, token }.
function take(msgs, ep, persona) {
  if (!Array.isArray(msgs) || !ep || !ep.agent) return msgs || [];
  endpoints.set(ep.agent, { url: ep.url, token: ep.token });
  let changed = false;
  const rest = [];
  for (const m of msgs) {
    if (isRequest(m)) changed = put(ep, persona, m.payload) || changed;
    else rest.push(m);
  }
  if (changed) emit();
  return rest;
}

async function call(url, token, opt = {}) {
  const resp = await fetch(url, {
    ...opt,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  let j = null;
  try { j = await resp.json(); } catch (_) { /* not JSON, just look at the status code */ }
  return { status: resp.status, json: j };
}

// On open (when the inbox loop starts up), asks the server once what's still unprocessed — the banner only lives in memory, so this is how it's restored after a restart.
// If an older hub doesn't have this route (404), treat it as none.
async function refresh(ep, persona) {
  if (!ep || !ep.url || !ep.agent || !ep.token) return { ok: false };
  endpoints.set(ep.agent, { url: ep.url, token: ep.token });
  try {
    const r = await call(`${ep.url}/contacts`, ep.token);
    if (r.status !== 200 || !r.json) return { ok: false, status: r.status };
    let changed = false;
    for (const p of r.json.pending || []) changed = put(ep, persona, p) || changed;
    if (changed) emit();
    return { ok: true, count: (r.json.pending || []).length };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
}

// The owner clicked accept / reject. Only the UI (IPC) can call this; no persona tool reaches here.
async function decide(key, decision) {
  const it = items.get(key);
  if (!it) return { ok: false, error: 'no such request' };
  if (decision !== 'accept' && decision !== 'reject') return { ok: false, error: 'bad decision' };
  const ep = endpoints.get(it.agent);
  if (!ep || !ep.token) return { ok: false, error: 'no hub token for ' + it.agent };
  try {
    const r = await call(`${ep.url}/contacts/decide`, ep.token, {
      method: 'POST', body: JSON.stringify({ sender: it.from_agent, decision }),
    });
    if (r.status !== 200 || !r.json || !r.json.ok) {
      const d = r.json && r.json.detail;
      return { ok: false, error: `HTTP ${r.status}${d ? ' ' + (typeof d === 'string' ? d : JSON.stringify(d)) : ''}` };
    }
    items.delete(key);
    emit();
    return { ok: true, ...r.json };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
}

function _reset() { items.clear(); endpoints.clear(); listeners.clear(); }

module.exports = { SYSTEM_SENDER, isRequest, take, refresh, decide, list, onChange, _reset };
