// model-windows-remote.js — the model context-window table we maintain on our own site, fetched at runtime.
//
// Why: the engine's built-in table (agent-sdk/src/providers/models.ts) only changes with a release, so every
// new model generation falls to the 200k fallback until the next version ships (12-12: every gpt-6.x persona
// sat at 200k). The table lives in the public site (docs/public-readme/site/models/windows.json) and is checked
// against official docs; a daily job on the server diffs it against OpenRouter's catalog and tells us when a
// model is missing. Decided by the author 12-12.
//
// Where it sits: core/agent/util.js windowFor — after the user's own windows.json (certain), before the
// factory windowRules and the engine's figure (tier `server`). The value used is the model's max INPUT, not
// the total window: the total includes the output, and compaction must trigger before the input limit.
//
// Startup reads the last fetched copy synchronously (so personas opened at launch already get it); the fetch
// itself runs in the background right away and then every 6 hours. Offline / bad payload → keep the old copy.
'use strict';

const fs = require('fs');
const path = require('path');

const URLS = [
  'https://fantasyxxj.github.io/aibutler/site/models/windows.json',
  'https://yokaya.cn/site/models/windows.json',
];
const EVERY = 6 * 60 * 60 * 1000;
const TIMEOUT = 15 * 1000;
const MIN = 1000, MAX = 50_000_000;

let table = null;       // { models: { name: { context, input, output, ... } }, updated }
let cacheFile = '';
let fetchFn = null;
let log = () => {};
let timer = null;

const ok = (n) => Number.isFinite(n) && n >= MIN && n <= MAX;

// Keep only well-formed entries; a malformed line must not take the rest of the table down with it.
function clean(raw) {
  if (!raw || typeof raw !== 'object' || !raw.models || typeof raw.models !== 'object') return null;
  const models = {};
  for (const [name, e] of Object.entries(raw.models)) {
    if (!e || typeof e !== 'object') continue;
    const input = ok(e.input) ? e.input : (ok(e.context) && ok(e.output) && e.context > e.output ? e.context - e.output : 0);
    const efforts = Array.isArray(e.efforts) ? e.efforts.filter((x) => typeof x === 'string' && x) : null;
    if (ok(input)) models[name.toLowerCase()] = { ...e, input, ...(efforts && efforts.length ? { efforts } : {}) };
    else if (efforts && efforts.length) models[name.toLowerCase()] = { efforts };
  }
  const trusted = Array.isArray(raw.guard_trusted) ? raw.guard_trusted.filter((x) => typeof x === 'string' && x).map((x) => x.toLowerCase()) : null;
  const c = raw.compact && typeof raw.compact === 'object' ? raw.compact : null;
  const compact = c ? { default: c.default && typeof c.default === 'object' ? c.default : null,
    vendors: Array.isArray(c.vendors) ? c.vendors.filter((v) => v && typeof v.match === 'string' && v.match) : [] } : null;
  return Object.keys(models).length ? { updated: String(raw.updated || ''), models, ...(trusted ? { trusted } : {}), ...(compact ? { compact } : {}) } : null;
}

function init(opts = {}) {
  cacheFile = opts.cacheFile || '';
  fetchFn = opts.fetch || (typeof fetch === 'function' ? fetch : null);
  if (opts.log) log = opts.log;
  try { if (cacheFile) table = clean(JSON.parse(fs.readFileSync(cacheFile, 'utf8'))); } catch (_) { /* no cache yet */ }
}

async function refresh() {
  if (!fetchFn) return false;
  for (const url of URLS) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), TIMEOUT);
      const r = await fetchFn(url, { signal: ctl.signal, cache: 'no-store' }).finally(() => clearTimeout(t));
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const raw = await r.json();
      const next = clean(raw);
      if (!next) throw new Error('no usable entries');
      table = next;
      if (cacheFile) {
        fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
        fs.writeFileSync(cacheFile, JSON.stringify(raw), 'utf8');
      }
      log(`[model-windows] ${Object.keys(next.models).length} models · updated ${next.updated} · ${url}`);
      return true;
    } catch (e) {
      log(`[model-windows] ${url} failed: ${(e && e.message) || e}`);
    }
  }
  return false;
}

function start() {
  if (timer) return;
  refresh();
  timer = setInterval(refresh, EVERY);
  if (timer.unref) timer.unref();
}

function stop() { if (timer) clearInterval(timer); timer = null; }

// 规范化: 去掉协议前缀 / 日期快照后缀, 转小写。不截短 —— 截短是下面 entryLoose 才做的事。
function normalize(name) {
  let n = String(name || '').toLowerCase().replace(/^(deepseek|openai|compat|anthropic|chatgpt)\//, '');
  n = n.replace(/-\d{4}-\d{2}-\d{2}$/, '');
  return n;
}

// Max input tokens for a model name (protocol prefix already stripped by the caller), or 0.
// A dated snapshot (`gpt-5.2-2026-01-15`) falls back to its base name.
// 🔴 只认完整名字, 不逐段截短往下匹配: 窗口查错型号的后果是误清空/误按旧窗口保留, 不能靠"名字像"去猜
// (eg. `gpt-5.4-nano-turbo` 截短会假装是 `gpt-5.4-nano`, 窗口对不上就全错)。截短匹配只留给 entryLoose
// (reasoning 用), 那边查不到顶多拿不到推理档参数, 引擎有内置兜底, 代价小得多。
function entry(name) {
  if (!table || !name) return null;
  const n = normalize(name);
  return (n && table.models[n]) || null;
}

// 允许逐段截短往下匹配的版本, 只给 reasoning() 用。
function entryLoose(name) {
  if (!table || !name) return null;
  let n = normalize(name);
  while (n) {
    if (table.models[n]) return table.models[n];
    const i = n.lastIndexOf('-');
    if (i < 0) break;
    n = n.slice(0, i);
  }
  return null;
}

function lookup(name) {
  const e = entry(name);
  return e && e.input ? e.input : 0;
}

// 官网表里这个型号认的推理档，从低到高。没有就 null，引擎用内置兜底。截短匹配在这里是安全的:
// 查不到只是拿不到这份推理档参数，不会像窗口那样把清空/保留的判定对到另一个型号头上。
function reasoning(name) {
  const e = entryLoose(name);
  return e && Array.isArray(e.efforts) && e.efforts.length ? e.efforts : null;
}

// 撤不回动作的豁免能留给哪些型号(core/baseline-guard.js): 表里 guard_trusted 列的型号名前缀。
// 表没拉到就用出厂这两项; 表里给了就以表为准, 改名单不用发版。
const TRUSTED_DEFAULT = ['claude-opus-', 'claude-fable-'];
function guardTrusted(name) {
  const n = normalize(name).replace(/\[[^\]]*\]$/, '');
  if (!n) return false;
  return ((table && table.trusted) || TRUSTED_DEFAULT).some((pre) => n.startsWith(pre));
}

// 清空策略的服务器三层(core/compact-templates.js 按 默认 → 厂家 → 型号 叠): 顶层 compact.default、
// compact.vendors 里第一条 match 命中的、models.<型号>.compact。表没拉到 → null, 用安装包那份。
function compactLayers(name) {
  if (!table || !table.compact) return null;
  const { matchRow } = require('./compact-templates');
  const e = entry(name);
  return { default: table.compact.default, vendor: matchRow(table.compact.vendors, name),
    model: e && e.compact && typeof e.compact === 'object' ? e.compact : null };
}

module.exports = { init, start, stop, refresh, lookup, reasoning, guardTrusted, compactLayers, clean, URLS };
