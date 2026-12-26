// quit-card.js — the in-window close / quit confirmation (1.3, decided 12-12 16:39): one big button per choice with its consequence
// written inside the button, instead of a native dialog's paragraph-plus-buttons. tray.js decides when to ask and sends
// 'quit-card' { id, kind, strings }; we answer 'quit-card-ack' at once (no ack → tray.js falls back to the native dialog) and
// 'quit-card-result' { id, choice } with choice 0 = quit · 1 = go to tray · 2 = cancel. 'quit-card-drop' { id } = main stopped waiting: remove the card silently.
//   kind close → Go to tray (default) · Quit · Cancel      kind quit → Quit · Cancel      kind setup → Quit · Cancel, setup wording
// Strings come from the main process (i18n-mcp.js qc_*), so the card speaks the current UI language. Colors are theme tokens.
'use strict';

(() => {
  const CSS = `
#quitCard{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.35)}
#quitCard .qc-box{width:min(420px,92vw);background:var(--panel);color:var(--text);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);padding:20px 20px 14px}
#quitCard h3{margin:0 0 14px;font-size:17px}
#quitCard .qc-opt{display:flex;gap:12px;align-items:flex-start;width:100%;text-align:left;margin:0 0 10px;padding:12px 14px;border:1.5px solid var(--line);border-radius:var(--radius-sm);background:var(--panel-2);color:var(--text);cursor:pointer;font:inherit}
#quitCard .qc-opt:hover,#quitCard .qc-opt:focus-visible{border-color:var(--brand);outline:none}
#quitCard .qc-opt.qc-def{border-color:var(--brand)}
#quitCard .qc-ico{font-size:20px;line-height:1.3}
#quitCard .qc-name{font-size:15px;font-weight:600}
#quitCard .qc-desc{font-size:12.5px;color:var(--muted);line-height:1.55;margin-top:3px}
#quitCard .qc-foot{display:flex;justify-content:flex-end;margin-top:4px}
#quitCard .qc-cancel{border:1px solid var(--btn-line);background:var(--btn);color:var(--text);border-radius:var(--radius-sm);padding:6px 16px;cursor:pointer;font:inherit}
#quitCard .qc-cancel:hover{background:var(--hover)}`;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let open = null;   // { id, el, keys }

  function finish(choice, silent) {
    if (!open) return;
    const { id, el, keys } = open; open = null;
    document.removeEventListener('keydown', keys, true);
    el.remove();
    if (!silent) window.butler.quitCardResult(id, choice);
  }

  function show({ id, kind, strings: s = {} }) {
    if (open) finish(2);   // a newer ask replaces an older one; the older counts as cancel
    if (!document.getElementById('quitCardCss')) {
      const st = document.createElement('style'); st.id = 'quitCardCss'; st.textContent = CSS; document.head.appendChild(st);
    }
    const opt = (choice, ico, name, desc, def) => `<button type="button" class="qc-opt${def ? ' qc-def' : ''}" data-c="${choice}"><span class="qc-ico">${ico}</span><span><div class="qc-name">${esc(name)}</div><div class="qc-desc">${esc(desc)}</div></span></button>`;
    const title = kind === 'close' ? s.qc_close_title : kind === 'setup' ? s.qc_setup_title : s.qc_quit_title;
    const quitDesc = kind === 'setup' ? s.qc_setup_quit_desc : s.qc_quit_desc;
    const opts = (kind === 'close' ? opt(1, '🗂', s.qc_tray, s.qc_tray_desc, true) : '') + opt(0, '⏻', s.qc_quit, quitDesc, kind !== 'close');
    const el = document.createElement('div');
    el.id = 'quitCard';
    el.innerHTML = `<div class="qc-box" role="dialog" aria-modal="true"><h3>${esc(title)}</h3>${opts}<div class="qc-foot"><button type="button" class="qc-cancel" data-c="2">${esc(s.qc_cancel)}</button></div></div>`;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-c]');
      if (b) finish(Number(b.dataset.c));
      else if (e.target === el) finish(2);   // clicking the dim backdrop = cancel
    });
    const keys = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(2); }
    };
    document.addEventListener('keydown', keys, true);
    document.body.appendChild(el);
    open = { id, el, keys };
    const def = el.querySelector('.qc-def'); if (def) def.focus();   // Enter / Space presses the focused (default) choice
    window.butler.quitCardAck(id);
  }

  window.butler.onQuitCard(show);
  window.butler.onQuitCardDrop(({ id } = {}) => { if (open && open.id === id) finish(2, true); });   // main gave up waiting and used the native dialog
})();
