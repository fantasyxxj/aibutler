'use strict';
// primitive-open.js — 插件原语 open: 点一下按钮, 打开另一个插件(作者 12-16 定, 为 AML 插件之间跳转)。
// 约定同 commands.js 的其他原语: 做什么只从声明读, 本文件在纯 node 下跑得动。
//   声明: { "primitive": "open", "target": "<插件id>", "full": true }
//   🔴 打开谁只认声明里的 target(随包签名), 不认界面传的参数 —— 界面里跑的正是包自己的代码,
//      让它现填目标就成了"想开谁开谁"。界面传的参数只当目标插件的 d.args。
//   🔴 只给人按, 也永远不通知 AI: 跳转不改变 AI 下一句说什么。要 AI 知道, 同一次点击里另调一条 message。
// 真正打开由界面那侧做(renderer 拿回执里的 open 交给常驻板, 目标已开着就切过去并推参数)。

const PKG_ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const MAX_ARGS = 32;
const MAX_VALUE = 2000;

/* 登记时查声明。返回拒收理由, 没问题返回 null。 */
function badOpenDecl(decl) {
  if (!PKG_ID.test(String(decl.target || ''))) return 'open: 声明里要写 target(要打开的插件 id)';
  if (decl.full !== undefined && typeof decl.full !== 'boolean') return 'open: full 只能写 true 或 false';
  return null;
}

/* 打开参数只收一层的字符串 / 数字 / 布尔, 跟 plugin_open 带的参数同一个形状。 */
function cleanArgs(args) {
  const out = {};
  let n = 0;
  for (const [k, v] of Object.entries(args || {})) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(k)) return { bad: `参数名不合法: ${k}` };
    if (v === undefined || v === null) continue;
    if (!['string', 'number', 'boolean'].includes(typeof v)) return { bad: `参数 ${k} 只能是文字、数字或真假` };
    const s = String(v);
    if (s.length > MAX_VALUE) return { bad: `参数 ${k} 太长` };
    if (++n > MAX_ARGS) return { bad: '参数太多' };
    out[k] = v;
  }
  return { args: out };
}

module.exports = {
  badOpenDecl,
  primitives: {
    async open(args, ctx, decl) {
      const why = badOpenDecl(decl || {});
      if (why) return { ok: false, code: 'bad_decl', message: why };
      const c = cleanArgs(args);
      if (c.bad) return { ok: false, code: 'bad_param', message: `open: ${c.bad}` };
      const open = { id: decl.target, args: c.args };
      if (typeof decl.full === 'boolean') open.full = decl.full;
      return { ok: true, message: '', open };
    },
  },
};
