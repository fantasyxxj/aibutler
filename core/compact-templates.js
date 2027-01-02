// 清空档位: 默认按窗口比例现算(提醒三档 + 清空档), grok/gpt 另叠一条厂家价格线。
//
// 🔴 2026-12-21 事故: 旧版按型号挑一份绝对 token 模板, update-persona 换型号时抄进人格配置
// (compactTiers/compactTemplate)。restart-persona(换 key / 换接入方式那条路)不走这段抄写,
// 换型号从 Grok 切到 Opus 后人格配置里还留着 Grok 的档位, 19 万 token 就被强制清空。
// 改法: tiersFor 每次按 cfg.model 现场算, 不再抄进人格配置 —— 没有旧抄本, 就没有对不上的可能。
//
// 策略分层(12-31 起, 后者盖前者): 安装包 config/main/compact_templates.json → 服务器模型表 compact.default
// → 服务器 compact.vendors(按厂家匹配) → 服务器 models.<型号>.compact → 人格自己的 compactTiers / idleClearMin。
// 服务器那几层由 model-windows-remote 每 6 小时拉一次, 改了不用发版。
// 每档 { at, level, idleMin?, everyMin? }: at < 1 是占窗口的比例, ≥ 1 是绝对 token; level 是 soft / tight /
// urgent(只提醒存档) 或 clear(清空); idleMin = 闲多少分钟才动手, everyMin = 提醒间隔, 不写沿用 compact-gate 的默认。
'use strict';

const RULES = require('./config/main/compact_templates.json');
const LEVELS = ['soft', 'tight', 'urgent', 'clear'];
// (model) => { default, vendor, model } 服务器那三层; 默认问 model-windows-remote(用到时才 require, 两边互引不成环), 测试可 setRemote 换掉
const fromSite = (model) => require('./model-windows-remote').compactLayers(model);
let remote = fromSite;
function setRemote(fn) { remote = typeof fn === 'function' ? fn : fromSite; }

