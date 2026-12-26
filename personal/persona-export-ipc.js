// persona-export-ipc.js — 管理窗「导出人格 / 从文件导入」的主进程口。从 main.js 拆出(那边早过行数门禁)。
//
// 导出分三步, 对应选择窗(renderer/export-picker.js)的三个动作:
//   ① export-persona-choices: 立刻回第一层清单 —— 哪些固定导出(记忆目录 + 人格文件), 哪些给用户勾。不算体积。
//   ② export-persona-sizes: 逐项在后台算体积, 算好一项推一条 'export-persona-size'。关窗/开始导出即停。
//      体积只是给人看的参考, 不挡勾选也不挡导出(作者 12-16 定)。
//   ③ export-persona: 先弹保存框, 再流式分卷打包(persona-stream.js), 进度推 'export-persona-progress'。
// 🔴 导出的是【记忆内容】不是【数据库文件】(作者 2026-08-19:「导出人格又不是备份数据库,
//    是把记忆弄出来写个文件」)。所以记忆这块只是一串 SELECT —— WAL 下读不阻塞写, 人格开着照导。
'use strict';

const fs = require('fs');
const path = require('path');
const { ipcMain, dialog } = require('electron');
const T = require('./persona-transfer');
const S = require('./persona-stream');

function init(deps) {
  const { registry, sessions, sidOf, persona, paths, dialogParent, broadcastRegistry, firstPersona, currentLocale } = deps;
  const sizing = new Map();   // sender id → AbortController
  const stopSizing = (sender) => { const c = sizing.get(sender.id); if (c) { c.abort(); sizing.delete(sender.id); } };
  const send = (sender, ch, d) => { try { if (!sender.isDestroyed()) sender.send(ch, d); } catch (_) {} };

  ipcMain.handle('export-persona-choices', async (_e, { id } = {}) => {
    const p = registry.get(id);
    if (!p) return { ok: false, error: '无此人格' };
    const { core, optional } = T.exportChoices(p.homeDir, persona.resolveMemoryDir(p.homeDir));
    const isDir = (rel) => { try { return fs.statSync(path.join(p.homeDir, rel)).isDirectory(); } catch (_) { return false; } };
    return { ok: true, name: p.name, homeDir: p.homeDir, core: core.map((name) => ({ name, isDir: isDir(name) })), optional };
  });

  ipcMain.handle('export-persona-sizes', async (e, { id, names } = {}) => {
    const p = registry.get(id);
    if (!p) return { ok: false };
    stopSizing(e.sender);
    const ctl = new AbortController();
    sizing.set(e.sender.id, ctl);
    (async () => {
      for (const name of names || []) {
        if (!T.checkRelPath(name)) continue;
        try {
          const size = await S.entrySize(path.join(p.homeDir, name), ctl.signal);
          send(e.sender, 'export-persona-size', { id, name, size });
        } catch (_) { if (ctl.signal.aborted) return; }
      }
    })();
    return { ok: true };
  });

  ipcMain.handle('export-persona-sizes-stop', async (e) => { stopSizing(e.sender); return { ok: true }; });

  ipcMain.handle('export-persona', async (e, { id, picked } = {}) => {
    const p = registry.get(id);
    if (!p) return { ok: false, error: '无此人格' };
    stopSizing(e.sender);
    // 先问存哪儿, 再干活: 旧路是打完包才弹框, 用户点完导出对着一个没反应的窗口干等
    const r = await dialog.showSaveDialog(dialogParent(e), {
      title: '导出人格', defaultPath: T.suggestFileName(p.name),
      filters: [{ name: '人格包', extensions: ['butlerpersona'] }],
    });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    const sOpen = sessions.get(sidOf(p.homeDir));
    let ownStore = null;
    try {
      // 开着的人格先把会话状态落盘, 这样导出的是"到此刻为止"的它
      if (sOpen) { try { sOpen.persist(); } catch (err) { console.error('[export] persist 失败:', err && err.message); } }
      // 人格开着就用它自己那条连接读; 没开就自己开一个, 用完关掉(别把连接留在那)
      let st = sOpen && sOpen.butler && sOpen.butler.memory && sOpen.butler.memory.store;
      const memoryDir = persona.resolveMemoryDir(p.homeDir);
      if (!st || typeof st.exportGraph !== 'function') {
        st = null;
        if (T.hasV2Db(p.homeDir)) {
          const { MemoryStoreV2 } = require('../core/memory-store-v2');
          ownStore = new MemoryStoreV2(memoryDir);
          st = ownStore;
        }
      }
      const extraFiles = {};
      let memory = null;
      if (st) {
        const graph = st.exportGraph();
        // 相对路径从记忆目录推, 不写死 —— 记忆目录挪了位置这里自动跟着对
        const rel = path.join(path.relative(p.homeDir, memoryDir), T.MEMORY_EXPORT).split(path.sep).join('/');
        extraFiles[rel] = Buffer.from(JSON.stringify(graph), 'utf8');
        memory = { mode: 'graph', nodes: graph.nodes.length, edges: graph.edges.length,
          pinned: graph.pinned.length, redlines: graph.redlines.length };
      }
      if (ownStore) { try { ownStore.close(); } catch (_) {} ownStore = null; }
      const include = { core: T.coreRels(p.homeDir, memoryDir), picked: (picked || []).filter((n) => T.checkRelPath(n) && !n.includes('/')) };
      const out = await S.packToVolumes(p.homeDir, p, r.filePath, {
        butlerVersion: paths.appVersion(), extraFiles, memory, include,
        onProgress: (pr) => send(e.sender, 'export-persona-progress', { id, ...pr }),
      });
      const { stripped } = T.stripCredentials(p);
      return { ok: true, path: out.paths[0], volumes: out.paths.length, size: out.size, stripped, memory };
    } catch (err) {
      console.error('[export] 导出人格失败:', (err && err.stack) || err);
      return { ok: false, error: String((err && err.message) || err) };
    } finally { if (ownStore) { try { ownStore.close(); } catch (_) {} } }
  });

  // 管理 UI: 从文件导入一个人格。导入【必然是新建一个人格】(作者 2026-08-19:「导入肯定是新建
  // 人格啊, 本身就是新建才能导入」), 所以不存在往已有人格里合并记忆这条路。
  // 🔴 不走 createPersona: 那条路会灌出生礼物(MEMORY.md / persona.md 骨架)并跑一遍出生教育 ——
  //    而导进来的人格已经有完整身份和记忆, 再教一次等于把它的自我认知覆盖掉。
  //    这里做四件事: 流式落盘 · 新建库灌记忆 · 登记 · 通知界面。分卷包选哪一卷都行。
  ipcMain.handle('import-persona', async (e, { targetDir } = {}) => {
    try {
      const r = await dialog.showOpenDialog(dialogParent(e), {
        title: '导入人格', properties: ['openFile'],
        filters: [{ name: '人格包', extensions: ['butlerpersona'] }],
      });
      if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, canceled: true };
      let id, name;
      const { header, homeDir, files } = await S.unpackFromVolumes(r.filePaths[0], {
        onProgress: (pr) => send(e.sender, 'import-persona-progress', pr),
        resolveTarget: (h) => {
          const src = h.persona || {};
          const baseName = String(src.name || '导入的人格').trim() || '导入的人格';
          // 重名不覆盖, 改名并存 —— 用户可能就是想把同一个人格的两个时间点摆在一起对比。
          // 🔴 发号必须【同时避开登记簿和磁盘】。只查登记簿会撞上孤儿目录: 删人格只删了登记项、
          //    或上一次导入中途失败留了半个目录 —— 目录还在磁盘上, 于是算出同一个 id, 落盘时
          //    撞"目标目录非空"卡死, 而且用户再点多少次都是同一个结果(2026-08-19 作者实机撞到)。
          const taken = new Set(registry.list().map((x) => x.id));
          const parent = paths.personasParent();
          let n = 1;
          id = registry.slug(baseName);
          while (taken.has(id) || fs.existsSync(path.join(parent, id))) { n += 1; id = `${registry.slug(baseName)}-${n}`; }
          name = n > 1 ? `${baseName} (${n})` : baseName;
          // 用户指定了目录就用他的(跟"创建人格"一个口径), 留空才按 id 自动放在 personas/ 下
          const dir = path.resolve(String(targetDir || '').trim() || path.join(parent, id));
          const bad = firstPersona.rejectInstallRoot(dir, paths, currentLocale());
          if (bad) throw new Error(bad.error || '不能导入到这个目录');
          return dir;
        },
      });

      // 记忆: 拿【本机 schema】新建一个空库, 把包里的记录灌进去。不是恢复一个数据库文件 ——
      // 所以没有迁移这一步(库天生就是本机版), 也不会跟冷启动抢写锁(灌完就 close)。
      const memRel = files.find((k) => k === T.MEMORY_EXPORT || k.endsWith(`/${T.MEMORY_EXPORT}`));
      let memory = null;
      if (memRel) {
        const memFile = path.join(homeDir, memRel);
        const { MemoryStoreV2 } = require('../core/memory-store-v2');
        const store = new MemoryStoreV2(path.dirname(memFile));
        try { memory = store.importGraph(JSON.parse(fs.readFileSync(memFile, 'utf8'))); }
        finally { try { store.close(); } catch (_) {} }
        // 记录清单是【传输格式】, 灌进库就没用了。留在人格目录里只会让人以为它是真源。
        try { fs.unlinkSync(memFile); } catch (_) {}
      }

      const src = header.persona || {};
      const entry = registry.upsert({
        id, name, homeDir,
        avatar: src.avatar || undefined,
        model: src.model || undefined,
        chips: src.chips || undefined,
        plugins: src.plugins || {},
        // 🔴 isButler 一律 false: 管家全局唯一, 导进来就当管家会把本机原本的管家挤掉。
        isButler: false,
        // 导进来的人格没见过本机这一版的能力更新, 让它照常走升级补课(别假装已看过)
        capabilitySeenVersion: '',
      });
      broadcastRegistry();
      return { ok: true, id: entry.id, name: entry.name, homeDir, memory,
        stripped: header.strippedCredentials || [],
        exportedAt: header.exportedAt || '', fromVersion: header.butlerVersion || '' };
    } catch (err) {
      // 🔴 一定要落日志。原先只 return 给界面弹个 toast, 一闪而过 —— 作者 2026-08-19 撞上
      //    导入失败时, 主进程日志里一个字都查不到, 只能靠猜。
      console.error('[import] 导入人格失败:', (err && err.stack) || err);
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
}

module.exports = { init };
