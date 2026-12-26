// i18n-buscontacts.js — bus 对话授权(1.3)横幅的四语文案(bc_*): 陌生号想跟某个人格说话, 主人点同意 / 拒绝。
// 代码在 renderer/contact-banner.js。单独成文件: i18n.js 已过 500 行上限。
module.exports = (UI) => {
  const add = (loc, s) => { if (UI[loc]) Object.assign(UI[loc], s); };

  add('zh-CN', {
    bc_ask: '{who} 想跟你的「{persona}」说话',
    bc_who: '{owner} 的「{display}」',
    bc_first: '第一句: {text}',
    bc_accept: '同意', bc_reject: '拒绝',
    bc_tip: '同意后, 对方之前发来的消息会送到「{persona}」; 拒绝后, 对方再发来的都会被丢掉, 对方会收到「对方未接受」。只有你能决定, 人格不能替你同意。',
    bc_failed: '没办成: {err}',
    bc_more: '还有 {n} 条',
  });

  add('zh-TW', {
    bc_ask: '{who} 想跟你的「{persona}」說話',
    bc_who: '{owner} 的「{display}」',
    bc_first: '第一句: {text}',
    bc_accept: '同意', bc_reject: '拒絕',
    bc_tip: '同意後, 對方之前發來的訊息會送到「{persona}」; 拒絕後, 對方再發來的都會被丟掉, 對方會收到「對方未接受」。只有你能決定, 人格不能替你同意。',
    bc_failed: '沒辦成: {err}',
    bc_more: '還有 {n} 條',
  });

  add('en', {
    bc_ask: '{who} wants to talk to your "{persona}"',
    bc_who: '{owner}\'s "{display}"',
    bc_first: 'First line: {text}',
    bc_accept: 'Accept', bc_reject: 'Decline',
    bc_tip: 'Accept: the messages they already sent are delivered to "{persona}". Decline: anything they send later is dropped and they are told you did not accept. Only you can decide; the persona cannot accept for you.',
    bc_failed: 'Failed: {err}',
    bc_more: '{n} more',
  });

  add('ja', {
    bc_ask: '{who} があなたの「{persona}」と話したがっています',
    bc_who: '{owner} の「{display}」',
    bc_first: '最初のひとこと: {text}',
    bc_accept: '承認', bc_reject: '拒否',
    bc_tip: '承認すると、相手がすでに送ったメッセージが「{persona}」に届きます。拒否すると、以後のメッセージは破棄され、相手には「承認されませんでした」と伝わります。決められるのはあなただけで、人格が代わりに承認することはできません。',
    bc_failed: '失敗しました: {err}',
    bc_more: 'ほか {n} 件',
  });
};
