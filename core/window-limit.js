// window-limit.js — 上下文上限的写法换算与查表(纯函数, 界面 IPC personal/model-limits-ipc.js 用; 运行时查表在 core/agent/util.js windowFor)。
'use strict';

const PREFIX = /^(deepseek|openai|compat|anthropic)\//;
const bare = (m) => String(m || '').replace(PREFIX, '');

// 「1M」「200K」「200KB」「1.5m」「128000」→ token 数; 认不出回 NaN, 空串回 null(= 删掉)
function parseTokens(s) {
  const t = String(s == null ? '' : s).trim().replace(/[\s,_]/g, '');
  if (!t) return null;
  const m = /^(\d+(?:\.\d+)?)([kKmM])?[bB]?$/.exec(t);
  if (!m) return NaN;
  const n = Math.round(Number(m[1]) * ({ k: 1e3, m: 1e6 }[(m[2] || '').toLowerCase()] || 1));
  return n >= 1000 && n <= 100e6 ? n : NaN;
}
function fmtTokens(n) {
  if (!(n > 0)) return '';
  if (n % 1e6 === 0) return `${n / 1e6}M`;
  if (n % 1e3 === 0) return `${n / 1e3}K`;
  return String(n);
}

function limitOf(table, cred, model) {
  const b = bare(model);
  const scope = cred ? table[cred] : table;
  if (!scope || typeof scope !== 'object') return null;
  for (const k of [b, ...['compat', 'deepseek', 'openai', 'anthropic'].map((p) => `${p}/${b}`)]) {
    if (Number.isFinite(scope[k]) && scope[k] > 0) return scope[k];
  }
  return null;
}


module.exports = { parseTokens, fmtTokens, limitOf, bare };
