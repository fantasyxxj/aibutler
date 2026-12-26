// memory-viz-edit.js — edit mode for the memory window (1.3, finalized by the author on 12-09). Loaded after memory-viz.js, directly using its top-level
// homeDir / focus / byId / personas / t / esc / renderDetail / selectPersona / go。
// Flow: "Edit mode" → confirm → persona wraps up, saves, and goes offline frozen → an edit form appears below the right-column details; edits/deletes are first queued into a pending-change list (reversible) →
// "Execute" pops two confirmations (first lists the pending items, then reports how many were deleted/changed) → the main process backs up the whole database first, then executes it as one transaction → "Exit edit mode" brings the persona back online and repairs broken links.
// Data always goes through memedit-* IPC (personal/memory-edit-ipc.js); this file never touches the database file directly. Factory memories can only have their status and pinning changed.
'use strict';

(function () {
  const RELS = ['relates', 'refines', 'supports', 'part_of', 'contradicts', 'supersedes'];
  let editing = false, busy = false, note = '';
  let pending = new Map();   // slug → { op:'delete' } | { op:'update', set:{}, pinned?, addEdges:[], removeEdges:[] }

  const css = document.createElement('style');
  css.textContent = `
#meBar{display:flex;align-items:center;gap:8px;font-size:12px}
#meBar button{white-space:nowrap;font:inherit;font-size:12px;padding:4px 10px;border-radius:var(--radius-sm);border:1px solid var(--line);background:var(--panel-2);color:var(--text);cursor:pointer}
#meBar button.pri{background:var(--brand);border-color:var(--brand);color:#fff}
#meBar button:disabled{opacity:.5;cursor:default}
#meBar .st{color:var(--warn);white-space:nowrap}
#meBar .nt{color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:280px}
#mePanel{position:fixed;right:16px;top:52px;z-index:20;width:360px;max-height:60vh;overflow:auto;background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow, 0 6px 24px rgba(0,0,0,.25));padding:10px 12px;font-size:12px}
#mePanel[hidden]{display:none}
#mePanel .row{display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid var(--line)}
#mePanel .row:last-child{border-bottom:0}
#mePanel .row .x{flex:1;min-width:0;word-break:break-all}
#mePanel button,.me-edit button{font:inherit;font-size:12px;padding:3px 9px;border-radius:var(--radius-sm);border:1px solid var(--line);background:var(--panel-2);color:var(--text);cursor:pointer}
.me-edit{border-top:1px dashed var(--line);padding-top:10px}
.me-edit label{display:block;font-size:11.5px;color:var(--muted);margin:8px 0 3px}
.me-edit input[type=text],.me-edit textarea,.me-edit select{width:100%;box-sizing:border-box;background:var(--field);color:var(--text);border:1px solid var(--line);border-radius:var(--radius-sm);padding:5px 7px;font:inherit;font-size:12.5px}
.me-edit textarea{resize:vertical}
.me-edit .acts{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}
.me-edit .acts .del{color:var(--danger)}
.me-edit .lk{display:flex;align-items:center;gap:6px;padding:3px 0;font-size:12px}
.me-edit .lk .x{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.me-edit .lk.gone .x{text-decoration:line-through;opacity:.6}
.me-edit .add{display:flex;gap:6px;margin-top:4px}
.me-edit .add select{width:auto}
.me-edit .fn{color:var(--warn);font-size:12px;margin-top:6px}
.mv-item.me-del .x,.mv-item.me-del{text-decoration:line-through;opacity:.6}`;
  document.head.appendChild(css);

  const bar = document.createElement('div');
  bar.id = 'meBar';
  const legend = document.getElementById('mvLegend');
  legend.parentNode.insertBefore(bar, legend);
  const panel = document.createElement('div');
  panel.id = 'mePanel'; panel.hidden = true;
  document.body.appendChild(panel);

  const pname = () => ((personas || []).find((p) => p.homeDir === homeDir) || {}).name || '';
  const fieldsOf = (o) => [...Object.keys(o.set || {}), ...(o.pinned !== undefined ? ['pinned'] : []),
    ...((o.addEdges || []).length || (o.removeEdges || []).length ? ['links'] : [])].map((k) => t(`me_f_${k}`) || t('mv_links_heading') || k).join(', ');
  const label = (slug, o) => (o.op === 'delete' ? t('me_staged_del', { slug }) : t('me_staged_upd', { slug, fields: fieldsOf(o) }));

  function paintBar() {
    if (!homeDir) { bar.innerHTML = ''; return; }
    if (!editing) {
      bar.innerHTML = `<button data-a="enter" ${busy ? 'disabled' : ''}>✏️ ${esc(busy ? t('me_entering') : t('me_enter'))}</button>`
        + (note ? `<span class="nt" title="${esc(note)}">${esc(note)}</span>` : '');
      return;
    }
    bar.innerHTML = `<span class="st">● ${esc(t('me_editing', { name: pname() }))}</span>`
      + `<button data-a="pending">${esc(t('me_pending', { n: pending.size }))}</button>`
      + `<button class="pri" data-a="apply" ${pending.size && !busy ? '' : 'disabled'}>${esc(t('me_apply'))}</button>`
      + `<button data-a="backups">${esc(t('me_backups'))}</button>`
      + `<button data-a="exit" ${busy ? 'disabled' : ''}>${esc(t('me_exit'))}</button>`
      + (note ? `<span class="nt" title="${esc(note)}">${esc(note)}</span>` : '');
  }

  function paintPending() {
    panel.innerHTML = pending.size
      ? [...pending.entries()].map(([slug, o]) => `<div class="row"><span class="x">${esc(label(slug, o))}</span><button data-undo="${esc(slug)}">${esc(t('me_undo'))}</button></div>`).join('')
      : `<div class="row"><span class="x">${esc(t('me_pending', { n: 0 }))}</span></div>`;
  }

  async function paintBackups() {
    const r = await window.butler.memeditBackups(homeDir);
    const list = (r && r.backups) || [];
    panel.innerHTML = `<div style="color:var(--muted);margin-bottom:4px">${esc(t('me_backups_title'))}</div>`
      + (list.length ? list.map((b) => `<div class="row"><span class="x">${esc(b.at.replace(/^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)$/, '$1-$2-$3 $4:$5:$6'))} · ${(b.size / 1048576).toFixed(1)} MB</span>`
        + `<button data-bak="${esc(b.name)}">${esc(t('me_backup_delete'))}</button></div>`).join('')
        : `<div class="row"><span class="x">${esc(t('me_backups_empty'))}</span></div>`);
  }

  async function refreshGraph() {
    const keep = focus != null && byId.get(focus) ? byId.get(focus).slug : null;
    const keepNote = note, keepEditing = editing;
    await selectPersona(homeDir);   // this calls onPersona to reset the prompt and status — reloading the same persona, both are preserved
    note = keepNote; editing = keepEditing;
    if (keep) { const n = [...byId.values()].find((x) => x.slug === keep); if (n) go(n.id); }
  }

  bar.addEventListener('click', async (e) => {
    const a = e.target.closest('button') && e.target.closest('button').dataset.a;
    if (!a) return;
    if (a === 'enter') {
      if (!window.confirm(t('me_enter_confirm', { name: pname() }))) return;
      busy = true; note = ''; paintBar();
      const r = await window.butler.memeditBegin(homeDir);
      busy = false;
      if (r && r.ok) { editing = true; pending = new Map(); await refreshGraph(); }
      else note = t('me_failed', { err: (r && r.error) || '' });
      paintBar(); return;
    }
    if (a === 'pending') { panel.hidden = !panel.hidden || panel.dataset.v !== 'pending'; panel.dataset.v = 'pending'; paintPending(); return; }
    if (a === 'backups') { panel.hidden = !panel.hidden || panel.dataset.v !== 'backups'; panel.dataset.v = 'backups'; if (!panel.hidden) await paintBackups(); return; }
    if (a === 'apply') {
      const list = [...pending.entries()].map(([slug, o]) => `· ${label(slug, o)}`).join('\n');
      if (!window.confirm(t('me_confirm1', { list }))) return;
      const ops = [...pending.entries()].map(([slug, o]) => ({ slug, ...o }));
      const d = ops.filter((o) => o.op === 'delete').length;
      if (!window.confirm(t('me_confirm2', { d, m: ops.length - d }))) return;
      busy = true; paintBar();
      const r = await window.butler.memeditApply(homeDir, ops);
      busy = false;
      if (r && r.ok) { note = t('me_done', { d: r.deleted.length, m: r.updated.length, b: r.backup }); pending = new Map(); panel.hidden = true; await refreshGraph(); }
      else note = t('me_failed', { err: (r && r.error) || '' });
      paintBar(); return;
    }
    if (a === 'exit') {
      if (pending.size && !window.confirm(t('me_exit_pending_confirm', { n: pending.size }))) return;
      busy = true; paintBar();
      const r = await window.butler.memeditEnd(homeDir);
      busy = false;
      if (r && r.ok) { editing = false; pending = new Map(); panel.hidden = true; note = t('me_exit_done', { name: pname() }) + (r.repaired ? t('me_exit_repair') : ''); await refreshGraph(); }
      else note = t('me_failed', { err: (r && r.error) || '' });
      paintBar();
    }
  });

  panel.addEventListener('click', async (e) => {
    const u = e.target.closest('[data-undo]');
    if (u) { pending.delete(u.dataset.undo); paintPending(); paintBar(); renderDetail(); return; }
    const b = e.target.closest('[data-bak]');
    if (b && window.confirm(t('me_backup_delete_confirm', { name: b.dataset.bak }))) { await window.butler.memeditBackupDelete(homeDir, b.dataset.bak); await paintBackups(); }
  });

  // After the right-column details are drawn, append an edit form (called at the end of memory-viz.js's renderDetail)
  function decorate(n) {
    if (!editing || !n) return;
    const p = pending.get(n.slug) || {};
    if (p.op === 'delete') {
      elDetail.insertAdjacentHTML('beforeend', `<div class="mv-sec me-edit"><div class="fn">${esc(t('me_staged_del', { slug: n.slug }))}</div>
        <div class="acts"><button data-me="undo">${esc(t('me_undo'))}</button></div></div>`);
      return;
    }
    const v = (k) => (p.set && k in p.set ? p.set[k] : n[k]);
    const fac = n.is_factory;
    const dis = fac ? 'disabled' : '';
    const removed = new Set((p.removeEdges || []).map((x) => `${x.other}|${x.rel}|${x.out}`));
    elDetail.insertAdjacentHTML('beforeend', `<div class="mv-sec me-edit" data-slug="${esc(n.slug)}"><h3>${esc(t('me_edit_heading'))}</h3>
      ${fac ? `<div class="fn">${esc(t('me_factory_note'))}</div>` : ''}
      <label>${esc(t('me_f_title'))}</label><input type="text" data-f="title" value="${esc(v('title'))}" ${dis}>
      <label>${esc(t('me_f_claim'))}</label><textarea data-f="claim" rows="4" ${dis}>${esc(v('claim'))}</textarea>
      <label>${esc(t('me_f_keywords'))}</label><input type="text" data-f="keywords" value="${esc(v('keywords'))}" ${dis}>
      <label>${esc(t('me_f_body'))}</label><textarea data-f="body" rows="8" ${dis}>${esc(v('body'))}</textarea>
      <label>${esc(t('me_f_status'))}</label><select data-f="status">${['active', 'superseded', 'archived'].map((s) => `<option value="${s}" ${v('status') === s ? 'selected' : ''}>${esc(t(`me_status_${s}`))}</option>`).join('')}</select>
      <label><input type="checkbox" data-f="pinned" ${(p.pinned !== undefined ? p.pinned : n.pinned) ? 'checked' : ''}> ${esc(t('me_f_pinned'))}</label>
      ${fac ? '' : `<label>${esc(t('mv_links_heading'))}</label>
      ${n.links.map((l) => { const k = `${l.slug}|${l.rel}|${l.out}`; return `<div class="lk ${removed.has(k) ? 'gone' : ''}"><span class="x">${l.out ? '→' : '←'} ${esc(relLabel(l.rel))} · ${esc(l.title || l.slug)}</span>
        <button data-rm="${esc(k)}">${esc(removed.has(k) ? t('me_undo') : t('me_link_remove'))}</button></div>`; }).join('')}
      ${(p.addEdges || []).map((x) => `<div class="lk"><span class="x">→ ${esc(relLabel(x.rel))} · ${esc(x.to)} (+)</span></div>`).join('')}
      <div class="add"><input type="text" data-new="to" placeholder="${esc(t('me_link_to_ph'))}"><select data-new="rel">${RELS.map((r) => `<option value="${r}">${esc(relLabel(r))}</option>`).join('')}</select><button data-me="link">${esc(t('me_link_add'))}</button></div>`}
      <div class="acts"><button data-me="stage">${esc(t('me_stage'))}</button>${fac ? '' : `<button class="del" data-me="delete">${esc(t('me_delete'))}</button>`}</div>
      <div class="fn" data-me-note></div></div>`);
  }

  elDetail.addEventListener('click', (e) => {
    const box = e.target.closest('.me-edit');
    if (!box || !editing) return;
    const slug = box.dataset.slug || (byId.get(focus) || {}).slug;
    const cur = () => pending.get(slug) || { op: 'update', set: {}, addEdges: [], removeEdges: [] };
    const act = e.target.closest('[data-me]') && e.target.closest('[data-me]').dataset.me;
    const rm = e.target.closest('[data-rm]');
    if (act === 'undo') { pending.delete(slug); paintBar(); renderDetail(); return; }
    if (act === 'delete') {
      // 作废的记忆: 删前写明它被哪条取代、删了不能恢复、它的修改历史也会一起没了(1.3)
      const n = byId.get(focus);
      if (n && n.slug === slug && n.status === 'superseded') {
        const by = supersededBy(n.id);
        if (!window.confirm(t('me_del_sup_confirm', { slug: n.title || slug, by: by.length ? by.join(' · ') : t('me_del_sup_retired') }))) return;
      }
      pending.set(slug, { op: 'delete' }); paintBar(); renderDetail(); return;
    }
    if (rm) {
      const [other, rel, out] = rm.dataset.rm.split('|');
      const o = cur(); const k = (x) => `${x.other}|${x.rel}|${x.out}`;
      o.removeEdges = o.removeEdges.some((x) => k(x) === rm.dataset.rm) ? o.removeEdges.filter((x) => k(x) !== rm.dataset.rm) : [...o.removeEdges, { other, rel, out: out === 'true' }];
      pending.set(slug, o); paintBar(); renderDetail(); return;
    }
    if (act === 'link') {
      const to = box.querySelector('[data-new=to]').value.trim();
      if (!to) return;
      const o = cur(); o.addEdges = [...o.addEdges, { to, rel: box.querySelector('[data-new=rel]').value }];
      pending.set(slug, o); paintBar(); renderDetail(); return;
    }
    if (act === 'stage') {
      const n = byId.get(focus);
      window.butler.memvizNode(homeDir, slug).then((r) => {
        if (!r || !r.ok) return;
        const node = r.node, o = cur(), set = {};
        for (const f of ['title', 'claim', 'keywords', 'body', 'status']) {
          const el = box.querySelector(`[data-f=${f}]`);
          if (el && !el.disabled && el.value !== String(node[f] == null ? '' : node[f])) set[f] = el.value;
        }
        o.set = set;
        const pin = box.querySelector('[data-f=pinned]').checked;
        if (pin !== !!node.pinned) o.pinned = pin; else delete o.pinned;
        if (!Object.keys(o.set).length && o.pinned === undefined && !o.addEdges.length && !o.removeEdges.length) {
          pending.delete(slug); box.querySelector('[data-me-note]').textContent = t('me_nothing'); paintBar(); return;
        }
        pending.set(slug, o); paintBar(); if (n) renderDetail();
      });
    }
  });

  // switching persona: check whether it's currently being edited (window was closed last time without exiting, or the app was restarted)
  async function onPersona() {
    pending = new Map(); note = ''; panel.hidden = true;
    const r = homeDir ? await window.butler.memeditStatus(homeDir) : null;
    editing = !!(r && r.editing);
    paintBar();
    if (view === 'superseded') renderList();   // 作废的那一栏编辑模式里只列可清理的
  }
  window.butler.onLocaleChanged && window.butler.onLocaleChanged(() => setTimeout(paintBar, 0));
  // Entering/exiting edit mode from elsewhere (main window's "End editing"): this updates to match, so it doesn't keep showing a stale "editing" state
  window.butler.onPersonaFrozen && window.butler.onPersonaFrozen((d) => {
    if (!d || !homeDir || d.homeDir !== homeDir || editing === !!d.frozen || busy) return;
    editing = !!d.frozen; if (!editing) { pending = new Map(); panel.hidden = true; }
    refreshGraph().then(paintBar);
  });

  window.MVEdit = { decorate, onPersona, isDeleted: (slug) => (pending.get(slug) || {}).op === 'delete', repaint: paintBar, isEditing: () => editing };
})();
