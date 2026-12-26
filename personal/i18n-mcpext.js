// i18n-mcpext.js — 人格编辑面板「扩展」页的四语文案(mgr_tab_ext · mcpext_*)。代码在 renderer/mcp-ext-panel.js · mcp-ext-ipc.js。
// 单独成文件: i18n.js 已过 500 行上限。
module.exports = (UI) => {
  const add = (loc, s) => { if (UI[loc]) Object.assign(UI[loc], s); };

  add('zh-CN', {
    mgr_tab_ext: '扩展',
    mcpext_head: '扩展工具',
    mcpext_hint: '给这个人格接上额外的工具(比如操作你的浏览器)。勾上的才给它用。\n勾选马上保存, 人格下次重启时接上; 人格开着的话可以点「现在生效」。',
    mcpext_no_desc: '(没有说明)', mcpext_missing: '工具目录里已经没有它了, 取消勾选即可去掉',
    mcpext_broken: '配置有问题, 用不了: {error}', mcpext_readme: '说明文件:',
    mcpext_empty: '还没有装任何扩展工具。', mcpext_dir: '扩展工具放在: {dir}',
    mcpext_apply: '现在生效', mcpext_applying: '正在重启…',
    mcpext_pending: '人格先把手头的活存进记忆, 再清空对话重新开始, 新名单才接上。',
    mcpext_applied: '已生效, 人格重新开始了。', mcpext_saved_closed: '已保存, 下次打开这个人格时接上。',
  });

  add('zh-TW', {
    mgr_tab_ext: '擴充',
    mcpext_head: '擴充工具',
    mcpext_hint: '給這個人格接上額外的工具(例如操作你的瀏覽器)。勾上的才給它用。\n勾選馬上儲存, 人格下次重啟時接上; 人格開著的話可以點「現在生效」。',
    mcpext_no_desc: '(沒有說明)', mcpext_missing: '工具目錄裡已經沒有它了, 取消勾選即可移除',
    mcpext_broken: '設定有問題, 用不了: {error}', mcpext_readme: '說明檔:',
    mcpext_empty: '還沒有安裝任何擴充工具。', mcpext_dir: '擴充工具放在: {dir}',
    mcpext_apply: '現在生效', mcpext_applying: '正在重啟…',
    mcpext_pending: '人格先把手邊的工作存進記憶, 再清空對話重新開始, 新名單才接上。',
    mcpext_applied: '已生效, 人格重新開始了。', mcpext_saved_closed: '已儲存, 下次開啟這個人格時接上。',
  });

  add('en', {
    mgr_tab_ext: 'Extensions',
    mcpext_head: 'Extension tools',
    mcpext_hint: 'Give this persona extra tools (for example, operating your browser). Only ticked ones are available to it.\nTicks are saved right away and attached the next time the persona restarts; if it is open you can press "Apply now".',
    mcpext_no_desc: '(no description)', mcpext_missing: 'No longer in the tools folder; untick to remove it',
    mcpext_broken: 'Its configuration is broken, so it cannot be used: {error}', mcpext_readme: 'Description file:',
    mcpext_empty: 'No extension tools installed yet.', mcpext_dir: 'Extension tools live in: {dir}',
    mcpext_apply: 'Apply now', mcpext_applying: 'Restarting…',
    mcpext_pending: 'The persona first saves what it is working on to memory, then clears the conversation and starts again with the new list.',
    mcpext_applied: 'Applied — the persona has started again.', mcpext_saved_closed: 'Saved — attached the next time this persona is opened.',
  });

  add('ja', {
    mgr_tab_ext: '拡張',
    mcpext_head: '拡張ツール',
    mcpext_hint: 'この人格に追加のツールをつなぎます(例: ブラウザの操作)。チェックしたものだけ使えます。\nチェックはすぐ保存され、人格が次に再起動したときにつながります。人格が開いていれば「今すぐ反映」も使えます。',
    mcpext_no_desc: '(説明なし)', mcpext_missing: 'ツールフォルダにもうありません。チェックを外せば消えます',
    mcpext_broken: '設定に問題があり使えません: {error}', mcpext_readme: '説明ファイル:',
    mcpext_empty: '拡張ツールはまだ入っていません。', mcpext_dir: '拡張ツールの場所: {dir}',
    mcpext_apply: '今すぐ反映', mcpext_applying: '再起動中…',
    mcpext_pending: '人格は手元の作業を記憶に保存してから、会話を消して新しいリストでやり直します。',
    mcpext_applied: '反映しました。人格はやり直しました。', mcpext_saved_closed: '保存しました。次にこの人格を開いたときにつながります。',
  });
};
