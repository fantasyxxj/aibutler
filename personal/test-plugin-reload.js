// test-plugin-reload.js — 通道配置热加载(personal/plugin-reload.js)门禁。纯 node, 不起 Electron。
//
// 守这几件:
//   ① 不经界面写盘(登记簿原子写 .tmp → rename)改了某人格的 plugins → 自动重装它的通道, 不用重开
//   ② 只改别的字段(chips / 名字…)不重装 —— 否则每写一次盘全部通道断一次线
//   ③ 已经装过的那份(界面保存那条路自己装过)不重装第二遍; 没开着的人格不管
//   ④ 连着改几次只装一次(去抖); 第二次、第三次改照样收得到(盯的是目录不是文件, rename 后不失联)
//   ⑤ main.js 接线还在: installPlugins 首尾记指纹、停 agent-bus 长轮询、启动时 watch
//
// 跑法: node personal/test-plugin-reload.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-preload-data-'));
process.env.BUTLER_DATA_DIR = DATA;
require('./host-wiring');
const registry = require('../core/registry');
const paths = require('./paths');
const { createPluginReload, DEBOUNCE_MS } = require('./plugin-reload');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WAIT = DEBOUNCE_MS + 400;

const mkHome = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `butler-preload-${n}-`));
const homeA = mkHome('a'), homeB = mkHome('b'), homeC = mkHome('c');
const A = registry.ensureEntry(homeA, { name: 'ReloadA' });
const B = registry.ensureEntry(homeB, { name: 'ReloadB' });
registry.ensureEntry(homeC, { name: 'ReloadC' });   // 没开着

const installs = [];
let pr;
// 假 installPlugins: 跟真的一样, 开头和末尾各 remember 一次
async function installPlugins(s) {
  pr.remember(s);
  installs.push(s.butler.name);
  await sleep(20);
  pr.remember(s);
}
const sessions = new Map();
for (const [e, home] of [[A, homeA], [B, homeB]]) sessions.set(path.resolve(home), { butler: { name: e.name, homeDir: home } });
pr = createPluginReload({ registry, sessions, installPlugins, file: () => paths.registryFile(), log: () => {} });

const patchPlugins = (id, plugins) => { const cur = registry.get(id); registry.upsert({ ...cur, plugins: { ...(cur.plugins || {}), ...plugins } }); };

(async () => {
  for (const s of sessions.values()) await installPlugins(s);   // 打开人格时那次
  installs.length = 0;
  pr.watch();
  await sleep(100);

  console.log('\n[改 plugins → 重装]');
  patchPlugins(A.id, { channels: [{ id: 'fs1', type: 'feishu_hook', url: 'https://x' }] });
  await sleep(WAIT);
  ok(installs.join(',') === 'ReloadA', `只重装改了的那个: [${installs.join(', ')}]`);

  console.log('\n[只改别的字段 → 不动]');
  installs.length = 0;
  registry.upsert({ ...registry.get(A.id), name: 'ReloadA2' });
  registry.upsert({ ...registry.get(B.id), voice: { enabled: true } });
  await sleep(WAIT);
  ok(installs.length === 0, `名字 / 语音变了不重装: [${installs.join(', ')}]`);

  console.log('\n[界面保存那条路已装过 → 不再装]');
  installs.length = 0;
  patchPlugins(B.id, { tg: { mode: 'native', bot_token: 't' } });
  await installPlugins(sessions.get(path.resolve(homeB)));   // update-persona 当场装了
  await sleep(WAIT);
  ok(installs.join(',') === 'ReloadB', `只有界面那一次: [${installs.join(', ')}]`);

  console.log('\n[没开着的人格不管]');
  installs.length = 0;
  const C = registry.resolveRef('ReloadC');
  patchPlugins(C.id, { channels: [{ id: 'x', type: 'slack' }] });
  await sleep(WAIT);
  ok(installs.length === 0, '没开着的 → 不装(下次打开自然是新配置)');

  console.log('\n[连着改 → 去抖; rename 后照样收得到]');
  installs.length = 0;
  for (let i = 0; i < 4; i++) patchPlugins(A.id, { channels: [{ id: 'fs1', type: 'feishu_hook', url: 'https://x/' + i }] });
  await sleep(WAIT);
  ok(installs.join(',') === 'ReloadA', `四次写盘只装一次: [${installs.join(', ')}]`);
  installs.length = 0;
  patchPlugins(A.id, { channels: [] });
  await sleep(WAIT);
  ok(installs.join(',') === 'ReloadA', '再改一次照样收得到(目录 watcher 不挂在旧 inode 上)');

  console.log('\n[重装失败不连坐]');
  installs.length = 0;
  const realInstall = pr;
  const boom = createPluginReload({ registry, sessions, installPlugins: async (s) => { installs.push(s.butler.name); if (s.butler.name === 'ReloadA') throw new Error('x'); }, file: () => paths.registryFile(), log: () => {} });
  for (const s of sessions.values()) s._pluginsKey = 'stale';
  const origErr = console.error; console.error = () => {};
  const done = await boom.scan();
  console.error = origErr;
  ok(installs.length === 2 && done.join(',') === 'ReloadB', `A 抛错, B 照装: [${installs.join(', ')}] → 成功 [${done.join(', ')}]`);
  realInstall.unwatch();

  console.log('\n[main.js 接线]');
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const body = main.slice(main.indexOf('async function installPlugins(s)'), main.indexOf('// 管家用: 按引用'));
  ok((body.match(/pluginReload\.remember\(s\)/g) || []).length === 2, 'installPlugins 首尾各记一次指纹');
  ok(/s\.agentBusPlugin\.stop\(\)/.test(body), 'installPlugins 先停旧的 agent-bus 长轮询(否则重装多一条)');
  ok(/pluginReload\.watch\(\)/.test(main), '启动时开始盯登记簿');

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
