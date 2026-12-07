// model-limits-ui.js — 人格编辑面板「AI」页的两行: 思考开关 · 上下文上限。manager.js 拼面板时插 rowsHtml, 绑定后拿 patch/save。
//
// 思考开关露不露靠实测(主进程 thinking-probe, 按凭据 + 型号缓存): 参数扳不动的、cc 引擎、新一代 Claude 一律不露(作者 12-02 定)。
// 勾选框表示「这个人格现在想不想」: 跟渠道默认一样就不存(= 跟随默认), 反过来才存 thinking: on/off + 实测出的写法。
// 上下文上限写进 models/windows.json 的「凭据名 → 型号」, 同凭据同型号的人格共用; 留空 = 删掉, 回到自动判定。
(() => {
  const SRC = { 1: 'ml_src_certain', 2: 'ml_src_cli', 3: 'ml_src_cli', 4: 'ml_src_guess', 5: 'ml_src_default' };   // core/agent/util.js W_TIER
  const fmt = (n) => (!(n > 0) ? '' : n % 1e6 === 0 ? `${n / 1e6}M` : n % 1e3 === 0 ? `${n / 1e3}K` : String(n));
  // 与 core/window-limit.js parseTokens 同口径, 只用来在保存前拦住写错的
  const valid = (s) => { const v = String(s || '').trim().replace(/[\s,_]/g, ''); return !v || /^\d+(\.\d+)?[kKmM]?[bB]?$/.test(v); };

  function rowsHtml(p, t, esc) {
    return `
    <div class="e-line e-think-line" style="display:none"><label>${esc(t('ml_think'))}</label>
      <div>
        <label style="font-weight:normal"><input type="checkbox" class="e-think"> ${esc(t('ml_think_toggle'))}</label>
        <button type="button" class="m-btn e-think-recheck" style="margin-left:8px">${esc(t('ml_think_recheck'))}</button>
        <div class="e-dir-note e-think-note"></div>
      </div>
    </div>
    <div class="e-line"><label>${esc(t('ml_limit'))}</label>
      <div>
        <input class="e-wlimit" placeholder="${esc(t('ml_limit_ph'))}" style="width:220px"/>
        <div class="e-dir-note e-wlimit-now"></div>
        <div class="e-dir-note">${esc(t('ml_limit_hint'))}</div>
      </div>
    </div>`;
  }

  // access() → { accessMode, credentialId, model }: 表单上此刻选的那套(还没保存)
  function bind(panel, p, t, access) {
    const line = panel.querySelector('.e-think-line');
    const box = panel.querySelector('.e-think');
    const note = panel.querySelector('.e-think-note');
    const recheck = panel.querySelector('.e-think-recheck');
    const lim = panel.querySelector('.e-wlimit');
    const now = panel.querySelector('.e-wlimit-now');
    let probe = null; let seq = 0; let limitOrig = ''; let last = '';
    const isSaved = (a) => a.model === (p.model || '') && a.accessMode === (p.accessMode === 'api' ? 'api' : 'subscription') && (a.accessMode !== 'api' || a.credentialId === (p.credentialId || ''));

    async function runProbe(force) {
      const a = access(); const my = ++seq;
      if (a.accessMode !== 'api' || !a.model) { probe = { ok: true, show: false }; line.style.display = 'none'; return; }
      line.style.display = ''; box.disabled = true; recheck.hidden = true; note.textContent = t('ml_think_checking');
      const r = await window.butler.thinkingProbe({ ...a, force });
      if (my !== seq) return;   // 等的时候他又换了型号, 这次的结果作废
      probe = r;
      // 测不出(请求出错 / 网关回空): 开关灰着、留「重新检测」, 人格按服务端默认跑(保存时清掉旧设置, 不发参数)。作者 12-02
      if (!r.ok) { box.checked = false; note.textContent = t('ml_think_failed'); recheck.hidden = false; return; }
      if (!r.show) { line.style.display = 'none'; return; }
      const mode = isSaved(a) ? p.thinking : '';   // 换了型号就不沿用旧型号上的选择
      box.checked = mode ? mode === 'on' : r.default === 'on';
      box.disabled = false; recheck.hidden = false;
      note.textContent = t(r.default === 'on' ? 'ml_think_default_on' : 'ml_think_default_off');
    }

    async function loadLimit() {
      const a = access();
      const r = await window.butler.windowLimitGet({ ...a, homeDir: p.homeDir });
      lim.value = r.text || ''; limitOrig = lim.value;
      const e = isSaved(a) && r.effective;   // 生效值是在跑的会话的, 表单换了型号时它不代表新型号
      now.textContent = e ? t('ml_limit_now', { v: fmt(e.window), src: t(SRC[e.tier] || 'ml_src_default') }) : '';
    }

    recheck.addEventListener('click', () => runProbe(true));
    lim.addEventListener('input', () => { lim.style.outline = valid(lim.value) ? '' : '1px solid var(--danger, #d33)'; });

    return {
      // 型号清单刷新完 / 换了接入方式、key、型号之后调: 同一套不重复跑
      refresh() {
        const k = JSON.stringify(access());
        if (k === last) return;
        last = k; runProbe(false); loadLimit();
      },
      valid: () => valid(lim.value),
      patch() {
        if (!probe) return {};   // 面板没展开过、没测: 不动存着的
        let want = ''; let style = '';   // 测不出来 / 扳不动 → 回到服务端默认, 不发参数
        if (probe.ok && probe.show) {
          const m = box.checked ? 'on' : 'off';
          if (m !== probe.default) { want = m; style = probe.style; }
        }
        return want === (p.thinking || '') && style === (p.thinkingStyle || '') ? {} : { thinking: want, thinkingStyle: style };
      },
      async saveLimit() {
        if (lim.value.trim() === limitOrig) return { ok: true, changed: false };
        const r = await window.butler.windowLimitSet({ ...access(), value: lim.value, homeDir: p.homeDir });
        if (r.ok) { limitOrig = r.text || ''; lim.value = limitOrig; }
        return { ...r, changed: true };
      },
    };
  }

  window.ModelLimits = { rowsHtml, bind, fmt };
})();
