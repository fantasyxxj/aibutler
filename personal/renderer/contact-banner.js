// contact-banner.js — bus conversation authorization (1.3): shown at the top of the window when an unknown contact wants to talk to a persona, one line per request: who · which persona · first message · Deny / Approve.
//
// Same look as the reminder banner (reminder-banner.js), just with the buttons swapped for "Deny · Approve". Only the owner can click here —
// the persona has no tool that can approve (a persona approving would mean the owner's token being controlled by someone else). Clicking routes through the main process's bus-contacts.js back to the hub.
// Doesn't wake the persona or switch tabs; after approval, the contact's stored messages still come in through the inbox as normal.
// Depends on renderer.js's top-level t(). Copy lives in personal/i18n-buscontacts.js (bc_*).
(function () {
  const SHOW = 3;
  const css = document.createElement('style');
  css.textContent = '#contactBar{display:flex;flex-direction:column;border-bottom:1px solid var(--line);border-left:3px solid var(--accent);background:var(--panel);color:var(--text);font-size:12px}'
    + '#contactBar:empty{display:none}'
    + '#contactBar .cb-row{display:flex;align-items:center;gap:8px;padding:5px 14px;min-width:0}'
    + '#contactBar .cb-row+.cb-row{border-top:1px solid var(--line)}'
    + '#contactBar .cb-who{flex:0 0 auto;font-weight:600;color:var(--text)}'
    + '#contactBar .cb-text{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--muted)}'
    + '#contactBar .cb-err{flex:0 0 auto;color:var(--danger)}'
    + '#contactBar button{flex:0 0 auto;padding:2px 10px;font-size:12px;border-radius:4px;border:1px solid var(--line);background:var(--panel-2);color:var(--text);cursor:pointer}'
    + '#contactBar button.cb-go{background:var(--accent);border-color:var(--accent);color:#1e1e28}'
    + '#contactBar .cb-more{padding:3px 14px;color:var(--muted)}';
  document.head.appendChild(css);

  const bar = document.createElement('div');
  bar.id = 'contactBar';
  const anchor = document.getElementById('authBanner');
  anchor.parentNode.insertBefore(bar, anchor.nextSibling);

  let items = [];
  const errs = new Map();   // key → reason the last click didn't succeed
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function who(r) {
    if (r.from_owner && r.from_display) return t('bc_who', { owner: r.from_owner, display: r.from_display });
    return r.from_display || r.from_owner || r.from_agent;
  }

  async function act(r, decision, line) {
    line.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    const res = await window.butler.busContactDecide(r.key, decision).catch((e) => ({ ok: false, error: e && e.message }));
    if (res && res.ok) { errs.delete(r.key); return; }   // On success the main process pushes a fresh copy; this line removes itself
    errs.set(r.key, (res && res.error) || '?');
    paint();
  }

  function row(r) {
    const line = el('div', 'cb-row');
    line.dataset.key = r.key;
    line.title = t('bc_tip', { persona: r.persona });
    line.appendChild(el('span', 'cb-who', `🤝 ${t('bc_ask', { who: who(r), persona: r.persona })}`));
    line.appendChild(el('span', 'cb-text', t('bc_first', { text: r.first_text })));
    if (errs.has(r.key)) line.appendChild(el('span', 'cb-err', t('bc_failed', { err: errs.get(r.key) })));
    const no = el('button', 'cb-no', t('bc_reject'));
    no.onclick = () => act(r, 'reject', line);
    const yes = el('button', 'cb-go', t('bc_accept'));
    yes.onclick = () => act(r, 'accept', line);
    line.appendChild(no); line.appendChild(yes);
    return line;
  }

  function paint() {
    bar.textContent = '';
    items.slice(0, SHOW).forEach((r) => bar.appendChild(row(r)));
    if (items.length > SHOW) bar.appendChild(el('div', 'cb-more', t('bc_more', { n: items.length - SHOW })));
  }

  const take = (d) => { items = (d && d.items) || []; paint(); };
  window.butler.onBusContacts(take);
  window.butler.busContactsGet().then(take).catch(() => {});
  if (window.butler.onLocaleChanged) window.butler.onLocaleChanged(() => setTimeout(paint, 0));   // switch wording along with the UI language
})();
