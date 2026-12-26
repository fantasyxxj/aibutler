// mcp-ext-panel.js — 人格编辑面板「扩展」页: 列出扩展 MCP 目录(<数据目录>/mcp/, core/mcp-ext.js)里的全部扩展,
// 按人格勾选。manager.js 拼好面板后调 mount(panel, p, t); edit-tabs.js 把 .e-mcpext 认领到「扩展」页。
// 勾选当场写进人格的 mcp.json(mcp-ext-set), 不等面板「保存」; 名单要等人格下次重启流才挂上,
// 人格开着时给「现在生效」(存档 · 清空 · 重启, mcp-ext-apply)。
'use strict';
(() => {
  const CSS = `
.e-mcpext { margin-top:14px; padding:12px; background:var(--panel); color:var(--text); border:1px solid var(--line); border-radius:var(--radius-sm); }
.e-mcpext .mx-head { font-weight:600; margin-bottom:4px; }
.e-mcpext .mx-hint, .e-mcpext .mx-dir, .e-mcpext .mx-state { font-size:12px; color:var(--muted); margin-bottom:8px; white-space:pre-line; }
.e-mcpext .mx-row { display:flex; gap:8px; align-items:flex-start; padding:8px 0; border-top:1px solid var(--line); }
.e-mcpext .mx-row:first-of-type { border-top:none; }
.e-mcpext .mx-row input { margin-top:3px; flex:none; }
.e-mcpext .mx-name { font-weight:600; }
.e-mcpext .mx-sum { font-size:12.5px; color:var(--muted); margin-top:2px; }
.e-mcpext .mx-err { font-size:12px; color:var(--warn); margin-top:2px; }
.e-mcpext .mx-path { font-size:11.5px; color:var(--muted); margin-top:2px; word-break:break-all; }
.e-mcpext .mx-acts { display:flex; gap:6px; align-items:center; margin-top:8px; }`;
  let styled = false;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function mount(panel, p, t) {
    if (!styled) { const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); styled = true; }
    const box = document.createElement('div'); box.className = 'e-mcpext';
    const anchor = panel.querySelector('.e-actions');
    if (anchor) anchor.parentNode.insertBefore(box, anchor); else panel.appendChild(box);
    let st = null, busy = false, pending = false, note = '';

    function row(name, summary, { enabled, error, readme, missing }) {
      return `<label class="mx-row"><input type="checkbox" class="mx-on" data-n="${esc(name)}" ${enabled ? 'checked' : ''} ${error && !enabled ? 'disabled' : ''}>
        <div><div class="mx-name">${esc(name)}</div>
          ${summary ? `<div class="mx-sum">${esc(summary)}</div>` : ''}
          ${missing ? `<div class="mx-err">${esc(t('mcpext_missing'))}</div>` : ''}
          ${error ? `<div class="mx-err">${esc(t('mcpext_broken', { error }))}</div>` : ''}
          ${readme ? `<div class="mx-path">${esc(t('mcpext_readme'))} ${esc(readme)}</div>` : ''}</div></label>`;
    }

    function render() {
      const head = `<div class="mx-head">${esc(t('mcpext_head'))}</div><div class="mx-hint">${esc(t('mcpext_hint'))}</div>`;
      if (!st || !st.ok) { box.innerHTML = head + (st && st.error ? `<div class="mx-err">${esc(t('mcp_err', { error: st.error }))}</div>` : ''); return; }
      const rows = st.items.map((x) => row(x.name, x.summary || t('mcpext_no_desc'), x))
        .concat((st.orphans || []).map((n) => row(n, '', { enabled: true, missing: true })));
      const acts = pending && st.open
        ? `<div class="mx-acts"><button type="button" class="m-btn primary mx-apply">${esc(t('mcpext_apply'))}</button><span class="mx-state">${esc(t('mcpext_pending'))}</span></div>`
        : note ? `<div class="mx-state">${esc(note)}</div>` : '';
      box.innerHTML = head + (rows.length ? rows.join('') : `<div class="mx-state">${esc(t('mcpext_empty'))}</div>`)
        + acts + `<div class="mx-dir">${esc(t('mcpext_dir', { dir: st.dir }))}</div>`;
      box.querySelectorAll('.mx-on').forEach((cb) => { cb.onchange = save; });
      const ap = box.querySelector('.mx-apply'); if (ap) ap.onclick = apply;
    }

    async function save() {
      if (busy) return; busy = true;
      const names = [...box.querySelectorAll('.mx-on')].filter((c) => c.checked).map((c) => c.dataset.n);
      try {
        const r = await window.butler.mcpExtSet(p.homeDir, names);
        if (r && r.ok) { st = r; if (r.changed) { pending = true; note = r.open ? '' : t('mcpext_saved_closed'); } }
        else st = { ok: false, error: (r && r.error) || 'failed' };
      } catch (e) { st = { ok: false, error: String((e && e.message) || e) }; }
      busy = false; render();
    }

    async function apply() {
      if (busy) return; busy = true;
      const b = box.querySelector('.mx-apply'); if (b) { b.disabled = true; b.textContent = t('mcpext_applying'); }
      let r;
      try { r = await window.butler.mcpExtApply(p.homeDir); } catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
      busy = false; pending = !(r && r.ok);
      note = r && r.ok ? t('mcpext_applied') : t('mcp_err', { error: (r && r.error) || 'failed' });
      render();
    }

    render();
    window.butler.mcpExtList(p.homeDir).then((r) => { st = r; render(); }).catch((e) => { st = { ok: false, error: String((e && e.message) || e) }; render(); });
    return box;
  }

  window.McpExtPanel = { mount };
})();
