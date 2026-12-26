// memory-viz-ipc.js — 记忆可视化窗口的主进程 IPC(自注册, main.js 只 require+init 一下)。
// 🔴 只读: 这个模块任何路径都不许写 memory.v2.db。
//   memviz-open      {homeDir?} → 开/前置独立窗口(单例); 已开着再点 = 换人格或前置
//   memviz-personas  → [{homeDir,name}] 登记簿里的全部人格
//   memviz-graph     {homeDir} → {nodes:[...], edges:[...]} 全图(只带 claim, 不带 body, 省体积)
//   memviz-node      {homeDir, slug} → 单条详情: 正文 · 关键词 · 锚点 · 关联 · 修订历史
//   memviz-search    {homeDir, q} → 排好序的列表。人格正开着就调它自己的 query(), 排序与它
//                    看到的一致; 没开着就对 slug/title/claim/keywords 做朴素 LIKE(标 live:false)
//
// 数据来源两条路(见 viewFor): 人格开着 → 复用会话里现成的 MemoryStoreV2(s.butler.memory.store),
// 跟引擎检索读的是同一份连接, 不新开库。没开着 → 自己用 node-sqlite3-wasm 以 { readOnly:true }
// 打开 memory.v2.db, **绕开 store-v2/schema.js 的 db getter**(建表 / 补列 / 扳 WAL 头都会写盘) ——
// 只读连接连 PRAGMA 都不跑, 纯 SELECT。闲置 30s 自动关掉, 省得人格一直没打开却攒着文件描述符。
//
// 🔴 本文件在**不带 Electron 的 plain node**下也必须能被 require 成功(gate 测试直接拿
// graphHandler/nodeHandler/... 当函数调, 不起 app) —— require('electron') 在那种环境下
// 回的是可执行文件路径(字符串), 解构不出 ipcMain, 所以下面全部 ipcMain.handle 都挡在
// `if (ipcMain)` 后面, 不能像 model-limits-ipc.js 那样在顶层裸调。
'use strict';

const fs = require('fs');
const path = require('path');

let electron = {};
try { electron = require('electron') || {}; } catch (_) { electron = {}; }
const ipcMain = electron && typeof electron.ipcMain === 'object' ? electron.ipcMain : null;

const registry = require('../core/registry');
const persona = require('../core/persona');
const { NODE_COLS, DB_FILE } = require('../core/store-v2/consts');

let host = () => ({ sessions: new Map(), sidOf: (d) => path.resolve(d), mainWin: () => null, currentLocale: () => 'zh-CN' });

// ── 只读连接缓存: 一个人格一条连接, 闲 30s 自动关 ──────────────────
const IDLE_MS = 30000;
const _cache = new Map();   // dbPath -> { db, timer }
function _closeCached(dbPath) {
  const e = _cache.get(dbPath);
  if (!e) return;
  try { e.db.close(); } catch (_) {}
  clearTimeout(e.timer);
  _cache.delete(dbPath);
}
function _rawDb(dbPath) {
  if (!fs.existsSync(dbPath)) return null;
  let e = _cache.get(dbPath);
  if (!e || !e.db.isOpen) {
    const { Database } = require('node-sqlite3-wasm');
    const db = new Database(dbPath, { readOnly: true, fileMustExist: true });
    e = { db, timer: null };
    _cache.set(dbPath, e);
  }
  clearTimeout(e.timer);
  e.timer = setTimeout(() => _closeCached(dbPath), IDLE_MS);
  if (e.timer.unref) e.timer.unref();
  return e.db;
}
// 测试/关窗时手动收掉全部缓存连接, 不等 30s —— 门禁要在同一进程里断言"文件没被动过"。
function closeAllCached() { for (const k of [..._cache.keys()]) _closeCached(k); }

