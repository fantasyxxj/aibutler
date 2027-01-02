// sandbox-float.js — 插件里的"全屏"改成管家窗口内的浮层(12-31 作者定, 起因老黄资金网络图放大进不了系统全屏)。
//
// 插件 iframe 不给 allowfullscreen(系统全屏会把整个窗口拉成全屏、盖住别的程序), 所以包调 requestFullscreen
// 原本直接被 policy 拦。现在沙箱桥把 requestFullscreen / exitFullscreen / fullscreenElement 接过来:
//   包里那个元素在 iframe 内铺满(.__bfloat) → 告诉宿主 → 宿主把这块插件(wrap)放进浏览器顶层(popover),
//   铺满整个窗口、盖在界面上方; 底下对话、工作台、常驻板一点不动。
// 🔴 popover 顶层不挪 DOM 节点, iframe 不重载 —— 图里展开的节点、缩放比例都还在。position:fixed 做不到这一点:
//    外层有 transform / overflow 就会被裁成卡片大小。
// 退出: 顶部「✕ 退出」、窗口里按 Esc、插件里按 Esc(桥转来)、包自己调 exitFullscreen, 四条都回到同一个 set(false)。
// 包照写标准的全屏 API 就行, 不用知道有这层; document.fullscreenEnabled 恒为 true, fullscreenchange 照常派发。
(function () {
  'use strict';

  // 注进沙箱的那段(拼在 BRIDGE 之后、包的脚本之前)。只认宿主发来的 {t:'float'} 回执。
  const FLOAT_BRIDGE = `
(function(){
  'use strict';
  var cur = null;
  function post(m){ parent.postMessage(m, '*'); }
  var st = document.createElement('style');
  st.textContent = '.__bfloat{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;'
    + 'max-width:none!important;max-height:none!important;margin:0!important;z-index:2147483646!important;'
    + 'box-sizing:border-box!important;background:var(--panel-2)}';
  (document.head || document.documentElement).appendChild(st);
  function fire(){ try { document.dispatchEvent(new Event('fullscreenchange')); } catch (e) {} try { document.dispatchEvent(new Event('webkitfullscreenchange')); } catch (e) {} }
  function enter(el){
    if (cur && cur !== el) cur.classList.remove('__bfloat');
    cur = el; el.classList.add('__bfloat');
    post({ t: 'float', on: true }); setTimeout(fire, 0);
    return Promise.resolve();
  }
  function leave(tell){
    if (!cur) return Promise.resolve();
    cur.classList.remove('__bfloat'); cur = null;
    if (tell) post({ t: 'float', on: false });
    setTimeout(fire, 0);
    return Promise.resolve();
  }
  var req = function(){ return enter(this); };
  Element.prototype.requestFullscreen = req;
  Element.prototype.webkitRequestFullscreen = req;
  document.exitFullscreen = function(){ return leave(true); };
  document.webkitExitFullscreen = document.exitFullscreen;
  ['fullscreenElement', 'webkitFullscreenElement'].forEach(function(k){ Object.defineProperty(document, k, { configurable: true, get: function(){ return cur; } }); });
  ['fullscreenEnabled', 'webkitFullscreenEnabled'].forEach(function(k){ Object.defineProperty(document, k, { configurable: true, get: function(){ return true; } }); });
  window.addEventListener('keydown', function(e){ if (e.key === 'Escape' && cur) { e.preventDefault(); leave(true); } }, true);
  window.addEventListener('message', function(e){ var m = e.data; if (m && m.t === 'float' && !m.on) leave(false); });
})();`;

  /* 宿主侧: 给一块插件(wrap)装上浮层开关。返回 { set(on), on() }。
     deps: { doc, frame, send(msg), label() -> '✕ 退出' 文案 } */
  function attach(wrap, deps) {
    const d = deps.doc;
    let on = false, prevH = '', bar = null;
    const supported = typeof wrap.showPopover === 'function';
    function onKey(e) { if (e.key === 'Escape' && on) { e.preventDefault(); e.stopPropagation(); set(false); } }
    function set(next) {
      next = !!next;
      if (next === on) return;
      on = next;
      if (on) {
        prevH = deps.frame.style.height;
        wrap.setAttribute('popover', 'manual');
        wrap.classList.add('ui-float');
        bar = d.createElement('button');
        bar.type = 'button';
        bar.className = 'ui-float-close';
        bar.textContent = (deps.label && deps.label()) || '✕ Esc';
        bar.addEventListener('click', () => set(false));
        wrap.appendChild(bar);
        deps.frame.style.height = '100%';
        if (supported) { try { wrap.showPopover(); } catch (_) {} }
        d.addEventListener('keydown', onKey, true);
        try { deps.frame.focus(); } catch (_) {}
      } else {
        d.removeEventListener('keydown', onKey, true);
        if (supported) { try { wrap.hidePopover(); } catch (_) {} }
        wrap.classList.remove('ui-float');
        wrap.removeAttribute('popover');
        if (bar) { bar.remove(); bar = null; }
        deps.frame.style.height = prevH;
        deps.send({ t: 'float', on: false });   // 宿主这边退的(✕ / Esc): 通知包里把元素放回去
      }
    }
    return { set, on: () => on };
  }

  const api = { FLOAT_BRIDGE, attach };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.UiFloat = api;
})();
