'use strict';
// primitive-llm.js — 插件原语 llm: 借打开插件那个人格的模型做一次单轮补全(作者 12-18 定, 为老师的自由对话插件)。
// 约定同 commands.js 的其他原语: 做什么只从声明读, 真正发请求由 ctx.llm 注入, 本文件在纯 node 下跑得动。
//   声明: { "primitive": "llm", "tier": "fast" }   tier = fast(同族便宜档) | standard(日常档), 不写 = fast
//   调用: { system?, messages: [{ role: 'user'|'assistant', content }] } 或 { system?, text }(= 一条 user)
//   回执: { ok, message: '', data: { text, model } }
//   🔴 单轮、不带任何工具、不进人格的对话也不叫醒人格 —— 只是一次纯文字生成, 结果走 data 给界面。
//   🔴 用哪档只认声明(随包签名), 不认界面传的参数: 界面里跑的正是包自己的代码, 让它现填就能一直要贵的那档。
//   🔴 只给人按(登记时定): 人格自己就是模型, 让它经插件再去调一次模型没有意义, 只会白花钱。
//   限长 + 每包每分钟限次长在这里, 不指望写包的人自觉 —— 30 秒一刷的面板误调它, 烧的是用户那把 key。

const TIERS = ['fast', 'standard'];
const MAX_SYSTEM = 8000;
const MAX_MESSAGES = 40;
const MAX_TOTAL = 24000;
const MAX_OUT = 1024;
const PER_MINUTE = 20;

/* 登记时查声明。返回拒收理由, 没问题返回 null。 */
function badLlmDecl(decl) {
  if (decl.tier !== undefined && !TIERS.includes(decl.tier)) return `llm: tier 只能写 ${TIERS.join(' / ')}`;
  return null;
}

/* 入参整理成 { system, messages, maxTokens }; 不合格返回 { bad }。 */
function cleanInput(args) {
  const a = args || {};
  const system = a.system == null ? '' : String(a.system);
  if (system.length > MAX_SYSTEM) return { bad: `system 太长(最多 ${MAX_SYSTEM} 字)` };
  let msgs = a.messages;
  if (msgs == null && a.text != null) msgs = [{ role: 'user', content: a.text }];
  if (!Array.isArray(msgs) || !msgs.length) return { bad: '要给 messages(或 text)' };
  if (msgs.length > MAX_MESSAGES) return { bad: `messages 最多 ${MAX_MESSAGES} 条` };
  const out = [];
  let total = system.length;
  for (const m of msgs) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) return { bad: 'messages 每条要写 role: user 或 assistant' };
    const content = String(m.content == null ? '' : m.content).trim();
    if (!content) return { bad: 'messages 里有空的 content' };
    total += content.length;
    out.push({ role: m.role, content });
  }
  if (total > MAX_TOTAL) return { bad: `内容太长(合计最多 ${MAX_TOTAL} 字)` };
  if (out[out.length - 1].role !== 'user') return { bad: '最后一条要是 user' };
  const n = Number(a.max_tokens);
  const maxTokens = Number.isFinite(n) && n > 0 ? Math.min(Math.round(n), MAX_OUT) : MAX_OUT;
  return { system, messages: out, maxTokens };
}

// 每包一分钟内的调用时刻。进程内记, 重启清零 —— 防的是失控的刷新循环, 不是记账。
const RECENT = new Map();
function overRate(pkg, now = Date.now()) {
  const list = (RECENT.get(pkg) || []).filter((t) => now - t < 60000);
  if (list.length >= PER_MINUTE) { RECENT.set(pkg, list); return true; }
  list.push(now);
  RECENT.set(pkg, list);
  return false;
}

module.exports = {
  badLlmDecl, cleanInput, TIERS, PER_MINUTE,
  _resetRate: () => RECENT.clear(),
  primitives: {
    async llm(args, ctx, decl) {
      const why = badLlmDecl(decl || {});
      if (why) return { ok: false, code: 'bad_decl', message: why };
      const c = cleanInput(args);
      if (c.bad) return { ok: false, code: 'bad_param', message: `llm: ${c.bad}` };
      if (typeof ctx.llm !== 'function') return { ok: false, code: 'no_llm', message: 'llm: 这里借不到人格的模型(人格的 plugin_call 和行业版都没有这条路)' };
      if (overRate(decl.pkg)) return { ok: false, code: 'rate_limited', message: `llm: 调得太频繁了(每分钟最多 ${PER_MINUTE} 次)` };
      const r = await ctx.llm({ pkg: decl.pkg, tier: decl.tier || 'fast', ...c });
      if (!r || !r.ok) return { ok: false, code: (r && r.code) || 'llm_failed', message: `llm: ${(r && r.message) || '模型没回'}` };
      return { ok: true, message: '', data: { text: r.text, model: r.model || '' } };
    },
  },
};
