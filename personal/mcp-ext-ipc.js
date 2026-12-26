// mcp-ext-ipc.js — 扩展 MCP 目录的宿主侧(目录本身在 core/mcp-ext.js): 首启迁移 · 编辑面板「扩展」页的 IPC ·
// mcp_load 回合末的执行。单开文件是因为 main.js 早已过行数闸, main.js 只接线。
//
// 生效方式只有一种: 改人格的 mcp.json 名单 → 存档、清空、重启流(建流那刻 resolveExtMcp 才读名单)。
// 面板勾选只写名单不重启 —— 正在干活的人格被一个勾选框拆流太突然; 面板上另给「现在生效」。
'use strict';
const mcpExt = require('../core/mcp-ext');
const persona = require('../core/persona');

let H = () => ({});   // { sessions, sidOf, dataDir, locale, log }

// 首启(以及每次启动)跑一次: 目录空着且 ~/.claude.json 有 mcpServers 才复制, 只读不改 claude.json
function migrate() {
  const { dataDir, log } = H();
  try { return mcpExt.migrateFromClaudeJson(dataDir(), { log: log || console.log }); }
  catch (e) { console.error('[mcp-ext] 迁移失败:', e && e.message); return { migrated: [], reason: 'error', error: e && e.message }; }
}

function memDirOf(homeDir, s) { return (s && s.butler && s.butler.memoryDir) || persona.resolveMemoryDir(homeDir); }
function sessionOf(homeDir) { const { sessions, sidOf } = H(); return sessions && sessions.get(sidOf(homeDir)); }

// 改名单: 写 mcp.json, 开着的人格同步实例上的名单(下次建流就用新的)。返回 { names, changed }
function setNames(homeDir, names) {
  const s = sessionOf(homeDir);
  const before = (s && s.butler && s.butler.extMcpNames) || persona.loadMcpServers(homeDir, memDirOf(homeDir, s));
  const next = mcpExt.setEnabled(homeDir, memDirOf(homeDir, s), names);
  if (s && s.butler) s.butler.extMcpNames = next;
  const changed = before.length !== next.length || before.some((n) => !next.includes(n));
  return { names: next, changed };
}

// 存档、清空、重启流, 让名单生效(人格没开着就不用: 下次打开自然读新名单)
async function restart(homeDir, reason) {
  const s = sessionOf(homeDir);
  if (!s || !s.butler) return { ok: true, applied: false };
  const r = await s.butler.doClearWithSediment(reason || '扩展 MCP 改了');
  return { ok: !!(r && r.ok), applied: true, error: r && r.ok ? '' : ((r && r.error) || '') };
}

// mcp_load 回合末: ext = { 名字: 'load'|'unload' }。只算名单、写盘、同步实例; 重不重启交给调用方
// (同一轮还登记了记忆 MCP 的话, 它那条路自己会存档清空重启, 不必清两回)。
function applyExtRequest(butler, ext) {
  const cur = new Set(butler.extMcpNames || []);
  for (const [n, act] of Object.entries(ext || {})) { if (act === 'unload') cur.delete(n); else cur.add(n); }
  return setNames(butler.homeDir, [...cur]);
}

function panelState(homeDir) {
  const { dataDir, locale } = H();
  const s = sessionOf(homeDir);
  const on = new Set((s && s.butler && s.butler.extMcpNames) || persona.loadMcpServers(homeDir, memDirOf(homeDir, s)));
  const list = mcpExt.list(dataDir(), locale && locale());
  return { ok: true, dir: mcpExt.dirOf(dataDir()), open: !!s,
    items: list.map((x) => ({ name: x.name, summary: x.summaryLocal, error: x.error, readme: x.readmePath, enabled: on.has(x.name) })),
    // 名单里有、目录里没有的(装过又删了 / 拼错了): 也列出来, 不然勾不掉
    orphans: [...on].filter((n) => !list.some((x) => x.name === n)) };
}

function setHost(host) { H = host; }   // 测试直接用这个, 不挂 IPC
function init(host) {
  setHost(host);
  const { ipcMain } = require('electron');   // 放这里: 测试在 electron 外 require 本文件
  ipcMain.handle('mcp-ext-list', (_e, { homeDir } = {}) => { try { return panelState(homeDir); } catch (e) { return { ok: false, error: e.message }; } });
  ipcMain.handle('mcp-ext-set', (_e, { homeDir, names } = {}) => {
    try { return { ok: true, ...setNames(homeDir, Array.isArray(names) ? names : []), ...panelState(homeDir) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('mcp-ext-apply', async (_e, { homeDir } = {}) => {
    try { return await restart(homeDir, '扩展 MCP 改了'); } catch (e) { return { ok: false, error: e.message }; }
  });
}

module.exports = { init, setHost, migrate, applyExtRequest, restart, panelState, setNames };
