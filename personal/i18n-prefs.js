// i18n-prefs.js — 1.3 首启「常用设置(可选)」(renderer/first-prefs.js · fp_*)、系统设置「版式」(sys_layout*)
// 和左右排时右栏「提醒」小节(rail_rem_*)的文案(四种语言); 另带新人格出生作业还没跑完时用户发话的那句提示 birth_wait_note。外观三项沿用 i18n-theme.js 的 sys_theme_*。
//
// 单独成文件是因为 i18n.js 已过 500 行上限的行数门禁, 跟 i18n-theme.js 拆出去是同一个理由。
module.exports = (UI) => {
  const add = (loc, s) => { if (UI[loc]) Object.assign(UI[loc], s); };
  add('zh-CN', {
    birth_wait_note: '它还在熟悉自己(出生作业没做完), 你这句会在它做完后第一个回复。',
    fp_title: '常用设置(可选)', fp_lede: '不想选就直接点「开始使用」, 按下面选好的来。以后在「系统设置 → 通用」里随时能改。',
    fp_layout: '版式', fp_layout_lr: '左右', fp_layout_tb: '上下', fp_tools: '显示工具调用', fp_show: '显示', fp_hide: '不显示',
    fp_qs: '顶栏快捷切换(模型 · 授权 · 代理)', fp_qs_hide: '隐藏', fp_start: '开始使用',
    sys_layout: '版式', sys_layout_hint: '还没切过布局的人格按这个排, 下次打开人格时生效; 每个人格也能在顶栏 ◫ 单独切换。窗口窄于 1100px 时总是上下排。',
    rail_rem_title: '提醒', rail_rem_empty: '没有到点的提醒。跟人格说「明天 9 点提醒我…」, 到点会出现在这里。',
  });
  add('zh-TW', {
    birth_wait_note: '它還在熟悉自己(出生作業還沒做完), 你這句會在它做完後第一個回覆。',
    fp_title: '常用設定(可選)', fp_lede: '不想選就直接點「開始使用」, 照下面選好的來。之後在「系統設定 → 一般」裡隨時能改。',
    fp_layout: '版面', fp_layout_lr: '左右', fp_layout_tb: '上下', fp_tools: '顯示工具呼叫', fp_show: '顯示', fp_hide: '不顯示',
    fp_qs: '頂欄快捷切換(模型 · 授權 · 代理)', fp_qs_hide: '隱藏', fp_start: '開始使用',
    sys_layout: '版面', sys_layout_hint: '還沒切換過版面的人格照這個排, 下次開啟人格時生效; 每個人格也能在頂欄 ◫ 單獨切換。視窗窄於 1100px 時一律上下排。',
    rail_rem_title: '提醒', rail_rem_empty: '沒有到點的提醒。跟人格說「明天 9 點提醒我…」, 到點會出現在這裡。',
  });
  add('en', {
    birth_wait_note: 'It is still getting to know itself (its first-launch setup is not done yet). Your message will be answered first once that finishes.',
    fp_title: 'Common settings (optional)', fp_lede: 'No need to choose now — press “Get started” to go with what is selected below. You can change these any time in Settings → General.',
    fp_layout: 'Layout', fp_layout_lr: 'Side by side', fp_layout_tb: 'Stacked', fp_tools: 'Show tool calls', fp_show: 'Show', fp_hide: 'Hide',
    fp_qs: 'Quick switches in the top bar (model · permissions · proxy)', fp_qs_hide: 'Hide', fp_start: 'Get started',
    sys_layout: 'Layout', sys_layout_hint: 'Personas that never switched layout use this, from the next time they open; each persona can still switch with ◫ in the top bar. Windows narrower than 1100px are always stacked.',
    rail_rem_title: 'Reminders', rail_rem_empty: 'Nothing due. Tell a persona “remind me at 9 tomorrow …” and it shows up here when it is due.',
  });
  add('ja', {
    birth_wait_note: 'まだ自分のことを確かめている最中です(誕生時の作業が終わっていません)。終わったら、このメッセージに真っ先に返事します。',
    fp_title: 'よく使う設定(任意)', fp_lede: '選ばなくても大丈夫です。「使い始める」を押すと下の選択どおりになります。あとで「システム設定 → 一般」からいつでも変えられます。',
    fp_layout: 'レイアウト', fp_layout_lr: '左右', fp_layout_tb: '上下', fp_tools: 'ツール呼び出しを表示', fp_show: '表示', fp_hide: '表示しない',
    fp_qs: 'トップバーのクイック切り替え(モデル · 許可 · プロキシ)', fp_qs_hide: '隠す', fp_start: '使い始める',
    sys_layout: 'レイアウト', sys_layout_hint: 'まだレイアウトを切り替えていない人格はこの並びになります(次に開いたときから)。人格ごとにトップバーの ◫ でも切り替えられます。幅 1100px 未満のウィンドウは常に上下です。',
    rail_rem_title: 'リマインダー', rail_rem_empty: '時間になったリマインダーはありません。人格に「明日 9 時に…を知らせて」と言えば、時間になるとここに出ます。',
  });
};
