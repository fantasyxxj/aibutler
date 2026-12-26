// i18n-pluginnet.js — 插件第一次连某个网站时的确认框, 和设置 › 工具 › 插件联网 那一块的文案(四种语言)。见 personal/plugin-net.js。
// 另带对话里插件面板的三句: ui_pkg_gone 插件删掉后原地显示的话(board.js pruneInline) · ui_closed / ui_reopen 关闭键关掉后那一行(widgets.js paintUi)。
// 单独成文件: i18n.js 已过 500 行上限, 同 i18n-pluginllm.js 的做法。
module.exports = (UI) => {
  const add = (loc, s) => { if (UI[loc]) Object.assign(UI[loc], s); };
  add('zh-CN', {
    pnet_ask: '插件「{plugin}」要连网站 {host}',
    pnet_detail: '这是它第一次连这个网站。插件会把你在里面填的内容发过去，再把网站的回复拿回来。',
    pnet_allow: '允许 —— 以后这个插件连这个网站不再问，可以在 设置 › 工具 › 插件联网 里撤回',
    pnet_deny: '不允许 —— 这次不连，下次用到再问',
    sys_pnet: '插件联网',
    sys_pnet_hint: '你允许过的「插件 × 网站」。撤回后，插件下次再连这个网站会重新问你。',
    sys_pnet_empty: '还没有允许过哪个插件连网站。',
    sys_pnet_revoke: '撤回',
    ui_pkg_gone: '这个插件已经删掉了',
    ui_closed: '已关闭', ui_reopen: '重新打开',
  });
  add('zh-TW', {
    pnet_ask: '外掛「{plugin}」要連網站 {host}',
    pnet_detail: '這是它第一次連這個網站。外掛會把你在裡面填的內容送過去，再把網站的回覆拿回來。',
    pnet_allow: '允許 —— 以後這個外掛連這個網站不再問，可以在 設定 › 工具 › 外掛聯網 裡撤回',
    pnet_deny: '不允許 —— 這次不連，下次用到再問',
    sys_pnet: '外掛聯網',
    sys_pnet_hint: '你允許過的「外掛 × 網站」。撤回後，外掛下次再連這個網站會重新問你。',
    sys_pnet_empty: '還沒有允許過哪個外掛連網站。',
    sys_pnet_revoke: '撤回',
    ui_pkg_gone: '這個外掛已經刪掉了',
    ui_closed: '已關閉', ui_reopen: '重新打開',
  });
  add('en', {
    pnet_ask: 'The plugin "{plugin}" wants to connect to {host}',
    pnet_detail: 'This is the first time it connects to this site. The plugin sends what you enter in it to the site and brings back the reply.',
    pnet_allow: 'Allow — don\'t ask again for this plugin and site; you can take it back in Settings › Tools › Plugin connections',
    pnet_deny: 'Don\'t allow — no connection this time; ask again next time',
    sys_pnet: 'Plugin connections',
    sys_pnet_hint: 'Plugin and site pairs you have allowed. After you take one back, the plugin asks again the next time it connects to that site.',
    sys_pnet_empty: 'You have not allowed any plugin to connect to a site yet.',
    sys_pnet_revoke: 'Take back',
    ui_pkg_gone: 'This plugin has been deleted',
    ui_closed: 'closed', ui_reopen: 'Open again',
  });
  add('ja', {
    pnet_ask: 'プラグイン「{plugin}」がサイト {host} に接続しようとしています',
    pnet_detail: 'このサイトへの接続は今回が初めてです。プラグインに入力した内容をサイトへ送り、サイトの返事を受け取ります。',
    pnet_allow: '許可 —— 今後このプラグインがこのサイトに接続する時は聞きません。設定 › ツール › プラグインの接続 で取り消せます',
    pnet_deny: '許可しない —— 今回は接続しません。次に使う時にまた聞きます',
    sys_pnet: 'プラグインの接続',
    sys_pnet_hint: '許可した「プラグイン × サイト」の一覧です。取り消すと、次にそのサイトへ接続する時にまた聞きます。',
    sys_pnet_empty: 'まだどのプラグインにもサイトへの接続を許可していません。',
    sys_pnet_revoke: '取り消す',
    ui_pkg_gone: 'このプラグインは削除されました',
    ui_closed: '閉じました', ui_reopen: 'もう一度開く',
  });
};
