// guard-grants.js — 顶栏模型按钮右边的「授权：<档位> · 已授权 N ▾」(作者 12-25: 档位挂主界面直接调, 头像上的「谨慎」小标记看不出能点, 去掉)。
// 一直显示。点开: 上面三档单选(谨慎 / 默认 / 不问, 说明贴着每一档写), 选了当场生效; 当前模型不在可信名单里时「不问」下面给一句提示, 不拦。
// 下面是在授权卡片上点过「以后这条都允许」存下的规则 —— 目录(写 / 删分开) · 机器 · 数据库 · 脚本(路径 + 内容指纹) · 命令里的代码 ·
// 这样开头的命令(core/guard-grants.js), 每条一个「撤销」(作者 12-23)。人格自己升到谨慎时(cautious_mode)按钮跟着变。
// 数据是 persona.guardLevel / persona.model / persona.grants(personal/main.js personaOf); 选档走 setGuardLevel, 撤销走 guard-revoke(按 id)。
// renderer.js 的 showPersona 每次切标签 / 人格信息更新时调 GuardGrants.show(p)。在 model-switch.js 之后加载: 挂在它的按钮后面。
(function () {
  // style.css 已过行数门禁, 样式跟着组件走(同 model-switch.js)
  const CSS = `
#grantsChip { -webkit-app-region: no-drag; flex: none; margin-left: 6px; white-space: nowrap; cursor: pointer;
  border: 1px solid var(--line); background: var(--panel-2); color: var(--muted); border-radius: 999px; padding: 3px 10px; font-size: 12px; }
#grantsChip:hover { color: var(--text); background: var(--btn-hi); }
#grantsChip.lv-cautious { color: var(--warn); border-color: var(--warn); }
#grantsChip.lv-none { color: var(--danger); }
#grantsChip.hidden { display: none; }
.grants-pop { position: fixed; z-index: 200; min-width: 300px; max-width: 460px; padding: 8px 10px; -webkit-app-region: no-drag;
  background: var(--panel); color: var(--text); border: 1px solid var(--line); border-radius: var(--radius-sm);
  box-shadow: 0 4px 16px rgba(0,0,0,.35); font-size: 12px; }
.grants-head { font-weight: 600; margin: 2px 0 6px; }
.grants-lv { display: flex; gap: 6px; align-items: baseline; padding: 4px 0; cursor: pointer; }
.grants-lv b { flex: none; min-width: 3em; }
.grants-lv span { color: var(--muted); }
.grants-weak { color: var(--warn); margin: 0 0 4px 22px; font-size: 11px; }
.grants-row { display: flex; align-items: center; gap: 6px; padding: 4px 0; border-top: 1px solid var(--line); }
.grants-kind { color: var(--muted); flex: none; }
.grants-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.grants-row button { flex: none; font-size: 11px; padding: 1px 8px; cursor: pointer; }
.grants-note { color: var(--muted); margin-top: 6px; font-size: 11px; }`;
  document.head.appendChild(Object.assign(document.createElement('style'), { textContent: CSS }));

  const anchor = document.getElementById('thinkChip') || document.getElementById('modelChip');
  const chip = Object.assign(document.createElement('button'), { id: 'grantsChip', className: 'hidden' });
  anchor.after(chip);

  const KIND = { dir: 'grants_dir', host: 'grants_host', db: 'grants_db', script: 'grants_script', inline: 'grants_inline', prefix: 'grants_prefix' };
  const CAT = { write: 'grants_cat_write', delete: 'grants_cat_delete', system: 'grants_cat_system' };
  // 档位名和说明跟人格管理同一套字(i18n-guard.js mgr_lv_*), 键名写成字面量给 test-i18n 认
  const LEVELS = () => [['cautious', t('mgr_lv_cautious'), t('mgr_lv_cautious_hint')], ['default', t('mgr_lv_default'), t('mgr_lv_default_hint')], ['none', t('mgr_lv_none'), t('mgr_lv_none_hint')]];
  const lvName = (lv) => (LEVELS().find((x) => x[0] === lv) || LEVELS()[1])[1];
  // 一条规则给人看的名字: 脚本带指纹前几位(内容一改就不算了), 命令里的代码只有指纹; 旧格式(字符串 'dir:/x')也认
  function shown(g) {
    if (typeof g === 'string') { const m = g.match(/^(dir|host|db):(.*)$/) || [null, 'dir', g]; return { id: g, kind: m[1], name: m[2] }; }
    const name = g.kind === 'inline' ? `sha256 ${String(g.value).slice(0, 12)}` : g.kind === 'script' && g.sha ? `${g.value} · ${g.sha.slice(0, 8)}` : g.value;
    return { id: g.id, kind: g.kind, name, cat: g.kind === 'dir' && CAT[g.cat] ? t(CAT[g.cat]) : '' };
  }
  let cur = null;   // 当前人格 { homeDir, level, model, grants }
  let pop = null;
  const close = () => { if (pop) { pop.remove(); pop = null; } };
  document.addEventListener('click', (e) => { if (pop && !pop.contains(e.target) && e.target !== chip) close(); });
  const div = (cls, text) => Object.assign(document.createElement('div'), { className: cls, textContent: text });

  function levelRows(sid) {
    pop.appendChild(div('grants-head', t('grants_lv_head')));
    for (const [lv, name, hint] of LEVELS()) {
      const row = document.createElement('label');
      row.className = 'grants-lv';
      const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'grants-lv', value: lv, checked: cur.level === lv });
      row.append(radio, Object.assign(document.createElement('b'), { textContent: name }), Object.assign(document.createElement('span'), { textContent: hint }));
      radio.addEventListener('change', async () => {
        const r = await window.butler.setGuardLevel(sid, lv);   // 主进程落盘后推一次人格信息, show() 跟着刷按钮
        if (r && r.ok) { cur.level = r.level; paint(); }
      });
      pop.appendChild(row);
      if (lv === 'none' && cur.weak) pop.appendChild(div('grants-weak', t('grants_weak')));
    }
  }
  function grantRows(sid) {
    if (!cur.grants.length) return;
    pop.appendChild(div('grants-head', t('grants_title')));
    for (const g of cur.grants) {
      const v = shown(g);
      const row = document.createElement('div');
      row.className = 'grants-row';
      const kind = Object.assign(document.createElement('span'), { className: 'grants-kind', textContent: `${t(KIND[v.kind] || 'grants_dir')}${v.cat ? ` · ${v.cat}` : ''}` });
      const name = Object.assign(document.createElement('span'), { className: 'grants-name', textContent: v.name, title: v.name });
      const btn = Object.assign(document.createElement('button'), { textContent: t('grants_revoke') });
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await window.butler.guardRevoke(sid, v.id);   // 主进程撤完会推一次人格信息, show() 跟着刷顶栏
        row.remove();
      });
      row.append(kind, name, btn);
      pop.appendChild(row);
    }
    pop.appendChild(div('grants-note', t('grants_note')));
  }
  function open() {
    close();
    if (!cur || !cur.homeDir) return;
    pop = document.createElement('div');
    pop.className = 'grants-pop';
    levelRows(cur.homeDir);
    grantRows(cur.homeDir);
    document.body.appendChild(pop);
    const r = chip.getBoundingClientRect();
    pop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8))}px`;
    pop.style.top = `${r.bottom + 6}px`;
  }
  function paint() {
    const n = cur.grants.length;
    chip.classList.toggle('hidden', !cur.homeDir || !qsOn);   // 跟模型按钮、代理按钮一起受设置里「快捷切换」管
    chip.classList.toggle('lv-cautious', cur.level === 'cautious');
    chip.classList.toggle('lv-none', cur.level === 'none');
    chip.textContent = `${n ? t('grants_chip_n', { lv: lvName(cur.level), n }) : t('grants_chip', { lv: lvName(cur.level) })} ▾`;
    chip.title = t('grants_tip');
  }
  chip.addEventListener('click', (e) => { e.stopPropagation(); if (pop) close(); else open(); });
  let qsOn = true;
  window.butler.getQuickSwitch().then((r) => { qsOn = !!(r && r.on); if (cur) paint(); }).catch(() => {});
  window.butler.onQuickSwitchChanged((d) => { qsOn = !!(d && d.on); if (cur) { if (!qsOn) close(); paint(); } });

  window.GuardGrants = {
    show(p) {
      const grants = p && Array.isArray(p.grants) ? p.grants : [];
      const switched = !cur || cur.homeDir !== (p && p.homeDir);
      if (switched) close();
      const model = (p && p.model) || '';
      cur = { homeDir: (p && p.homeDir) || '', level: (p && p.guardLevel) || 'default', model, grants, weak: switched ? false : !!(cur && cur.weak && cur.model === model) };
      paint();
      if (pop) open();   // 开着弹窗时人格信息变了(撤了一条 / 人格自己升到谨慎): 原地重画
      if (cur.homeDir && window.butler.guardTrusted) {
        const asked = cur;
        window.butler.guardTrusted(model).then((ok) => { if (cur === asked) { cur.weak = !ok; if (pop) open(); } }).catch(() => {});
      }
    },
  };
})();
