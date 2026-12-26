// chat-log.js — the chat log window (personal/log-windows.js · chatlog-page / chatlog-search). Browse mode shows messages oldest
// to newest, 100 at a time, "Load earlier" at the top pages back by timestamp; a day jump starts browsing from the end of that day.
// Search mode lists keyword hits (newest 50) with the message before and after each.
'use strict';
let S = {};
const t = (k, v) => { const s = S[k]; if (s == null) return ''; return v ? String(s).replace(/\{(\w+)\}/g, (m, n) => (v[n] != null ? String(v[n]) : m)) : s; };
let homeDir = new URLSearchParams(location.search).get('homeDir');
let name = '', msgs = [], more = false, busy = false, mode = 'browse', search = null;
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const pad = (n) => String(n).padStart(2, '0');
const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const hm = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const who = (role) => (role === 'user' ? t('chatlog_you') : role === 'assistant' ? name : role === 'system' ? t('chatlog_system') : role);

async function page(reset, before) {
  if (busy) return; busy = true;
  const cursor = reset ? before : (msgs[0] && msgs[0].ts);
  let r = null; try { r = await window.butler.chatlogPage({ homeDir, before: cursor, limit: 100 }); } catch (_) {}
  busy = false;
  if (!r || !r.ok) return;
  name = r.name || name; mode = 'browse';
  const list = $('lwList'); const h0 = list.scrollHeight;
  msgs = reset ? r.msgs : r.msgs.concat(msgs);
  more = r.more;
  render();
  if (reset) list.scrollTop = list.scrollHeight; else list.scrollTop = list.scrollHeight - h0;   // keep the reader's place when older ones come in above
}
async function find(q) {
  let r = null; try { r = await window.butler.chatlogSearch({ homeDir, q }); } catch (_) {}
  if (!r || !r.ok) return;
  name = r.name || name; mode = 'search'; search = r;
  render(); $('lwList').scrollTop = 0;
}
// The persona writes Markdown and screen controls; here they are read, not used: buttons become 〔label〕, other controls drop out.
const plainControls = (s) => String(s).replace(/\{\{btn:([^}]*)\}\}/g, '〔$1〕').replace(/\{\{[a-z_]+:[^}]*\}\}/gi, '');
function msgEl(m, cls) {
  const d = el('div', `lw-msg ${m.role || ''} ${cls || ''}`);
  d.appendChild(el('span', 'who', who(m.role)));
  if (m.role === 'assistant' && window.renderMarkdown) {
    const b = el('div', 'md'); b.innerHTML = window.renderMarkdown(plainControls(m.text)); d.appendChild(b);   // md.js escapes first, then adds only its own whitelisted tags
  } else d.appendChild(document.createTextNode(m.text));
  if (m.ts) d.appendChild(el('time', '', hm(m.ts)));
  return d;
}
function render() {
  document.title = $('lwTitle').textContent = t('chatlog_title', { name });
  const list = $('lwList'); list.textContent = '';
  if (mode === 'search') {
    const r = search;
    list.appendChild(el('div', 'lw-note', !r.total ? t('chatlog_nohit') : r.truncated ? t('chatlog_hits_trunc', { n: r.total, m: r.returned }) : t('chatlog_hits', { n: r.total })));
    for (const h of [...r.hits].reverse()) {
      const it = el('div', 'lw-item');
      it.appendChild(el('div', 'lw-meta', `${dayOf(h.ts)} ${hm(h.ts)}`));
      if (h.prev) it.appendChild(msgEl(h.prev, 'lw-ctx'));
      it.appendChild(msgEl(h));
      if (h.next) it.appendChild(msgEl(h.next, 'lw-ctx'));
      list.appendChild(it);
    }
    return;
  }
  if (more) { const b = el('button', 'lw-more', t('chatlog_older')); b.onclick = () => page(false); list.appendChild(b); }
  if (!msgs.length) list.appendChild(el('div', 'lw-note', t('chatlog_empty')));
  let last = '';
  for (const m of msgs) {
    if (!m.text) continue;
    const d = dayOf(m.ts); if (d !== last) { list.appendChild(el('div', 'lw-day', d)); last = d; }
    list.appendChild(msgEl(m));
  }
}
function applyStrings(s) {
  S = s || S;
  $('lwQ').placeholder = t('chatlog_search_ph');
  $('lwLatest').textContent = t('chatlog_latest');
  render();
}

$('lwQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const q = $('lwQ').value.trim(); if (q) find(q); else page(true); } });
$('lwDay').addEventListener('change', () => { const v = $('lwDay').value; if (v) page(true, new Date(`${v}T00:00:00`).getTime() + 24 * 3600 * 1000); });
$('lwLatest').onclick = () => { $('lwQ').value = ''; $('lwDay').value = ''; page(true); };
window.butler.onLogwinPersona((d) => { if (d && d.homeDir) { homeDir = d.homeDir; $('lwLatest').onclick(); } });
window.butler.getLocale().then((r) => { applyStrings(r && r.strings); page(true); });
window.butler.onLocaleChanged((d) => applyStrings(d && d.strings));
