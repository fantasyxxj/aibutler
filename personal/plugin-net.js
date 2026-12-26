'use strict';
// plugin-net.js — 个人版给 web 原语接上「连新网站先问人」(core/net-fetch.js 的 approve → ctx.netApprove)。
// 包里的 net 名单是作者写的, 用户没看过; 所以每个包第一次连某台主机(域名 + 端口)先弹框问,
// 允许了按「插件 × 网站」记进 <controlDir>/plugin-net-grants.json(程序写, 人格碰不到 controlDir), 以后不再问;
// 不允许不记, 下次用到再问。设置 › 工具 › 插件联网 列出来, 一条一个撤回(plugin-net-ui.js)。
// 面板按钮和人格的 plugin_call 都走这里: 人格那条没有窗口, 框就不挂父窗口。
const fs = require('fs');
const path = require('path');
const { ipcMain } = require('electron');

function create({ dialog, controlDir, uiPackages, strings, locale, log }) {
  const file = () => path.join(controlDir(), 'plugin-net-grants.json');
  const read = () => { try { const j = JSON.parse(fs.readFileSync(file(), 'utf8')); return j && typeof j === 'object' ? j : {}; } catch (_) { return {}; } };
  const write = (all) => fs.writeFileSync(file(), JSON.stringify(all, null, 2));
  const asking = new Map();   // 同一个包连点几下同一台主机只弹一个框
  const titleOf = (pkg) => { const p = uiPackages.get(pkg); return (p && uiPackages.pickTitle(p.title, locale())) || pkg; };

  async function approve(pkg, host, win) {
    host = String(host || '').toLowerCase();
    if (!pkg || !host) return false;
    if ((read()[pkg] || {})[host]) return true;
    const k = `${pkg} ${host}`;
    if (asking.has(k)) return asking.get(k);
    const S = strings();
    const opts = {
      type: 'question', buttons: [S.pnet_allow, S.pnet_deny], defaultId: 1, cancelId: 1, noLink: true,
      message: String(S.pnet_ask).replace('{plugin}', titleOf(pkg)).replace('{host}', host),
      detail: S.pnet_detail,
    };
    const ask = (win ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts)).then((r) => {
      const ok = r.response === 0;
      log(`[plugin-net] ${pkg} → ${host} ${ok ? '允许' : '不允许'}`);
      if (!ok) return false;
      const all = read(); all[pkg] = { ...(all[pkg] || {}), [host]: { at: new Date().toISOString() } };
      write(all);
      return true;
    }).finally(() => asking.delete(k));
    asking.set(k, ask);
    return ask;
  }

  /* 设置页: 列出全部授权 / 撤回一条 */
  function list() {
    const out = [];
    for (const [pkg, hosts] of Object.entries(read())) {
      for (const [host, v] of Object.entries(hosts || {})) out.push({ pkg, title: titleOf(pkg), host, at: (v && v.at) || '' });
    }
    return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }
  function revoke(pkg, host) {
    const all = read();
    if (!all[pkg] || !all[pkg][host]) return { ok: true };
    delete all[pkg][host];
    if (!Object.keys(all[pkg]).length) delete all[pkg];
    write(all);
    log(`[plugin-net] ${pkg} → ${host} 撤回`);
    return { ok: true };
  }
  ipcMain.handle('plugin-net-list', () => list());
  ipcMain.handle('plugin-net-revoke', (_e, { pkg, host } = {}) => revoke(String(pkg || ''), String(host || '')));

  /* commandCtx 用: 发命令的窗口(人格的 plugin_call 没有) → ctx.netApprove(pkg, host) */
  const forWindow = (win) => (pkg, host) => approve(pkg, host, win || null);

  return { approve, forWindow, list, revoke };
}

module.exports = { create };
