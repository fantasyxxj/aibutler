// chatgpt-ui.js — 系统设置里的「ChatGPT 订阅」卡片, 只有两种样子: 已登录(邮箱) + 退出 · 管理用量 / 没登录时一个「登录 ChatGPT」。
// 点「登录 ChatGPT」: 本机登过账号就先在卡片里列出全部用过的账号(#cg-pick, 上次用的排第一), 点哪个就用它原来的注册再授权,
//   不在 ChatGPT 里多出一条应用; 「登录新账号…」才新注册(都走 core/chatgpt-auth.js switchAccount)。从没登过直接开浏览器。
// 跟 settings-ui.js 同页加载, 直接用它的 t() / toast()。登录态在主进程 core/chatgpt-auth.js, 这里只显示和转按钮。
// 登录要等用户在浏览器里点完(最长 10 分钟): 期间登录按钮收起, 换成「重新打开登录页」(把那页关了的人用)和「取消」(停等, 回到点之前)。
// 第一次登录成功后显示一次「你正在使用 ChatGPT 套餐」, 点「知道了」就不再出现(官方 UI 规范)。

const CG = {
  state: document.getElementById('cg-state'),
  login: document.getElementById('cg-login'),
  logout: document.getElementById('cg-logout'),
  usage: document.getElementById('cg-usage'),
  welcome: document.getElementById('cg-welcome'),
  welcomeOk: document.getElementById('cg-welcome-ok'),
  reopen: document.getElementById('cg-reopen'),
  cancel: document.getElementById('cg-cancel'),
  err: document.getElementById('cg-err'),
  pick: document.getElementById('cg-pick'),
  pickList: document.getElementById('cg-pick-list'),
  pickNew: document.getElementById('cg-pick-new'),
  pickCancel: document.getElementById('cg-pick-cancel'),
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
  const waiting = !!(s.loggingIn || _cgBusy);
  // 登录按钮: 没登录 / 登录失效 / 没给套餐权限时出现; 等浏览器期间换成「重新打开登录页 · 取消」
  CG.login.style.display = usable || waiting ? 'none' : '';
  CG.login.disabled = waiting || s.keychain === false;
  CG.reopen.style.display = waiting ? '' : 'none';
  CG.cancel.style.display = waiting ? '' : 'none';
  CG.logout.style.display = s.signedIn && !waiting ? '' : 'none';
  CG.usage.style.display = s.signedIn ? '' : 'none';
  CG.welcome.style.display = s.showWelcome ? '' : 'none';
  CG.err.textContent = waiting ? '' : s.lastError || '';
  CG.err.style.display = CG.err.textContent ? '' : 'none';
  if (CG.login.disabled) cgPickClose();
}

// 用过的账号: 清单按登录先后追加(core 每次登录成功把那个号挪到末尾), 倒过来就是最近用的在前
const cgUsed = () => ((_cgLast && _cgLast.accounts) || []).slice().reverse();
function cgPickClose() { if (CG.pick) CG.pick.style.display = 'none'; }
function cgPickOpen() {
  CG.pickList.replaceChildren(...cgUsed().map((a, i) => {
    const b = document.createElement('button');
    b.className = 'm-btn'; b.textContent = (a.email || a.id) + (i === 0 ? ' · ' + t('cg_pick_last') : '');
    b.addEventListener('click', () => { cgPickClose(); cgRunLogin(() => window.butler.chatgptSwitchAccount(a.id)); });
    return b;
  }));
  CG.pick.style.display = 'flex';
}

async function cgRefresh() {
  try { cgRender(await window.butler.chatgptStatus()); }
  catch (e) { console.error('[settings] chatgptStatus failed:', e && e.message); }
}

async function cgRunLogin(call) {
  _cgBusy = true; cgRender();
  let r;
  try { r = await call(); }
  catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
  _cgBusy = false;
  // 失败原因由主进程翻好放进 status.lastError, 卡片上常驻显示(cgRender); 只有连 IPC 都没回来时才在这里补一句
  if (!r || (!r.ok && r.error !== 'cancelled' && !r.why)) toast(t('cg_login_failed', { err: (r && r.error) || '' }));
  cgRefresh();
}

// 已登录但没给套餐权限: 直接按这个号再授权一次; 没登录: 用过账号就先选, 没有就直接开浏览器
if (CG.login) CG.login.addEventListener('click', () => {
  if (CG.pick && CG.pick.style.display !== 'none') { cgPickClose(); return; }
  if (!(_cgLast && _cgLast.signedIn) && cgUsed().length) cgPickOpen();
  else cgRunLogin(() => window.butler.chatgptLogin());
});
if (CG.pickNew) CG.pickNew.addEventListener('click', () => { cgPickClose(); cgRunLogin(() => window.butler.chatgptSwitchAccount()); });
if (CG.pickCancel) CG.pickCancel.addEventListener('click', cgPickClose);

if (CG.logout) CG.logout.addEventListener('click', async () => {
  if (!confirm(t('cg_logout_confirm'))) return;
  CG.logout.disabled = true;
  const r = await window.butler.chatgptLogout().catch(() => null);
  CG.logout.disabled = false;
  toast(t(r && r.revoked === false ? 'cg_logout_unconfirmed' : 'cg_logout_done'));
  cgRefresh();
});

if (CG.reopen) CG.reopen.addEventListener('click', () => window.butler.chatgptLoginReopen().catch(() => {}));
if (CG.cancel) CG.cancel.addEventListener('click', () => window.butler.chatgptLoginCancel().catch(() => {}));
if (CG.usage) CG.usage.addEventListener('click', () => window.butler.chatgptUsage().catch(() => {}));
if (CG.welcomeOk) CG.welcomeOk.addEventListener('click', async () => { await window.butler.chatgptAckWelcome().catch(() => {}); cgRefresh(); });

window.butler.onChatgptChanged && window.butler.onChatgptChanged((st) => cgRender(st));
window.butler.onLocaleChanged && window.butler.onLocaleChanged(() => cgRender());
(async () => {
  // 状态条是 t() 拼的: 先确保文案到了再画
  try { applyStrings(await window.butler.getLocale()); } catch (_) {}
  cgRefresh();
})();
