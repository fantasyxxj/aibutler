'use strict';
// 1.2.0 速查卡入口二: 程序发现「主人教的同一组要求经常被一起查到」, 在 memory_query 结果最前放一句,
// 请助手问主人要不要做成速查卡(做法在出厂剧本 sop_make_cheatsheet)。
//
// 谁判「经常做」: 程序, 不是模型 —— 11-28 A/B 里回执提示「可以自己写技能」后, haiku 和 deepseek 都没主动写。
// 怎么算「同一类事」: 这一次够格的命中里, 主人教的(非出厂的 feedback / user)那几条; 它们里至少 min_shared 条
// 在 window_days 天内、不同的 min_days 天被同一次查询一起带回过(recall_log 的 top_ids), 就算经常一起用。
// 不再提: 这组已经被一张速查卡的方面覆盖; 或同一组提过(cheatsheet-offers.json, 不论主人答应没有); 一天最多提一次。
const fs = require('fs');
const path = require('path');
const { parseAspects } = require('./cheatsheets');
const { nowLocalISO } = require('../memory');

const FILE = 'cheatsheet-offers.json';
const day = (iso) => String(iso || '').slice(0, 10);
const wordSet = (s) => new Set(String(s || '').toLowerCase().split(/[\s,，、。;；]+/).filter(Boolean));

function readOffers(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8')); } catch (_) { return []; } }
function writeOffers(dir, list) { try { fs.writeFileSync(path.join(dir, FILE), JSON.stringify(list.slice(-200), null, 1)); } catch (_) { /* 记不下只会多提一次 */ } }

// 一张速查卡的某一面查询词和这条记忆的关键词重合过半, 就算这条已被卡覆盖
function covered(g, m) {
  const kw = wordSet(m.keywords);
  if (!kw.size || !g._cheatsheetNodes) return false;
  const sheets = g._cheatsheetNodes();
  const bodies = sheets.length ? g.store.bodiesOf(sheets.map((m) => m.id)) : new Map();
  for (const sk of sheets) {
    for (const a of parseAspects(bodies.get(sk.id) || '')) {
      const q = wordSet(a.query);
      let n = 0; for (const w of q) if (kw.has(w)) n++;
      if (q.size && n / q.size >= 0.5) return true;
    }
  }
  return false;
}

// 返回排在 memory_query 输出最前的一段(11-29 真机: 附在两三千字的结果末尾, haiku 收到了也不理); 不该提就返回 ''
// sourceKind='auto'(起床 / 心跳 / 沉淀)不提: 没人等着回答, 还会吃掉一天一次的名额(11-29 ab13 实撞)
function offer({ g, rows, cfg, now = new Date(), sourceKind = 'user' }) {
  const conf = cfg.json('main/cheatsheet_offer');
  if (sourceKind === 'auto' || !conf || !conf.enabled || !g || !g.store || !g.dir) return '';
  const idx = g._activeIdx();
  const taught = rows.map((r) => idx.nodes[r.id]).filter((m) => m && !m.is_factory && ['feedback', 'user'].includes(m.type));
  if (taught.length < conf.min_shared) return '';
  const fresh = taught.filter((m) => !covered(g, m));
  if (fresh.length < conf.min_shared) return '';
  const offers = readOffers(g.dir);
  const today = day(nowLocalISO(now));
  if (offers.some((o) => o.day === today)) return '';
  const ids = new Set(fresh.map((m) => m.id));
  if (offers.some((o) => o.ids.filter((x) => ids.has(x)).length >= conf.min_shared)) return '';
  const since = nowLocalISO(new Date(now.getTime() - conf.window_days * 86400e3));
  let logs = [];
  try { logs = g.store.db.all("SELECT at, top_ids FROM recall_log WHERE kind = 'query' AND at >= ?", [since]); } catch (_) { return ''; }
  const days = new Set();
  for (const l of logs) {
    const got = String(l.top_ids || '').split(',').map(Number).filter((x) => ids.has(x));
    if (got.length >= conf.min_shared) days.add(day(l.at));
  }
  if (days.size < conf.min_days) return '';
  writeOffers(g.dir, [...offers, { day: today, ids: [...ids] }]);
  return `${cfg.render('main/cheatsheet_offer_hint', { days: days.size, list: fresh.map((m) => m.slug).join(' · ') })}\n\n`;
}

module.exports = { offer, covered, FILE };
