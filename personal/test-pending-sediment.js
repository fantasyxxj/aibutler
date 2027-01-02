// test-pending-sediment.js — 存档时模型用不了: 原话暂存放行, 模型能用时补存 (core/agent/pending-sediment.js)。
// 病因(2026-12-31 作者提): 旧模型 429 / 额度满时换接入方式要先用它存档, 存不成就拒绝切换, 人格卡死在坏模型上;
// 挂起中退出则直接跳过存档, 没存的活白丢。
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { Butler } = require('../core/agent');
const { sedimentOne, needsSediment, sedStatus } = require('./quit-sediment');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓ ' + msg); } else { fail++; console.log('  ✗ ' + msg); } };

function mkAgent(turns) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-pending-sed-'));
  fs.mkdirSync(path.join(tmp, 'memory'), { recursive: true });
  const b = new Butler(tmp, { name: '暂存测试体' });
  b.setCallbacks({
    onText: () => {}, onActivity: () => {}, onTool: () => {}, onToolDone: () => {}, onUsage: () => {}, onResult: () => {},
    getRecentTurns: (n) => turns.slice(-n),
  });
  b.submit = async () => {};
  b.clear = async (reason) => { b._cleared = (b._cleared || 0) + 1; b.dirtySinceLastClear = false; return { ok: true, reason, droppedUsrMsgs: 0 }; };
  return b;
}
const T0 = Date.now() - 3600_000;
const sample = () => [
  { role: 'user', text: '旧的, 上次存档之前说的', ts: T0 },
  { role: 'user', text: '把营业时间改成 10 点开门', ts: T0 + 120_000 },
  { role: 'assistant', text: '好的, 已改成 10 点', ts: T0 + 130_000 },
];
const readPending = (b) => { try { return JSON.parse(fs.readFileSync(b._pendingPath(), 'utf8')); } catch (_) { return null; } };
const readCtx = (b) => { try { return JSON.parse(fs.readFileSync(path.join(b.memoryDir, 'ctx_last.json'), 'utf8')).captured_at; } catch (_) { return null; } };
const writeCtxLast = (b, at) => fs.writeFileSync(path.join(b.memoryDir, 'ctx_last.json'), JSON.stringify({ captured_at: at, turns: [] }));

