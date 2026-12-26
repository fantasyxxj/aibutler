// proxy-row.js — 人格级「网络代理: 用 / 不用」(12-25 作者定两档)。人格管理编辑面板一行 + 主界面快捷切换里一个按钮共用这里。
// 系统设置里的网络代理是总开关(personal/proxy.js): 关着(或选了系统代理但系统没开)时所有人格都直连, 这一行变灰只说明原因;
// 开着时人格可以选不用。存为登记簿 useProxy(缺省 = 用), 改了由主进程拆流, 下一句话按新设置建(personal/main.js update-persona)。
// 「现在实际怎么走」那句按总开关此刻的状态 + 这个人格的选择现算, 不靠猜。文案 px_row_* 在 personal/i18n-proxy.js。
(function () {
  let _px = null;   // getSettings()._proxy: { on, mode, url, system:{ url, socks } }
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  async function refresh() {
    try { const s = await window.butler.getSettings(); _px = (s && s._proxy) || null; } catch (_) { _px = null; }
    return _px;
  }
  const masterOn = () => !!(_px && _px.on);
  // 这个人格此刻实际走不走代理那句
  function stateText(useProxy, t) {
    const p = _px || {};
    if (!p.on) return t(p.mode === 'system' ? (p.system && p.system.socks ? 'px_row_master_socks' : 'px_row_master_sysnone') : 'px_row_master_off');
    return useProxy === false ? t('px_row_now_direct') : t('px_row_now_proxy', { url: p.url || '' });
  }
  function html(p, t) {
    const on = p.useProxy !== false, dis = masterOn() ? '' : 'disabled', id = esc(p.id);
    return `<div class="e-line"><label>${esc(t('px_row_label'))}</label><div>`
      + `<label style="font-weight:normal${dis ? ';opacity:.45' : ''}"><input type="radio" name="px-${id}" class="e-px-on" ${on ? 'checked' : ''} ${dis}> ${esc(t('px_row_use'))}</label>`
      + `<label style="font-weight:normal;margin-left:12px${dis ? ';opacity:.45' : ''}"><input type="radio" name="px-${id}" class="e-px-off" ${on ? '' : 'checked'} ${dis}> ${esc(t('px_row_nouse'))}</label>`
      + `<div class="e-dir-note e-px-state">${esc(stateText(p.useProxy, t))}</div></div></div>`;
  }
  // 保存时: 选择变了才进 patch; 单选一动就刷新下面那句
  function bind(panel, p, t) {
    const note = panel.querySelector('.e-px-state'), off = panel.querySelector('.e-px-off');
    if (!note || !off) return;
    for (const r of panel.querySelectorAll('.e-px-on, .e-px-off')) r.addEventListener('change', () => { note.textContent = stateText(!off.checked, t); });
  }
  function read(panel, p, patch) {
    const off = panel.querySelector('.e-px-off');
    if (!off || off.disabled) return;
    const use = !off.checked;
    if (use !== (p.useProxy !== false)) patch.useProxy = use;
  }
  // 主进程推来的新状态: 存下再通知订阅者(顶栏按钮当场出现/消失)
  const subs = [];
  const onChange = (f) => subs.push(f);
  if (window.butler.onProxyChanged) window.butler.onProxyChanged((d) => { _px = d || null; for (const f of subs) { try { f(); } catch (_) {} } });
  window.ProxyRow = { refresh, html, bind, read, stateText, masterOn, onChange };
  refresh();
})();
