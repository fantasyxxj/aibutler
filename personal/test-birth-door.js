// 出生作业跑完之前用户说的话要在门口等(core/agent/compact.js holdDoor + _awaitWake), 跑完再单独成一轮,
// 不并进出生那一轮(12-25 haiku 4.5 把出生中途收到的规矩写进交接笔记没存)。不起 electron, 不连模型。
'use strict';
require('./host-wiring');   // 个人版宿主接线: 直接 require core 模块的进程都得先接
const fs = require('fs');
const path = require('path');
const CompactMixin = require('../core/agent/compact');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const agent = () => { const a = Object.create(CompactMixin.prototype); a.name = 't'; return a; };

(async () => {
  console.log('\n[门口等出生跑完]');
  let a = agent(), done;
  const birth = new Promise((r) => { done = r; });
  ok(a.holdDoor(birth, 5000) === birth, 'holdDoor 原样返回出生那一轮(报错照旧抛给调用方)');
  let passed = false;
  const user = a._awaitWake().then(() => { passed = true; });
  await sleep(300);
  ok(!passed, '出生没跑完: 用户的话在门口等着(过了默认之外的时长也不放)');
  done('fin'); await user;
  ok(passed && a._waking === null && !a._doorMs, '出生一结束就放行, 门和时长都清掉');

  console.log('\n[等太久就放行, 消息不丢]');
  a = agent();
  a.holdDoor(new Promise(() => {}), 200);
  const t0 = Date.now(); await a._awaitWake();
  ok(Date.now() - t0 >= 180 && Date.now() - t0 < 2000, '超过调用方给的门限(这里 200ms)就放行');

  console.log('\n[出生报错也放行]');
  a = agent();
  const bad = Promise.reject(new Error('500'));
  let thrown = false;
  try { await a.holdDoor(bad, 5000); } catch (_) { thrown = true; }
  await a._awaitWake();
  ok(thrown && a._waking === null, '出生那一轮报错: 调用方照样收到错误, 门也开了');

  console.log('\n[接线]');
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const exp = main.slice(main.indexOf('async function runBirthExperience'), main.indexOf('function resumeBirth'));
  ok((exp.match(/holdDoor\(s\.butler\.askOnce\([^)]*_alone: true/g) || []).length === 2, '出生正文和补提两处都走 holdDoor, 且带 _alone(否则会在门口等自己)');
  ok(/BIRTH_DOOR_MS = 600000/.test(main), '出生门限 10 分钟(默认 180 秒会在出生跑完前放行)');
  ok(/_birthRunning\) sendUI\('activity'.*birth_wait_note/.test(main), '出生中发话: 界面提示会在出生做完后第一个回');
  const UI = { 'zh-CN': {}, 'zh-TW': {}, en: {}, ja: {} };
  require('./i18n-prefs')(UI);
  ok(Object.values(UI).every((s) => s.birth_wait_note), 'birth_wait_note 四语都有');

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
