// ptt.js — 长按 Ctrl 说话(1.3, 作者 12-16): 窗口在前台时按住 Ctrl 单键 0.5 秒开始录音, 松开转文字接进输入框。
// 录音和转写走 renderer.js 的 toggleMic(跟点 🎤 同一条路, 没装语音组件照样先问代装), 不自动发送。
// 0.5 秒内按了别的键 = 组合键(Ctrl+C 等), 不录; 录音中按了别的键 = 这段作废, 组合键照常生效。
// 只管窗口内: 系统级全局热键要原生键盘钩子 + 辅助功能权限, 作者定了不做。
(() => {
  'use strict';
  const HOLD_MS = 500;
  const micBtn = document.getElementById('micBtn');
  if (!micBtn || typeof toggleMic !== 'function') return;
  const rec = () => window.audioRecorder;
  let timer = null;      // 按下了, 还没到 0.5 秒
  let mine = false;      // 这段录音是长按开的(鼠标点开的不归这里管)
  let held = false;      // Ctrl 还按着

  function idleMic() { micBtn.classList.remove('recording'); micBtn.textContent = '🎤'; micBtn.title = t('mic'); }
  function abort() {
    clearTimeout(timer); timer = null;
    if (mine && rec() && rec().active) { rec().cancel(); idleMic(); }
    mine = false;
  }

  async function begin() {
    timer = null; mine = true;
    await toggleMic();   // 第一次用可能先弹代装, 等它回来
    if (!rec() || !rec().active) { mine = false; return; }
    // 开麦那一下手已经松了(太短), 或者等的时候按了别的键(abort 已把 mine 清掉): 当没录
    if (!held || !mine) { mine = true; abort(); }
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Control') {
      if (e.repeat || timer || mine) return;
      if (e.shiftKey || e.altKey || e.metaKey) return;
      if (micBtn.disabled || (rec() && rec().active)) return;   // 正在转写 / 已经用鼠标在录
      held = true;
      timer = setTimeout(begin, HOLD_MS);
      return;
    }
    if (timer || mine) abort();
  }, true);

  window.addEventListener('keyup', (e) => {
    if (e.key !== 'Control') return;
    held = false;
    if (timer) { clearTimeout(timer); timer = null; return; }
    if (mine && rec() && rec().active) { mine = false; toggleMic(); }
  }, true);

  // 切走窗口时 keyup 收不到, 不能让麦一直开着
  window.addEventListener('blur', () => { held = false; abort(); });
})();
