// guard-card.js — 聊天里宿主直接画的授权卡片(不经模型, 12-25): 拦下一次调用时, 每段被拦的命令一块 ——
//   类别(写文件 · 删除 · 联网 · 写库 · 改系统设置 · 跑脚本 · 没见过的命令) · 原样的那段命令 · 对象(文件路径点了在访达里定位 —— 不直接打开, 脚本双击可能就跑起来了; 内容卡片上已经给了 · 机器名 · 库文件)
//   · 脚本给内容, 改过的给和上次允许时比的改动 · 「以后都允许」会记成什么 · 人格写在 Bash description 里的一句理由。
//   按钮: 这一次允许 · 以后这条都允许 · 不允许, 点一下就算数(personal/guard-card-ipc.js → core/guard-card.js resolve)。
// 字由主进程随卡片带来(core/guard-labels.js, 跟界面语言), 这里不另备四语。
// 依赖 renderer.js 顶层的 tabs · addMsgTo · bodyOf · maybeScroll; 历史里的经 renderer.js paintHistoryMsg 交来重画。
(function () {
  const css = document.createElement('style');
  css.textContent = '.msg.system.guard-card{align-self:flex-start;max-width:82%;min-width:340px;text-align:left;font-size:13px;color:var(--text);background:var(--panel-2);padding:11px 14px;border-left:3px solid var(--warn);white-space:normal}'
    + '.gc-head{font-weight:600;margin-bottom:4px}.gc-why{color:var(--muted);margin-bottom:8px}'
    + '.gc-seg{border-top:1px solid var(--line);padding:6px 0}.gc-seg:first-of-type{border-top:none}'
    + '.gc-cmd{font-family:var(--mono,monospace);font-size:12px;background:var(--panel);color:var(--text);border:1px solid var(--line);border-radius:4px;padding:3px 6px;overflow-wrap:anywhere;white-space:pre-wrap}'
    + '.gc-need{margin:5px 0 0 2px}.gc-cat{display:inline-block;font-size:11px;padding:0 7px;border-radius:9px;border:1px solid var(--warn);color:var(--warn);margin-right:6px}'
    + '.gc-obj{overflow-wrap:anywhere}.gc-obj a{color:var(--brand);cursor:pointer;text-decoration:underline}.gc-note{color:var(--muted);font-size:12px;margin-left:6px}'
    + '.gc-pre{font-family:var(--mono,monospace);font-size:11.5px;max-height:220px;overflow:auto;background:var(--panel);color:var(--text);border:1px solid var(--line);border-radius:4px;padding:4px 6px;margin:4px 0;white-space:pre}'
    + '.gc-pre .add{color:var(--ok)}.gc-pre .del{color:var(--danger)}.gc-rem{font-size:11.5px;color:var(--muted)}'
    + '.gc-acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px}.gc-acts button{font:inherit;font-size:12px;padding:3px 11px;border-radius:4px;border:1px solid var(--line);background:var(--panel);color:var(--text);cursor:pointer}'
    + '.gc-acts button.go{background:var(--brand);border-color:var(--brand);color:var(--bg)}.gc-acts button:disabled{opacity:.5;cursor:default}'
    + '.gc-st{margin-top:8px;font-size:12px;color:var(--muted)}.gc-st.once,.gc-st.always{color:var(--ok)}.gc-st.deny{color:var(--danger)}';
  document.head.appendChild(css);

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pre = (text, isDiff) => `<div class="gc-pre">${String(text || '').split('\n').map((l) => {
    const cls = isDiff && l.startsWith('+ ') ? 'add' : isDiff && l.startsWith('- ') ? 'del' : '';
    return cls ? `<span class="${cls}">${esc(l)}</span>` : esc(l);
  }).join('\n')}</div>`;

  function toBottom(tab, el) {
    if (!el || el === tab.chat.lastElementChild) return;
    el.remove(); tab.chat.appendChild(el);
    const i = tab.msgEls.indexOf(el); if (i >= 0) tab.msgEls.splice(i, 1); tab.msgEls.push(el);
    maybeScroll(tab);
  }
  function cardEl(tab, id, ts) {
    let el = [...tab.chat.querySelectorAll('.msg.guard-card')].find((x) => x.dataset.guardCard === id);
    if (!el) { el = addMsgTo(tab, 'system guard-card', '', ts); el.dataset.guardCard = id; }
    return el;
  }

  function needHtml(n) {
    const obj = n.path
      ? (n.exists ? `<a data-open="${esc(n.path)}" title="${esc(n.path)}">${esc(n.path)}</a>` : esc(n.path))
      : esc(n.value);
    let body = '';
    if (n.diff) body = pre(n.diff, true);
    else if (n.content) body = pre(n.content, false);
    return `<div class="gc-need"><span class="gc-cat">${esc(n.catLabel)}</span><span class="gc-obj">${obj}</span>${n.note ? `<span class="gc-note">${esc(n.note)}</span>` : ''}`
      + `${body}<div class="gc-rem">${esc(n.remember)}</div></div>`;
  }
  function draw(tab, el, card) {
    const L = card.labels || {};
    el._card = card;
    const live = card.status === 'pending';
    const st = { once: L.st_once, always: L.st_always, deny: L.st_deny, gone: L.st_gone }[card.status] || '';
    bodyOf(el).innerHTML = `<div class="gc-head">🔒 ${esc(L.title)}</div>`
      + `<div class="gc-why">${esc(L.reason)}: ${esc(card.reason || L.no_reason)}</div>`
      + card.items.map((it) => `<div class="gc-seg"><div class="gc-cmd">${esc(it.text)}</div>${it.needs.map(needHtml).join('')}</div>`).join('')
      + (live
        ? `<div class="gc-acts"><button class="go" data-a="once">${esc(L.once)}</button><button data-a="always">${esc(L.always_rule)}</button><button data-a="deny">${esc(L.deny)}</button></div>`
        : `<div class="gc-st ${esc(card.status)}">${esc(st)}</div>`);
    el.querySelectorAll('a[data-open]').forEach((a) => { a.onclick = () => window.butler.openPath(a.dataset.open, true); });
    el.querySelectorAll('button[data-a]').forEach((b) => {
      b.onclick = async () => {
        el.querySelectorAll('button').forEach((x) => { x.disabled = true; });
        let r = null;
        try { r = await window.butler.guardDecide(tab.sid, card.id, b.dataset.a); } catch (_) {}
        if (r && r.card) draw(tab, el, r.card);
        else draw(tab, el, { ...card, status: r && r.error === 'gone' ? 'gone' : card.status });
      };
    });
  }

  // 主进程推来: 新卡 / 同一张又被拦(挪到最下面) / 点过了(就地换状态)
  window.butler.onGuardEvent((d) => {
    const tab = d && tabs.get(d.sid); if (!tab || !d.card) return;
    const el = cardEl(tab, d.card.id, d.card.ts);
    draw(tab, el, d.card);
    if (d.type === 'card') toBottom(tab, el);
  });

  // 历史里的卡: 照存下的状态画; 还没点的问一下运行时, 认不得了(重开过)就按过期画, 按钮作废
  function owns(m) { return !!(m && m.role === 'system' && m.kind === 'guard-card' && m.guardCard); }
  function paint(tab, m) {
    // 历史里的卡要落在它在记录里的位置: 标签刚开、历史还没铺完时实时到的同一张已经画在空聊天区顶上了,
    // 直接复用会把它留在整段历史之上(12-25 dev 测试丙: 卡片落到上方两万多像素处)。先摘掉, 由 addMsgTo 按当前插入点重放
    const old = [...tab.chat.querySelectorAll('.msg.guard-card')].find((x) => x.dataset.guardCard === m.guardCard.id);
    if (old) { old.remove(); const i = tab.msgEls.indexOf(old); if (i >= 0) tab.msgEls.splice(i, 1); }
    const el = cardEl(tab, m.guardCard.id, m.ts != null ? m.ts : null);
    draw(tab, el, m.guardCard);
    if (m.guardCard.status === 'pending') {
      window.butler.guardCardGet(tab.sid, m.guardCard.id)
        .then((r) => draw(tab, el, r && r.ok ? r.card : { ...m.guardCard, status: 'gone' })).catch(() => {});
    }
    return el;
  }
  window.GuardCard = { owns, paint };
})();
