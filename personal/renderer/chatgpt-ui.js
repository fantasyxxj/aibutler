// chatgpt-ui.js — 系统设置里的「ChatGPT 订阅」卡片: 使用 ChatGPT 继续(登录) / 已登录(邮箱) / 退出 / 管理用量。
// 跟 settings-ui.js 同页加载, 直接用它的 t() / toast()。登录态在主进程 core/chatgpt-auth.js, 这里只显示和转按钮。
// 登录要等用户在浏览器里点完(最长 10 分钟), 期间按钮禁用 —— 再点也只会把同一个授权页再打开一遍。
// 第一次登录成功后显示一次「你正在使用 ChatGPT 套餐」, 点「知道了」就不再出现(官方 UI 规范)。

const CG = {
  state: document.getElementById('cg-state'),
  login: document.getElementById('cg-login'),
  logout: document.getElementById('cg-logout'),
  usage: document.getElementById('cg-usage'),
  welcome: document.getElementById('cg-welcome'),
  welcomeOk: document.getElementById('cg-welcome-ok'),
};
let _cgLast = null;
let _cgBusy = false;

function cgRender(st) {
  if (st) _cgLast = st;
  const s = _cgLast; if (!s || !CG.state) return;
  let text, color = 'var(--muted)';
  if (s.loggingIn || _cgBusy) text = t('cg_state_waiting');
  else if (s.signedIn && !s.planEnabled) { text = t('cg_state_noplan', { email: s.email }); color = 'var(--warn)'; }
  else if (s.signedIn) { text = '● ' + t('cg_state_in', { email: s.email || '—' }); color = 'var(--ok)'; }
  else if (s.needsLogin) { text = t('cg_state_expired', { reason: s.reason }); color = 'var(--warn)'; }
  else if (s.keychain === false) { text = t('cg_no_keychain'); color = 'var(--danger)'; }
  else text = '○ ' + t('cg_state_out');
  CG.state.textContent = text;
  CG.state.style.color = color;
  const usable = s.signedIn && s.planEnabled;
  // 登录按钮: 没登录 / 登录失效 / 没给套餐权限时出现; 等浏览器期间禁用
  CG.login.style.display = usable ? 'none' : '';
  CG.login.disabled = !!(s.loggingIn || _cgBusy) || s.keychain === false;
  CG.logout.style.display = s.signedIn ? '' : 'none';
  CG.usage.style.display = s.signedIn ? '' : 'none';
  CG.welcome.style.display = s.showWelcome ? '' : 'none';
}

async function cgRefresh() {
  try { cgRender(await window.butler.chatgptStatus()); }
  catch (e) { console.error('[settings] chatgptStatus failed:', e && e.message); }
}

if (CG.login) CG.login.addEventListener('click', async () => {
  _cgBusy = true; cgRender();
  let r;
  try { r = await window.butler.chatgptLogin(); }
  catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
  _cgBusy = false;
  if (!r || !r.ok) toast(t('cg_login_failed', { err: (r && r.error) || '' }));
  cgRefresh();
});

if (CG.logout) CG.logout.addEventListener('click', async () => {
  if (!confirm(t('cg_logout_confirm'))) return;
  CG.logout.disabled = true;
  const r = await window.butler.chatgptLogout().catch(() => null);
  CG.logout.disabled = false;
  toast(t(r && r.revoked === false ? 'cg_logout_unconfirmed' : 'cg_logout_done'));
  cgRefresh();
});

if (CG.usage) CG.usage.addEventListener('click', () => window.butler.chatgptUsage().catch(() => {}));
if (CG.welcomeOk) CG.welcomeOk.addEventListener('click', async () => { await window.butler.chatgptAckWelcome().catch(() => {}); cgRefresh(); });

window.butler.onChatgptChanged && window.butler.onChatgptChanged((st) => cgRender(st));
window.butler.onLocaleChanged && window.butler.onLocaleChanged(() => cgRender());
(async () => {
  // 状态条是 t() 拼的: 先确保文案到了再画
  try { applyStrings(await window.butler.getLocale()); } catch (_) {}
  cgRefresh();
})();
