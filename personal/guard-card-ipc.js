// guard-card-ipc.js — 授权卡片(core/guard-card.js)在个人版主进程这一侧, 自己注册, main.js 只 require + init 一次。
//   core 拦下一次调用发 'card' → 记进那个人格的会话历史(kind guard-card, 重开窗口还画得出来)+ 推 guard-event 给主窗画卡片;
//   同一张没点的卡又被拦一次: 不叠新的, 主窗把它挪到最下面。点了按钮发 'update' → 历史里那条跟着改状态。
//   卡片按钮 → guard-decide → core resolve(记钥匙 / 存规则), 然后递一句话叫人格原样再调一次。
// 纯 node 下也能 require(门禁直接调这里的函数)。
'use strict';

const Card = require('../core/guard-card');
let electron = {};
try { electron = require('electron') || {}; } catch (_) { electron = {}; }
const ipcMain = electron && typeof electron.ipcMain === 'object' ? electron.ipcMain : null;

let host = () => ({ sessions: new Map(), sendUI: () => {}, markActivity: () => {} });

const sidOfAgent = (agent) => { for (const [sid, s] of host().sessions) if (s && s.butler === agent) return sid; return null; };

// 历史里同一张卡只有一条: 新卡追加, 旧卡(又被拦 / 点过了)就地换成最新状态
function record(s, card) {
  if (!s || !Array.isArray(s.convo)) return;
  const m = s.convo.find((x) => x && x.kind === 'guard-card' && x.guardCard && x.guardCard.id === card.id);
  if (m) m.guardCard = card;
  else s.convo.push({ role: 'system', kind: 'guard-card', ts: Date.now(), guardCard: card, text: `🔒 ${card.labels.title}: ${card.items.map((x) => x.text).join(' · ').slice(0, 200)}` });
  try { s.persist(); } catch (_) {}
}
function onCard(e, type) {
  const { agent, card } = e;
  const sid = sidOfAgent(agent); if (!sid) return;
  e.shown = true;
  record(host().sessions.get(sid), card);
  host().sendUI('guard-event', { sid, type, card });
}
Card.events.on('card', (e) => onCard(e, 'card'));
Card.events.on('update', (e) => onCard(e, 'update'));

function decide({ sid, id, action } = {}) {
  const s = host().sessions.get(sid);
  if (!s || !s.butler) return { ok: false, error: 'no_session' };
  return Card.resolve(s.butler, id, action, {
    tell: (msg) => { try { host().markActivity(s); } catch (_) {} return s.butler.submit(msg, undefined, { sourceKind: 'auto' }); },
  });
}
// 历史里画出来的卡: 问一下运行时还认不认得它(重开过就认不得了 → 按钮作废, 显示过期)
function get({ sid, id } = {}) {
  const s = host().sessions.get(sid);
  const card = s && s.butler ? Card.getCard(s.butler, id) : null;
  return card ? { ok: true, card } : { ok: false, error: 'gone' };
}

if (ipcMain) {
  ipcMain.handle('guard-decide', (_e, a) => decide(a || {}));
  ipcMain.handle('guard-card-get', (_e, a) => get(a || {}));
}

module.exports = { init(fn) { host = fn; }, decide, get, record };
