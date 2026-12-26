// 清空档位: 默认按窗口比例现算(提醒三档 + 清空档), grok/gpt 另叠一条厂家价格线。
//
// 🔴 2026-12-21 事故: 旧版按型号挑一份绝对 token 模板, update-persona 换型号时抄进人格配置
// (compactTiers/compactTemplate)。restart-persona(换 key / 换接入方式那条路)不走这段抄写,
// 换型号从 Grok 切到 Opus 后人格配置里还留着 Grok 的档位, 19 万 token 就被强制清空。
// 改法: tiersFor 每次按 cfg.model 现场算, 不再抄进人格配置 —— 没有旧抄本, 就没有对不上的可能。
'use strict';

const RULES = require('./config/main/compact_templates.json');

// 按模型名找厂家价格线。match 以 ^ 开头按正则锚在开头(gpt- 开头 / openai 系那种"一大类都算"),
// 否则做子串包含(grok 系, 型号名里带 grok 就算, 不分厂牌怎么叫它)。
function priceLineFor(model) {
  const m = String(model || '').toLowerCase();
  for (const row of RULES.priceLines || []) {
    const hit = row.match.startsWith('^') ? new RegExp(row.match).test(m) : m.includes(row.match);
    if (hit) return row;
  }
  return null;
}

/** 现算这个型号/窗口该有的档位表。
 * clear = min(窗口比例线, 厂家价格线) —— 两条哪条先到按哪条; 没有价格线的型号只看比例线。
 * 比例线之上窗口没有(windowTok 未知)时 ratio 档算不出来(tok=0, 下面会被滤掉), 只剩价格线兜底。
 * 价格线压低了 clear 时, 提醒档按「占 clear 的同一比例」跟着缩(15/30/45 ÷ 80): 整档丢掉的话
 * grok 2M 窗口三档全没, 到 19 万一声不吭直接清。 */
function computeTiers(model, windowTok) {
  const w = Number(windowTok) || 0;
  const def = RULES.default || { remind: [0.15, 0.3, 0.45], clear: 0.8 };
  const pl = priceLineFor(model);
  const ratioClear = w > 0 ? Math.round(w * (Number(def.clear) || 0.8)) : 0;
  const clearTok = pl && Number(pl.clearTok) > 0
    ? (ratioClear > 0 ? Math.min(ratioClear, pl.clearTok) : pl.clearTok)
    : ratioClear;
  const levels = ['soft', 'tight', 'urgent'];
  const capped = clearTok > 0 && clearTok < ratioClear || (!ratioClear && clearTok > 0);
  const base = capped ? clearTok / (Number(def.clear) || 0.8) : w;
  const rows = (def.remind || [])
    .map((ratio, i) => ({ tok: base > 0 ? Math.round(base * ratio) : 0, level: levels[i] || 'soft' }))
    .filter((r) => r.tok > 0 && (!clearTok || r.tok < clearTok));
  if (clearTok > 0) rows.push({ tok: clearTok, level: 'clear' });
  return rows;
}

/** 人格表优先 —— 但只认用户真手改过的那份。cfg.compactTemplate 在场说明 compactTiers 是旧版
 * update-persona 自动抄的模板(不是用户写的), 那份抄本可能对不上当前型号, 忽略它改走现算。 */
function tiersFor(cfg, windowTok) {
  if (cfg && Array.isArray(cfg.compactTiers) && cfg.compactTiers.length && !cfg.compactTemplate) {
    return cfg.compactTiers.map((r) => ({ tok: Number(r.tok), level: r.level })).filter((r) => r.tok > 0 && r.level);
  }
  return computeTiers(cfg && cfg.model, windowTok);
}

/** 闲置多少分钟清空、并停掉空保活。人格显式写了 idleClearMin 就用那一个(含 0=关)；否则只对
 * 厂家价格线覆盖的型号(grok/gpt)默认生效, 其它型号(claude 等)默认 0=关, 走原来的保活续 cache ——
 * 它们没有"超额按长上下文高价收"这条压力, 没理由替它们把上下文直接清掉。 */
function idleClearMinFor(cfg, windowTok) {
  if (cfg && cfg.idleClearMin != null && cfg.idleClearMin !== '') return Number(cfg.idleClearMin) || 0;
  const pl = priceLineFor(cfg && cfg.model);
  const n = pl && Number(pl.idleClearMin);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

module.exports = { RULES, priceLineFor, computeTiers, tiersFor, idleClearMinFor };