// 只读视图: 方法名刻意与 MemoryStoreV2 同名(allNodes/allEdges/pinnedIds/nodeBySlug/node/
// edgesOf/historyOf/bodyWithI18n), 调用侧(buildGraph/buildNode/...)分不出数据来自哪条路。
function rawView(dbPath) {
  const db = _rawDb(dbPath);
  if (!db) return null;
  return {
    allNodes() { const out = {}; for (const r of db.all(`SELECT ${NODE_COLS} FROM nodes`)) out[r.id] = r; return out; },
    allEdges() { return db.all('SELECT src,dst,rel,made_by,weight FROM edges'); },
    pinnedIds() { return db.all('SELECT node_id FROM pinned').map((r) => r.node_id); },
    nodeBySlug(slug) { return db.get(`SELECT ${NODE_COLS} FROM nodes WHERE slug = ?`, [slug]) || null; },
    node(id) { return db.get(`SELECT ${NODE_COLS} FROM nodes WHERE id = ?`, [id]) || null; },
    edgesOf(id) { return db.all('SELECT src,dst,rel,made_by,weight FROM edges WHERE src = ? OR dst = ?', [id, id]); },
    historyOf(id, limit = 20) {
      // 转边的逐笔账(edge_move*)是撤销凭据不是给人看的修订, 与 store-v2/logs.js historyOf 同样滤掉
      return db.all("SELECT at,op,field,before,after,actor FROM history WHERE node_id = ? AND op NOT LIKE 'edge_move%' ORDER BY at DESC, id DESC LIMIT ?", [id, limit]);
    },
    bodyWithI18n(id) { return db.get('SELECT body, body_i18n FROM nodes WHERE id = ?', [id]) || { body: '', body_i18n: '' }; },
    nodeCount() { return db.get('SELECT COUNT(*) AS n FROM nodes').n; },
    // 没开着时的朴素字面匹配(非该人格自己的打分), 排序只按最近常用兜底。
    searchLike(q, limit = 40) {
      const like = '%' + String(q || '').replace(/[\\%_]/g, (c) => '\\' + c) + '%';
      return db.all(
        `SELECT ${NODE_COLS} FROM nodes
          WHERE slug LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\' OR claim LIKE ? ESCAPE '\\' OR keywords LIKE ? ESCAPE '\\'
          ORDER BY use_count DESC LIMIT ?`,
        [like, like, like, like, limit]);
    },
  };
}

// 人格开着就拿会话里现成的 store, 没开就走只读连接。永远不 new MemoryStoreV2/MemoryGraphV2 ——
// 那条路的 .db getter 会建表/补列/扳 WAL 头, 等于在"只读浏览"这件事上悄悄写盘。
function viewFor(homeDir) {
  const { sessions, sidOf } = host();
  const s = sessions.get(sidOf(homeDir));
  if (s && s.butler && s.butler.memory && s.butler.memory.store) {
    return { store: s.butler.memory.store, live: s.butler.memory, isLive: true };
  }
  const memoryDir = persona.resolveMemoryDir(homeDir);
  const dbPath = path.join(memoryDir, DB_FILE);
  const store = rawView(dbPath);
  return store ? { store, live: null, isLive: false } : null;
}

// ── 图: 节点只带命题不带正文, 省体积 ─────────────────────────────
function buildGraph(view) {
  const nodes = view.store.allNodes();
  const edges = view.store.allEdges();
  const pinned = new Set(view.store.pinnedIds ? view.store.pinnedIds() : []);
  const outNodes = Object.values(nodes)
    .filter((n) => (n.status || 'active') !== 'archived')
    .map((n) => ({
      id: n.id, slug: n.slug || '', title: n.title || '', type: n.type || '', claim: n.claim || '',
      importance: n.importance || 'med', status: n.status || 'active',
      updated: n.last_used || n.created || '', pinned: pinned.has(n.id), hits: n.use_count || 0,
    }));
  const live = new Set(outNodes.map((n) => n.id));
  const outEdges = edges
    .filter((e) => live.has(e.src) && live.has(e.dst))
    .map((e) => ({ src: e.src, dst: e.dst, rel: e.rel || 'relates', by: e.made_by || 'human' }));
  return { nodes: outNodes, edges: outEdges };
}

function graphHandler({ homeDir } = {}) {
  if (!homeDir) return { ok: false, error: 'no_homeDir' };
  const view = viewFor(homeDir);
  if (!view) return { ok: true, live: false, nodes: [], edges: [] };
  return { ok: true, live: view.isLive, ...buildGraph(view) };
}

// ── 单条详情: 正文 · 关键词 · 锚点 · 关联 · 修订历史 ───────────────
function buildNode(view, slug) {
  const n = view.store.nodeBySlug(slug);
  if (!n) return null;
  const bi = view.store.bodyWithI18n(n.id) || { body: '', body_i18n: '' };
  const edges = view.store.edgesOf(n.id) || [];
  const otherIds = [...new Set(edges.map((e) => (e.src === n.id ? e.dst : e.src)))];
  const neighbor = new Map();
  for (const id of otherIds) {
    const m = view.store.node(id);
    if (m) neighbor.set(id, { id: m.id, slug: m.slug || '', title: m.title || '', type: m.type || '', claim: m.claim || '' });
  }
  const links = edges
    .map((e) => {
      const otherId = e.src === n.id ? e.dst : e.src;
      const nb = neighbor.get(otherId);
      if (!nb) return null;
      return { ...nb, rel: e.rel || 'relates', by: e.made_by || 'human', out: e.src === n.id };
    })
    .filter(Boolean);
  const history = view.store.historyOf(n.id, 20) || [];
  return {
    id: n.id, slug: n.slug || '', title: n.title || '', type: n.type || '', claim: n.claim || '',
    claim_provisional: Number(n.claim_provisional) || 0,
    body: bi.body || '', keywords: n.keywords || '', anchors: n.anchors || '', projects: n.projects || '',
    importance: n.importance || 'med', status: n.status || 'active',
    created: n.created || '', last_used: n.last_used || '', use_count: n.use_count || 0,
    is_factory: !!n.is_factory, pinned: (view.store.pinnedIds() || []).includes(n.id), links, history,   // pinned: needs to be reflected by the "resident" checkbox in edit mode
  };
}

