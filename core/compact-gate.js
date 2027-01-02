// compact-gate.js — 按绝对 token 档位表判定。不读窗口百分比。
// 每一行 { tok, level }。level 是 soft / tight / urgent / clear。
// soft、tight、urgent 只提醒。clear 由 idle-watcher 清空。
// 档里写了 idleMin(闲多少分钟才动手) / everyMin(提醒间隔) 就按它, 没写用下面按 level 的默认。

const COMPACT_HARDCAP_IDLE_MIN = 1;
const COMPACT_TIER_TIGHT_IDLE_MIN = 0.25;
const COMPACT_HARDCAP_MIN_INTERVAL_MS = 5 * 60_000;
const NUDGE_INTERVAL_MS = { soft: 30 * 60_000, tight: 15 * 60_000, urgent: 5 * 60_000 };

function highestTier(ctxTok, tiers) {
  let hit = null;
  for (const row of tiers || []) {
    if (!(ctxTok >= row.tok)) continue;
    if (!hit || row.tok >= hit.tok) hit = row;
  }
  return hit;
}

/** 返回 null = 还没到任何档。否则 { tier, idleMin, nudgeIntervalMs, clear }。 */
function compactGate(ctxTok, tiers, baseIdleMin = COMPACT_HARDCAP_IDLE_MIN) {
  const hit = highestTier(ctxTok, tiers);
  if (!hit) return null;
  const own = (k) => (hit[k] != null && Number.isFinite(Number(hit[k])) && Number(hit[k]) >= 0 ? Number(hit[k]) : null);
  if (hit.level === 'clear') {
    return { tier: 'clear', clear: true, idleMin: own('idleMin') ?? 0, nudgeIntervalMs: 0 };
  }
  const tier = NUDGE_INTERVAL_MS[hit.level] ? hit.level : 'soft';
  const idleMin = own('idleMin') ?? (tier === 'urgent' ? 0
    : tier === 'tight' ? Math.min(baseIdleMin, COMPACT_TIER_TIGHT_IDLE_MIN)
    : baseIdleMin);
  const every = own('everyMin');
  return { tier, clear: false, idleMin, nudgeIntervalMs: every != null ? every * 60_000 : NUDGE_INTERVAL_MS[tier] };
}

module.exports = {
  compactGate,
  highestTier,
  COMPACT_HARDCAP_IDLE_MIN,
  COMPACT_TIER_TIGHT_IDLE_MIN,
  COMPACT_HARDCAP_MIN_INTERVAL_MS,
  NUDGE_INTERVAL_MS,
};
