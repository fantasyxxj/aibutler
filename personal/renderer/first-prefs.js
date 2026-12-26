// first-prefs.js — 首启那一屏接上 AI 之后展开的「常用设置(可选)」(1.3, 作者定的设计)。
//
// 四项, 每项两三个按钮, 跳过(直接点「开始使用」)就按预选的来:
//   版式 左右 / 上下 → settings.defaultLayout(没切过布局的人格按它排, side-state.js)
//   显示工具调用 显示 / 不显示 → settings.showToolCalls(tool-rows.js)
//   顶栏快速切换模型 显示 / 隐藏 → settings.quickModelSwitch(model-switch.js)
//   外观 浅色 / 深色 / 跟随系统 → settings.theme(theme-ipc.js), 点了当场换, 看得见效果
// 预选(左右 · 不显示 · 隐藏 · 跟随系统)与全局默认一致: 版式左右, 工具调用与快速切换藏着(作者 12-15 定)。
// 系统设置「通用」里是同一组 key, 以后随时能改。
//
// 契约: window.FirstPrefs.create(host, s) → { paint, commit }。s(key) 取界面文案(empty-state.js 的 st,
// 字典在 personal/i18n-prefs.js 与 i18n-theme.js)。单开文件: empty-state.js 已顶到 500 行。
'use strict';

(() => {
  const CSS = `
#emptyState .es-prefs{margin-top:18px;padding-top:14px;border-top:1px solid var(--line)}
#emptyState .es-prefs[hidden]{display:none}
#emptyState .fp-h{font-weight:600;font-size:14px;margin-bottom:4px}
#emptyState .fp-lede{font-size:12px;color:var(--muted);line-height:1.5;margin:0 0 10px}
#emptyState .fp-grid{display:grid;grid-template-columns:auto 1fr;gap:8px 14px;align-items:center;font-size:13px}
#emptyState .fp-seg{display:inline-flex;justify-self:start;border:1px solid var(--btn-line);border-radius:6px;overflow:hidden}
#emptyState .fp-seg button{border:0;border-radius:0;background:var(--btn);color:var(--text-2);padding:5px 14px}
#emptyState .fp-seg button+button{border-left:1px solid var(--btn-line)}
#emptyState .fp-seg button.on{background:var(--brand);color:#fff}
`;
  // [设置项, 文案 key, [[值, 文案 key]…]]; 顺序 = 屏上的顺序
  const ROWS = [
    ['layout', 'fp_layout', [['lr', 'fp_layout_lr'], ['tb', 'fp_layout_tb']]],
    ['tools', 'fp_tools', [[true, 'fp_show'], [false, 'fp_hide']]],
    ['qs', 'fp_qs', [[true, 'fp_show'], [false, 'fp_qs_hide']]],
    ['theme', 'sys_theme', [['light', 'sys_theme_light'], ['dark', 'sys_theme_dark'], ['system', 'sys_theme_system']]],
  ];

  function create(host, s) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    const v = { layout: 'lr', tools: false, qs: true, theme: 'system' };   // qs: 顶栏快捷切换(模型 · 授权 · 代理)默认显示
    window.butler.getTheme().then((r) => { if (r && r.theme) { v.theme = r.theme; mark(); } }).catch(() => {});

    const el = (tag, cls) => { const n = document.createElement(tag); if (cls) n.className = cls; return n; };
    const head = el('div', 'fp-h'), lede = el('p', 'fp-lede'), grid = el('div', 'fp-grid');
    const labels = [];
    for (const [k, lk, opts] of ROWS) {
      const lab = el('span'); lab.dataset.k = lk; labels.push(lab);
      const seg = el('span', 'fp-seg'); seg.dataset.k = k;
      for (const [val, ok] of opts) {
        const b = el('button'); b.type = 'button'; b.dataset.k = ok; b.dataset.v = JSON.stringify(val); labels.push(b);
        b.addEventListener('click', () => {
          v[k] = val; mark();
          if (k === 'theme') window.butler.setTheme(val).catch(() => {});   // 外观当场换, 别的到「开始使用」才落盘
        });
        seg.appendChild(b);
      }
      grid.append(lab, seg);
    }
    host.append(head, lede, grid);

    function mark() {
      for (const seg of grid.querySelectorAll('.fp-seg')) {
        for (const b of seg.children) b.classList.toggle('on', b.dataset.v === JSON.stringify(v[seg.dataset.k]));
      }
    }
    let painted = '';
    function paint() {   // 2 秒一次的轮询也会调, 文案没变就不碰 DOM
      const sig = s('fp_title');
      if (sig === painted) return;
      painted = sig;
      head.textContent = sig; lede.textContent = s('fp_lede');
      for (const n of labels) n.textContent = s(n.dataset.k);
    }
    // 四样一起落盘; 失败不拦人(都是以后在系统设置里能改的东西)
    async function commit() {
      await Promise.all([
        window.butler.setDefaultLayout(v.layout), window.butler.setToolRows(v.tools),
        window.butler.setQuickSwitch(v.qs), window.butler.setTheme(v.theme),
      ].map((p) => Promise.resolve(p).catch(() => null)));
    }
    paint(); mark();
    return { paint, commit, values: () => ({ ...v }) };
  }

  window.FirstPrefs = { create };
})();
