// test-ptt.js — 长按 Ctrl 说话(renderer/ptt.js)的按键逻辑门禁: 假窗口 + 假录音器 + 假 toggleMic, 不起 Electron。
// 跑: node personal/test-ptt.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'renderer/ptt.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (c, name) => { if (c) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function rig({ startDelay = 0 } = {}) {
  const win = new EventTarget();
  const log = [];
  const recorder = { active: false, cancel() { this.active = false; log.push('cancel'); } };
  const micBtn = { disabled: false, textContent: '🎤', title: '', classList: { remove() {}, add() {} } };
  async function toggleMic() {
    if (recorder.active) { recorder.active = false; log.push('stop'); return; }
    await sleep(startDelay);
    recorder.active = true; log.push('start');
  }
  win.audioRecorder = recorder;
  const ctx = { window: win, document: { getElementById: () => micBtn }, toggleMic, t: (k) => k, setTimeout, clearTimeout };
  vm.runInNewContext(SRC, ctx);
  const key = (type, k, extra = {}) => { const e = new Event(type); Object.assign(e, { key: k, repeat: false, shiftKey: false, altKey: false, metaKey: false }, extra); win.dispatchEvent(e); };
  return { win, log, recorder, micBtn, key };
}

(async () => {
  console.log('[长按 Ctrl 说话]');
  {
    const r = rig();
    r.key('keydown', 'Control'); await sleep(550);
    ok(r.log.join() === 'start', '按住 0.5 秒开始录音');
    r.key('keyup', 'Control'); await sleep(10);
    ok(r.log.join() === 'start,stop', '松开停止并转写');
  }
  {
    const r = rig();
    r.key('keydown', 'Control'); await sleep(200); r.key('keyup', 'Control'); await sleep(450);
    ok(r.log.length === 0, '按不到 0.5 秒不录');
  }
  {
    const r = rig();
    r.key('keydown', 'Control'); await sleep(100); r.key('keydown', 'c', { ctrlKey: true }); await sleep(500);
    ok(r.log.length === 0, 'Ctrl+C 不触发录音');
  }
  {
    const r = rig();
    r.key('keydown', 'Control'); await sleep(550); r.key('keydown', 'v', { ctrlKey: true }); await sleep(10);
    ok(r.log.join() === 'start,cancel' && !r.recorder.active, '录音中按别的键: 作废不转写');
    r.key('keyup', 'Control'); await sleep(10);
    ok(r.log.join() === 'start,cancel', '作废后松开 Ctrl 不再转写');
  }
  {
    const r = rig();
    r.key('keydown', 'Control', { shiftKey: true }); await sleep(550);
    ok(r.log.length === 0, 'Shift+Ctrl 不算');
  }
  {
    const r = rig();
    r.recorder.active = true;   // 已经用鼠标点开在录
    r.key('keydown', 'Control'); await sleep(550); r.key('keyup', 'Control'); await sleep(10);
    ok(r.log.length === 0 && r.recorder.active, '鼠标开的录音不插手');
  }
  {
    const r = rig();
    r.key('keydown', 'Control'); await sleep(550); r.win.dispatchEvent(new Event('blur')); await sleep(10);
    ok(r.log.join() === 'start,cancel' && !r.recorder.active, '切走窗口: 麦关掉、作废');
  }
  {
    const r = rig({ startDelay: 150 });   // 开麦慢(第一次要等代装之类)
    r.key('keydown', 'Control'); await sleep(560); r.key('keyup', 'Control'); await sleep(200);
    ok(r.log.join() === 'start,cancel' && !r.recorder.active, '开麦途中就松手: 麦不留着');
  }
  {
    const r = rig({ startDelay: 150 });
    r.key('keydown', 'Control'); await sleep(560); r.key('keydown', 'a', { ctrlKey: true }); await sleep(200);
    ok(r.log.join() === 'start,cancel' && !r.recorder.active, '开麦途中按了别的键: 麦不留着');
  }
  console.log(`\n${fail ? '❌' : '✅'} test-ptt: ${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
