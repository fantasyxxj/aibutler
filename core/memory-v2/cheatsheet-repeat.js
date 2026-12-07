'use strict';
// 1.2.0 速查卡入口二(11-29 作者定的触发): 主人把已经教过的要求又交代了一遍 —— 说明这类事他常做、每次都得重说。
// 信号是 memory_upsert 撞上库里已有的一条主人教的要求(查重挡门拦下 / 新建后向量点名「像同一件事」), 只算主人在说话的回合。
// 同一类事 = 撞的是同一条, 或两条之间连着边, 或曾被同一次 memory_query 一起带回过(recall_log)。
// 不同回合累计 min_repeats 笔 → 返回一张提议, 由宿主在回合结束时直接贴到界面上(不经模型: 11-29 真机里
// haiku / deepseek 收到排在查询结果最前的提议也都不问主人)。同一组只提一次, 已被速查卡覆盖的不提。
const fs = require('fs');
const path = require('path');
const { nowLocalISO } = require('../memory');
const { covered } = require('./cheatsheet-offer');

const FILE = 'cheatsheet-repeats.json';
const OFFERS = 'cheatsheet-offers.json';
const readJson = (dir, f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (_) { return []; } };
const writeJson = (dir, f, list) => { try { fs.writeFileSync(path.join(dir, f), JSON.stringify(list.slice(-200), null, 1)); } catch (_) { /* 记不下只会少提一次 */ } };

// 主人教的 = 非出厂的 feedback / user
const taughtNode = (g, id) => { const m = id && g._activeIdx().nodes[id]; return m && !m.is_factory && ['feedback', 'user'].includes(m.type) && m.status !== 'superseded' ? m : null; };

// 跟 id 算同一类事的那些节点: 自己 + 一跳邻居 + 窗口内与它一起被查出来过的
function kin(g, id, logs) {
  const out = new Set([id]);
  try { for (const n of g.neighbors(id, { hops: 1 })) out.add(n.id); } catch (_) { /* 没有图就只认自己 */ }
  for (const l of logs) {
    const got = String(l.top_ids || '').split(',').map(Number);
    if (got.includes(id)) for (const x of got) out.add(x);
  }
  return out;
}

// 同一类事里没被重说、但该一起上卡的主人教的要求: 跟 group 连着边, 或跟 group 被同一次查询一起带回 ≥ coRecall 次。
// 11-30 e2e deepseek: 卡上只列了被重说的花生和辣, 它照着做出一张「忌口卡」, 预算 · 距离 · 包间 · 通知全没上。
// 这里只给候选, 哪些上卡由主人在剧本第 ③ 步过目时定 —— 共现会带进不相干的(「朋友都不忌口」)。
function siblings(g, group, logs, { coRecall = 2, cap = 6 } = {}) {
  const inG = new Set(group); const score = new Map();
  for (const id of group) { try { for (const n of g.neighbors(id, { hops: 1 })) score.set(n.id, (score.get(n.id) || 0) + coRecall); } catch (_) {} }
  for (const l of logs) {
    const got = String(l.top_ids || '').split(',').map(Number);
    if (got.some((x) => inG.has(x))) for (const x of got) score.set(x, (score.get(x) || 0) + 1);
  }
  return [...score].filter(([id, n]) => !inG.has(id) && n >= coRecall && taughtNode(g, id))
    .sort((a, b) => b[1] - a[1]).slice(0, cap).map(([id]) => id);
}

// 记一笔并判断。ids = 这次撞上的已有节点; turn = 回合标识(同一回合撞多次只算一笔)。返回 null 或 { ids, slugs, claims }
function record({ g, ids, turn, cfg, now = new Date(), sourceKind = 'user' }) {
  let conf;
  try { conf = cfg.json('main/cheatsheet_repeat'); } catch (_) { return null; }
  if (sourceKind !== 'user' || !conf || !conf.enabled || !g || !g.store || !g.dir) return null;
  const hit = [...new Set(ids || [])].filter((id) => taughtNode(g, id));
  if (!hit.length) return null;
  const at = nowLocalISO(now);
  const since = nowLocalISO(new Date(now.getTime() - conf.window_days * 86400e3));
  let list = readJson(g.dir, FILE).filter((r) => r.at >= since);
  for (const id of hit) if (!list.some((r) => r.turn === turn && r.id === id)) list.push({ at, turn, id });
  writeJson(g.dir, FILE, list);
  let logs = [];
  try { logs = g.store.db.all("SELECT top_ids FROM recall_log WHERE kind = 'query' AND at >= ?", [since]); } catch (_) {}
  const offered = new Set(readJson(g.dir, OFFERS).flatMap((o) => o.ids || []));
  for (const id of hit) {
    if (offered.has(id)) continue;
    const fam = kin(g, id, logs);
    const rows = list.filter((r) => fam.has(r.id) && taughtNode(g, r.id));
    if (new Set(rows.map((r) => r.turn)).size < conf.min_repeats) continue;
    const group = [...new Set(rows.map((r) => r.id))].filter((x) => !offered.has(x));
    const nodes = group.map((x) => taughtNode(g, x)).filter((m) => m && !covered(g, m));
    if (!nodes.length) continue;
    const more = siblings(g, group, logs, { coRecall: conf.co_recall || 2 }).filter((x) => !offered.has(x))
      .map((x) => taughtNode(g, x)).filter((m) => m && !covered(g, m));
    // 一条要求成不了一张卡(11-30 e2e haiku: 一条提醒规矩被纠正两次就弹了只有一条的卡片)
    if (nodes.length + more.length < (conf.min_items || 2)) continue;
    const all = [...nodes, ...more];
    writeJson(g.dir, OFFERS, [...readJson(g.dir, OFFERS), { day: at.slice(0, 10), ids: all.map((m) => m.id), kind: 'repeat' }]);
    return { ids: all.map((m) => m.id), slugs: all.map((m) => m.slug), claims: nodes.map((m) => m.claim || ''), more: more.map((m) => m.claim || '') };
  }
  return null;
}

// 宿主在回合结束时取走挂在 agent 上的提议, 渲染成给主人看的卡片(跟界面语言走)。没有就返回 ''
function takeCard(agent, { cfg, name, lang }) {   // lang: 卡片用哪种语言(不给 = 当前界面语言)
  const o = agent && agent._cheatsheetRepeatOffer;
  if (!o) return '';
  agent._cheatsheetRepeatOffer = null;
  const { head } = require('../lone-surrogate');
  return String(cfg.renderL('main/cheatsheet_repeat_card', {
    items: o.claims.map((c) => `- ${head(c, 80)}`).join('\n'),
    more: (o.more || []).length ? cfg.renderL('main/cheatsheet_repeat_more', { items: o.more.map((c) => `- ${head(c, 80)}`).join('\n') }, lang) : '',
    slugs: o.slugs.join('、'),
    personaName: name || '',
  }, lang)).replace(/\n{3,}/g, '\n\n');
}

module.exports = { record, takeCard, FILE };
