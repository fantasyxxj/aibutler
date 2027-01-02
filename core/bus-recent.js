// 本机人格最近给谁发过 bus 消息(只在内存里, 重启清空)。
// 用处: 收件那边判唤醒 —— 我 30 分钟内给对方发过, 对方的回信就算不带 [P0- 也立即叫醒,
// 不进 10 分钟攒批(作者 12-26 定; 原因: 一号老师等二号老师回信, 每条都晚 10 分钟才交到)。
const sent = new Map();   // `${from}|${to}` → 最近一次发出的时间戳

const key = (from, to) => `${String(from || '').trim()}|${String(to || '').trim()}`;

function noteSent(from, to, at = Date.now()) {
  if (!from || !to) return;
  sent.set(key(from, to), at);
}

function sentWithin(from, to, ms, now = Date.now()) {
  const at = sent.get(key(from, to));
  return at != null && now - at <= ms;
}

function _reset() { sent.clear(); }

module.exports = { noteSent, sentWithin, _reset };
