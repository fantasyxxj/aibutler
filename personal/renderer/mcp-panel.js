// mcp-panel.js — the "Memory MCP" block on the "Channels" page of the persona edit panel (1.3 · Q8): enable · address · key (show/copy) · rotate key · disable ·
// client config snippet (Cursor / Claude Desktop / Claude Code). manager.js calls mount(panel, p, t) after assembling the panel; edit-tabs.js folds .e-mcp into the "Channels" page.
// Buttons here take effect immediately (via memory-mcp.js's mcp-* IPC), without waiting for the panel's "Save" — the key was never a form field to begin with.
'use strict';
(() => {
  const CSS = `
.e-mcp { margin-top:14px; padding:12px; background:var(--panel); color:var(--text); border:1px solid var(--line); border-radius:var(--radius-sm); }
.e-mcp .mcp-head { font-weight:600; margin-bottom:4px; }
.e-mcp .mcp-hint, .e-mcp .mcp-srv { font-size:12px; color:var(--muted); margin-bottom:8px; }
.e-mcp .mcp-hint { white-space:pre-line; }
.e-mcp .mcp-srv.err { color:var(--warn); }
.e-mcp .mcp-row { display:flex; gap:6px; align-items:center; margin:6px 0; }
.e-mcp .mcp-row > span:first-child { width:56px; flex:none; color:var(--muted); font-size:12px; }
.e-mcp .mcp-row code { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; background:var(--code-bg); color:var(--text); padding:4px 6px; border-radius:4px; font-size:12px; }
.e-mcp .mcp-acts { display:flex; gap:6px; margin-top:8px; }
.e-mcp details { margin-top:10px; }
.e-mcp summary { cursor:pointer; font-size:12.5px; }
.e-mcp .mcp-cfg-t { font-size:12px; color:var(--muted); margin:8px 0 4px; display:flex; justify-content:space-between; align-items:center; }
.e-mcp pre { margin:0; padding:8px; background:var(--code-bg); color:var(--text); border-radius:4px; font-size:11.5px; white-space:pre-wrap; word-break:break-all; max-height:180px; overflow:auto; }`;
  let styled = false;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function mount(panel, p, t) {
    if (!styled) { const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); styled = true; }
    const box = document.createElement('div'); box.className = 'e-mcp';
    const anchor = panel.querySelector('.e-actions');
    if (anchor) anchor.parentNode.insertBefore(box, anchor); else panel.appendChild(box);
    let shown = false, busy = false, st = null;

    const copy = async (text, btn) => {
      try { await navigator.clipboard.writeText(text); const o = btn.textContent; btn.textContent = t('mcp_copied'); setTimeout(() => { btn.textContent = o; }, 1200); } catch (_) {}
    };
    const srvLine = (s) => (s.running ? t('mcp_server_on', { port: s.port }) : s.error ? t('mcp_server_err', { port: s.port }) : t('mcp_server_off'));

    function render() {
      const head = `<div class="mcp-head">${esc(t('mcp_head'))}</div><div class="mcp-hint">${esc(t('mcp_hint'))}</div>`;
      if (!st || !st.ok) { box.innerHTML = head + (st && st.error ? `<div class="mcp-srv err">${esc(t('mcp_err', { error: st.error }))}</div>` : ''); return; }
      if (!st.enabled) {
        box.innerHTML = head + `<div class="mcp-acts"><button type="button" class="m-btn primary mcp-enable">${esc(t('mcp_enable'))}</button></div>`;
        box.querySelector('.mcp-enable').onclick = () => act('issue');
        return;
      }
      const sn = st.snippets || {};
      const cfg = [['http', 'mcp_cfg_http'], ['desktop', 'mcp_cfg_desktop'], ['cli', 'mcp_cfg_cli']]
        .map(([k, key]) => `<div class="mcp-cfg-t"><span>${esc(t(key))}</span><button type="button" class="m-btn mcp-cp" data-k="${k}">${esc(t('mcp_copy'))}</button></div><pre>${esc(sn[k] || '')}</pre>`).join('');
      box.innerHTML = head + `
        <div class="mcp-srv${st.server && st.server.error ? ' err' : ''}">${esc(srvLine(st.server || {}))}</div>
        <div class="mcp-row"><span>${esc(t('mcp_url'))}</span><code class="mcp-url">${esc(st.url)}</code><button type="button" class="m-btn mcp-cp-url">${esc(t('mcp_copy'))}</button></div>
        <div class="mcp-row"><span>${esc(t('mcp_key'))}</span><code class="mcp-key">${esc(shown ? st.key : '•'.repeat(24))}</code>
          <button type="button" class="m-btn mcp-show">${esc(t(shown ? 'mcp_hide' : 'mcp_show'))}</button><button type="button" class="m-btn mcp-cp-key">${esc(t('mcp_copy'))}</button></div>
        <div class="mcp-acts"><button type="button" class="m-btn mcp-regen">${esc(t('mcp_regen'))}</button><button type="button" class="m-btn danger mcp-revoke">${esc(t('mcp_revoke'))}</button></div>
        <details class="mcp-cfg"><summary>${esc(t('mcp_cfg_head'))}</summary>${cfg}</details>`;
      box.querySelector('.mcp-cp-url').onclick = (e) => copy(st.url, e.target);
      box.querySelector('.mcp-cp-key').onclick = (e) => copy(st.key, e.target);
      box.querySelector('.mcp-show').onclick = () => { shown = !shown; render(); };
      box.querySelector('.mcp-regen').onclick = () => { if (window.confirm(t('mcp_regen_confirm'))) act('issue'); };
      box.querySelector('.mcp-revoke').onclick = () => { if (window.confirm(t('mcp_revoke_confirm'))) act('revoke'); };
      box.querySelectorAll('.mcp-cp').forEach((b) => { b.onclick = () => copy(sn[b.dataset.k] || '', b); });
    }

    async function act(op) {
      if (busy) return; busy = true;
      try { st = await (op === 'revoke' ? window.butler.mcpRevoke(p.homeDir) : window.butler.mcpIssue(p.homeDir)); }
      catch (e) { st = { ok: false, error: String((e && e.message) || e) }; }
      busy = false; shown = false; render();
    }

    render();
    window.butler.mcpStatus(p.homeDir).then((r) => { st = r; render(); }).catch((e) => { st = { ok: false, error: String((e && e.message) || e) }; render(); });
    return box;
  }

  window.McpPanel = { mount };
})();