function nodeHandler({ homeDir, slug } = {}) {
  if (!homeDir || !slug) return { ok: false, error: 'bad_args' };
  const view = viewFor(homeDir);
  if (!view) return { ok: false, error: 'no_memory' };
  const node = buildNode(view, slug);
  return node ? { ok: true, node } : { ok: false, error: 'not_found' };
}

// ── 搜索: 开着就用它自己的 query(), 没开着就 LIKE 兜底 ──────────────
function toRow(n) {
  return {
    id: n.id, slug: n.slug || '', title: n.title || '', claim: n.claim || '', type: n.type || '',
    importance: n.importance || 'med', status: n.status || 'active', last_used: n.last_used || '',
    use_count: n.use_count || 0, pinned: false,
  };
}
function searchHandler({ homeDir, q } = {}) {
  if (!homeDir) return { ok: false, error: 'no_homeDir' };
  const query = String(q || '').trim();
  const view = viewFor(homeDir);
  if (!view) return { ok: true, live: false, results: [] };
  if (!query) {
    const top = Object.values(view.store.allNodes())
      .filter((n) => (n.status || 'active') !== 'archived')
      .sort((a, b) => (b.use_count || 0) - (a.use_count || 0))
      .slice(0, 30);
    return { ok: true, live: view.isLive, results: top.map(toRow) };
  }
  if (view.isLive) {
    // superseded:true —— 人在浏览, 作废的也要搜得到(状态照实标出来); 人格自己的普通召回已经查不到它们了
    const rows = view.live.query(query, { k: 20, minTier: 'low', superseded: true });
    return {
      ok: true, live: true,
      results: rows.map((r) => ({
        id: r.id, slug: r.slug, title: r.title, claim: r.claim,
        importance: r.importance, status: r.status, tier: r.tier, score: r.score,
        pinned: r.pinned, last_used: r.last_used,
      })),
    };
  }
  return { ok: true, live: false, results: view.store.searchLike(query, 40).map(toRow) };
}

// ── 人格清单(登记簿, 不管开没开) ──────────────────────────────────
function personasHandler() {
  try { return { ok: true, personas: registry.list().map((p) => ({ homeDir: p.homeDir, name: p.name })) }; }
  catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
}

// ── 开窗(单例; 再点 = 换人格或前置) ────────────────────────────────
let memvizWin = null;
function openHandler(_e, { homeDir, sop } = {}) {
  const target = typeof sop === 'string' ? { homeDir, sop } : { homeDir };
  if (memvizWin && !memvizWin.isDestroyed()) {
    if (homeDir) {
      const wc = memvizWin.webContents;
      const send = () => { if (!wc.isDestroyed()) wc.send('memviz-persona', target); };
      if (wc.isLoadingMainFrame()) wc.once('did-finish-load', send); else send();
    }
    memvizWin.focus();
    return { ok: true };
  }
  if (!electron || !electron.BrowserWindow) return { ok: false, error: 'no_electron' };
  const { BrowserWindow, app } = electron;
  const i18n = require('./i18n');
  const { windowBg } = require('./theme-ipc');
  const { mainWin, currentLocale } = host();
  memvizWin = new BrowserWindow({
    width: 1140, height: 740, minWidth: 820, minHeight: 480,
    title: i18n.uiStrings(currentLocale()).mv_title, backgroundColor: windowBg(),
    parent: typeof mainWin === 'function' ? mainWin() : mainWin, fullscreenable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false,
      additionalArguments: [`--butler-version=${app.getVersion()}`],
    },
  });
  memvizWin.on('closed', () => { memvizWin = null; closeAllCached(); });
  require('../core/renderer-diagnostics').attachRendererDiagnostics(memvizWin, 'memviz-win');
  require('./window-guard').attachEscClose(memvizWin);
  memvizWin.loadFile(path.join(__dirname, 'renderer', 'memory-viz.html'), homeDir ? { query: target } : undefined);
  return { ok: true };
}

if (ipcMain) {
  ipcMain.handle('memviz-open', (e, a) => openHandler(e, a));
  ipcMain.handle('memviz-personas', () => personasHandler());
  ipcMain.handle('memviz-graph', (_e, a) => graphHandler(a));
  ipcMain.handle('memviz-node', (_e, a) => nodeHandler(a));
  ipcMain.handle('memviz-search', (_e, a) => searchHandler(a));
}

module.exports = {
  init(fn) { host = fn; },
  // 供 test-memory-viz.js 直接调用, 不经 ipcMain(门禁跑在 plain node 下, 没有 electron)
  graphHandler, nodeHandler, searchHandler, personasHandler, openHandler,
  closeAllCached,
};
