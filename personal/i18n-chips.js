// i18n-chips.js — 快捷按钮右键菜单(钉住 / 取消钉住)的文案, 四种语言。
// 单独成文件: i18n.js 已过 500 行门禁。
module.exports = (UI) => {
  const add = (loc, o) => Object.assign(UI[loc], o);
  add('zh-CN', { chip_delete: '🗑 删除', chip_pin: '📌 钉住(助手不会换掉它)', chip_unpin: '取消钉住', chip_pinned_hint: '已钉住 · 右键取消' });
  add('zh-TW', { chip_delete: '🗑 刪除', chip_pin: '📌 釘住(助手不會換掉它)', chip_unpin: '取消釘住', chip_pinned_hint: '已釘住 · 右鍵取消' });
  add('en', { chip_delete: '🗑 Delete', chip_pin: '📌 Pin (the assistant won’t replace it)', chip_unpin: 'Unpin', chip_pinned_hint: 'Pinned · right-click to unpin' });
  add('ja', { chip_delete: '🗑 削除', chip_pin: '📌 固定(アシスタントが入れ替えない)', chip_unpin: '固定を外す', chip_pinned_hint: '固定済み · 右クリックで外す' });
};
