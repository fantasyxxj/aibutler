// memory-viz-sop.js — the "SOP" tab in the memory window (1.3): the left column lists this persona's SOPs; clicking one opens the step-table editor in the middle+right columns.
// Loaded after memory-viz.js, using its top-level homeDir / view / setView / t / esc / elList. Data only goes through sop-* IPC (personal/sop-ipc.js):
// list · read one · validate on every cell edit · save (a factory SOP gets saved as the owner's own copy).
// The persona doesn't need to go offline: a running execution has its own copy of the step table; changes take effect next time it starts.
'use strict';

(function () {
  const css = document.createElement('style');
  css.textContent = `
#mvSopEd{grid-column:2 / 4;grid-row:2;overflow:auto;padding:16px 20px;background:var(--bg);color:var(--text);font-size:12.5px}
#mvSopEd[hidden]{display:none}
.mv-app.sop-on .mv-center,.mv-app.sop-on #mvDetail{display:none}
#mvSopEd h2{margin:0 0 4px;font-size:16px}
#mvSopEd .note{color:var(--muted);margin:4px 0 10px}
#mvSopEd .ttl{display:flex;gap:8px;align-items:center;margin-bottom:10px}
#mvSopEd input,#mvSopEd select{box-sizing:border-box;background:var(--field);color:var(--text);border:1px solid var(--line);border-radius:var(--radius-sm);padding:4px 6px;font:inherit;font-size:12.5px}
#mvSopEd .ttl input{flex:1}
#mvSopEd table{width:100%;border-collapse:collapse}
#mvSopEd th{font-weight:600;font-size:11.5px;color:var(--muted);text-align:left;padding:4px;border-bottom:1px solid var(--line)}
#mvSopEd td{padding:3px 4px;border-bottom:1px solid var(--line);vertical-align:middle}
#mvSopEd td input[type=text]{width:100%}
#mvSopEd td input.num{width:64px;min-width:64px;box-sizing:border-box}
/* 完成条件是一整句: 多行框跟着内容长高, 整句都看得见(12-16 单行框截断); 数字列收窄, 整张表放进默认窗口宽度 */
#mvSopEd textarea{box-sizing:border-box;width:100%;min-width:170px;background:var(--field);color:var(--text);border:1px solid var(--line);border-radius:var(--radius-sm);padding:4px 6px;font:inherit;font-size:12.5px;line-height:1.4;resize:none;field-sizing:content;min-height:26px}
#mvSopEd td:nth-child(2) input{min-width:110px}
#mvSopEd td input.num{width:44px;min-width:44px}
#mvSopEd td:nth-child(6) input.num{width:64px;min-width:64px}
#mvSopEd th{white-space:nowrap}
#mvSopEd button{font:inherit;font-size:12px;padding:3px 9px;border-radius:var(--radius-sm);border:1px solid var(--line);background:var(--panel-2);color:var(--text);cursor:pointer}
#mvSopEd button.pri{background:var(--brand);border-color:var(--brand);color:var(--bg)}
#mvSopEd button.ic{padding:1px 6px}
#mvSopEd .acts{display:flex;gap:8px;margin-top:10px;align-items:center}
#mvSopEd .errs{color:var(--danger);margin-top:10px;white-space:pre-wrap}

#mvSopEd .ok{color:var(--ok)}
.mv-item.mv-sop .c{color:var(--muted)}`;
  document.head.appendChild(css);

  const app = document.querySelector('.mv-app');
  const ed = document.createElement('section');
  ed.id = 'mvSopEd'; ed.hidden = true;
  app.appendChild(ed);

  let sops = [], active = [], cur = null, msg = '', checkTimer = null, lastCheck = null, loadedFor = null;
  const ERR = () => ({ name: t('sop_err_name'), done: t('sop_err_done'), loop: t('sop_err_loop'), jump: t('sop_err_jump'), other: t('sop_err_other') });

  async function load(force) {
    if (!homeDir) { sops = []; active = []; return; }
    if (!force && loadedFor === homeDir) return;
    const dir = homeDir;
    const r = await window.butler.sopList(dir);
    if (dir !== homeDir) return;
    sops = (r && r.sops) || []; active = (r && r.active) || []; loadedFor = homeDir;
  }

  function renderList(elList) {
    if (!homeDir) { elList.innerHTML = `<div class="mv-empty">${esc(t('mv_no_persona_graph'))}</div>`; return; }
    if (loadedFor !== homeDir) { load().then(() => { if (view === 'sop') renderList(elList); }); }
    const shown = sops.filter((x) => !x.overridden_by);
    elList.innerHTML = `<div style="padding:4px 2px 8px"><button class="mv-sop-new" style="font:inherit;font-size:12px;padding:4px 10px;border-radius:var(--radius-sm);border:1px solid var(--line);background:var(--panel-2);color:var(--text);cursor:pointer">＋ ${esc(t('sop_new'))}</button></div>`
      + (shown.length ? shown.map((x) => `
      <div class="mv-item mv-sop ${cur && cur.slug === x.slug ? 'on' : ''}" data-slug="${esc(x.slug)}">
        <div class="t"><span class="tt">📋 ${esc(x.title)}</span><span class="n">${esc(x.ok ? t('sop_list_steps', { n: x.n }) : t('sop_list_no_table'))}</span></div>
        <div class="c">${esc([x.factory ? t('sop_badge_factory') : '', x.override_of ? t('sop_badge_mine') : '', active.some((r) => r.sop === x.slug) ? t('sop_list_running') : ''].filter(Boolean).join(' · ') || x.slug)}</div>
      </div>`).join('') : `<div class="mv-empty">${esc(t('sop_list_empty'))}</div>`);
  }
  elList.addEventListener('click', (e) => {
    if (view !== 'sop') return;
    if (e.target.closest('.mv-sop-new')) { open(null); return; }
    const it = e.target.closest('.mv-sop'); if (it) open(it.dataset.slug);
  });

  let request = 0;
  async function open(slug) {
    const id = ++request, dir = homeDir;
    msg = '';
    if (!slug) cur = { slug: null, title: '', factory: false, override_of: '', steps: [{ n: 1, name: '', done: '' }] };
    else {
      const r = await window.butler.sopGet(homeDir, slug);
      if (id !== request || dir !== homeDir || view !== 'sop' || !r?.ok) return;
      const meta = sops.find((x) => x.slug === r.slug) || {};
      cur = { slug: r.slug, title: r.title, factory: r.factory, override_of: meta.override_of || '', steps: r.steps.length ? r.steps : [{ n: 1, name: '', done: '' }] };
      lastCheck = { errors: r.errors || [] };
    }
    show(true);
    renderList(elList);
    draw();
    if (!slug) check();
  }
  function show(on) { ed.hidden = !on; app.classList.toggle('sop-on', on); }

  const row = (s, i, n) => `<tr data-i="${i}"><td class="n">${i + 1}</td>
    <td><input type="text" data-f="name" value="${esc(s.name)}" title="${esc(s.name)}"></td>
    <td><textarea data-f="done" rows="1">${esc(s.done)}</textarea></td>
    <td style="text-align:center"><input type="checkbox" data-f="human" ${s.human ? 'checked' : ''}></td>
    <td><input class="num" type="number" min="1" data-f="loopTo" value="${s.loop ? s.loop.to : ''}"></td>
    <td><input class="num" type="number" min="1" data-f="loopMax" value="${s.loop && !s.loop.defaulted ? s.loop.max : ''}" placeholder="${esc(t('sop_max_default'))}"></td>
    <td><input type="text" data-f="cond" value="${esc(s.jump ? s.jump.cond : '')}"></td>
    <td><input class="num" type="number" min="1" data-f="jumpTo" value="${s.jump ? s.jump.to : ''}"></td>
    <td><input type="text" data-f="stopIf" value="${esc(s.stopIf ? s.stopIf.cond : '')}"></td>
    <td style="white-space:nowrap"><button class="ic" data-m="up" title="${esc(t('sop_move_up'))}" ${i ? '' : 'disabled'}>↑</button><button class="ic" data-m="down" title="${esc(t('sop_move_down'))}" ${i < n - 1 ? '' : 'disabled'}>↓</button><button class="ic" data-m="del" title="${esc(t('sop_remove'))}">✕</button></td></tr>`;

  function draw() {
    if (!cur) { show(false); return; }
    const runs = active.filter((r) => r.sop === cur.slug).length;
    const notes = [cur.factory ? t('sop_factory_note') : '', cur.override_of ? t('sop_mine_note', { slug: cur.override_of }) : '', runs ? t('sop_running_note', { n: runs }) : ''].filter(Boolean);
    ed.innerHTML = `<h2>📋 ${esc(cur.title || t('sop_new'))}</h2>${cur.slug ? `<div class="mv-slug">${esc(cur.slug)}</div>` : ''}
      ${notes.map((x) => `<div class="note">${esc(x)}</div>`).join('')}
      <div class="ttl"><label>${esc(t('sop_ed_title'))}</label><input type="text" id="mvSopTitle" value="${esc(cur.title)}"></div>
      <table><thead><tr><th></th><th>${esc(t('sop_col_name'))}</th><th>${esc(t('sop_col_done'))}</th><th>${esc(t('sop_col_human'))}</th>
        <th>${esc(t('sop_col_fail'))}</th><th>${esc(t('sop_col_max'))}</th><th>${esc(t('sop_col_if'))}</th><th>${esc(t('sop_col_to'))}</th><th>${esc(t('sop_col_stop'))}</th><th></th></tr></thead>
        <tbody>${cur.steps.map((s, i) => row(s, i, cur.steps.length)).join('')}</tbody></table>
      <div class="acts"><button data-m="add">＋ ${esc(t('sop_add_step'))}</button><button class="pri" data-m="save">${esc(t('sop_save'))}</button><span class="msg">${msg}</span></div>
      <div class="errs"></div>`;
    paintCheck();
  }
  // Table → steps (read current input)
  function readSteps() {
    const rows = [...ed.querySelectorAll('tbody tr')];
    return rows.map((tr, i) => {
      const v = (f) => { const el = tr.querySelector(`[data-f="${f}"]`); return el.type === 'checkbox' ? el.checked : el.value.trim(); };
      const lt = Number(v('loopTo')); const lm = Number(v('loopMax'));
      const jt = Number(v('jumpTo')); const jc = v('cond');
      return { n: i + 1, name: v('name'), done: v('done'), human: v('human'),
        loop: lt ? { to: lt, max: lm || 3, defaulted: !lm } : null,
        jump: jc || jt ? { cond: jc, to: jt } : null,
        stopIf: v('stopIf') ? { cond: v('stopIf') } : null };
    });
  }
  function sync() { if (!cur || !ed.querySelector('tbody')) return; cur.title = (ed.querySelector('#mvSopTitle') || {}).value || cur.title; cur.steps = readSteps(); }
  async function check() {
    sync();
    const half = cur.steps.filter((s) => s.jump && !(s.jump.cond && s.jump.to)).map((s) => ({ step: s.n, code: 'jump' }));
    const r = await window.butler.sopCheck(cur.steps.map((s) => (s.jump && !(s.jump.cond && s.jump.to) ? { ...s, jump: null } : s)));
    lastCheck = { errors: [...half, ...((r && r.errors) || [])] };
    paintCheck();
  }
  function paintCheck() {
    const errs = ed.querySelector('.errs');
    if (!errs || !lastCheck) return;
    const E = ERR();
    errs.textContent = lastCheck.errors.length ? `${t('sop_errors_head')}\n${lastCheck.errors.map((e) => t('sop_err_step', { n: e.step || '?', msg: E[e.code] || E.other })).join('\n')}` : '';
  }
  ed.addEventListener('input', () => { msg = ''; const m = ed.querySelector('.msg'); if (m) m.textContent = ''; clearTimeout(checkTimer); checkTimer = setTimeout(check, 250); });
  ed.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-m]'); if (!b || !cur) return;
    sync();
    const tr = b.closest('tr'); const i = tr ? Number(tr.dataset.i) : -1;
    const m = b.dataset.m;
    if (m === 'add') cur.steps.push({ n: cur.steps.length + 1, name: '', done: '' });
    else if (m === 'del') cur.steps.splice(i, 1);
    else if (m === 'up' && i > 0) [cur.steps[i - 1], cur.steps[i]] = [cur.steps[i], cur.steps[i - 1]];
    else if (m === 'down' && i < cur.steps.length - 1) [cur.steps[i + 1], cur.steps[i]] = [cur.steps[i], cur.steps[i + 1]];
    else if (m === 'save') { await save(); return; }
    draw(); check();
  });
  async function save() {
    await check();
    if (lastCheck && lastCheck.errors.length) return;
    const r = await window.butler.sopSave({ homeDir, slug: cur.slug, title: cur.title, steps: cur.steps });
    if (r && r.ok) {
      await load(true);
      await open(r.slug);
      msg = `<span class="ok">✓ ${esc(t('sop_saved'))}</span>`; draw();
    } else {
      const err = (r && r.errors && r.errors.map((x) => x.msg).join('; ')) || (r && r.error) || '?';
      const el = ed.querySelector('.msg'); if (el) el.textContent = t('sop_save_failed', { err });
    }
  }

  function onView(v) {
    show(v === 'sop');
    if (v === 'sop' && !cur) ed.innerHTML = `<div class="mv-empty">${esc(t(sops.length ? 'sop_pick' : 'sop_list_empty'))}</div>`;
  }
  async function onPersona(sop, current = () => true) {
    ++request; clearTimeout(checkTimer);
    cur = null; show(false); loadedFor = null;
    await load(true);
    if (!current()) return;
    if (typeof sop === 'string') {
      setView('sop');
      const item = sops.find((x) => x.slug === sop);
      if (!item) return; // 列表或历史卡中的条目已删除, 不打开新建表单
      await open(item.overridden_by || item.slug);
      if (current()) elList.querySelector('.mv-sop.on')?.scrollIntoView({ block: 'nearest' });
    } else if (view === 'sop') { onView(view); renderList(elList); }
  }

  window.butler.onLocaleChanged(() => setTimeout(() => { if (cur && !ed.hidden) { sync(); draw(); } }, 0));   // language change: redraw the editor in the new language without losing what's already filled in

  window.MVSop = { renderList, onView, onPersona };
})();
