// mcp-log.js — the MCP log window (personal/log-windows.js · mcplog-query): newest first, 50 at a time; filters by app, status,
// day and keyword. Labels "Q"/"A" sit on the same line as their text.
'use strict';
let S = {};
const t = (k, v) => { const s = S[k]; if (s == null) return ''; return v ? String(s).replace(/\{(\w+)\}/g, (m, n) => (v[n] != null ? String(v[n]) : m)) : s; };
let homeDir = new URLSearchParams(location.search).get('homeDir');
let name = '', froms = [], items = [], more = false, busy = false, KEEP = 30;
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const when = (ms) => new Date(ms).toLocaleString();

function filters() { return { homeDir, from: $('lwFrom').value === '\u0000' ? undefined : $('lwFrom').value, status: $('lwStatus').value || undefined, day: $('lwDay').value || undefined, q: $('lwQ').value.trim() || undefined }; }
async function load(reset) {
  if (busy) return; busy = true;
  const f = filters();
  if (!reset && items.length) f.after = items[items.length - 1].id;
  let r = null; try { r = await window.butler.mcplogQuery(f); } catch (_) {}
  busy = false;
  if (!r || !r.ok) return;
  name = r.name || name;
  if (r.froms) froms = r.froms;
  items = reset ? r.items : items.concat(r.items);
  more = r.more;
  render();
}
function fillSelects() {
  const keepFrom = $('lwFrom').value, keepSt = $('lwStatus').value;
  $('lwFrom').innerHTML = '';
  $('lwFrom').appendChild(new Option(t('mcplog_all_from'), '\u0000'));
  for (const f of froms) $('lwFrom').appendChild(new Option(f || t('mcplog_anon'), f));
  $('lwFrom').value = froms.includes(keepFrom) ? keepFrom : '\u0000';
  $('lwStatus').innerHTML = '';
  [['', 'mcplog_all_status'], ['answered', 'mcplog_answered'], ['pending', 'mcplog_pending']].forEach(([v, k]) => $('lwStatus').appendChild(new Option(t(k), v)));
  $('lwStatus').value = keepSt || '';
}
function render() {
  document.title = $('lwTitle').textContent = t('mcplog_title', { name });
  fillSelects();
  const list = $('lwList'); list.textContent = '';
  if (!items.length) list.appendChild(el('div', 'lw-note', t('mcplog_empty')));
  for (const r of items) {
    const it = el('div', 'lw-item');
    const meta = el('div', 'lw-meta', `${when(r.asked_at)} · ${r.from || t('mcplog_anon')} · `);
    meta.appendChild(el('span', r.status === 'answered' ? '' : 'pend', t(r.status === 'answered' ? 'mcplog_answered' : 'mcplog_pending')));
    it.appendChild(meta);
    const row = (k, v) => { const d = el('div', 'lw-row'); d.appendChild(el('b', '', t(k))); d.appendChild(document.createTextNode(v)); it.appendChild(d); };
    row('mcplog_q', r.question);
    if (r.status === 'answered') row('mcplog_a', r.answer);
    list.appendChild(it);
  }
  if (more) { const b = el('button', 'lw-more', t('mcplog_more')); b.onclick = () => load(false); list.appendChild(b); }
  list.appendChild(el('div', 'lw-note', t('mcplog_keep', { n: KEEP })));
}
function applyStrings(s) {
  S = s || S;
  $('lwQ').placeholder = t('mcplog_search_ph');
  $('lwClear').textContent = t('mcplog_clear');
  render();
}

let qTimer = null;
$('lwQ').addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(() => load(true), 300); });
['lwFrom', 'lwStatus', 'lwDay'].forEach((id) => $(id).addEventListener('change', () => load(true)));
$('lwClear').onclick = () => { $('lwFrom').value = '\u0000'; $('lwStatus').value = ''; $('lwDay').value = ''; $('lwQ').value = ''; load(true); };
window.butler.onLogwinPersona((d) => { if (d && d.homeDir) { homeDir = d.homeDir; $('lwClear').onclick(); } });
window.butler.getLocale().then((r) => { applyStrings(r && r.strings); load(true); });
window.butler.onLocaleChanged((d) => applyStrings(d && d.strings));
