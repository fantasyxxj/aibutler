// plugin-net-ui.js — 系统设置「工具 → 插件联网」: 列出允许过的「插件 × 网站」, 一条一个撤回。
// 跟 settings-ui.js 同页加载, 直接用它的 t()。授权本身在主进程 personal/plugin-net.js(插件第一次连某个网站时弹框问)。

const PN = { list: document.getElementById('pn-list'), empty: document.getElementById('pn-empty') };

async function pnRefresh() {
  const rows = await window.butler.pluginNetList().catch(() => []);
  PN.list.textContent = '';
  PN.empty.hidden = rows.length > 0;
  for (const g of rows) {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;align-items:center;padding:6px 8px;border:1px solid var(--line);border-radius:6px;font-size:13px';
    const name = Object.assign(document.createElement('b'), { textContent: g.title });
    name.style.cssText = 'flex:none;max-width:40%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    const host = Object.assign(document.createElement('span'), { textContent: g.host, title: g.host });
    host.style.cssText = 'flex:1;font:12.5px ui-monospace,Menlo,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    const at = Object.assign(document.createElement('span'), { textContent: String(g.at || '').slice(0, 10) });
    at.style.cssText = 'flex:none;color:var(--muted);font-size:12px';
    const btn = Object.assign(document.createElement('button'), { className: 'm-btn', textContent: t('sys_pnet_revoke') });
    btn.addEventListener('click', async () => { await window.butler.pluginNetRevoke(g.pkg, g.host).catch(() => {}); pnRefresh(); });
    row.append(name, host, at, btn);
    PN.list.appendChild(row);
  }
}

pnRefresh();
window.addEventListener('focus', pnRefresh);   // 设置窗开着时在主窗口又允许了一个, 切回来就看得到