const bare = (model) => String(model || '').toLowerCase().replace(/^[a-z]+\//, '');   // 去掉 chatgpt/ · openai/ 这类接入前缀, 否则 ^gpt 认不出 chatgpt/gpt-6.1-sol

// match 以 ^ 开头按正则锚在开头(gpt- 开头 / openai 系那种"一大类都算"), 否则做子串包含(grok 系, 型号名里带 grok 就算)。
function matchRow(rows, model) {
  const m = bare(model);
  for (const row of rows || []) {
    if (!row || typeof row.match !== 'string') continue;
    const hit = row.match.startsWith('^') ? new RegExp(row.match).test(m) : m.includes(row.match);
    if (hit) return row;
  }
  return null;
}
const priceLineFor = (model) => matchRow(RULES.priceLines, model);

// 一档合不合法。at 收比例(0<at<1)或 token(≥1 的整数), 也认旧写法 tok。
function rowOk(r) {
  if (!r || !LEVELS.includes(r.level)) return false;
  const at = r.at != null ? Number(r.at) : Number(r.tok);
  if (!(at > 0) || (at >= 1 && !Number.isInteger(at))) return false;
  return ['idleMin', 'everyMin'].every((k) => r[k] == null || (Number.isFinite(Number(r[k])) && Number(r[k]) >= 0));
}
const pick = (r) => ({ at: r.at != null ? Number(r.at) : Number(r.tok), level: r.level,
  ...(r.idleMin != null ? { idleMin: Number(r.idleMin) } : {}), ...(r.everyMin != null ? { everyMin: Number(r.everyMin) } : {}) });
/** 档位表合法: 非空、每档合法、clear 恰好一档; 全用比例或全用 token 时 clear 还得是最高那档(混写要等窗口才比得出, 不拦)。
 * 返回 null = 合法, 否则一句毛病。没有 clear 档的表永远不清空, 长上下文按高价一直收 —— 所以必须有一档。 */
function tiersProblem(v) {
  if (!Array.isArray(v) || !v.length) return 'not a non-empty array';
  const badRow = v.find((r) => !rowOk(r));
  if (badRow) return `bad row ${JSON.stringify(badRow)}`;
  const rows = v.map(pick), clears = rows.filter((r) => r.level === 'clear');
  if (clears.length !== 1) return 'needs exactly one clear row';
  const sameUnit = rows.every((r) => r.at < 1) || rows.every((r) => r.at >= 1);
  if (sameUnit && rows.some((r) => r.at > clears[0].at)) return 'clear must be the highest row';
  return null;
}
/** 存进配置前规整: 统一成 at 写法, 按 at 升序(同单位才排得出先后, 混写保持原序)。 */
function normalizeTiers(v) {
  const rows = v.map(pick);
  return rows.every((r) => r.at < 1) || rows.every((r) => r.at >= 1) ? rows.sort((a, b) => a.at - b.at) : rows;
}

// 安装包那份旧格式 { remind:[...], clear } 换成档位表
function baseTiers() {
  const def = RULES.default || { remind: [0.15, 0.3, 0.45], clear: 0.8 };
  return (def.remind || []).map((at, i) => ({ at, level: LEVELS[i] || 'soft' })).concat([{ at: Number(def.clear) || 0.8, level: 'clear' }]);
}

/** 这个型号最终的策略: { tiers, clearTok, idleClearMin }。一层只覆盖它写了的字段。 */
function policyFor(model) {
  const pl = priceLineFor(model);
  let p = { tiers: baseTiers(), clearTok: pl ? Number(pl.clearTok) || 0 : 0, idleClearMin: pl ? Number(pl.idleClearMin) || 0 : 0 };
  let srv = null; try { srv = remote(bare(model)); } catch (_) {}
  for (const layer of srv ? [srv.default, srv.vendor, srv.model] : []) {
    if (!layer || typeof layer !== 'object') continue;
    if (layer.tiers && !tiersProblem(layer.tiers)) p.tiers = layer.tiers.map(pick);
    if (layer.clearTok != null && Number(layer.clearTok) >= 0) p.clearTok = Number(layer.clearTok);
    if (layer.idleClearMin != null && Number(layer.idleClearMin) >= 0) p.idleClearMin = Number(layer.idleClearMin);
  }
  return p;
}

/** 档位表换算成绝对 token 的 [{tok, level, idleMin?, everyMin?}]。
 * clear = min(比例线, 价格线 clearTok) —— 两条哪条先到按哪条。价格线压低了 clear 时, 比例写的提醒档按「占 clear 的
 * 同一比例」跟着缩(15/30/45 ÷ 80): 整档丢掉的话 grok 2M 窗口三档全没, 到 19 万一声不吭直接清。
 * 窗口未知时比例档算不出来(滤掉), 只剩绝对 token 档和价格线兜底。 */
function resolve(tiers, windowTok, clearTok) {
  const w = Number(windowTok) || 0;
  const clearRow = tiers.find((r) => r.level === 'clear');
  const abs = (r) => (r.at >= 1 ? Math.round(r.at) : 0);
  const ratioClear = clearRow ? (abs(clearRow) || (w > 0 ? Math.round(w * clearRow.at) : 0)) : 0;
  const cap = Number(clearTok) > 0 ? Number(clearTok) : 0;
  const clear = cap ? (ratioClear > 0 ? Math.min(ratioClear, cap) : cap) : ratioClear;
  // 比例档的基数: 价格线把 clear 压低(或窗口未知)时按 clear ÷ clear 比例反推, 提醒档跟着等比缩
  const capped = clear > 0 && (clear < ratioClear || !ratioClear) && clearRow && clearRow.at < 1;
  const base = capped ? clear / clearRow.at : w;
  const extra = (r) => ({ ...(r.idleMin != null ? { idleMin: r.idleMin } : {}), ...(r.everyMin != null ? { everyMin: r.everyMin } : {}) });
  const rows = tiers.filter((r) => r.level !== 'clear')
    .map((r) => ({ tok: abs(r) || (base > 0 ? Math.round(base * r.at) : 0), level: r.level, ...extra(r) }))
    .filter((r) => r.tok > 0 && (!clear || r.tok < clear));
  if (clear > 0) rows.push({ tok: clear, level: 'clear', ...(clearRow ? extra(clearRow) : {}) });
  return rows.sort((a, b) => a.tok - b.tok);
}

function computeTiers(model, windowTok) {
  const p = policyFor(model);
  return resolve(p.tiers, windowTok, p.clearTok);
}

/** 人格表优先 —— 但只认用户真手改过的那份。cfg.compactTemplate 在场说明 compactTiers 是旧版
 * update-persona 自动抄的模板(不是用户写的), 那份抄本可能对不上当前型号, 忽略它改走现算。
 * 人格自设的档里写比例(at<1)就跟着当前窗口算, 换型号照样对得上; 写 token 就是死数。 */
function tiersFor(cfg, windowTok) {
  if (cfg && Array.isArray(cfg.compactTiers) && cfg.compactTiers.length && !cfg.compactTemplate && !tiersProblem(cfg.compactTiers)) {
    return resolve(cfg.compactTiers.map(pick), windowTok, 0);
  }
  return computeTiers(cfg && cfg.model, windowTok);
}

/** 闲置多少分钟清空、并停掉空保活。人格显式写了 idleClearMin 就用那一个(含 0=关)；否则按策略层:
 * 默认只有厂家价格线覆盖的型号(grok/gpt)开 25 分钟, 其它型号(claude 等)默认 0=关, 走原来的保活续 cache ——
 * 它们没有"超额按长上下文高价收"这条压力, 没理由替它们把上下文直接清掉。 */
function idleClearMinFor(cfg) {
  if (cfg && cfg.idleClearMin != null && cfg.idleClearMin !== '') return Number(cfg.idleClearMin) || 0;
  return policyFor(cfg && cfg.model).idleClearMin || 0;
}

module.exports = { RULES, LEVELS, setRemote, priceLineFor, matchRow, policyFor, computeTiers, tiersFor, tiersProblem, normalizeTiers, idleClearMinFor };
