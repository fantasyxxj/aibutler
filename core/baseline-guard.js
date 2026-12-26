'use strict';
// baseline-guard.js — 旧「撤不回动作底线授权」留下的口子(12-25 起由授权三档的「默认」档接手, 见 core/cautious-gate.js)。
// 判定、卡片、规则都搬走了: 分类 core/guard-rules.js · 卡片 core/guard-card.js · 存的规则 core/guard-grants.js。
// 这里只剩旧调用方还在用的几个名字, 转给新地方; 新代码别再引这个文件。

const GG = require('./guard-grants');

// 旧格式的「一直允许」列表 [{ target: 'dir:/x' }]: 新格式里的 dir / host / db 规则换回这个样子
const readGrants = (agent) => GG.rules(agent && agent.memoryDir).filter((r) => /^(dir|host|db)$/.test(r.kind)).map((r) => ({ target: `${r.kind}:${r.value}`, at: r.at }));
const revokeGrant = (memoryDir, target) => GG.revoke(memoryDir, target);
// 换型号时以前会取消「不问」; 三档起不再自动改回(作者 12-25), 恒返回 false
const exemptAfterModelChange = () => false;

module.exports = { readGrants, revokeGrant, exemptAfterModelChange };
