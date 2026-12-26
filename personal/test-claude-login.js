// test-claude-login.js — Claude 订阅登录子进程(personal/claude-login.js): 成功判据 · 取消 · 重新打开(换一个 CLI, 旧的退出不算数)。
// 假 spawn, 不真起 claude CLI、不开浏览器。
'use strict';
const { EventEmitter } = require('events');
const { create } = require('./claude-login');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ✓ ${m}`); } else { fail++; console.log(`  ✗ ${m}`); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` · 实际 ${JSON.stringify(a)}`}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeSpawn(kids) {
  return () => {
    const c = new EventEmitter();
    c.pid = 1000 + kids.length; c.killed = false;
    c.stdout = new EventEmitter(); c.stderr = new EventEmitter();
    c.kill = () => { if (c.killed) return; c.killed = true; setTimeout(() => c.emit('exit', null), 5); };
    kids.push(c);
    return c;
  };
}

(async () => {
  console.log('[成功: CLI 自己退出 + 凭证指纹变了]');
  let stamp = 'A';
  let kids = [];
  let L = create({ bin: 'claude', readStamp: () => stamp, log: () => {}, spawn: fakeSpawn(kids) });
  eq([L.waiting(), L.cancel().ok, L.reopen().ok], [false, false, false], '没在登录: 取消 / 重新打开都不做事');
  let p = L.run();
  eq(L.waiting(), true, '在等浏览器');
  stamp = 'B'; kids[0].emit('exit', 0);
  eq(await p, { ok: true }, '登上了');
  eq(L.waiting(), false, '不再等');

  console.log('\n[取消]');
  kids = []; stamp = 'A';
  L = create({ bin: 'claude', readStamp: () => stamp, log: () => {}, spawn: fakeSpawn(kids) });
  p = L.run();
  eq(L.cancel().ok, true, '点取消');
  eq(await p, { ok: false, error: 'cancelled' }, '立刻返回 cancelled');
  eq(kids[0].killed, true, 'CLI 被停掉');

  console.log('\n[重新打开: 停掉这次再起一次]');
  kids = []; stamp = 'A';
  const logs = [];
  L = create({ bin: 'claude', readStamp: () => stamp, log: (s) => logs.push(s), spawn: fakeSpawn(kids) });
  p = L.run();
  eq(L.reopen().ok, true, '点重新打开');
  eq([kids.length, kids[0].killed, kids[1].killed], [2, true, false], '旧 CLI 停掉, 新起一个');
  await sleep(1400);   // 旧那个的退出(和它的 1.2 秒宽限)不能把这次判成失败
  eq(L.waiting(), true, '旧 CLI 退出不算数, 还在等新的');
  stamp = 'C'; kids[1].emit('exit', 0);
  eq(await p, { ok: true }, '新的那次登上');
  ok(logs.some((s) => s.includes('重新打开登录页')), '日志记了重新打开');

  console.log('\n[没登完就退出 · spawn 失败]');
  kids = []; stamp = 'A';
  L = create({ bin: 'claude', readStamp: () => stamp, log: () => {}, spawn: fakeSpawn(kids) });
  p = L.run();
  kids[0].emit('exit', 1);
  eq((await p).ok, false, '指纹没变: 算没登上');
  L = create({ bin: 'claude', readStamp: () => 'A', log: () => {}, spawn: () => { throw new Error('ENOENT'); } });
  eq(await L.run(), { ok: false, code: 'spawn', error: 'ENOENT' }, 'spawn 失败直接返回(code=spawn, 界面据此说「登录程序起不来」)');
  eq(L.waiting(), false, 'spawn 失败后不卡在等待');

  console.log(`\n${pass} 过 / ${fail} 挂`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
