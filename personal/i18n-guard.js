// i18n-guard.js — 授权三档的四语文案: 顶栏「已授权」标记与撤销面板(grants_*) · 人格设置里的三档选择(mgr_lv_*)。
// 代码在 renderer/guard-grants.js · renderer/manager.js · core/guard-grants.js; 授权卡片上的字在 core/guard-labels.js(随卡片从主进程带来)。
// 单独成文件: i18n.js 已过 500 行上限。
module.exports = (UI) => {
  const add = (loc, s) => { if (UI[loc]) Object.assign(UI[loc], s); };

  add('zh-CN', {
    grants_chip: '授权：{lv}', grants_chip_n: '授权：{lv} · 已授权 {n}', grants_tip: '点开可以换档位，也能撤销已授权的', grants_lv_head: '授权档位', grants_weak: '请谨慎选择：开启「不问」后，删文件、连远程改东西、改数据库、改系统设置都不会再先问你，做错了可能撤不回。',
    grants_title: '不再先问你的', grants_dir: '目录', grants_host: '机器', grants_db: '数据库', grants_script: '脚本', grants_inline: '命令里的代码', grants_prefix: '这样开头的命令',
    grants_cat_write: '写', grants_cat_delete: '删', grants_cat_system: '改系统',
    grants_revoke: '撤销', grants_note: '撤销后，下次再做这件事会重新先问你。',
    mgr_lv: '授权', mgr_lv_cautious: '谨慎', mgr_lv_cautious_hint: '改文件、跑脚本、没见过的命令、删除、联网、改系统设置都先问你',
    mgr_lv_default: '默认', mgr_lv_default_hint: '只有删除、连远程改东西、写数据库、改系统设置先问你（只读的查询不问）',
    mgr_lv_none: '不问', mgr_lv_none_hint: '都不问（红线照旧）',
    mgr_lv_note: '问的时候对话里会出一张卡片，点一下就行。对话和发消息不受影响。人格自己能升到谨慎，降档只有你能做。',
    mgr_lv_untrusted: '请谨慎选择：开启「不问」后，删文件、连远程改东西、改数据库、改系统设置都不会再先问你，做错了可能撤不回。', mgr_lv_saved: '授权改成「{lv}」',
  });

  add('zh-TW', {
    grants_chip: '授權：{lv}', grants_chip_n: '授權：{lv} · 已授權 {n}', grants_tip: '點開可以換檔位，也能撤銷已授權的', grants_lv_head: '授權檔位', grants_weak: '請謹慎選擇：開啟「不問」後，刪檔案、連遠端改東西、改資料庫、改系統設定都不會再先問你，做錯了可能無法復原。',
    grants_title: '不再先問你的', grants_dir: '目錄', grants_host: '機器', grants_db: '資料庫', grants_script: '腳本', grants_inline: '指令裡的程式碼', grants_prefix: '這樣開頭的指令',
    grants_cat_write: '寫', grants_cat_delete: '刪', grants_cat_system: '改系統',
    grants_revoke: '撤銷', grants_note: '撤銷後，下次再做這件事會重新先問你。',
    mgr_lv: '授權', mgr_lv_cautious: '謹慎', mgr_lv_cautious_hint: '改檔案、跑腳本、沒見過的指令、刪除、連網、改系統設定都先問你',
    mgr_lv_default: '預設', mgr_lv_default_hint: '只有刪除、連遠端改東西、寫資料庫、改系統設定先問你（唯讀的查詢不問）',
    mgr_lv_none: '不問', mgr_lv_none_hint: '都不問（紅線照舊）',
    mgr_lv_note: '問的時候對話裡會出一張卡片，點一下就行。對話和發訊息不受影響。人格自己能升到謹慎，降檔只有你能做。',
    mgr_lv_untrusted: '請謹慎選擇：開啟「不問」後，刪檔案、連遠端改東西、改資料庫、改系統設定都不會再先問你，做錯了可能無法復原。', mgr_lv_saved: '授權改成「{lv}」',
  });

  add('en', {
    grants_chip: 'Permissions: {lv}', grants_chip_n: 'Permissions: {lv} · {n} allowed', grants_tip: 'Click to change the level or revoke what is allowed', grants_lv_head: 'Permission level', grants_weak: "Choose carefully: with Don't ask on, it deletes files, changes things on remote machines, writes databases and changes system settings without asking you first, and mistakes may not be undoable.",
    grants_title: 'No longer asks first', grants_dir: 'Folder', grants_host: 'Machine', grants_db: 'Database', grants_script: 'Script', grants_inline: 'Code in a command', grants_prefix: 'Commands starting with',
    grants_cat_write: 'write', grants_cat_delete: 'delete', grants_cat_system: 'system',
    grants_revoke: 'Revoke', grants_note: 'After revoking, it will ask you first again next time.',
    mgr_lv: 'Permissions', mgr_lv_cautious: 'Cautious', mgr_lv_cautious_hint: 'Asks before changing files, running scripts, unknown commands, deleting, going online, or changing system settings',
    mgr_lv_default: 'Default', mgr_lv_default_hint: 'Asks only before deleting, changing things on remote machines, writing databases, or changing system settings (read-only lookups go through)',
    mgr_lv_none: "Don't ask", mgr_lv_none_hint: 'Never asks (redlines still apply)',
    mgr_lv_note: 'When it asks, a card appears in the chat — one click is enough. Talking and sending messages are not affected. The persona can raise it to Cautious; only you can lower it.',
    mgr_lv_untrusted: "Choose carefully: with Don't ask on, it deletes files, changes things on remote machines, writes databases and changes system settings without asking you first, and mistakes may not be undoable.", mgr_lv_saved: 'Permissions set to "{lv}"',
  });

  add('ja', {
    grants_chip: '許可：{lv}', grants_chip_n: '許可：{lv} · 許可済み {n}', grants_tip: 'クリックで段階を変えたり、許可済みを取り消したりできます', grants_lv_head: '許可の段階', grants_weak: '慎重に選んでください：「確認しない」にすると、ファイル削除・リモートでの変更・DB 書き込み・システム設定の変更も確認なしで行い、間違えると元に戻せないことがあります。',
    grants_title: '確認しなくなったもの', grants_dir: 'フォルダ', grants_host: 'マシン', grants_db: 'データベース', grants_script: 'スクリプト', grants_inline: 'コマンド内のコード', grants_prefix: 'こう始まるコマンド',
    grants_cat_write: '書き込み', grants_cat_delete: '削除', grants_cat_system: 'システム',
    grants_revoke: '取り消す', grants_note: '取り消すと、次にこれをする時はまた先に確認します。',
    mgr_lv: '許可', mgr_lv_cautious: '慎重', mgr_lv_cautious_hint: 'ファイル変更・スクリプト実行・未知のコマンド・削除・ネット接続・システム設定の変更の前に確認',
    mgr_lv_default: '標準', mgr_lv_default_hint: '削除・リモートでの変更・DB 書き込み・システム設定の変更の前だけ確認（読み取りだけの照会は確認しない）',
    mgr_lv_none: '確認しない', mgr_lv_none_hint: '何も確認しない（レッドラインはそのまま）',
    mgr_lv_note: '確認する時はチャットにカードが出ます。ワンクリックで済みます。会話やメッセージ送信には影響しません。慎重へはペルソナ自身も上げられますが、下げるのはあなただけです。',
    mgr_lv_untrusted: '慎重に選んでください：「確認しない」にすると、ファイル削除・リモートでの変更・DB 書き込み・システム設定の変更も確認なしで行い、間違えると元に戻せないことがあります。', mgr_lv_saved: '許可を「{lv}」にしました',
  });
};
