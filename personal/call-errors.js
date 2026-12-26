// call-errors.js — ChatGPT 以外另三处连外网失败时给用户看的那句话: Claude 订阅登录 · API key「测试」· 拉模型清单。
// 跟 chatgpt-errors.js 一个路数: 为什么失败 + 怎么修; 连不上 / 地区被拒的后面接一句当前代理状态(proxyHint 共用那一份)。
// 输入: claude-login.js 回的 { code, error, detail } · core/credentials.js test 回的 { reason, status, detail, host }
//       · core/model-options.js 回的 { source:'fallback', from, error:{ status, network?, detail } }。
// 认不出的返回 '' —— 界面照旧显示原来那句短原因, 不硬编一句。文案 ce_* 在 i18n-callerr.js。
'use strict';

const { proxyHint, NET_RE } = require('./chatgpt-errors');
const { REGION_RE } = require('../core/model-tier');

const join = (a, b) => `${a}${/[。！？]$/.test(a) ? '' : ' '}${b}`;   // 中日文句号后不留空格
const fill = (s, v) => String(s || '').replace(/\{(\w+)\}/g, (m, k) => (v[k] !== undefined && v[k] !== '' ? String(v[k]) : m));
const withProxy = (kind, head, p, S) => (kind === 'region' || kind === 'network' ? join(head, proxyHint(kind, p, S)) : head);

// Claude 订阅登录 → 'region' | 'network' | 'timeout' | 'spawn' | 'incomplete' | 'other' | null(取消 / 成功)
function claudeLoginKind(r) {
  if (!r || r.ok || r.error === 'cancelled') return null;
  const all = `${r.error || ''} ${r.detail || ''}`;
  if (REGION_RE.test(all)) return 'region';
  if (r.code === 'timeout') return 'timeout';
  if (r.code === 'spawn') return 'spawn';
  if (NET_RE.test(r.detail || '')) return 'network';   // 只看 CLI 吐的那段: error 是我们自己写的「登录未完成」
  return r.code === 'incomplete' ? 'incomplete' : 'other';
}
function claudeLogin(r, p, S) {
  const kind = claudeLoginKind(r);
  if (!kind) return '';
  return withProxy(kind, fill(S[`ce_cl_${kind}`], { err: [r.error, r.detail].filter(Boolean).join(' · ') }), p, S);
}

// API key「测试」: 只翻有明确修法的几类, 别的(没开通 · 没这个模型 · 端点不给清单)界面用原来的短原因
const KEY_KINDS = ['region', 'network', 'auth', 'quota', 'rate', 'upstream'];
function keyTest(r, p, S) {
  if (!r || r.ok || !KEY_KINDS.includes(r.reason)) return '';
  const head = fill(S[`ce_key_${r.reason}`], { host: r.host || S.ce_host_fallback, status: r.status || '', err: r.detail || '' });
  return withProxy(r.reason, head, p, S);
}

// 拉模型清单(用 key 的人格): error 为空 = 端点回了空清单, 原来那行「没给出清单」就够了
function modelList(res, p, S) {
  const e = res && res.source === 'fallback' && res.error;
  if (!e) return '';
  const kind = e.network ? 'network'
    : e.status === 403 && REGION_RE.test(e.detail || '') ? 'region'
    : e.status === 401 || e.status === 403 ? 'auth' : 'status';
  return withProxy(kind, fill(S[`ce_ml_${kind}`], { host: res.from || S.ce_host_fallback, status: e.status || '' }), p, S);
}

module.exports = { claudeLogin, claudeLoginKind, keyTest, modelList };
