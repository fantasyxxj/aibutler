'use strict';
// plugin-llm.js — 个人版给插件原语 llm 接上「打开插件的那个人格」(core/primitive-llm.js → ctx.llm)。
// 三件事: ① 每个包第一次用先弹框问用户, 允许了记在 <controlDir>/plugin-llm-consent.json, 以后不再问
//         ② 用这个人格的接入方式做一次单轮补全(core/llm-oneshot.js)
//         ③ 每次调用记一行 butler_events(event='plugin_llm', persona=人格名), 用量记在这个人格名下。
// 只有面板按钮带着标签(sid)来才找得到人格; 人格自己的 plugin_call 没有这条路(登记时 llm 已设成只给人按)。
const fs = require('fs');
const path = require('path');

function create({ dialog, controlDir, uiPackages, strings, locale, log, event }) {
  const file = () => path.join(controlDir(), 'plugin-llm-consent.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')) || {}; } catch (_) { return {}; } };
  const asking = new Map();   // 同一个包连点几下只弹一个框

  async function consent(pkg, personaName, win) {
    if (read()[pkg]) return true;
    if (asking.has(pkg)) return asking.get(pkg);
    const S = strings();
    const p = uiPackages.get(pkg);
    const title = (p && uiPackages.pickTitle(p.title, locale())) || pkg;
    const opts = {
      type: 'question', buttons: [S.pllm_allow, S.pllm_deny], defaultId: 0, cancelId: 1, noLink: true,
      message: String(S.pllm_ask).replace('{plugin}', title).replace('{persona}', personaName || ''),
    };
    const ask = (win ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts)).then((r) => {
      if (r.response !== 0) return false;
      const all = read(); all[pkg] = { at: new Date().toISOString() };
      fs.writeFileSync(file(), JSON.stringify(all, null, 2));
      return true;
    }).finally(() => asking.delete(pkg));
    asking.set(pkg, ask);
    return ask;
  }

  /* commandCtx 用: 给这个会话(s = sessions 里那一项)和发命令的窗口造一个 ctx.llm; 没有人格返回 undefined。 */
  function forSession(s, win) {
    const agent = s && s.butler;
    if (!agent) return undefined;
    return async ({ pkg, tier, system, messages, maxTokens }) => {
      if (!(await consent(pkg, agent.name, win))) return { ok: false, code: 'not_allowed', message: '用户没有允许这个插件用 AI' };
      const t0 = Date.now();
      const r = await require('../core/llm-oneshot').complete(agent, { tier, system, messages, maxTokens });
      const u = r.usage || {};
      event(agent.name, 'plugin_llm', { pkg, tier, model: r.model || '', ok: !!r.ok, ms: Date.now() - t0,
        input: u.input_tokens || 0, output: u.output_tokens || 0, cache_read: u.cache_read_input_tokens || 0 });
      if (!r.ok) log(`[plugin-llm] ${agent.name} ${pkg} ${r.model || ''} ✗ ${r.message}`);
      return r;
    };
  }

  return { forSession, consent };
}

module.exports = { create };
