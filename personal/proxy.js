// proxy.js — 把用户配的代理真正应用到「所有出网路径」。
//
// butler 出网有三类, 各走各的客户端, 一个都不能漏:
//   ① claude CLI 子进程(模型请求, 流量大头) —— 认 HTTP(S)_PROXY 环境变量, 靠继承 process.env
//   ② butler 自己的 fetch(bus / LINE / TG / 能力包工具) —— **Node 内建 fetch 不读任何代理环境变量**,
//      必须换成 undici 的 fetch 并挂全局 dispatcher。这是最容易漏的一类。
//   ③ node:https 的下载(whisper 引擎/模型) —— 同样不读环境变量, 见 voice-stt.js 改用 fetch。
//
// 注意 ②: npm 装的 undici 和 Node 内建 fetch 是**两个实例**, 只调 setGlobalDispatcher 不换 fetch
// 是没用的(实测内建 fetch 命中代理 0 次)。所以这里直接把 globalThis.fetch 换掉。
//
// 三种模式(settings.proxy.mode): off 直连 · manual 用户填的地址 · system 跟系统代理(作者 2026-12-10 定: 要用户自己选,
// 不是测到系统有代理就用)。旧设置没有 mode: enabled+url 当 manual, 否则 off。系统代理靠 Electron 的 resolveProxy 读,
// 结果缓存在 _sys; refreshSystem() 重读一次 —— 启动 · 保存设置 · 每次登 ChatGPT 前各调一次(用户常常装完才开代理软件),
// 另有 watchSystem() 在后台定时重读。
'use strict';

const { fetch: undiciFetch, EnvHttpProxyAgent, Agent, setGlobalDispatcher } = require('undici');

const ENV_KEYS = ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy', 'NO_PROXY', 'no_proxy'];
let _fetchPatched = false;
let _current = { on: false, mode: 'off', url: null, no_proxy: '', system: null };
let _last = null;                                   // 最近一次 apply 的设置, refreshSystem 读完系统代理后照它重套
let _sys = { url: null, raw: '', socks: false };    // 系统代理: raw 是 resolveProxy 原话, url 是能用的那条 HTTP(S) 代理
let _resolve = (target) => require('electron').session.defaultSession.resolveProxy(target);
const SYS_NO_PROXY = 'localhost,127.0.0.1,::1';     // 跟系统代理时本机回环永远直连(ChatGPT 登录回调 · 本机 API)

function current() { return { ..._current, system: { ..._sys } }; }
const modeOf = (p) => (['off', 'system', 'manual'].includes(p.mode) ? p.mode : (p.enabled && String(p.url || '').trim() ? 'manual' : 'off'));

// current() → apply() 能吃的形状, 供"测试连接"结束后原样还原。
function _asSettings(c) {
  return { proxy: { mode: c.mode, enabled: c.mode === 'manual', url: c.mode === 'manual' ? c.url || '' : '', no_proxy: c.userNoProxy || '' } };
}

// resolveProxy 的回话是 PAC 写法: "PROXY h:p; DIRECT" · "DIRECT" · "HTTPS h:p" · "SOCKS5 h:p"。只认 HTTP(S) 代理, undici 不会 SOCKS。
function parsePac(raw) {
  const parts = String(raw || '').split(';').map((x) => x.trim()).filter(Boolean);
  for (const t of parts) {
    const m = /^(PROXY|HTTP|HTTPS)\s+(\S+)$/i.exec(t);
    if (m) return { url: `${m[1].toUpperCase() === 'HTTPS' ? 'https' : 'http'}://${m[2]}`, socks: false };
  }
  return { url: null, socks: parts.some((t) => /^SOCKS/i.test(t)) };
}

// 重读系统代理并按最近的设置重套。读不到(不在 Electron 里 / 出错)当作系统没设代理。
async function refreshSystem(target = 'https://api.openai.com') {
  let raw = '';
  try { raw = String((await _resolve(target)) || ''); } catch (_) {}
  if (raw !== _sys.raw && _current.mode === 'system') console.log(`[proxy] 系统代理: ${_sys.raw || '(没读过)'} → ${raw || '(空)'}`);
  _sys = { ...parsePac(raw), raw };
  if (_last) apply(_last);
  return current();
}

// 选了系统代理时在后台跟着系统走: Chromium 刚启动时代理配置还没载入, resolveProxy 会先回 DIRECT(12-10 dev 实测),
// 所以启动 2 秒后再读一次; 之后每分钟读一次, 用户中途开关代理软件也跟得上。没选系统代理时什么都不做。
let _watch = null;
function watchSystem(firstMs = 2000, everyMs = 60000) {
  if (_watch) return;
  const tick = () => { if (_current.mode === 'system') refreshSystem().catch(() => {}); };
  const t = setTimeout(tick, firstMs); if (t.unref) t.unref();
  _watch = setInterval(tick, everyMs); if (_watch.unref) _watch.unref();
}

