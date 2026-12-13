// Gate for core/model-windows-remote.js: the site's model window table — cleaning, lookup, cache, fallback.
'use strict';
require('./host-wiring');   // personal host wiring: core/agent/util needs it
const fs = require('fs');
const os = require('os');
const path = require('path');
const mw = require('../core/model-windows-remote');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };

(async () => {
  // 1. clean: stated input wins; otherwise context − output; malformed entries dropped, the rest kept
  const t = mw.clean({ updated: 'x', models: {
    'GPT-6.2-Astra': { context: 1050000, input: 922000, output: 128000 },
    'gpt-5.2': { context: 400000, output: 128000 },
    'bad': { context: 'x' },
    'tiny': { input: 5 },
  } });
  ok(t && t.models['gpt-6.2-astra'].input === 922000, 'stated input is used, name lower-cased');
  ok(t && t.models['gpt-5.2'].input === 272000, 'input derived as context - output');
  ok(t && !t.models.bad && !t.models.tiny, 'malformed / out-of-range entries dropped');
  ok(mw.clean({}) === null && mw.clean({ models: { a: {} } }) === null, 'nothing usable → null');

  // 2. fetch: first URL fails, second serves → table adopted and cached
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-'));
  const cacheFile = path.join(dir, 'model-windows.json');
  const body = { updated: '2026-12-12', models: { 'gpt-6.2-astra': { context: 1050000, input: 922000, output: 128000 } } };
  const calls = [];
  const fetch = async (u) => { calls.push(u); if (u === mw.URLS[0]) throw new Error('offline'); return { ok: true, status: 200, json: async () => body }; };
  mw.init({ cacheFile, fetch });
  ok(mw.lookup('gpt-6.2-astra') === 0, 'no table before the first fetch');
  ok(await mw.refresh() === true, 'refresh succeeds via the mirror');
  ok(calls.length === 2 && calls[1] === mw.URLS[1], 'falls through to the second URL');
  ok(mw.lookup('gpt-6.2-astra') === 922000, 'lookup returns max input');
  ok(mw.lookup('GPT-6.2-ASTRA-2026-11-30') === 922000, 'dated snapshot falls back to the base name');
  ok(mw.lookup('unknown-model') === 0, 'unknown model → 0');
  ok(fs.existsSync(cacheFile), 'cache written');

  // 3. a bad payload keeps the old table
  mw.init({ cacheFile, fetch: async () => ({ ok: true, status: 200, json: async () => ({ models: {} }) }) });
  ok(mw.lookup('gpt-6.2-astra') === 922000, 'cache is read at init');
  ok(await mw.refresh() === false && mw.lookup('gpt-6.2-astra') === 922000, 'bad payload keeps the old table');

  // 4. windowFor puts the site table at tier server, above rules and the engine's figure
  const { windowFor, W_TIER } = require('../core/agent/util');
  const w = windowFor('openai/gpt-6.2-astra');
  ok(w.value === 922000 && w.tier === W_TIER.server, `openai/ prefix stripped, tier server (got ${w.value}/${w.tier})`);
  ok(windowFor('gpt-9-unknown').tier !== W_TIER.server, 'not in the table → rules / default as before');

  // 5. the table we ship on the site parses and covers the models that sat at 200k
  const site = mw.clean(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'docs/public-readme/site/models/windows.json'), 'utf8')));
  ok(site && site.models['gpt-6.2-astra'] && site.models['gpt-6.2-astra'].input === 922000, 'site table has gpt-6.2-astra = 922000');

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${fail ? '❌' : '✅'} test-model-windows-remote: ${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
