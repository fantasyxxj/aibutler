// plugin-reload.js — 人格通道配置热加载(main.js 撞行数闸, 另起文件)。
//
// 盯 personas.json: 某个开着的人格 plugins(TG / bus 表 / 飞书钉钉等 channels)变了 → 自动重装它的通道,
// 不用重开人格。界面保存那条路(update-persona)本来就当场重装; 这里补的是不经界面的写盘 ——
// 人格自己改文件、bus_admin、别的工具、手改 personas.json。
//
// 🔴 盯的是目录不是文件: saveRegistry 是 .tmp → rename 原子写, 盯文件的 watcher 在第一次 rename
//    后就挂在旧 inode 上, 再也收不到事件。
// 🔴 比的是 plugins 指纹: 登记簿每天被 chips / 用量 / 窗口状态写很多次, 只有 plugins 真变了才重装,
//    否则每写一次盘全部通道断一次线。installPlugins 开头和末尾各记一次指纹(末尾那次是因为 ensureBuses
//    可能当场改写盘上形状), 所以界面保存已经装过的那次, 指纹一致自然跳过。
// 草稿 patches/plugin-hot-reload-draft.patch(10-31)按当前代码重做; 草稿里的 persona_admin(op='reload_plugins') 没带过来。
'use strict';

const fs = require('fs');
const path = require('path');

const DEBOUNCE_MS = 300;

function pluginsKey(entry) {
  return JSON.stringify((entry && entry.plugins) || {});
}

// deps: { registry, sessions, installPlugins, file(登记簿路径或取它的函数), log }
function createPluginReload(deps) {
  const { registry, sessions, installPlugins, log = console.log } = deps;
  const busy = new Set();   // 正在重装的会话: 重装途中又来一次写盘, 等这次装完由末尾的 remember 对齐, 不并发装两遍

  // installPlugins 里调: 记下这次装的是哪份配置
  function remember(s) {
    s._pluginsKey = pluginsKey(registry.getByDir(s.butler.homeDir));
  }

  async function reload(s, why) {
    busy.add(s);
    try { await installPlugins(s); } finally { busy.delete(s); }
    log(`[plugin-reload:${s.butler.name}] 通道已重装 (${why})`);
  }

  // 扫一遍开着的人格, plugins 指纹变了的重装
  async function scan() {
    const done = [];
    for (const s of [...sessions.values()]) {
      if (!s || !s.butler || busy.has(s)) continue;
      let entry;
      try { entry = registry.getByDir(s.butler.homeDir); } catch (_) { continue; }   // 写到一半读坏了: 下一次事件再说
      if (!entry || pluginsKey(entry) === s._pluginsKey) continue;
      try { await reload(s, 'personas.json 里 plugins 变了'); done.push(s.butler.name); }
      catch (e) { console.error(`[plugin-reload:${s.butler.name}] 重装失败:`, e && e.message); }
    }
    return done;
  }

  let timer = null, watcher = null;
  function watch() {
    const file = typeof deps.file === 'function' ? deps.file() : deps.file;   // 函数: 首启选完数据目录才定
    const dir = path.dirname(file);
    const base = path.basename(file);
    try {
      fs.mkdirSync(dir, { recursive: true });
      watcher = fs.watch(dir, (_e, fn) => {
        if (fn && fn !== base) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { timer = null; scan().catch(() => {}); }, DEBOUNCE_MS);
      });
      log(`[plugin-reload] 开始看着: ${file}`);
    } catch (e) { console.error('[plugin-reload] 看不了:', e && e.message); }
  }
  function unwatch() { if (timer) clearTimeout(timer); timer = null; if (watcher) watcher.close(); watcher = null; }

  return { remember, reload, scan, watch, unwatch };
}

module.exports = { createPluginReload, pluginsKey, DEBOUNCE_MS };
