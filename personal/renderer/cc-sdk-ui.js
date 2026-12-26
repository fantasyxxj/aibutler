// cc-sdk-ui.js — 系统设置里的「Claude 订阅」区块(给有订阅的人的彩蛋)。
// 跟 settings-ui.js 同页加载, 直接用它的 t() / toast() / applyStrings()。下载与存放见 core/cc-sdk-install.js。
// 开启 / 关闭都要重启才算数, 所以状态分「开没开」(enabled)和「这次启动加载了没有」(ccAvailable)两层。
// 关闭和删除分开: 关闭后再单独问删不删下载的文件, 用户确认才删(作者 2026-11-05 定)。
// 登录等浏览器期间: 别的按钮收起, 只给「重新打开登录页」(停掉这次再弹一次浏览器)和「取消」(回到点之前)。

const CC = {
  form: document.getElementById('cc-form'),
  hint: document.querySelector('#cc-form [data-i18n="sys_cc_hint"]'),
  state: document.getElementById('cc-state'),
  on: document.getElementById('cc-on'),
  off: document.getElementById('cc-off'),
  login: document.getElementById('cc-login'),
  relaunch: document.getElementById('cc-relaunch'),
  reopen: document.getElementById('cc-reopen'),
  cancel: document.getElementById('cc-cancel'),
  subtok: document.getElementById('st-form'),
};
let _ccLast = null;
let _ccProg = null;   // 正在下载时的进度文案
let _ccWaiting = false;   // 登录在等浏览器
let _ccErr = '';   // 上次登录失败的原因 + 修法(主进程 call-errors.js 翻好的), 常驻在状态行, 下次点登录或登上了就清

function ccRender(d) {
  if (d) _ccLast = d;
  const s = _ccLast; if (!s) return;
  // 订阅长效 token 只对能跑订阅的这次启动有意义
  CC.subtok.style.display = s.loaded ? '' : 'none';
  // 包里自带 SDK(正式包 · dev)时没有开/关/下载这回事, 但登录 / 重新登录(换号)照样要有入口
  const own = !s.applicable;
  if (own && !s.loaded) { CC.form.style.display = 'none'; return; }
  CC.form.style.display = '';
  // 提示讲的是下载, 自带包用不上; 连同它下面那格占位一起藏, 两列 grid 才不错位(状态行紧跟标签)
  for (const el of [CC.hint, CC.hint.nextElementSibling]) el.style.display = own ? 'none' : '';
  let key, btn;
  if (s.installing || _ccProg) { key = null; btn = null; }
  else if (own) { /* 直接落到下面的登录态 */ }
  else if (s.enabled && !s.loaded) { key = 'sys_cc_need_relaunch'; btn = CC.relaunch; }
  else if (!s.enabled && s.loaded) { key = 'sys_cc_removed_relaunch'; btn = CC.relaunch; }
  else if (!s.enabled) { key = s.installed ? 'sys_cc_state_off_kept' : 'sys_cc_state_off'; btn = CC.on; }
  if (key === undefined) {
    if (!s.loggedIn) { key = 'sys_cc_state_need_login'; btn = CC.login; }
    else { key = 'sys_cc_state_ready'; btn = CC.login; }   // 已登录也给入口: 换号、凭证坏了自己重登
  }
  // 同一个按钮, 没登录叫「登录 Claude」, 登录了叫「重新登录」; 改 data-i18n 让切语言时也跟着对
  CC.login.dataset.i18n = s.loggedIn ? 'relogin' : 'sys_cc_login';
  CC.login.textContent = t(CC.login.dataset.i18n);
  CC.login.classList.toggle('primary', !s.loggedIn);
  CC.state.textContent = key ? t(key, { version: s.version }) : (_ccProg || t('sys_cc_downloading', { pct: 0 }));
  if (s.loggedIn && _ccErr && !_ccWaiting) _ccErr = '';
  CC.state.style.color = _ccErr && !_ccWaiting ? 'var(--danger)' : '';
  if (_ccErr && !_ccWaiting) CC.state.textContent = _ccErr;
  if (_ccWaiting) { CC.state.textContent = t('relogin_browser'); btn = null; }
  for (const b of [CC.on, CC.login, CC.relaunch]) b.style.display = b === btn ? '' : 'none';
  for (const b of [CC.reopen, CC.cancel]) b.style.display = _ccWaiting ? '' : 'none';
  CC.off.style.display = s.enabled && !s.installing && !_ccProg && !_ccWaiting ? '' : 'none';
}

async function ccRefresh() {
  try {
    const [st, cred] = await Promise.all([window.butler.ccSdkStatus(), window.butler.listCredentials()]);
    ccRender({ ...st, loaded: !(cred && cred.ccAvailable === false), loggedIn: !!(cred && cred.subLoggedIn) });
  } catch (e) { console.error('[settings] ccSdkStatus failed:', e && e.message); }
}

window.butler.onCcSdkProgress((p) => {
  _ccProg = p.step === 'extract' ? t('sys_cc_extracting') : t('sys_cc_downloading', { pct: p.step === 'bin' ? 10 + Math.floor(p.pct * 0.9) : Math.floor(p.pct * 0.1) });
  CC.state.textContent = _ccProg;
});

CC.on.addEventListener('click', async () => {
  // 文件还留着(之前关过没删)就不用再下载, 也不用再弹条款
  if (!(_ccLast && _ccLast.installed) && !confirm(t('sys_cc_confirm'))) return;
  _ccProg = t('sys_cc_downloading', { pct: 0 }); ccRender();
  const r = await window.butler.ccSdkInstall();
  _ccProg = null;
  if (!r || !r.ok) toast(t('sys_cc_failed', { err: (r && r.error) || '' }));
  ccRefresh();
});

CC.off.addEventListener('click', async () => {
  if (!confirm(t('sys_cc_off_confirm'))) return;
  const deleteFiles = confirm(t('sys_cc_delete_confirm'));
  const r = await window.butler.ccSdkDisable({ deleteFiles });
  if (!r || !r.ok) toast(t('sys_cc_failed', { err: (r && r.error) || '' }));
  ccRefresh();
});

CC.relaunch.addEventListener('click', () => window.butler.ccSdkRelaunch());

CC.login.addEventListener('click', async () => {
  _ccWaiting = true; _ccErr = ''; ccRender();
  const r = await window.butler.relogin().catch((e) => ({ ok: false, error: String((e && e.message) || e) }));
  _ccWaiting = false;
  if (!r || (!r.ok && r.error !== 'cancelled')) _ccErr = (r && r.why) || t('relogin_failed', { err: (r && r.error) || '' });
  ccRender();
  ccRefresh();
});
CC.reopen.addEventListener('click', () => window.butler.claudeLoginReopen().catch(() => {}));
CC.cancel.addEventListener('click', () => window.butler.claudeLoginCancel().catch(() => {}));

window.butler.onLocaleChanged && window.butler.onLocaleChanged(() => ccRender());
(async () => {
  // 状态条是 t() 拼的: 先确保文案到了再画
  try { applyStrings(await window.butler.getLocale()); } catch (_) {}
  ccRefresh();
})();
