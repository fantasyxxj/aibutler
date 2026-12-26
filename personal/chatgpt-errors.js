// chatgpt-errors.js — ChatGPT 订阅登录 / 请求失败时给用户看的那句话: 为什么失败 + 怎么修, 跟着当前代理状态说。
// 输入是 core/chatgpt-auth.js 回的 { error, status, detail } 和 personal/proxy.js 的 current(); 输出按界面语言拼好的一句。
// 用在三处: 设置卡 / 首屏卡的红字(chatgpt-ipc.js 附在结果和 status 里) · 浏览器回调页 · 用 ChatGPT 订阅聊天时的故障横幅。
// 认不出的码原样带上码和英文说明, 不吞掉 —— 用户截图给我们时还能看出是什么。文案 cg_err_* 在 i18n-chatgpt.js。
'use strict';

const NET_RE = /fetch failed|ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|socket|UND_ERR|network|TLS|certificate/i;

// → 'region' | 'network' | 'timeout' | 'workspace' | 'denied' | 'expired' | 'mismatch' | 'keychain' | 'other' | null(取消, 不用提示)
function kindOf(r) {
  const code = String((r && r.error) || ''), all = `${code} ${(r && r.detail) || ''}`;
  if (!code || code === 'cancelled') return null;
  if (/unsupported_country|region_territory/i.test(all)) return 'region';
  if (code === 'timeout') return 'timeout';
  if (code === 'account_mismatch') return 'mismatch';
  if (code === 'keychain_unavailable' || code === 'encryption_unavailable') return 'keychain';
  if (/workspace/i.test(all)) return 'workspace';
  if (code === 'access_denied') return 'denied';
  if (/invalid_grant|expired/i.test(all)) return 'expired';
  if (NET_RE.test(all) || (r && r.transient && !r.status)) return 'network';
  return 'other';
}

// 代理现在是什么样, 该怎么改 —— 只在「地区被拒」「连不上」两类后面接这句。useProxy=false: 这个人格自己设了不用代理(聊天时才有)
function proxyHint(kind, p, S, useProxy = true) {
  const c = p || {}, sys = c.system || {};
  if (c.on && useProxy === false) return S.cg_err_px_persona_off;
  if (!c.on) {
    if (c.mode === 'system') return sys.socks ? S.cg_err_px_sys_socks : S.cg_err_px_sys_none;
    return S.cg_err_px_off;
  }
  return (kind === 'region' ? S.cg_err_px_on_region : S.cg_err_px_on_net).replace('{url}', c.url || '');
}

function explain(r, proxyCur, S) {
  const kind = kindOf(r);
  if (!kind) return '';
  const fill = (s) => String(s || '').replace('{err}', [r.error, r.detail && r.detail !== r.error ? r.detail : ''].filter(Boolean).join(' · '));
  const head = fill(S[`cg_err_${kind}`] || S.cg_err_other);
  if (kind !== 'region' && kind !== 'network') return head;
  return `${head}${/[。！？]$/.test(head) ? '' : ' '}${proxyHint(kind, proxyCur, S)}`;   // 中日文句号后不留空格
}

module.exports = { explain, kindOf, proxyHint, NET_RE };