(async () => {
  console.log('[1] 判据: 挂起中且流已死也算要存档; 遮罩状态三态');
  ok(needsSediment({ dirtySinceLastClear: true, _authBlocked: true, _q: null, sessionId: null }) === true, '挂起 + 流死 + 有没存的活 → 要处理(以前被当成 not_dirty 跳过)');
  ok(needsSediment({ dirtySinceLastClear: true, _authBlocked: false, _q: {}, sessionId: 's' }) === true, '正常有活 → 要存');
  ok(needsSediment({ dirtySinceLastClear: false, _authBlocked: true }) === false, '没活 → 不存');
  ok(needsSediment({ dirtySinceLastClear: true, _authBlocked: false, _q: null, sessionId: 's' }) === false, '没挂起且流死 → 维持老行为跳过');
  ok(sedStatus({ ok: true, stashed: true }) === 'stashed' && sedStatus({ ok: true }) === 'done' && sedStatus({ ok: false }) === 'error', 'sedStatus 三态');

  console.log('[2] 挂起中(额度满)换接入/退出: 不问模型, 原话暂存放行');
  {
    const b = mkAgent(sample());
    writeCtxLast(b, T0 + 60_000);
    b.dirtySinceLastClear = true; b._authBlocked = true; b._q = null;
    let asked = false; b._askUntilDoneOrDead = async () => { asked = true; return ''; };
    const t0 = Date.now();
    const r = await sedimentOne({ butler: b }, '切换接入方式');
    ok(r.ok === true && r.stashed === true, `返回 ok + stashed(${JSON.stringify(r)})`);
    ok(Date.now() - t0 < 1000 && !asked, '没去问模型, 当场返回');
    const d = readPending(b);
    ok(d && d.entries.length === 1 && d.entries[0].turns.length === 2, '只收上次存档(ctx_last.captured_at)之后的 2 条');
    ok(d && d.entries[0].turns[0].text.includes('10 点开门'), '原话原样进了暂存');
    ok(b.dirtySinceLastClear === false, '脏标摘掉, 后面的流程不再重复暂存');
    b.dirtySinceLastClear = true;
    await sedimentOne({ butler: b }, '退出 butler');
    const d2 = readPending(b);
    ok(d2.entries.length === 1, '紧接着再走一次挂起暂存: 分界已推进, 没有重收同一批原话');
    ok(readCtx(b) === T0 + 60_000, '没动 ctx_last(不触发新会话唤醒轮去抢答那条提问)');
  }

  console.log('[3] 存档那一轮撞上 429: 暂存后照常清空, 退出/切换不被拦');
  {
    const b = mkAgent(sample());
    b.dirtySinceLastClear = true; b.sessionId = 'sess'; b._q = {};
    b._askUntilDoneOrDead = async () => { b._lastTurnError = '429 rate_limit: quota exceeded'; return ''; };
    const r = await b.doClearWithSediment('关闭人格', 1000, { skipWake: true, keepContextOnSedimentFail: true });
    ok(r.sediment && r.sediment.ok === true && r.sediment.stashed === true, `sediment ok + stashed(${JSON.stringify(r.sediment)})`);
    ok(b._cleared === 1 && !r.keptContext, '照常清空(暂存里有原话, 清掉不丢)');
    ok(readPending(b) && readPending(b).entries[0].error.includes('429'), '暂存记下了报错原文');
  }

  console.log('[4] 回归: 模型好好的但存档轮没调模型 → 仍判失败, 不暂存');
  {
    const b = mkAgent(sample());
    b.dirtySinceLastClear = true; b.sessionId = 'sess'; b._q = {};
    b._askUntilDoneOrDead = async () => '';
    const r = await b.doClearWithSediment('关闭人格', 1000, { skipWake: true, keepContextOnSedimentFail: true });
    ok(r.sediment.ok === false && !r.sediment.stashed && r.keptContext === true, '非模型故障的失败照旧保留上下文');
    ok(!fs.existsSync(b._pendingPath()), '没写暂存文件');
  }

  console.log('[5] 多次暂存追加, 总量超限丢最早的');
  {
    const big = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `第${i}条 ` + 'x'.repeat(1000), ts: Date.now() - 1000 + i }));
    const b = mkAgent(big);
    b._authBlocked = true;
    b._stashPendingSediment('一', 0);
    b._stashPendingSediment('二', 0);
    const d = readPending(b);
    const total = d.entries.reduce((n, e) => n + e.turns.reduce((m, t) => m + t.text.length, 0), 0);
    ok(total <= 60000, `总量封顶(${total} 字)`);
    ok(d.entries[d.entries.length - 1].reason === '二' && d.entries[d.entries.length - 1].turns.length === 40, '最新一批完整保留');
  }

  console.log('[6] 补存: 正常跑完才删文件; 失败留着且冷却');
  {
    const b = mkAgent(sample());
    b._authBlocked = true; b._stashPendingSediment('切换接入方式', 0); b._authBlocked = false;
    let body = '';
    b.runAlone = async (text) => { body = text; b._lastTurnError = '503 server_error'; };
    let r = await b._flushPendingSediment();
    ok(r.ok === false && fs.existsSync(b._pendingPath()), '补存那轮也报错 → 文件留着');
    ok(body.includes('10 点开门') && !/\{\{\w+\}\}/.test(body), '补存提示带了原话, 占位都填上了');
    r = await b._flushPendingSediment();
    ok(r.reason === 'cooldown', '刚失败过 → 冷却中不再撞');
    const m0 = b.preferredModel; b.preferredModel = 'another-model';
    let tried = false; b.runAlone = async () => { tried = true; b._lastTurnError = 'still down'; };
    r = await b._flushPendingSediment();
    ok(tried && r.reason !== 'cooldown', '换了模型 → 不受上一个模型的冷却限制, 当场再试');
    b.preferredModel = m0;
    const d = readPending(b); d.last_try_at = Date.now() - 11 * 60 * 1000; fs.writeFileSync(b._pendingPath(), JSON.stringify(d));
    b.runAlone = async () => { b._apiSteps = (b._apiSteps || 0) + 2; };
    r = await b._flushPendingSediment();
    ok(r.ok === true && !fs.existsSync(b._pendingPath()), '冷却过后模型正常 → 补存成功, 文件删掉');
  }

  console.log('[7] 挂起中不补存; 一轮正常收尾才触发');
  {
    const b = mkAgent(sample());
    b._authBlocked = true; b._stashPendingSediment('退出', 0);
    let ran = 0; b.runAlone = async () => { ran++; b._apiSteps = (b._apiSteps || 0) + 1; };
    const r = await b._flushPendingSediment();
    ok(r.ok === false && ran === 0 && fs.existsSync(b._pendingPath()), '模型还挂着 → 不发补存轮');
    b._authBlocked = false;
    b._pendingSedimentKick();
    await new Promise((res) => setTimeout(res, 50));
    ok(ran === 1 && !fs.existsSync(b._pendingPath()), '模型恢复后一轮正常收尾 → 自动补存');
  }

  console.log('[8] 切换接入: 挂起时那条没答上的真人消息, 等补存完再在新会话重发');
  {
    const old = mkAgent(sample());
    old._authBlocked = true; old._lastSubmitPayload = { text: '帮我查一下反洗钱条文', attachments: null, opts: { sourceKind: 'user' } };
    const p = old._unansweredAfterFault();
    ok(p && p.text === '帮我查一下反洗钱条文', '旧会话交出那条消息');
    old._authBlocked = false;
    ok(old._unansweredAfterFault() === null, '没挂起(答上了)就不交');
    const z = mkAgent(sample());
    z._authBlocked = true; z._stashPendingSediment('切换接入方式', 0); z._authBlocked = false;
    const seq = [];
    z.runAlone = async () => { seq.push('flush'); z._apiSteps = (z._apiSteps || 0) + 1; };
    z.submit = async (text) => { seq.push('submit'); };
    await z._replayUnanswered(p);
    ok(seq.join(',') === 'flush,submit' && !fs.existsSync(z._pendingPath()), `没人起补存时重发自己先补(${seq.join(',')})`);
    const b = mkAgent(sample());
    const order = [];
    b._pendingFlushing = true;
    setTimeout(() => { order.push('flush-done'); b._pendingFlushing = false; }, 2600);
    b.submit = async (text) => { order.push('submit:' + text); };
    const r = await b._replayUnanswered(p);
    ok(r.replayed && order.join(',') === 'flush-done,submit:帮我查一下反洗钱条文', `补存做完才重发(${order.join(',')})`);
    const c = mkAgent(sample()); c._authBlocked = true; let sent = false; c.submit = async () => { sent = true; };
    const r2 = await c._replayUnanswered(p);
    ok(!r2.replayed && !sent, '新接入也挂起 → 不重发');
  }

  console.log(`\n结果: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
