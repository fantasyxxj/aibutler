// i18n-proxy.js — 系统设置「网络代理」三选一(不使用 / 使用系统代理 / 手动填写)的四语文案。
// 单独成文件: i18n.js 已过 500 行上限。原有的 mgr_proxy* / mgr_px_* 仍在 i18n.js 与 i18n-zh-TW.js。代码见 personal/proxy.js。
module.exports = (UI) => {
  const add = (loc, s) => { if (UI[loc]) Object.assign(UI[loc], s); };
  add('zh-CN', {
    mgr_px_mode_off: '不使用代理',
    mgr_px_mode_system: '使用系统代理',
    mgr_px_mode_manual: '手动填写',
    mgr_px_sys_on: '● 系统代理 {url}',
    mgr_px_sys_none: '○ 系统没有设代理, 现在直连',
    mgr_px_sys_socks: '○ 系统代理是 SOCKS, 用不了 —— 请选「手动填写」, 填代理软件的 HTTP 端口',
  });
  add('zh-TW', {
    mgr_px_mode_off: '不使用代理',
    mgr_px_mode_system: '使用系統代理',
    mgr_px_mode_manual: '手動填寫',
    mgr_px_sys_on: '● 系統代理 {url}',
    mgr_px_sys_none: '○ 系統沒有設代理, 目前直連',
    mgr_px_sys_socks: '○ 系統代理是 SOCKS, 無法使用 —— 請選「手動填寫」, 填代理軟體的 HTTP 連接埠',
  });
  add('en', {
    mgr_px_mode_off: 'No proxy',
    mgr_px_mode_system: 'Use system proxy',
    mgr_px_mode_manual: 'Enter manually',
    mgr_px_sys_on: '● system proxy {url}',
    mgr_px_sys_none: '○ The system has no proxy set, connecting directly',
    mgr_px_sys_socks: '○ The system proxy is SOCKS, which is not supported — choose "Enter manually" and use your proxy app\'s HTTP port',
  });
  add('ja', {
    mgr_px_mode_off: 'プロキシを使わない',
    mgr_px_mode_system: 'システムのプロキシを使う',
    mgr_px_mode_manual: '手動で入力',
    mgr_px_sys_on: '● システムのプロキシ {url}',
    mgr_px_sys_none: '○ システムにプロキシが設定されていないため、直接つないでいます',
    mgr_px_sys_socks: '○ システムのプロキシが SOCKS のため使えません —「手動で入力」を選び、プロキシアプリの HTTP ポートを入れてください',
  });
};
