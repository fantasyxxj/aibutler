// export-picker.js — 管理窗「导出人格」的选择窗(主进程口见 personal/persona-export-ipc.js)。
//
// 作者 12-16 定的样子:
//   · 一打开就列出第一层的目录和文件, 不等体积 —— 大目录(50 万个文件)统计要好一阵
//   · 体积在后台逐项算, 算好一行填一行; 填没填都不挡勾选、不挡导出
//   · 记忆和人格本身固定导出, 不给取消; 其他资料默认不勾
//   · 名字可点, 直接在系统文件管理器里打开, 用户想自己拷走也行
//   · 总量不设上限, 超过一卷(2GB)自动分成几个文件
(() => {
  const fmt = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB`
    : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const join = (dir, rel) => { const sep = dir.includes('\\') ? '\\' : '/'; return dir.replace(/[\\/]+$/, '') + sep + rel.split('/').join(sep); };

  let listener = null, hooked = false;
  const hook = () => { if (!hooked) { window.butler.onExportEvent((kind, d) => { if (listener) listener(kind, d); }); hooked = true; } };

  async function open(p, { t, toast }) {
    hook();
    const r = await window.butler.exportChoices(p.id);
    if (!r || !r.ok) { toast(t('mgr_export_failed') + ((r && r.error) || '')); return; }
    const sizes = new Map(), sizeEls = new Map(), picked = new Set(), boxes = [];
    let busy = false;

    const ov = el('div', 'ex-overlay');
    const card = el('div', 'dialog-card ex-card');
    ov.appendChild(card);
    card.appendChild(el('div', 'ex-title', t('ex_title', { name: r.name || p.name })));

    const row = (name, isDir, fixed) => {
      const li = el('label', 'ex-row');
      if (fixed) li.appendChild(el('span', 'ex-fixed', '✓'));
      else {
        const cb = el('input'); cb.type = 'checkbox';
        cb.onchange = () => { if (cb.checked) picked.add(name); else picked.delete(name); total(); };
        boxes.push(cb); li.appendChild(cb);
      }
      const a = el('a', 'ex-name', isDir ? `${name}/` : name);
      a.href = '#'; a.title = t('ex_open');
      // 点名字是打开目录, 不是勾选 —— 别让 label 把这一下转成勾选
      a.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); window.butler.openPath(join(r.homeDir, name), !isDir); };
      li.appendChild(a);
      const sz = el('span', 'ex-size', t('ex_sizing'));
      sizeEls.set(name, sz); li.appendChild(sz);
      return li;
    };

    card.appendChild(el('div', 'ex-sec', t('ex_core')));
    card.appendChild(el('div', 'ex-hint', t('ex_core_hint')));
    const coreList = el('div', 'ex-list');
    for (const c of r.core) coreList.appendChild(row(c.name, c.isDir, true));
    card.appendChild(coreList);

    card.appendChild(el('div', 'ex-sec', t('ex_optional')));
    card.appendChild(el('div', 'ex-hint', r.optional.length ? t('ex_optional_hint') : t('ex_optional_none')));
    const optList = el('div', 'ex-list ex-scroll');
    for (const o of r.optional) optList.appendChild(row(o.name, o.isDir, false));
    if (r.optional.length) card.appendChild(optList);

    // 合计、提示、报错都在清单下面, 不挤动上面的清单
    const totalEl = el('div', 'ex-total');
    const note = el('div', 'ex-hint', t('ex_volume_note'));
    const status = el('div', 'ex-status');
    const foot = el('div', 'ex-foot');
    const cancel = el('button', 'm-btn', t('ex_cancel'));
    const go = el('button', 'm-btn primary', t('ex_go'));
    foot.append(cancel, go);
    card.append(totalEl, note, status, foot);

    function total() {
      const want = [...r.core.map((c) => c.name), ...picked];
      const known = want.filter((n) => sizes.has(n));
      const sum = known.reduce((s, n) => s + sizes.get(n), 0);
      const pending = want.length - known.length;
      totalEl.textContent = pending ? t('ex_total_pending', { size: fmt(sum), n: pending }) : t('ex_total', { size: fmt(sum) });
    }
    const startSizing = () => {
      const names = [...r.core, ...r.optional].map((o) => o.name).filter((n) => !sizes.has(n));
      if (names.length) window.butler.exportSizes(p.id, names);
    };
    const close = () => {
      if (busy) return;
      listener = null; window.butler.exportSizesStop();
      document.removeEventListener('keydown', onKey); ov.remove();
    };
    const onKey = (ev) => { if (ev.key === 'Escape') close(); };
    const lock = (on) => { busy = on; go.disabled = on; cancel.disabled = on; boxes.forEach((b) => { b.disabled = on; }); };

    listener = (kind, d) => {
      if (!d || d.id !== p.id) return;
      if (kind === 'size') { sizes.set(d.name, d.size); const s = sizeEls.get(d.name); if (s) s.textContent = fmt(d.size); total(); }
      if (kind === 'progress' && d.total) {
        status.textContent = t('ex_progress', { pct: Math.floor((d.done / d.total) * 100), done: fmt(d.done), total: fmt(d.total) });
      }
    };

    cancel.onclick = close;
    ov.onclick = (ev) => { if (ev.target === ov) close(); };
    document.addEventListener('keydown', onKey);
    go.onclick = async () => {
      lock(true); status.textContent = ''; status.classList.remove('err');
      let r2;
      try { r2 = await window.butler.exportPersona(p.id, [...picked]); }
      catch (e) { r2 = { ok: false, error: String((e && e.message) || e) }; }
      lock(false);
      if (r2.canceled) { startSizing(); return; }
      if (!r2.ok) { status.textContent = t('mgr_export_failed') + (r2.error || ''); status.classList.add('err'); startSizing(); return; }
      close();
      const done = r2.volumes > 1 ? t('ex_done_vols', { size: fmt(r2.size), n: r2.volumes }) : t('ex_done', { size: fmt(r2.size) });
      // 摘掉了凭据就得说出来, 否则用户在新机器上会对着一个"看起来导成功了却连不上 TG"的人格发懵
      toast(r2.stripped && r2.stripped.length ? `${done}。${t('ex_stripped', { list: r2.stripped.join(', ') })}` : done);
    };

    document.body.appendChild(ov);
    total();
    startSizing();
  }

  // 导入进度: 大包要解一阵, 期间用 toast 报百分比
  function watchImport({ t, toast }) {
    hook();
    const prev = listener;
    listener = (kind, d) => {
      if (kind === 'import' && d && d.total) toast(t('im_progress', { pct: Math.floor((d.done / d.total) * 100) }));
      else if (prev) prev(kind, d);
    };
    return () => { listener = prev; };
  }

  window.ExportPicker = { open, watchImport };
})();
