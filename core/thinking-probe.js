// thinking-probe.js — 实测「这条凭据 + 这个型号」的思考开关管不管用: 默认想不想, 哪种写法能把它扳过来。
// 同一个型号换个网关默认就不一样(nova 上的 deepseek 默认不想, opencode 上默认想), 也各认各的写法,
// 所以不按厂家猜, 真发几条极短请求看思考 token(作者 12-02 定)。写法与引擎侧对应见 agent-sdk/src/providers/thinking.ts。
// 返回 { ok, show, default: 'on'|'off', style, reason? }: show=false 表示参数扳不动它, 界面不露开关。
'use strict';

const Q = '三家店上月营收 120、80、50 万, 本月分别 +10%、-25%、+40%。合计增长百分之几? 只答数字。';
const UA = 'butler-agent-sdk/0.1.0';   // 有的网关按 UA 拦(nova 拒 Python 默认 UA, 回 403)

// 不用测、直接不露开关的: cc 引擎管不到; 新一代 Claude 自己按需思考, 强关反而出问题(老师库实测关后回复跑成英文)
function skipReason({ accessMode, model }) {
  if (accessMode !== 'api') return 'cc';
  if (/^(anthropic\/)?claude-[a-z]+-(5|4-[6-9])/i.test(String(model || ''))) return 'adaptive';
  return '';
}

// 每种写法: 开 / 关各要在请求体里加什么
const STYLES = {
  anthropic: { anthropic: { on: { thinking: { type: 'enabled', budget_tokens: 1024 } }, off: { thinking: { type: 'disabled' } } } },
  compat: {
    template: { on: { chat_template_kwargs: { thinking: true, enable_thinking: true } }, off: { chat_template_kwargs: { thinking: false, enable_thinking: false } } },
    effort: { on: { reasoning_effort: 'high' }, off: { reasoning_effort: 'low' } },
  },
};

async function measure({ family, url, key, id, extra, fetchImpl }) {
  const isA = family === 'anthropic';
  const headers = { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'user-agent': UA, 'x-session-id': `think-${Date.now().toString(36)}` };
  if (isA) { headers['x-api-key'] = key; headers['anthropic-version'] = '2023-06-01'; }
  const body = { model: id, max_tokens: 2048, messages: [{ role: 'user', content: Q }], ...extra };
  try {
    const res = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) });
    if (!res.ok) return { ok: false, status: res.status };
    const j = await res.json();
    if (isA) return { ok: true, think: (j.content || []).filter((b) => /thinking/.test(b.type)).length };
    const m = (j.choices && j.choices[0] && j.choices[0].message) || {};
    const d = (j.usage && j.usage.completion_tokens_details) || {};
    return { ok: true, think: Number(d.reasoning_tokens) || String(m.reasoning_content || m.reasoning || '').length };
  } catch (e) {
    return { ok: false, status: 0, error: String(e && e.message || e) };
  }
}

// family: 'anthropic' | 'compat'(别的协议没有可试的写法, 直接不露); url 是完整的 messages / chat/completions 地址
async function probeThinking({ family, url, key, id, fetchImpl = fetch }) {
  const styles = STYLES[family];
  if (!styles) return { ok: true, show: false, reason: 'protocol' };
  const base = await measure({ family, url, key, id, extra: {}, fetchImpl });
  if (!base.ok) return { ok: false, reason: 'request_failed', status: base.status };
  const def = base.think > 0 ? 'on' : 'off';
  const want = def === 'on' ? 'off' : 'on';   // 开关只往默认的反方向扳
  for (const [style, v] of Object.entries(styles)) {
    const r = await measure({ family, url, key, id, extra: v[want], fetchImpl });
    if (r.ok && (want === 'on' ? r.think > 0 : r.think === 0)) return { ok: true, show: true, default: def, style };
  }
  return { ok: true, show: false, default: def, reason: 'no_effect' };
}

module.exports = { probeThinking, skipReason, STYLES };
