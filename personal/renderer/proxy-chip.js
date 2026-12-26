// proxy-chip.js — 主界面顶栏「代理: 用 / 不用 ▾」: 给当前人格就地切人格级代理(12-25 作者定)。挂在「授权」按钮右边,
// 跟模型按钮、授权按钮一起受设置里「快捷切换」开关管(settings.quickSwitch, personal/theme-ipc.js)。
// 两档单选 + 一句「现在实际怎么走」(proxy-row.js 现算, 跟人格管理那一行同一句); 选了走 update-persona, 主进程拆流, 下一句话生效。
// 系统设置里代理没开(总开关关, 或选了系统代理但系统没开)时按钮不显示 —— 那时选什么都不起作用(作者 12-25 定);
// 设置一保存主进程就推 proxy-changed, 按钮当场出现/消失。renderer.js 的 showPersona 调 ProxyChip.show(p)。
(function () {
  const CSS = `
#proxyChip { -webkit-app-region: no-drag; flex: none; margin-left: 6px; white-space: nowrap; cursor: pointer;
  border: 1px solid var(--line); background: var(--panel-2); color: var(--muted); border-radius: 999px; padding: 3px 10px; font-size: 12px; }
#proxyChip:hover { color: var(--text); background: var(--btn-hi); }
#proxyChip.hidden { display: none; }
.px-pop { position: fixed; z-index: 50; width: 280px; padding: 12px; display: flex; flex-direction: column; gap: 8px;
  background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius-sm); box-shadow: 0 6px 24px rgba(0,0,0,.18); font-size: 13px; }
.px-pop label { display: flex; align-items: center; gap: 6px; cursor: pointer; }
.px-pop .px-note { font-size: 12px; color: var(--muted); line-height: 1.5; }`;
  document.head.appendChild(Object.assign(document.createElement('style'), { textContent: CSS }));
  const chip = Object.assign(document.createElement('button'), { id: 'proxyChip', className: 'hidden' });
  const anchor = document.getElementById('grantsChip') || document.getElementById('modelChip');
  if (anchor) anchor.after(chip);
  let cur = null, enabled = true, pop = null;
  const PR = () => window.ProxyRow;

  function paint() {
    const show = !!(cur && enabled && PR() && PR().masterOn());
    chip.classList.toggle('hidden', !show);
    if (!show) { close(); return; }
    chip.textContent = `${t(cur.useProxy === false ? 'px_chip_off' : 'px_chip_on')} ▾`;
    chip.title = PR().stateText(cur.useProxy, t);
  }
  function close() { if (pop) { pop.remove(); pop = null; } }
  function open() {
    close();
    const use = cur.useProxy !== false;
    pop = Object.assign(document.createElement('div'), { className: 'px-pop' });
    pop.innerHTML = `<label><input type="radio" name="px-chip" value="1" ${use ? 'checked' : ''}> ${t('px_row_use')}</label>`
      + `<label><input type="radio" name="px-chip" value="0" ${use ? '' : 'checked'}> ${t('px_row_nouse')}</label><div class="px-note"></div>`;
    const note = pop.querySelector('.px-note');
    note.textContent = PR().stateText(cur.useProxy, t);
    document.body.appendChild(pop);
    const r = chip.getBoundingClientRect();
    pop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8))}px`;
    pop.style.top = `${r.bottom + 6}px`;
    for (const radio of pop.querySelectorAll('input')) radio.addEventListener('change', async () => {
      const useProxy = radio.value === '1';
      const list = await window.butler.listPersonas().catch(() => null);
      const p = ((list && list.personas) || []).find((x) => x.homeDir === cur.homeDir);
      if (!p) return;
      const res = await window.butler.updatePersona(p.id, { useProxy }).catch(() => null);
      if (!res || !res.ok) { note.textContent = t('mgr_save_failed') + ((res && res.error) || ''); return; }
      cur = { ...cur, useProxy };
      note.textContent = `${PR().stateText(useProxy, t)} · ${t('px_chip_applied')}`;
      paint();
    });
  }
  chip.addEventListener('click', async (e) => { e.stopPropagation(); if (pop) { close(); return; } await PR().refresh(); paint(); open(); });
  document.addEventListener('mousedown', (e) => { if (pop && !pop.contains(e.target) && e.target !== chip) close(); });
  document.addEventListener('keydown', (e) => { if (pop && e.key === 'Escape') close(); });
  if (PR() && PR().onChange) PR().onChange(paint);
  window.butler.getQuickSwitch().then((r) => { enabled = !!(r && r.on); paint(); }).catch(() => {});
  window.butler.onQuickSwitchChanged((d) => { enabled = !!(d && d.on); paint(); });
  window.butler.onLocaleChanged && window.butler.onLocaleChanged(() => setTimeout(paint, 0));

  window.ProxyChip = {
    async show(p) {
      if (!p || !cur || cur.homeDir !== p.homeDir) close();
      cur = p ? { homeDir: p.homeDir, useProxy: p.useProxy !== false } : null;
      if (PR()) await PR().refresh();
      paint();
    },
  };
})();
