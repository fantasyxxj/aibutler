// model-limits-ipc.js — 人格「AI」页和顶栏用的两样: 思考开关能不能调(实测) · 上下文上限(用户填的)。自注册, main.js 只 init 一下。
//   thinking-probe     { credentialId, model, accessMode, force? } → { ok, show, default, style, reason? }
//                      按「凭据 + 型号」缓存在数据目录 app/cache/thinking-probe.json, force 才重测(core/thinking-probe.js)
//   window-limit-get   { credentialId, model, accessMode, homeDir? } → { value, text, effective: { window, tier } | null }
//   window-limit-set   { credentialId, model, accessMode, value } → value 是 '1M' / '200K' / 数字 / 空串(=删掉, 回到默认判定)
// 上下文上限存在 models/windows.json 的「凭据名 → 型号」下(订阅没有凭据, 存顶层「型号」), 是渠道 + 型号的属性,
// 同凭据同型号的人格一起变; 写完当场让已打开的那几个按新值重算, 不用重开。
'use strict';

const fs = require('fs');
const path = require('path');
const { ipcMain } = require('electron');
const settings = require('./settings');
const paths = require('./paths');
const cfgLoader = require('./config-loader');
const { accessConfig, modelForAccess, openaiCompatBase } = require('../core/agent/env');
const { probeThinking, skipReason } = require('../core/thinking-probe');
const { anthropicBase } = require('../core/model-tier');

const PREFIX = /^(deepseek|openai|compat|anthropic)\//;
const bare = (m) => String(m || '').replace(PREFIX, '');
let host = () => ({ sessions: new Map() });
const { parseTokens, fmtTokens, limitOf } = require('../core/window-limit');

function credName(accessMode, credentialId) {
  if (accessMode !== 'api') return '';
  const s = settings.read();
  const c = (s.credentials || []).find((x) => x.id === (credentialId || s.defaultCredentialId)) || {};
  return c.name || '';
}

function windowsFile() {
  const root = cfgLoader.overrideRoot() || path.join(paths.dataDir(), 'app', 'config');
  return path.join(root, 'models', 'windows.json');
}
function readWindows() {
  try { return JSON.parse(fs.readFileSync(windowsFile(), 'utf8')) || {}; } catch (_) { return {}; }
}

// ── 思考开关 ──
const probeFile = () => path.join(paths.dataDir(), 'app', 'cache', 'thinking-probe.json');
function readProbes() { try { return JSON.parse(fs.readFileSync(probeFile(), 'utf8')) || {}; } catch (_) { return {}; } }
const inflight = new Map();

ipcMain.handle('thinking-probe', async (_e, { credentialId = '', model = '', accessMode = 'api', force = false } = {}) => {
  const skip = skipReason({ accessMode, model: bare(model) });
  if (skip) return { ok: true, show: false, reason: skip };
  if (!model) return { ok: true, show: false, reason: 'no_model' };
  const key = `${credentialId}|${bare(model)}`;
  const cache = readProbes();
  if (!force && cache[key] && cache[key].ok) return cache[key];
  if (inflight.has(key)) return inflight.get(key);
  const run = (async () => {
    const a = accessConfig(true, null, credentialId);
    if (!a) return { ok: false, show: false, reason: 'no_key' };
    const wire = modelForAccess(bare(model), true, null, credentialId, 'butler');
    const family = (PREFIX.exec(wire) || [])[1] || 'anthropic';
    // 凭据自己定了协议的地址照用; 没定的(网关按型号名换成 compat 的)补版本段 —— 与建流时 env.js applyAccessEnv 同口径
    const derived = family === 'compat' && !require('../core/model-tier').explicitProtocol(a);
    const url = family === 'anthropic' ? `${anthropicBase(a.base_url)}/messages` : `${(derived ? openaiCompatBase(a.base_url) : a.base_url).replace(/\/+$/, '')}/chat/completions`;
    const r = { ...(await probeThinking({ family, url, key: a.key, id: bare(wire) })), at: Date.now() };
    console.log(`[thinking-probe] ${key} (${family}) → ${r.ok ? (r.show ? `可调 · 默认${r.default} · ${r.style}` : `不露 · ${r.reason}`) : `测不出 · ${r.reason} ${r.status || ''}`}`);
    if (r.ok) {
      const c = readProbes(); c[key] = r;
      fs.mkdirSync(path.dirname(probeFile()), { recursive: true });
      fs.writeFileSync(probeFile(), JSON.stringify(c, null, 2));
    }
    return r;
  })().finally(() => inflight.delete(key));
  inflight.set(key, run);
  return run;
});

// ── 上下文上限 ──
function effectiveOf(homeDir) {
  if (!homeDir) return null;
  const { sessions, sidOf } = host();
  const s = sessions.get(sidOf(homeDir));
  if (!s) return null;
  const u = s.butler.usage();
  return { window: u.window, tier: u.windowTier };
}

function getLimit({ credentialId, model, accessMode, homeDir } = {}) {
  const v = limitOf(readWindows(), credName(accessMode, credentialId), model);
  return { value: v, text: fmtTokens(v), effective: effectiveOf(homeDir) };
}

ipcMain.handle('window-limit-get', async (_e, q = {}) => getLimit(q));

ipcMain.handle('window-limit-set', async (_e, { credentialId = '', model = '', accessMode = 'api', value = '', homeDir = '' } = {}) => {
  const n = parseTokens(value);
  if (Number.isNaN(n)) return { ok: false, reason: 'bad_value' };
  if (!model) return { ok: false, reason: 'no_model' };
  const cred = credName(accessMode, credentialId);
  if (accessMode === 'api' && !cred) return { ok: false, reason: 'no_cred' };
  const t = readWindows();
  const scope = cred ? (t[cred] && typeof t[cred] === 'object' ? t[cred] : (t[cred] = {})) : t;
  const b = bare(model);
  // 带协议前缀的旧条目一并清掉: 留着它会先于原名命中, 界面改的值就不生效了
  for (const p of ['compat', 'deepseek', 'openai', 'anthropic']) delete scope[`${p}/${b}`];
  if (n == null) delete scope[b]; else scope[b] = n;
  if (cred && !Object.keys(scope).length) delete t[cred];
  const f = windowsFile();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(t, null, 2) + '\n');
  console.log(`[window-limit] ${cred || '(订阅)'} · ${b} → ${n == null ? '删除, 回到默认判定' : n}`);
  // 已打开的、走同一凭据同一型号的人格当场按新表重算(档位清零重走, 删掉时也能落回默认)
  const { sessions } = host();
  for (const s of sessions.values()) {
    const bt = s.butler;
    if (bare(bt.model || bt.preferredModel) !== b) continue;
    if (credName(bt.accessMode, bt.credentialId) !== cred) continue;
    try { bt._applyModelWindow(bt.model || bt.preferredModel); } catch (_) {}
  }
  return { ok: true, ...getLimit({ credentialId, model, accessMode, homeDir }) };
});

module.exports = { init(fn) { host = fn; } };
