// workbench.js — 工作台(1.3, 作者 12-16): 插件全屏占对话区, 对话收进右边那一竖列。
//
// 进: 常驻板卡片标题栏的 ⛶, 或包写 display:'full' / plugin_open(full=true)(board.js 调 Workbench.full)。
// 进了以后: 中间是插件; 右边一竖列, 最右一条竖标签 —— 对话 · 提醒 · 收藏 · 插件(企业版再挂自己的), 点哪个列里就显示哪个。
// 多标签(作者 12-16 15:17): 已经全屏着再全屏一个 = 多一个标签, 都不卸、不重载(AI 打开一次要时间), 点标签切换。
// 顶上一条控制栏(插件自己的标题栏不出): 第一行 名字 · 卷起/放下(居中) · 退出全屏; 第二行 插件标签(带 ✕ 撤下)。
// 卷起: 插件往上收, 不关; 对话回主区, 控制栏缩成对话区顶上一条。放下 / 交界把手 / 双击那条都能放回来。
// 退出全屏: 所有标签放回常驻板原处。
// 富内容不自动卷起(作者 12-15 原则: 主工作区不跳): 右栏里带表格/图的回复上出「在主区看」, 点了才卷起并滚到那条。
//
// 🔴 卡片一步都不搬 —— 沙箱 iframe 一挪就重载(见 layout.js 头注释)。全屏是给原地的卡片加 position:fixed,
//    坐标跟着 #wbStage 那块占位走; 藏对话 / 藏右栏用 visibility + 宽 0, 不用 display:none(display:none 的祖先会把 fixed 的卡片一起藏掉)。
// 工作台每人格一份: 切到没有全屏插件的人格就是平常的样子, 切回来照旧。
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const body = document.body;
  const shell = $('shell'), center = $('center'), railR = $('railR');
  if (!shell || !center || !railR || !window.layoutUI) return;
  const railBody = railR.querySelector('.rail-body');

  const stageEl = document.createElement('div');
  stageEl.id = 'wbStage';
  shell.insertBefore(stageEl, center);
  const tabsEl = document.createElement('nav');
  tabsEl.id = 'wbTabs';
  shell.appendChild(tabsEl);

  const STRIP = 34;                 // 控制栏第一行高 = 卷起后剩的那条
  const BAR = 68;                   // 放下时控制栏两行
  const COL_MIN = 380;              // 右边一竖列最窄(对话在里面, 太窄气泡没法看)
  const state = new Map();          // sid → { cards: [卡片…], cur: 当前标签的卡片, rolled }
  // 卷帘图标: 上下两道横杠夹着两个箭头, 往上收 / 往下拉
  const svg = (d) => `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  // 图标取自 Lucide(ISC): panel-top-close / panel-top-open / minimize-2 / layout-panel-left / x
  const ico = (d, n = 15) => `<svg viewBox="0 0 24 24" width="${n}" height="${n}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const ICON_UP = ico('<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="m9 16 3-3 3 3"/>');
  const ICON_DOWN = ico('<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="m15 14-3 3-3-3"/>');
  const ICON_EXIT = ico('<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/>', 14);
  const ICON_BENCH = ico('<rect width="7" height="18" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/>', 14);
  const ICON_X = ico('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', 12);
  const ICON_FULL = ico('<rect width="18" height="18" x="3" y="3" rx="2"/>', 14);

  // 控制栏: 两行, 第一行三格(名字 · 卷起放下 · 退出), 第二行标签
  const barEl = document.createElement('div');
  barEl.id = 'wbBar';
  barEl.innerHTML = '<div class="wb-row1"><span class="wb-name"></span><button type="button" class="wb-bbtn wb-roll"></button>'
    + '<button type="button" class="wb-bbtn wb-exit" data-tk="wb_restore"></button></div><div class="wb-row2"></div>';
  document.body.appendChild(barEl);
  const nameEl = barEl.querySelector('.wb-name'), rollBtn = barEl.querySelector('.wb-roll'), exitBtn = barEl.querySelector('.wb-exit'), tabsRow = barEl.querySelector('.wb-row2');
  rollBtn.addEventListener('click', () => { const st = state.get(activeSid); if (st) roll(activeSid, !st.rolled); });
  exitBtn.addEventListener('click', () => exit(activeSid));
  barEl.querySelector('.wb-row1').addEventListener('dblclick', (e) => { const st = state.get(activeSid); if (st && st.rolled && !e.target.closest('button')) roll(activeSid, false); });
  const titleOf = (card) => { const h = card.querySelector('.board-title'); return (h && h.textContent) || card.dataset.slot || ''; };

  function paintBar() {
    const st = state.get(activeSid);
    if (!st) return;
    nameEl.innerHTML = ICON_BENCH;
    const b = document.createElement('b'); b.textContent = st.rolled ? titleOf(st.cur) : t('wb_bar_name');
    nameEl.appendChild(b);
    if (st.cards.length > 1) { const c = document.createElement('span'); c.className = 'wb-cnt'; c.textContent = String(st.cards.length); nameEl.appendChild(c); }
    rollBtn.innerHTML = st.rolled ? ICON_DOWN : ICON_UP;
    rollBtn.append(document.createTextNode(t(st.rolled ? 'wb_unroll_l' : 'wb_roll_l')));
    rollBtn.title = t(st.rolled ? 'wb_unroll' : 'wb_roll');
    exitBtn.innerHTML = ICON_EXIT;
    exitBtn.append(document.createTextNode(t('wb_restore_l')));
    exitBtn.title = t('wb_restore');
    tabsRow.innerHTML = '';
    for (const card of st.cards) {
      const tb = document.createElement('button');
      tb.type = 'button'; tb.className = 'wb-tabb' + (card === st.cur ? ' on' : '');
      const tt = document.createElement('span'); tt.className = 'wb-tt'; tt.textContent = titleOf(card); tb.title = tt.textContent;
      const tx = document.createElement('span'); tx.className = 'wb-tx'; tx.innerHTML = ICON_X; tx.title = t('wb_tab_close');
      tx.addEventListener('click', (e) => { e.stopPropagation(); closeCard(card); });
      tb.append(tt, tx);
      tb.addEventListener('click', () => pick(activeSid, card));
      tabsRow.appendChild(tb);
    }
  }

  // 工作台和对话交界处的把手: 展开时在对话列左边, 点了卷起插件(对话往左铺开); 卷起时在对话区左边, 点了放下插件
  const edgeEl = document.createElement('button');
  edgeEl.type = 'button'; edgeEl.id = 'wbEdge';
  // 对话栏收起贴边时这颗是「恢复对话」: 放回右边的小对话栏; 对话栏在时才是「展开对话」(卷起插件)
  edgeEl.addEventListener('click', () => {
    const st = state.get(activeSid);
    if (!st) return;
    if (!st.rolled && folded()) { localStorage.setItem(COL_FOLD_KEY, '0'); paintFold(false); place(); paintEdge(); return; }
    roll(activeSid, !st.rolled);
  });
  document.body.appendChild(edgeEl);

  // 对话栏左边线上的拖手(12-31 作者): 往左拖变宽, 往右拖变窄, 最窄 COL_LO(默认宽的三分之二), 再往右拖一截就收起成一条窄边;
  // 收起后点一下或往左拖展开。宽度和收起都记在本机, 下次打开照用; 没拖过就跟右栏宽度(夹在 COL_MIN..45%)。
  const COL_KEY = 'wb.col', COL_FOLD_KEY = 'wb.colFold';
  const COL_LO = Math.round(COL_MIN * 2 / 3), COL_STRIP = 12, COL_SNAP = 60;   // 比 COL_LO 再窄 60px 就收起
  const colMax = () => Math.round(window.innerWidth * 0.45);
  const saved = () => Number(localStorage.getItem(COL_KEY)) || 0;
  const folded = () => localStorage.getItem(COL_FOLD_KEY) === '1';
  // 拖着的时候用正在拖的宽度: 宽度一变 #center 的 ResizeObserver 就调 place(), 拿存下的旧值会把它弹回去(12-31 手拖拖不动)
  let dragW = 0;
  const colNow = () => dragW || (folded() ? COL_STRIP
    : saved() ? Math.max(COL_LO, Math.min(saved(), colMax()))
    : Math.max(COL_MIN, Math.min(Number(railR.style.width.replace('px', '')) || 360, colMax())));
  const paintFold = (on) => body.classList.toggle('wb-colfold', !!on);
  const gripEl = document.createElement('div');
  gripEl.id = 'wbColGrip'; gripEl.dataset.tk = 'wb_col_grip'; gripEl.title = t('wb_col_grip');
  document.body.appendChild(gripEl);
  paintFold(folded());
  gripEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault(); gripEl.setPointerCapture(e.pointerId);
    const x0 = e.clientX, wasFold = folded(), w0 = colNow();
    let w = w0, fold = wasFold, moved = false;
    body.classList.add('rail-drag'); gripEl.classList.add('cur');
    const move = (ev) => {
      const raw = w0 + (x0 - ev.clientX);
      if (!moved && Math.abs(raw - w0) < 3) return;
      moved = true;
      fold = raw < COL_LO - COL_SNAP;
      w = fold ? COL_STRIP : Math.round(Math.max(COL_LO, Math.min(colMax(), raw)));
      dragW = w; paintFold(fold); body.style.setProperty('--wb-col', w + 'px');
    };
    const up = () => {
      gripEl.removeEventListener('pointermove', move); gripEl.removeEventListener('pointerup', up); gripEl.removeEventListener('pointercancel', up);
      body.classList.remove('rail-drag'); gripEl.classList.remove('cur');
      if (!moved && wasFold) fold = false;            // 收起时单点 = 展开回上次的宽度
      else if (moved && !fold) localStorage.setItem(COL_KEY, String(w));
      localStorage.setItem(COL_FOLD_KEY, fold ? '1' : '0');
      dragW = 0; paintFold(fold); place(); paintEdge();
    };
    gripEl.addEventListener('pointermove', move); gripEl.addEventListener('pointerup', up); gripEl.addEventListener('pointercancel', up);
  });
  function paintEdge() {
    const st = state.get(activeSid);
    if (!st) return;
    edgeEl.innerHTML = '';
    const back = !st.rolled && folded();
    const ar = document.createElement('span'); ar.className = 'wb-edge-ar'; ar.textContent = st.rolled ? '›' : '‹';
    const l = document.createElement('span'); l.className = 'wb-edge-l'; l.textContent = t(st.rolled ? 'wb_edge_bench' : back ? 'wb_edge_back' : 'wb_edge_chat');
    edgeEl.append(ar, l);
    edgeEl.title = t(st.rolled ? 'wb_unroll' : back ? 'wb_edge_back_tip' : 'wb_roll');
  }
  let tab = 'chat';

  // —— 竖标签 —— key 对右栏里带 data-wb=key 的小节; 'chat' 是对话本身
  const TABS = [];
  //   已有的 key 再 addTab = 只换给了的 label / count(企业版的「提醒」数从它自己的小节数)
  function addTab({ key, label, count, el, after }) {
    const old = TABS.find((x) => x.key === key);
    if (old) { if (label) old.label = label; if (count) old.count = count; }
    else {
      const i = after ? TABS.findIndex((x) => x.key === after) + 1 : TABS.length;
      TABS.splice(i || TABS.length, 0, { key, label, count });
    }
    if (el) el.dataset.wb = key;
    showTab(); paintTabs();
  }
  function assign(el, key) { if (el) el.dataset.wb = key; showTab(); paintTabs(); }
  // 右栏里有哪几节就出哪几个标签(企业版的右栏没有 #remBox, 提醒是它自己的小节, 用 assign 挂过来)
  for (const [id, key] of [['remBox', 'rem'], ['marksBox', 'marks'], ['railBoard', 'plug']]) if ($(id)) $(id).dataset.wb = key;
  const has = (key) => Array.from(railBody.children).some((n) => n.dataset.wb === key);
  TABS.push(
    { key: 'chat', label: () => t('wb_tab_chat') },
    { key: 'rem', label: () => t('wb_tab_rem'), count: () => ($('remN') ? Number($('remN').textContent) || 0 : 0) },
    { key: 'marks', label: () => t('wb_tab_marks'), count: () => (activeSid && window.Marks ? window.Marks.state(activeSid).items.length : 0) },
    { key: 'plug', label: () => t('wb_tab_plug'), count: () => { const c = curSide(); return c ? c.querySelectorAll('.board-card').length : 0; }, hide: () => !curSide() },
  );
  // 当前人格的侧板在不在右栏: 用户自己是上下排时侧板留在对话上方(layout.js 不搬), 「插件」标签就不出
  const curSide = () => { const c = tabs.get(activeSid); return c && c.sideEl && c.sideEl.parentNode === $('railBoard') ? c.sideEl : null; };

  function paintTabs() {
    tabsEl.innerHTML = '';
    const off = (x) => x.key !== 'chat' && ((x.hide && x.hide()) || !has(x.key));
    if (TABS.some((x) => x.key === tab && off(x))) { tab = 'chat'; showTab(); }
    for (const x of TABS) {
      if (off(x)) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'wb-tab' + (x.key === tab ? ' on' : '');
      const lab = typeof x.label === 'function' ? x.label() : x.label;
      const n = x.count ? x.count() : 0;
      b.append(document.createTextNode(lab));
      if (n) { const s = document.createElement('span'); s.className = 'wb-n'; s.textContent = String(n); b.appendChild(s); }
      b.addEventListener('click', () => { tab = x.key; showTab(); paintTabs(); });
      tabsEl.appendChild(b);
    }
  }
  // 右栏里只留当前标签那几节; 藏法同上, 不用 display:none(全屏卡片可能就在侧板里)
  function showTab() {
    body.dataset.wbtab = tab;
    for (const n of railBody.children) n.classList.toggle('wb-hide', !!n.dataset.wb && n.dataset.wb !== tab);
  }

  // —— 卡片标题栏上的键(board.js 每画一次标题栏调一次) ——
  function tools(card, toolsEl) {
    const mk = (cls, txt, key, fn, lk) => {   // lk = 图标后面跟的字(全屏时那几个键太小, 光图标看不出来)
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'board-x ' + cls; b.dataset.tk = key;
      if (txt.startsWith('<svg')) b.innerHTML = txt; else b.textContent = txt;
      if (lk) { const l = document.createElement('span'); l.className = 'wb-kl'; l.dataset.tl = lk; b.append(l); }
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
      return b;
    };
    const sid = () => sidOf(card);
    toolsEl.append(mk('wb-k-full', ICON_FULL, 'wb_full', () => full(card, sid())));
    paintKeys(toolsEl);
  }
  function paintKeys(root) {
    for (const b of root.querySelectorAll('[data-tk]')) b.title = t(b.dataset.tk);
    for (const l of root.querySelectorAll('[data-tl]')) l.textContent = t(l.dataset.tl);
  }
  function sidOf(card) {
    for (const x of tabs.values()) if (x.panel.contains(card) || (x.sideEl && x.sideEl.contains(card))) return x.sid;
    return activeSid;
  }

  // —— 进 / 切 / 卷 / 出 ——
  //   已经全屏着再进一个 = 加一个标签并切过去; 同一张卡再进 = 只切过去
  function full(card, sid) {
    if (!card || !sid) return;
    let st = state.get(sid);
    if (!st) { st = { cards: [], cur: null, rolled: false }; state.set(sid, st); }
    if (!st.cards.includes(card)) st.cards.push(card);
    card.classList.add('wb-full');
    st.cur = card; st.rolled = false;
    tab = 'chat';
    if (sid === activeSid) sync(sid);
  }
  function pick(sid, card) {
    const st = state.get(sid);
    if (!st || !st.cards.includes(card)) return;
    st.cur = card; st.rolled = false;
    if (sid === activeSid) sync(sid);
  }
  function roll(sid, up) {
    const st = state.get(sid);
    if (!st) return;
    st.rolled = !!up;
    if (sid === activeSid) sync(sid);
  }
  function release(card) {
    card.classList.remove('wb-full', 'wb-rolled', 'wb-cur');
    for (const k of ['--wb-x', '--wb-y', '--wb-w', '--wb-h']) card.style.removeProperty(k);
  }
  function exit(sid) {
    const st = state.get(sid);
    if (!st) return;
    state.delete(sid);
    st.cards.forEach(release);
    if (sid === activeSid) sync(sid);
  }
  // 标签上的 ✕ = 卡片自己标题栏的 ✕(撤下, 记「用户关的」); 卡片一离开文档, 下面的 MutationObserver 会收拾标签
  function closeCard(card) {
    const x = card.querySelector('.board-head .board-tools > .board-x:last-child');
    if (x) x.click(); else { const sid = sidOf(card); const st = state.get(sid); if (st) { st.cards = st.cards.filter((c) => c !== card); release(card); sync(sid); } }
  }

  // 按当前人格的状态摆整个窗口。layout.js 的 sync 先调它, 再按 body.wb-open 决定左右排
  function sync(sid) {
    const cur = tabs.get(sid);
    const stick = !!cur && cur.stick !== false;   // 对话列一换宽, 字重新折行, 原来贴着底的就不贴了 —— 换完再贴回去
    let st = state.get(sid);
    if (st) {   // 被 ✕ 撤下的、被别的槽位顶掉的: 出列; 当前那张没了就切到最后一张; 一张不剩就退出
      st.cards = st.cards.filter((c) => c.isConnected && c.classList.contains('wb-full'));
      if (!st.cards.length) { state.delete(sid); st = null; }
      else if (!st.cards.includes(st.cur)) st.cur = st.cards[st.cards.length - 1];
    }
    if (st) for (const c of st.cards) { c.classList.toggle('wb-cur', c === st.cur); c.classList.toggle('wb-rolled', st.rolled); }
    body.classList.toggle('wb', !!st);
    body.classList.toggle('wb-open', !!st && !st.rolled);
    body.classList.toggle('wb-rolled', !!st && st.rolled);
    window.layoutUI.apply();
    // 输入框按新样式重量一次高度: 工作台里至少两行, 量出来的高度会被带到没开工作台的人格(12-17 唐伯虎那格空着一行)
    const inp = document.getElementById('input'); if (inp) inp.dispatchEvent(new Event('input'));
    if (st) { showTab(); paintTabs(); paintBar(); }
    place();
    if (st && !st.rolled) scanPeek();
    if (stick) requestAnimationFrame(() => { cur.chat.scrollTop = cur.chat.scrollHeight; cur._autoTop = cur.chat.scrollTop; });
  }

  // 全屏卡片的位置: 展开时盖住 #wbStage, 卷起时贴在对话区最上面一条
  let refitTimer = null;
  function place() {
    const st = state.get(activeSid);
    if (!st) return;
    const col = colNow();
    body.style.setProperty('--wb-col', col + 'px');
    requestAnimationFrame(() => {
      // 取整: 量出来常带小数(850.5), 插件框按 min-height:100% 撑满后沙箱桥往上取整报 851,
      // 比 .board-body 高出半像素就冒竖滚动条、宽度少 12px, 插件再报高又缩回去 —— 每点一下晃一次(12-18 钱安安)。
      const b = (st.rolled ? center : stageEl).getBoundingClientRect();
      const r = { left: Math.round(b.left), top: Math.round(b.top), width: Math.floor(b.width), height: Math.floor(b.height) };
      const bs = barEl.style;
      bs.setProperty('--wb-x', r.left + 'px'); bs.setProperty('--wb-y', r.top + 'px'); bs.setProperty('--wb-w', r.width + 'px');
      // 放下: 卡片在控制栏两行下面铺满; 卷起: 收到控制栏那一条里、高度 0(CSS 等收完再藏)
      const top = r.top + (st.rolled ? 0 : BAR), h = st.rolled ? 0 : Math.max(0, r.height - BAR);
      for (const card of st.cards) {
        const s = card.style;
        s.setProperty('--wb-x', r.left + 'px'); s.setProperty('--wb-y', top + 'px');
        s.setProperty('--wb-w', r.width + 'px'); s.setProperty('--wb-h', h + 'px');
      }
      // 卡片高度刚变过: 等高度过渡(.22s, workbench.css)走完再让里面的插件框贴合 —— 框还是旧高度的话会多出零头冒滚动条
      clearTimeout(refitTimer);
      refitTimer = setTimeout(() => { for (const card of st.cards) { const sb = card.querySelector('.ui-sandbox'); if (sb && sb._ui && sb._ui.refit) sb._ui.refit(); } }, 260);
      const c = center.getBoundingClientRect();
      edgeEl.style.left = c.left + 'px'; edgeEl.style.top = (c.top + c.height / 2) + 'px';
      const col = (center.offsetWidth ? center : railR).getBoundingClientRect();   // 对话标签看 center, 其它标签那一列是 railR
      gripEl.style.left = (col.left - 3) + 'px'; gripEl.style.top = col.top + 'px'; gripEl.style.height = col.height + 'px';
      paintEdge();
    });
  }
  new ResizeObserver(place).observe(stageEl);
  new ResizeObserver(place).observe(center);

  // ✕ 撤下 / 同槽重钉都会动卡片节点; 全屏那张不在了就退出
  //   对话流式输出时这里一秒触发几十次, 合到一帧里看一次
  let pend = false;
  new MutationObserver(() => {
    if (pend || !body.classList.contains('wb')) return;
    pend = true;
    requestAnimationFrame(() => {
      pend = false;
      const st = state.get(activeSid);
      if (st && st.cards.some((c) => !c.isConnected || !c.classList.contains('wb-full'))) sync(activeSid);
      else if (st && !st.rolled) scanPeek();
    });
  }).observe($('stage'), { childList: true, subtree: true });

  // —— 富内容: 「在主区看」 ——
  const RICH = 'table, svg, .mermaid, .katex-display, .ui-sandbox';   // 图片不算: 点图本来就放大看
  function scanPeek() {
    const cur = tabs.get(activeSid);
    if (!cur) return;
    for (const m of cur.chat.querySelectorAll('.msg.assistant:not(.thinking)')) {
      if (m.querySelector(':scope > .wb-peek') || !m.querySelector(`.msg-body :is(${RICH})`)) continue;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'wb-peek'; b.dataset.tk = 'wb_peek_hint'; b.title = t('wb_peek_hint');
      b.textContent = '⤢ ' + t('wb_peek');
      b.addEventListener('click', () => { roll(activeSid, true); setTimeout(() => m.scrollIntoView({ block: 'start', behavior: 'smooth' }), 260); });
      m.appendChild(b);
    }
  }

  // 数字跟着变: 提醒条数 · 收藏 · 侧板
  if ($('remN')) new MutationObserver(() => { if (body.classList.contains('wb-open')) paintTabs(); }).observe($('remN'), { childList: true, characterData: true, subtree: true });
  if (window.Marks) window.Marks.onChange(() => { if (body.classList.contains('wb-open')) paintTabs(); });
  $('lang').addEventListener('change', () => setTimeout(() => {
    paintTabs(); paintKeys(document); paintEdge(); paintBar();
    for (const b of document.querySelectorAll('.wb-peek')) b.textContent = '⤢ ' + t('wb_peek');
  }, 300));
  window.addEventListener('resize', place);

  // 本文件之前就画好的卡片(启动时)补上键
  for (const n of document.querySelectorAll('.board-card .board-tools')) if (!n.querySelector('[data-tk]')) tools(n.closest('.board-card'), n);

  window.Workbench = { full, roll, exit, sync, tools, addTab, assign, active: () => !!state.get(activeSid) };
  showTab();
})();
