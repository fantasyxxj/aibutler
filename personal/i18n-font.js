// i18n-font.js — 系统设置「字体」那一行(字体 + 字号)的四语文案(1.3)。代码在 personal/theme-ipc.js(get/set-font)与 renderer/settings-ui.js。
// 单独成文件: i18n.js 已过 500 行上限。字体名按各语言习惯写, 下拉里的值(preset)不变。
module.exports = (UI) => {
  const add = (loc, s) => { if (UI[loc]) Object.assign(UI[loc], s); };
  add('zh-CN', {
    sys_font: '字体', sys_font_system: '系统默认', sys_font_pingfang: '苹方', sys_font_sourcehan: '思源黑体',
    sys_font_song: '宋体', sys_font_kai: '楷体', sys_font_custom: '自己填',
    sys_font_custom_ph: '字体名称, 多个用逗号隔开',
    sys_font_missing: '本机没装这个字体, 现在用的是系统默认',
    sys_font_hint: '界面和插件的字体与字号, 切换当场生效。', sys_font_size: '字号', sys_font_size_std: '标准',
  });
  add('zh-TW', {
    sys_font: '字型', sys_font_system: '系統預設', sys_font_pingfang: '蘋方', sys_font_sourcehan: '思源黑體',
    sys_font_song: '宋體', sys_font_kai: '楷體', sys_font_custom: '自行輸入',
    sys_font_custom_ph: '字型名稱, 多個以逗號分隔',
    sys_font_missing: '本機沒有安裝這個字型, 目前使用系統預設',
    sys_font_hint: '介面和外掛的字型與字級, 切換後立即生效。', sys_font_size: '字級', sys_font_size_std: '標準',
  });
  add('en', {
    sys_font: 'Font', sys_font_system: 'System default', sys_font_pingfang: 'PingFang', sys_font_sourcehan: 'Source Han Sans',
    sys_font_song: 'Song (serif)', sys_font_kai: 'Kai (brush)', sys_font_custom: 'Custom',
    sys_font_custom_ph: 'Font name; separate several with commas',
    sys_font_missing: 'This font is not installed; the system default is in use',
    sys_font_hint: 'Font and size for the app and plugins. Changes apply right away.', sys_font_size: 'Size', sys_font_size_std: 'default',
  });
  add('ja', {
    sys_font: 'フォント', sys_font_system: 'システム標準', sys_font_pingfang: 'PingFang', sys_font_sourcehan: '源ノ角ゴシック',
    sys_font_song: '明朝体', sys_font_kai: '楷書体', sys_font_custom: '自分で入力',
    sys_font_custom_ph: 'フォント名(複数はカンマ区切り)',
    sys_font_missing: 'このフォントは未インストールのため、システム標準で表示しています',
    sys_font_hint: '画面とプラグインのフォントと文字サイズ。切り替えるとすぐ反映されます。', sys_font_size: 'サイズ', sys_font_size_std: '標準',
  });
};
