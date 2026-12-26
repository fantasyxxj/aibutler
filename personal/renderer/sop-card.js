// sop-card.js — the three SOP (1.3) card types shown in chat, drawn directly by the host, not by the model (the model would get the layout wrong — see industry/app/opening-steps.js):
//   progress card sop-card: ✅ done · ⬜ not done · ➖ skipped · 👤 human does it (with "Done / Skip" buttons); when the loop limit is exceeded, shows decision buttons (give it more tries · skip · edit SOP · terminate) and the reason each attempt failed
//   list card sop-list: the result of `sop list` when "list all SOPs" is requested, drawn programmatically
//   draft card sop-draft: a new SOP drafted by the persona; only written to memory once the owner clicks "Save"
// Data goes through personal/sop-ipc.js (sop-event pushes + sop-* calls). Depends on renderer.js's top-level: tabs · addMsgTo · bodyOf · t · maybeScroll.
// All copy lives in personal/i18n-sop.js (sop_*).
(function () {
  const css = document.createElement('style');
  css.textContent = '.msg.system.sop-card,.msg.system.sop-list,.msg.system.sop-draft{align-self:flex-start;max-width:78%;min-width:320px;text-align:left;font-size:13px;color:var(--text);background:var(--panel-2);padding:11px 14px;border-left:3px solid var(--brand)}'
    + '.sop-head{display:flex;align-items:center;gap:8px;margin-bottom:6px;font-weight:600;color:var(--text)}'
    + '.sop-st{font-weight:400;font-size:11px;padding:1px 7px;border-radius:9px;border:1px solid var(--line);color:var(--muted);background:var(--panel)}'
    + '.sop-st.stopped{color:var(--warn);border-color:var(--warn)}.sop-st.done{color:var(--ok);border-color:var(--ok)}.sop-st.aborted{color:var(--danger);border-color:var(--danger)}'
    + '.sop-steps{list-style:none;margin:0;padding:0;white-space:normal}'
    + '.sop-step{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;padding:3px 0;border-top:1px solid var(--line)}.sop-step:first-child{border-top:none}'
    + '.sop-step .ic{flex:0 0 1.4em}.sop-step .nm{flex:1;min-width:0;color:var(--text)}.sop-step.skipped .nm{color:var(--muted);text-decoration:line-through}'
    + '.sop-step .sub{flex-basis:100%;padding-left:1.9em;font-size:11.5px;color:var(--muted)}'
    + '.sop-card button,.sop-list button,.sop-draft button,.sop-card select,.sop-card input{font:inherit;font-size:12px;padding:2px 9px;border-radius:4px;border:1px solid var(--line);background:var(--panel);color:var(--text);cursor:pointer}'
    + '.sop-card input{cursor:text;min-width:12em}.sop-card button.go,.sop-draft button.go{background:var(--brand);border-color:var(--brand);color:var(--bg)}'
    + '.sop-card button:disabled,.sop-draft button:disabled{opacity:.5;cursor:default}'
    + '.sop-stop{margin-top:8px;padding:8px 10px;border:1px solid var(--warn);border-radius:6px;background:var(--panel);color:var(--text);white-space:normal}'
    + '.sop-stop ul{margin:4px 0 6px 1.2em;padding:0;color:var(--muted)}.sop-acts{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:4px}'
    + '.sop-hint{font-size:12px;color:var(--muted);margin-bottom:6px;white-space:normal}'
    + '.sop-row{display:flex;gap:8px;align-items:baseline;padding:3px 0;border-top:1px solid var(--line);white-space:normal}.sop-row:first-of-type{border-top:none}'
    + '.sop-row button.nm{flex:1;min-width:0;overflow-wrap:anywhere;font:inherit;text-align:left;border:0;background:none;padding:0;color:var(--text)}.sop-row button.nm:hover{text-decoration:underline;color:var(--brand)}.sop-row .meta{font-size:11.5px;color:var(--muted)}';
  document.head.appendChild(css);

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const STATUS = () => ({ running: t('sop_status_running'), stopped: t('sop_status_stopped'), done: t('sop_status_done'), aborted: t('sop_status_aborted') });
  const ICON = (s) => (s.state === 'done' ? '✅' : s.state === 'skipped' ? '➖' : s.human ? '👤' : '⬜');

  // Move the card to the bottom: progress changes need to be visible (UI only — in history it stays at its original position)
  function toBottom(tab, el) {
    if (!el || el === tab.chat.lastElementChild) return;
    el.remove(); tab.chat.appendChild(el);
    const i = tab.msgEls.indexOf(el); if (i >= 0) tab.msgEls.splice(i, 1); tab.msgEls.push(el);
    maybeScroll(tab);
  }
  function cardEl(tab, attr, id, cls, ts) {
    let el = [...tab.chat.querySelectorAll(`.msg.${cls}`)].find((x) => x.dataset[attr] === id);
    if (!el) { el = addMsgTo(tab, `system ${cls}`, '', ts); el.dataset[attr] = id; }
    return el;
  }

  // ── Progress card ──────────────────────────────────────────────────
  function drawRun(tab, el, run) {
    const body = bodyOf(el); el._run = run;
    const busy = !!el._busy; const live = run.status === 'running' || run.status === 'stopped';
    const next = run.steps.find((x) => x.state === 'todo');   // steps go top-down: a human step's 完成 waits for its turn
    const steps = run.steps.map((s) => {
      let sub = '';
      if (s.state === 'done' && s.evidence) sub = `${s.by === 'owner' ? `${t('sop_by_owner')} · ` : ''}${s.evidence}`;
      else if (s.state === 'done' && s.by === 'owner') sub = t('sop_by_owner');
      else if (s.state === 'skipped') sub = t('sop_skipped_reason', { reason: s.reason });
      if (s.loop && run.loops && run.loops[s.n]) sub += `${sub ? ' · ' : ''}${t('sop_loop_count', { n: run.loops[s.n], max: s.loop.max + ((run.extra || {})[s.n] || 0) })}`;
      let acts = '';
      if (live && s.human && s.state === 'todo') {
        acts = el._skipStep === s.n
          ? `<input class="sop-reason" placeholder="${esc(t('sop_reason_ph'))}"><button data-a="hskip-ok" data-n="${s.n}" class="go">${esc(t('sop_btn_ok'))}</button><button data-a="cancel">${esc(t('sop_btn_cancel'))}</button>`
          : (next && next.n < s.n
            ? `<button class="go" data-a="hdone" data-n="${s.n}" disabled title="${esc(t('sop_not_yet', { n: next.n }))}">${esc(t('sop_btn_done'))}</button>`
            : `<button class="go" data-a="hdone" data-n="${s.n}" ${busy ? 'disabled' : ''}>${esc(t('sop_btn_done'))}</button>`)
          + `<button data-a="hskip" data-n="${s.n}" ${busy ? 'disabled' : ''}>${esc(t('sop_btn_skip'))}</button>`;
      }
      return `<li class="sop-step ${s.state}"><span class="ic">${ICON(s)}</span><span class="nm">${s.n}. ${esc(s.name)}${s.human && s.state === 'todo' ? ` <span class="sop-st">${esc(t('sop_step_human'))}</span>` : ''}</span>${acts}${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</li>`;
    }).join('');
    let stop = '';
    if (run.status === 'stopped' && run.stop) {
      const s = run.steps[run.stop.step - 1] || {};
      const max = (s.loop ? s.loop.max : 0) + ((run.extra || {})[run.stop.step] || 0);
      const acts = el._skipStep === 'stop'
        ? `<input class="sop-reason" placeholder="${esc(t('sop_reason_ph'))}"><button class="go" data-a="dskip-ok">${esc(t('sop_btn_ok'))}</button><button data-a="cancel">${esc(t('sop_btn_cancel'))}</button>`
        : `<select class="sop-more">${[1, 2, 3, 5].map((k) => `<option ${k === 2 ? 'selected' : ''}>${k}</option>`).join('')}</select><button class="go" data-a="more" ${busy ? 'disabled' : ''}>${esc(t('sop_dec_more'))}</button>`
          + `<button data-a="dskip" ${busy ? 'disabled' : ''}>${esc(t('sop_dec_skip'))}</button><button data-a="edit" ${busy ? 'disabled' : ''}>${esc(t('sop_dec_edit'))}</button><button data-a="abort" ${busy ? 'disabled' : ''}>${esc(t('sop_dec_abort'))}</button>`;
      stop = `<div class="sop-stop"><div>${esc(t('sop_stop_title', { n: run.stop.step, max }))}</div><div class="sop-hint">${esc(t('sop_stop_reasons'))}</div>`
        + `<ul>${(run.stop.reasons || []).map((r) => `<li>${esc(r)}</li>`).join('')}</ul><div class="sop-acts">${acts}</div></div>`;
    }
    if (run.status === 'aborted' && run.ended) {
      const at = run.ended.step ? `${t('sop_ended_step', { n: run.ended.step })} · ` : '';
      stop = `<div class="sop-stop"><div>${esc(run.ended.by === 'owner' ? `${t('sop_ended_owner')}${run.ended.reason ? `: ${run.ended.reason}` : ''}` : t('sop_ended_ai', { reason: at + run.ended.reason }))}</div></div>`;
    }
    body.innerHTML = `<div class="sop-head">📋 ${esc(t('sop_card_title', { title: run.title }))}<span class="sop-st ${run.status}">${esc(STATUS()[run.status] || run.status)}</span>`
      + `${run.status === 'running' ? `<button data-a="abort" style="margin-left:auto" ${busy ? 'disabled' : ''}>${esc(t('sop_dec_abort'))}</button>` : ''}</div>`
      + `<ol class="sop-steps">${steps}</ol>${stop}`;
    const inp = body.querySelector('.sop-reason'); if (inp) inp.focus();
  }

  async function act(tab, el, fn) {
    el._busy = true; drawRun(tab, el, el._run);
    let r = null;
    try { r = await fn(); } catch (_) {}
    el._busy = false; el._skipStep = null;
    drawRun(tab, el, (r && r.run) || el._run);
  }
  function wire(tab, el) {
    if (el._wired) return; el._wired = true;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-a]'); if (!b || !el._run) return;
      const run = el._run; const a = b.dataset.a; const n = Number(b.dataset.n);
      const typed = (() => { const i = el.querySelector('.sop-reason'); return i ? i.value.trim() : ''; })();   // grab the value first: act() redraws immediately, which would replace the input
      const reason = () => typed;
      const sid = tab.sid; const id = run.id;
      if (a === 'hdone') act(tab, el, () => window.butler.sopHuman({ sid, id, step: n, action: 'done' }));
      else if (a === 'hskip') { el._skipStep = n; drawRun(tab, el, run); }
      else if (a === 'dskip') { el._skipStep = 'stop'; drawRun(tab, el, run); }
      else if (a === 'cancel') { el._skipStep = null; drawRun(tab, el, run); }
      else if (a === 'hskip-ok') { if (reason()) act(tab, el, () => window.butler.sopHuman({ sid, id, step: n, action: 'skip', reason: reason() })); }
      else if (a === 'dskip-ok') { if (reason()) act(tab, el, () => window.butler.sopDecide({ sid, id, action: 'skip', reason: reason() })); }
      else if (a === 'more') { const k = Number((el.querySelector('.sop-more') || {}).value) || 2; act(tab, el, () => window.butler.sopDecide({ sid, id, action: 'more', more: k })); }
      else if (a === 'edit') act(tab, el, () => window.butler.sopDecide({ sid, id, action: 'edit' }));
      else if (a === 'abort') { if (window.confirm(t('sop_abort_confirm', { title: run.title }))) act(tab, el, () => window.butler.sopDecide({ sid, id, action: 'abort' })); }
    });
  }
  function showRun(tab, run, ts) {
    const el = cardEl(tab, 'sopRun', run.id, 'sop-card', ts);
    wire(tab, el);
    if (!el._skipStep) drawRun(tab, el, run);
    else el._run = run;
    return el;
  }

  // ── List card ──────────────────────────────────────────────────
  function drawList(tab, el, list, active, homeDir) {
    const runningOf = new Set((active || []).map((r) => r.sop));
    const rows = (list || []).map((x) => {
      const badges = [x.factory ? t('sop_badge_factory') : '', x.mine ? t('sop_badge_mine') : '', runningOf.has(x.slug) ? t('sop_list_running') : ''].filter(Boolean);
      return `<div class="sop-row"><button type="button" class="nm" data-sop="${esc(x.slug)}">📋 ${esc(x.title)}</button><span class="meta">${esc(x.ok ? t('sop_list_steps', { n: x.n }) : t('sop_list_no_table'))}${badges.map((b) => ` · ${esc(b)}`).join('')}</span></div>`;
    }).join('');
    bodyOf(el).innerHTML = `<div class="sop-head">${esc(t('sop_list_title', { n: (list || []).length }))}</div>`
      + (rows || `<div class="sop-hint">${esc(t('sop_list_empty'))}</div>`)
      + `<div class="sop-acts"><button data-a="open">${esc(t('sop_list_open'))}</button></div>`;
    const dir = homeDir || tab.persona?.homeDir || tab.sid;
    const jump = (slug) => window.butler.memvizOpen(dir, slug || ''); // 空串 = 只看列表
    for (const b of el.querySelectorAll('button[data-sop]')) b.onclick = () => jump(b.dataset.sop);
    el.querySelector('button[data-a="open"]').onclick = () => jump(list?.length === 1 ? list[0].slug : '');
  }

  // ── Draft card ──────────────────────────────────────────────────
  function drawDraft(tab, el, d, state) {
    const steps = (d.steps || []).map((s) => `<li class="sop-step"><span class="ic">${s.human ? '👤' : '⬜'}</span><span class="nm">${s.n}. ${esc(s.name)}</span>`
      + `<span class="sub">${esc([s.done, s.loop ? `↩ ${s.loop.to}×${s.loop.max}` : '', s.jump ? `↪ ${s.jump.cond} → ${s.jump.to}` : '', s.stopIf ? t('sop_stop_rule', { cond: s.stopIf.cond }) : ''].filter(Boolean).join(' · '))}</span></li>`).join('');
    const foot = state === 'pending'
      ? `<div class="sop-acts"><button class="go" data-a="approve">${esc(t('sop_draft_save'))}</button><button data-a="reject">${esc(t('sop_draft_reject'))}</button></div>`
      : `<div class="sop-hint">${esc(state === 'approved' ? t('sop_draft_saved') : t('sop_draft_rejected'))}</div>`;
    bodyOf(el).innerHTML = `<div class="sop-head">📝 ${esc(t('sop_draft_title', { title: d.title || d.slug }))}</div>`
      + `${state === 'pending' ? `<div class="sop-hint">${esc(t('sop_draft_hint'))}</div>` : ''}<ol class="sop-steps">${steps}</ol>`
      + foot;
    el.querySelectorAll('button[data-a]').forEach((b) => {
      b.onclick = async () => {
        el.querySelectorAll('button').forEach((x) => { x.disabled = true; });
        const r = await window.butler.sopDraftAct({ sid: tab.sid, slug: d.slug, action: b.dataset.a });
        drawDraft(tab, el, d, r && r.ok ? (b.dataset.a === 'approve' ? 'approved' : 'rejected') : state);
      };
    });
  }

  // pushed from the main process
  window.butler.onSopEvent((d) => {
    const tab = d && tabs.get(d.sid); if (!tab) return;
    if (d.type === 'run' && d.run) toBottom(tab, showRun(tab, d.run));
    else if (d.type === 'list') { const el = addMsgTo(tab, 'system sop-list', '', Date.now()); drawList(tab, el, d.list, d.active, d.homeDir); }
    else if (d.type === 'draft' && d.draft) { const el = cardEl(tab, 'sopDraft', d.draft.slug, 'sop-draft'); drawDraft(tab, el, d.draft, d.state); toBottom(tab, el); }
  });

  // cards from history (handed over by renderer.js's paintHistoryMsg): placeholder synchronously, then fill in the current state asynchronously
  const KINDS = new Set(['sop-card', 'sop-list', 'sop-draft']);
  function owns(m) { return !!(m && m.role === 'system' && KINDS.has(m.kind)); }
  function paint(tab, m) {
    const ts = m.ts != null ? m.ts : null;
    if (m.kind === 'sop-list') { const el = addMsgTo(tab, 'system sop-list', '', ts); drawList(tab, el, m.sopList, m.sopActive); return el; }
    if (m.kind === 'sop-draft') {
      const el = cardEl(tab, 'sopDraft', m.sopDraft, 'sop-draft', ts);
      window.butler.sopDraftGet(tab.sid, m.sopDraft).then((r) => { if (r && r.ok) drawDraft(tab, el, r.draft, r.state); }).catch(() => {});
      return el;
    }
    const el = cardEl(tab, 'sopRun', m.sopRun, 'sop-card', ts);
    bodyOf(el).textContent = m.text || '';
    wire(tab, el);
    window.butler.sopRunGet(tab.sid, m.sopRun).then((r) => { if (r && r.ok) drawRun(tab, el, r.run); }).catch(() => {});
    return el;
  }
  // language change: redraw already-painted cards with their current state
  function redrawAll() {
    for (const tab of tabs.values()) for (const el of tab.chat.querySelectorAll('.msg.sop-card')) if (el._run && !el._skipStep) drawRun(tab, el, el._run);
  }
  window.SopCard = { owns, paint, redrawAll };
})();
