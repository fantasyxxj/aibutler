// i18n-pluginllm.js — 插件第一次借人格模型(llm 原语)时的同意框文案(四种语言)。见 personal/plugin-llm.js。
// 单独成文件: i18n.js 已过 500 行上限, 同 i18n-ccsdk.js 的做法。
module.exports = (UI) => {
  const add = (loc, s) => { if (UI[loc]) Object.assign(UI[loc], s); };
  add('zh-CN', {
    pllm_ask: '插件「{plugin}」想用「{persona}」的 AI 生成文字',
    pllm_allow: '允许 —— 以后这个插件直接用, 费用算在这个人格的 AI 接入上',
    pllm_deny: '不允许 —— 这次不生成, 下次用到再问',
  });
  add('zh-TW', {
    pllm_ask: '外掛「{plugin}」想用「{persona}」的 AI 生成文字',
    pllm_allow: '允許 —— 以後這個外掛直接用, 費用算在這個人格的 AI 接入上',
    pllm_deny: '不允許 —— 這次不生成, 下次用到再問',
  });
  add('en', {
    pllm_ask: 'The plugin "{plugin}" wants to use {persona}\'s AI to write text',
    pllm_allow: 'Allow — this plugin can use it from now on, billed to this persona\'s AI access',
    pllm_deny: 'Don\'t allow — nothing is generated this time; ask again next time',
  });
  add('ja', {
    pllm_ask: 'プラグイン「{plugin}」が「{persona}」の AI で文章を作ろうとしています',
    pllm_allow: '許可 —— 今後このプラグインはそのまま使えます。料金はこの人格の AI 接続に付きます',
    pllm_deny: '許可しない —— 今回は作りません。次に使う時にまた聞きます',
  });
};
