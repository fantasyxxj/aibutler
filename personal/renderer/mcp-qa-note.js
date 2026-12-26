// mcp-qa-note.js — one grey line per memory-MCP question in chat (1.3 · decided 12-12 18:44): "<from> asked: … → answered".
// The persona's own turn for it is muted, so this line is all the owner sees; click it to read the full question and answer.
// Data: personal/mcp-qa-note.js (mcp-qa pushes · mcp-qa-get). Depends on renderer.js's top-level: tabs · addMsgTo · bodyOf · t · maybeScroll.
// Copy lives in personal/i18n-mcp.js (mcpqa_*).
(function () {
  const css = document.createElement('style');
  css.textContent = '.msg.system.mcp-qa{cursor:pointer;max-width:78%}.msg.system.mcp-qa:hover{color:var(--text)}'
    + '.mcp-qa-full{margin-top:6px;padding:8px 10px;text-align:left;white-space:pre-wrap;font-size:12.5px;color:var(--text);background:var(--panel-2);border-radius:6px;cursor:text}'
    + '.mcp-qa-full div+div{margin-top:4px}.mcp-qa-full b{color:var(--muted);font-weight:600;margin-right:6px}';
  document.head.appendChild(css);

  const short = (s, n) => { const x = String(s || '').replace(/\s+/g, ' ').trim(); return x.length > n ? x.slice(0, n) + '…' : x; };
  function draw(el, rec) {
    el._rec = rec;
    const body = bodyOf(el);
    body.textContent = '';
    const line = document.createElement('div');
    line.textContent = `${t('mcpqa_line', { from: rec.from || t('mcpqa_anon'), q: short(rec.question, 40) })} → ${t(rec.status === 'answered' ? 'mcpqa_answered' : 'mcpqa_pending')}`;
    body.appendChild(line);
    if (!el._open) return;
    const full = document.createElement('div'); full.className = 'mcp-qa-full';
    const part = (k, v) => { const row = document.createElement('div'); const b = document.createElement('b'); b.textContent = t(k); row.appendChild(b); row.appendChild(document.createTextNode(v)); full.appendChild(row); };
    part('mcpqa_q', rec.question);
    part('mcpqa_a', rec.status === 'answered' ? rec.answer : t('mcpqa_pending'));
    full.addEventListener('click', (e) => e.stopPropagation());
    body.appendChild(full);
  }
  function lineEl(tab, id, ts) {
    let el = [...tab.chat.querySelectorAll('.msg.mcp-qa')].find((x) => x.dataset.mcpQ === id);
    if (!el) {
      el = addMsgTo(tab, 'system mcp-qa', '', ts);
      el.dataset.mcpQ = id;
      el.addEventListener('click', () => { el._open = !el._open; if (el._rec) draw(el, el._rec); });
    }
    return el;
  }

  window.butler.onMcpQa((d) => {
    const tab = d && d.rec && tabs.get(d.sid); if (!tab) return;
    draw(lineEl(tab, d.rec.id, d.rec.asked_at), d.rec);
    maybeScroll(tab);
  });

  // history entries (handed over by renderer.js's paintHistoryMsg): placeholder now, current record async
  function owns(m) { return !!(m && m.role === 'system' && m.kind === 'mcp-qa' && m.mcpQ); }
  function paint(tab, m) {
    const el = lineEl(tab, m.mcpQ, m.ts != null ? m.ts : null);
    bodyOf(el).textContent = m.text || '';
    window.butler.mcpQaGet(tab.sid, m.mcpQ).then((r) => { if (r && r.ok) draw(el, r.rec); }).catch(() => {});
    return el;
  }
  function redrawAll() { for (const tab of tabs.values()) for (const el of tab.chat.querySelectorAll('.msg.mcp-qa')) if (el._rec) draw(el, el._rec); }
  window.McpQaNote = { owns, paint, redrawAll };
})();
