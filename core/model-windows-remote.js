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
    if (ok(input)) models[name.toLowerCase()] = { ...e, input };
  }
  return Object.keys(models).length ? { updated: String(raw.updated || ''), models } : null;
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

// Max input tokens for a model name (protocol prefix already stripped by the caller), or 0.
// A dated snapshot (`gpt-5.2-2026-01-15`) falls back to its base name.
function lookup(name) {
  if (!table || !name) return 0;
  const n = String(name).toLowerCase();
  const e = table.models[n] || table.models[n.replace(/-\d{4}-\d{2}-\d{2}$/, '')];
  return e ? e.input : 0;
}

module.exports = { init, start, stop, refresh, lookup, clean, URLS };
