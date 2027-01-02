// i18n-workbench.js — 工作台(1.3)的四语文案(wb_*): 常驻板卡片上的全屏 / 卷起 / 放下 / 退出键, 右边竖标签, 「在主区看」。
// 代码在 renderer/workbench.js。单独成文件: i18n.js 已过 500 行上限。
module.exports = (UI) => {
  const add = (loc, s) => { if (UI[loc]) Object.assign(UI[loc], s); };

  add('zh-CN', {
    wb_full: '全屏打开(工作台): 插件占主区, 对话收到右边',
    wb_roll: '卷起插件, 把主区让给对话(插件不关)',
    wb_col_grip: '拖动调对话栏宽度 · 往右拖到底收起, 收起后点一下展开',
    wb_unroll: '放下插件, 回到工作台',
    wb_restore: '退出全屏, 所有插件放回常驻板',
    wb_roll_l: '卷起', wb_unroll_l: '放下', wb_restore_l: '退出全屏',
    wb_edge_chat: '展开对话', wb_edge_bench: '展开工作台', wb_edge_back: '恢复对话', wb_edge_back_tip: '把对话栏放回右边',
    wb_bar_name: '工作台', wb_tab_close: '关掉这个插件(撤下)',
    wb_tab_chat: '对话', wb_tab_rem: '提醒', wb_tab_marks: '收藏', wb_tab_plug: '插件',
    wb_peek: '在主区看',
    wb_peek_hint: '卷起插件, 在主区看这条回复的图表',
  });
  add('en', {
    wb_full: 'Open full screen (workbench): the plugin takes the main area, the conversation moves to the right',
    wb_roll: 'Roll the plugin up and give the main area back to the conversation (the plugin stays open)',
    wb_col_grip: 'Drag to resize the conversation column · drag right past the minimum to hide it, click to show it again',
    wb_unroll: 'Roll the plugin back down',
    wb_restore: 'Leave full screen and put every plugin back on the board',
    wb_roll_l: 'Roll up', wb_unroll_l: 'Roll down', wb_restore_l: 'Exit full screen',
    wb_edge_chat: 'Expand chat', wb_edge_bench: 'Expand workbench', wb_edge_back: 'Restore chat', wb_edge_back_tip: 'Bring the conversation column back on the right',
    wb_bar_name: 'Workbench', wb_tab_close: 'Close this plugin (unpin)',
    wb_tab_chat: 'Chat', wb_tab_rem: 'Reminders', wb_tab_marks: 'Bookmarks', wb_tab_plug: 'Plugins',
    wb_peek: 'View in main area',
    wb_peek_hint: 'Roll the plugin up to see this reply\'s charts in the main area',
  });
  add('ja', {
    wb_full: '全画面で開く(ワークベンチ): プラグインがメインを使い、会話は右へ',
    wb_roll: 'プラグインを巻き上げて会話にメインを譲る(閉じない)',
    wb_col_grip: 'ドラッグで会話欄の幅を変更 · 右端まで寄せると隠れ、クリックで戻ります',
    wb_unroll: 'プラグインを下ろしてワークベンチに戻る',
    wb_restore: '全画面をやめて、全部のプラグインを元の場所に戻す',
    wb_roll_l: '巻き上げる', wb_unroll_l: '下ろす', wb_restore_l: '全画面をやめる',
    wb_edge_chat: '会話を広げる', wb_edge_bench: 'ワークベンチを広げる', wb_edge_back: '会話を戻す', wb_edge_back_tip: '会話欄を右側に戻す',
    wb_bar_name: 'ワークベンチ', wb_tab_close: 'このプラグインを閉じる(外す)',
    wb_tab_chat: '会話', wb_tab_rem: 'リマインダー', wb_tab_marks: 'お気に入り', wb_tab_plug: 'プラグイン',
    wb_peek: 'メインで見る',
    wb_peek_hint: 'プラグインを巻き上げて、この返信の図表をメインで見る',
  });
  add('zh-TW', {
    wb_full: '全螢幕開啟(工作台): 插件占主區, 對話收到右邊',
    wb_roll: '捲起插件, 把主區讓給對話(插件不關)',
    wb_col_grip: '拖動調對話欄寬度 · 往右拖到底收起, 收起後點一下展開',
    wb_unroll: '放下插件, 回到工作台',
    wb_restore: '退出全螢幕, 所有插件放回常駐板',
    wb_roll_l: '捲起', wb_unroll_l: '放下', wb_restore_l: '退出全螢幕',
    wb_edge_chat: '展開對話', wb_edge_bench: '展開工作台', wb_edge_back: '恢復對話', wb_edge_back_tip: '把對話欄放回右邊',
    wb_bar_name: '工作台', wb_tab_close: '關掉這個插件(撤下)',
    wb_tab_chat: '對話', wb_tab_rem: '提醒', wb_tab_marks: '收藏', wb_tab_plug: '插件',
    wb_peek: '在主區看',
    wb_peek_hint: '捲起插件, 在主區看這則回覆的圖表',
  });
};
