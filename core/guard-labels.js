'use strict';
// 三档授权(core/cautious-gate.js)给用户看的字, 跟界面语言走(作者 12-23)。两处用:
//   ① 宿主画的授权卡片(core/guard-card.js 把这一份随卡片发给两版屏幕, 屏幕不用自己再备一套四语)
//   ② 按钮上的字: 没有屏幕能画卡片时(纯 node、旧窗口)退回让人格写 {{btn:…}}, 用户点下去送回来的原话就是这几个字,
//      程序靠它认「点了哪一个」, 所以认的时候四种语言都认 —— 中途换了界面语言也对得上。
// 界面语言: 行业版人格带 language.ui; 个人版宿主每次取界面语言时都同步到 memory-v2/lang(personal/main.js currentLocale)。

const L = {
  'zh-CN': {
    once: '这一次允许', always_rule: '以后这条都允许', deny: '不允许', open: '开谨慎模式',
    title: '这一步要你点头', reason: '为什么', no_reason: '(它没说为什么)',
    cat_write: '写文件', cat_delete: '删除', cat_network: '联网', cat_fetch: '读外网', cat_db: '写库', cat_system: '改系统设置', cat_script: '跑脚本', cat_unknown: '没见过的命令',
    new_file: '新文件', file_exists: '已有的文件', script_changed: '这个脚本和你上次允许时不一样了, 改动:', script_unreadable: '读不到这个脚本', inline_code: '直接写在命令里的代码',
    remember: '以后都允许会记成:', once_only: '认不准是哪个, 只能允许这一次',
    rule_dir: '目录', rule_host: '机器', rule_db: '数据库', rule_script: '脚本', rule_inline: '这段代码', rule_prefix: '这样开头的命令',
    st_once: '已允许这一次', st_always: '已允许, 以后不再问', st_deny: '没有允许', st_gone: '已经过期, 要用的话让它重新做一次',
  },
  'zh-TW': {
    once: '這一次允許', always_rule: '以後這條都允許', deny: '不允許', open: '開謹慎模式',
    title: '這一步要你點頭', reason: '為什麼', no_reason: '(它沒說為什麼)',
    cat_write: '寫檔案', cat_delete: '刪除', cat_network: '連網', cat_fetch: '讀外網', cat_db: '寫資料庫', cat_system: '改系統設定', cat_script: '跑腳本', cat_unknown: '沒見過的指令',
    new_file: '新檔案', file_exists: '已有的檔案', script_changed: '這個腳本和你上次允許時不一樣了, 改動:', script_unreadable: '讀不到這個腳本', inline_code: '直接寫在指令裡的程式碼',
    remember: '以後都允許會記成:', once_only: '認不準是哪個, 只能允許這一次',
    rule_dir: '目錄', rule_host: '機器', rule_db: '資料庫', rule_script: '腳本', rule_inline: '這段程式碼', rule_prefix: '這樣開頭的指令',
    st_once: '已允許這一次', st_always: '已允許, 以後不再問', st_deny: '沒有允許', st_gone: '已經過期, 要用的話讓它重新做一次',
  },
  en: {
    once: 'Allow this once', always_rule: 'Always allow this', deny: "Don't allow", open: 'Turn on cautious mode',
    title: 'This step needs your OK', reason: 'Why', no_reason: '(no reason given)',
    cat_write: 'Write files', cat_delete: 'Delete', cat_network: 'Network', cat_fetch: 'Read from the web', cat_db: 'Write database', cat_system: 'Change system settings', cat_script: 'Run script', cat_unknown: 'Unknown command',
    new_file: 'new file', file_exists: 'existing file', script_changed: 'This script changed since you last allowed it:', script_unreadable: "Can't read this script", inline_code: 'Code written in the command',
    remember: '"Always allow" will remember:', once_only: "Can't tell exactly what this is — only once is possible",
    rule_dir: 'Folder', rule_host: 'Machine', rule_db: 'Database', rule_script: 'Script', rule_inline: 'This code', rule_prefix: 'Commands starting with',
    st_once: 'Allowed once', st_always: 'Allowed, won\'t ask again', st_deny: 'Not allowed', st_gone: 'Expired — ask it to try again if you still want this',
  },
  ja: {
    once: '今回だけ許可', always_rule: '今後これは許可', deny: '許可しない', open: '慎重モードをオン',
    title: 'この操作には確認が必要です', reason: '理由', no_reason: '(理由の説明なし)',
    cat_write: 'ファイル書き込み', cat_delete: '削除', cat_network: 'ネット接続', cat_fetch: 'Web 読み取り', cat_db: 'DB 書き込み', cat_system: 'システム設定の変更', cat_script: 'スクリプト実行', cat_unknown: '未知のコマンド',
    new_file: '新しいファイル', file_exists: '既存のファイル', script_changed: '前回許可した時からスクリプトが変わっています:', script_unreadable: 'スクリプトを読めません', inline_code: 'コマンドに直接書かれたコード',
    remember: '「今後これは許可」で記録される内容:', once_only: '対象を特定できないため、今回だけ許可できます',
    rule_dir: 'フォルダ', rule_host: 'マシン', rule_db: 'データベース', rule_script: 'スクリプト', rule_inline: 'このコード', rule_prefix: 'こう始まるコマンド',
    st_once: '今回だけ許可しました', st_always: '許可しました。今後は確認しません', st_deny: '許可しませんでした', st_gone: '期限切れです。必要ならもう一度やらせてください',
  },
};

function langOf(agent) {
  const raw = String((agent && agent.language && agent.language.ui) || require('./memory-v2/lang').getLang() || 'zh-CN');
  if (/^zh[-_]?(tw|hk|mo|hant)/i.test(raw)) return 'zh-TW';
  if (/^zh/i.test(raw)) return 'zh-CN';
  if (/^ja/i.test(raw)) return 'ja';
  if (/^en/i.test(raw)) return 'en';
  return 'en';
}

const labels = (agent) => L[langOf(agent)];
// 用户这句的首行是不是某个按钮(任一语言)
const is = (head, key) => Object.values(L).some((x) => x[key] === head);

module.exports = { labels, is, langOf, L };