// 幂等: 设置面板改一次调一次。
function apply(settings) {
  _last = settings;
  const p = (settings && settings.proxy) || {};
  const mode = modeOf(p);
  const url = mode === 'manual' ? String(p.url || '').trim() : mode === 'system' ? (_sys.url || '') : '';
  const on = !!url;

  for (const k of ENV_KEYS) delete process.env[k];
  if (on) {
    // 大小写两套都设: 各家 CLI 认哪个的都有, 少设一个就有工具漏网。
    process.env.HTTP_PROXY = url;  process.env.http_proxy = url;
    process.env.HTTPS_PROXY = url; process.env.https_proxy = url;
    const np = String(p.no_proxy || '').trim() || (mode === 'system' ? SYS_NO_PROXY : '');
    if (np) { process.env.NO_PROXY = np; process.env.no_proxy = np; }
  }

  // EnvHttpProxyAgent 在构造时读上面刚设好的环境变量, 顺带白送 NO_PROXY 白名单支持。
  setGlobalDispatcher(on ? new EnvHttpProxyAgent() : new Agent());
  if (!_fetchPatched) { globalThis.fetch = undiciFetch; _fetchPatched = true; }

  const was = _current;
  _current = { on, mode, url: on ? url : null, no_proxy: on ? (process.env.NO_PROXY || '') : '', userNoProxy: String(p.no_proxy || '').trim() };
  if (was.on !== on || was.mode !== mode || was.url !== _current.url) notify();
  return current();
}

// 实际走不走代理一变(保存设置 · 系统代理软件开关), 推 proxy-changed 给所有窗口: 顶栏代理按钮当场出现/消失(proxy-chip.js)
function notify() {
  let wins = [];
  try { wins = require('electron').BrowserWindow.getAllWindows(); } catch (_) { return; }   // 不在 Electron 里(门禁)
  for (const w of wins) { try { w.webContents.send('proxy-changed', current()); } catch (_) {} }
}

// 人格级开关(12-25 作者定, 只有「用 / 不用」两档): 系统设置这里是总开关, 关着时谁都直连; 开着时人格设了
// useProxy=false 就直连。按人格走的是它的模型请求(子进程 env · Butler 引擎的 fetch) · 联网工具 · 外部 MCP 子进程,
// 登录 / 拉型号 / 检查更新 / hub / 通道这些全机共用的只看总开关(用全局 fetch, 不经这里)。
let _direct = null;   // 直连那套: 自己的 Agent, 不碰全局 dispatcher
function fetchFor(useProxy = true) {
  if (useProxy !== false && _current.on) return globalThis.fetch;
  if (!_direct) { const a = new Agent(); _direct = (u, o = {}) => undiciFetch(u, { ...o, dispatcher: a }); }
  return _direct;
}
// 拼好的子进程 env 里摘掉代理变量(人格设了不用代理时); 用代理就原样返回
function stripEnv(env, useProxy = true) {
  if (useProxy !== false || !env) return env;
  for (const k of ENV_KEYS) delete env[k];
  return env;
}
// 这个人格此刻实际走不走代理, 给界面和失败提示用: why = on · persona_off · master_off · sys_none · sys_socks
function stateFor(useProxy = true) {
  const c = current();
  if (!c.on) return { on: false, url: null, mode: c.mode, why: c.mode === 'system' ? (c.system.socks ? 'sys_socks' : 'sys_none') : 'master_off' };
  if (useProxy === false) return { on: false, url: null, mode: c.mode, why: 'persona_off', masterUrl: c.url };
  return { on: true, url: c.url, mode: c.mode, why: 'on' };
}

// 子进程 env 白名单用: 只有开着代理(且这个人格用代理)才吐出这几个键。
// (bus MCP 子进程的 env 是白名单式的, 不继承 process.env 全量, 漏了这几个就不走代理)
function envForChild(useProxy = true) {
  if (!_current.on || useProxy === false) return {};
  const out = {};
  for (const k of ENV_KEYS) if (process.env[k]) out[k] = process.env[k];
  return out;
}

// 「测试连接」按钮: 让用户填完能当场知道通没通, 而不是等下次对话失败才发现。
// 打 Anthropic API 根路径 —— 无需凭证, 能收到任何 HTTP 状态码就说明链路通了。
async function test(settings, timeoutMs = 8000) {
  const saved = current();
  const t0 = Date.now();
  try {
    apply(settings);
    if (modeOf((settings && settings.proxy) || {}) === 'system') await refreshSystem();
    const resp = await fetch('https://api.anthropic.com/v1/models', {
      method: 'GET', signal: AbortSignal.timeout(timeoutMs),
    });
    return { ok: true, status: resp.status, ms: Date.now() - t0,
             detail: `连通 (HTTP ${resp.status}) · ${Date.now() - t0}ms` };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, detail: `连不上: ${e.message}` };
  } finally {
    // 测试用的是"待验证"的设置, 不能就这么留下 —— 恢复成测试前的状态, 由调用方决定要不要保存。
    apply(_asSettings(saved));
  }
}

module.exports = { apply, test, current, envForChild, fetchFor, stripEnv, stateFor, refreshSystem, watchSystem, parsePac, _setResolver: (f) => { _resolve = f; } };
