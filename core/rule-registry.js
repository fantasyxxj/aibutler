'use strict';
// 1.2.0 规矩登记表(docs/design/rule_registry_1.2.0.html): 所有对模型说话的拦截登记在 main/rule_registry.json,
// 这里按表序把它们分派出去。判对错的代码留在各闸自己的文件里, 这里只管「谁、按什么顺序、走哪个口」。
//
// 第二步: 跑完所有适用的规矩, 合成一个结论 —— 一次只给模型一句话, 谁的话都不丢:
//   动作口 actionHook(): 一个 PreToolUse 钩子里并发跑完所有动作规矩(同 CC 引擎原先并行全跑的语义),
//     有拒就拒, 拒绝理由按表序拼, ② 该递上的话一并带进拒绝文案; 没拒就放行并附上所有 ②。
//   输出口 outputVerdict(): 回合末跑完所有输出规矩, 命中几条就在同一次补提里一起说, 仍只打回一次。
//   每次命中记一笔进 <memoryDir>/rule-ledger.jsonl({ rule, strength, tool, model, source: 'gate' }), 账不进记忆图检索。
// provider: 各版 agent 交出 { 规矩 id: 取钩子/检查函数 }, 本版没有的规矩(或取出来是空)自动跳过。
const { cfg } = require('./host');

const PORTS = ['action', 'output', 'host'];

function rules(port) {
  let r = null;
  try { r = cfg.json('main/rule_registry'); } catch (_) { /* 表读不到就退回空表, 由门禁兜 */ }
  const list = (r && Array.isArray(r.rules)) ? r.rules : [];
  return list.filter((x) => x && x.enabled !== false && (!port || x.port === port));
}

// 命中记账; 账写不进去不能挡住干活
function record(ledger, rule, strength, tool) {
  if (!ledger || !ledger.dir) return;
  try {
    const model = typeof ledger.model === 'function' ? ledger.model() : ledger.model;
    require('./rule-ledger').append(ledger.dir, { source: 'gate', rule, strength, tool: tool || '', model: model || '' });
  } catch (_) { /* 记不下只少一笔 */ }
}

// providers: { id: () => hookFn | null } → 表序的 [{ rule, fn }]
function actionList(providers) {
  const out = [];
  for (const r of rules('action')) {
    const get = providers && providers[r.id];
    if (typeof get !== 'function') continue;
    const fn = get();
    if (typeof fn === 'function') out.push({ rule: r, fn });
  }
  return out;
}

// 表序的钩子本身(门禁与行业版测试用来核先后)
const actionHooks = (providers) => actionList(providers).map((x) => x.fn);

// 合成后的那一个 PreToolUse 钩子; 本版一道动作规矩都没有就返回 null
function actionHook(providers, ledger) {
  const list = actionList(providers);
  if (!list.length) return null;
  return async (input, toolUseID, opts) => {
    const outs = await Promise.all(list.map(({ fn }) => Promise.resolve()
      .then(() => fn(input, toolUseID, opts))
      .catch((e) => { console.error(`[rule-registry] 钩子抛错, 当它放行: ${e && e.message}`); return null; })));
    const denies = []; const notes = [];
    outs.forEach((o, i) => {
      if (!o || typeof o !== 'object') return;
      const h = o.hookSpecificOutput || {};
      const tool = input && input.tool_name;
      if (h.permissionDecision === 'deny' || o.decision === 'block') {
        denies.push(String(h.permissionDecisionReason || o.reason || 'Blocked.'));
        record(ledger, list[i].rule.id, list[i].rule.strength, tool);
      } else if (h.additionalContext) {
        notes.push(String(h.additionalContext));
        record(ledger, list[i].rule.id, 2, tool);
      }
    });
    if (denies.length) {
      return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: [...denies, ...notes].join('\n\n') } };
    }
    if (notes.length) return { hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: notes.join('\n\n') } };
    return {};
  };
}

// checks: { id: (ctx) => null | { tag, text, opts } }; 命中几条合成一个 { ids, tag, text, opts }, 一条没中返回 null
function outputVerdict(checks, ctx, ledger) {
  const hits = [];
  for (const r of rules('output')) {
    const fn = checks && checks[r.id];
    if (typeof fn !== 'function') continue;
    const v = fn(ctx);
    if (v) { hits.push({ id: r.id, ...v }); record(ledger, r.id, r.strength, ''); }
  }
  if (!hits.length) return null;
  return {
    ids: hits.map((h) => h.id),
    tag: hits.map((h) => h.tag).join('+'),
    text: hits.map((h) => h.text).filter(Boolean).join('\n\n'),
    opts: Object.assign({ sourceKind: 'auto' }, ...hits.map((h) => h.opts || {})),
  };
}

// 一条规矩里按版本分的参数(如 widget_format 各版画得出的控件种类), 只此一份, 各版宿主来取。
// 直接读 core 自带的这份表, 不走配置覆盖层: 宿主模块加载时(行业版 main.js 顶部 require form-gate)配置层还没接上。
function vars(id, edition) {
  const r = (require('./config/main/rule_registry.json').rules || []).find((x) => x.id === id);
  const v = r && r.vars && r.vars[edition];
  if (!v) throw new Error(`rule_registry: ${id} 没有 ${edition} 的 vars`);
  return v;
}

module.exports = { rules, actionList, actionHooks, actionHook, outputVerdict, record, vars, PORTS };
