// frozen-note.js — the "currently editing memory" block in the main window (1.3 memory-edit mode). The main process pushes this when a persona enters edit mode in the memory window
// persona-frozen{frozen:true}: tears down its tab (the session side has already wrapped up and gone offline); when no tabs are left, overlays a notice,
// with two buttons, "Open memory window / End editing" — otherwise the main window would be blank, or mistaken for the "no persona yet" empty-state screen.
// Exiting edit mode pushes frozen:false; persona-opened then rebuilds the tab, and this layer tears itself down. Uses renderer.js's t() / tabs / dropTab.
(function () {
  const frozen = new Map();   // sid -> { homeDir, name }
  const ov = document.createElement('div');
  ov.id = 'frozenNote';
  ov.hidden = true;
  const css = document.createElement('style');
  css.textContent = '#frozenNote{position:fixed;inset:0;z-index:50;display:flex;align-items:center;justify-content:center;background:var(--bg);color:var(--text)}'
    + '#frozenNote[hidden]{display:none}'
    + '#frozenNote .fn-card{max-width:420px;padding:24px 28px;border:1px solid var(--line);border-radius:var(--radius);background:var(--panel);color:var(--text)}'
    + '#frozenNote h3{margin:0 0 6px;font-size:16px}#frozenNote p{margin:0 0 14px;color:var(--muted);font-size:13px}'
    + '#frozenNote .fn-row{display:flex;gap:8px;margin-bottom:10px}'
    + '#frozenNote button{font:inherit;font-size:13px;padding:6px 14px;border-radius:var(--radius-sm);border:1px solid var(--line);background:var(--panel-2);color:var(--text);cursor:pointer}'
    + '#frozenNote button.pri{background:var(--brand);border-color:var(--brand);color:#fff}';
  document.head.appendChild(css);
  document.body.appendChild(ov);

  function paint() {
    ov.hidden = !frozen.size || tabs.size > 0;
    if (ov.hidden) return;
    ov.innerHTML = `<div class="fn-card"><h3>✏️ ${t('me_frozen_title')}</h3>` + [...frozen.values()].map((f) => {
      const name = String(f.name || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      return `<p>${t('me_frozen_body', { name })}</p><div class="fn-row" data-dir="${encodeURIComponent(f.homeDir)}">`
        + `<button class="pri" data-a="open">${t('me_frozen_open')}</button><button data-a="end">${t('me_frozen_end')}</button></div>`;
    }).join('') + '</div>';
  }

  ov.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-a]');
    if (!b) return;
    const dir = decodeURIComponent(b.parentNode.dataset.dir);
    if (b.dataset.a === 'open') window.butler.memvizOpen(dir);
    else { b.disabled = true; await window.butler.memeditEnd(dir); }
  });

  window.butler.onPersonaFrozen((d) => {
    if (!d || !d.sid) return;
    if (d.frozen) { frozen.set(d.sid, d); if (tabs.has(d.sid)) dropTab(d.sid); } else frozen.delete(d.sid);
    paint();
  });
  window.butler.onPersonaOpened(() => setTimeout(paint, 0));   // tab is rebuilt → tear this down
  window.frozenNote = { show(list) { for (const f of list || []) frozen.set(f.sid, f); paint(); } };
})();
