'use strict';
// llm-oneshot.js — 用某个人格的接入方式做一次单轮纯文字补全: 不带工具、不进它的会话、不叫醒它。
// 给插件原语 llm(core/primitive-llm.js)用。引擎、凭据、网关、协议前缀全照人格建流那套
// (core/agent/stream.js _ensureStreamInner), 只换掉型号: fast → 同族便宜档, standard → 日常档。
// 档位认不出(订阅之外清单没拉到 / 用户自选型号的厂家)就用人格自己的模型 —— 宁可贵一点, 不猜名字。
const os = require('os');
const { loadSdk, resolveSdkKind, SDK_BUTLER, CLAUDE_BIN } = require('./agent/util');
const { accessConfig, buildEnv, modelForAccess, chatgptModel, envWithProxy, fetchForProxy } = require('./agent/env');

const TIMEOUT_MS = 60000;
// 订阅走 Claude Code: CLI 认这两个别名, 自己落到当期的型号
const CC_ALIAS = { fast: 'haiku', standard: 'sonnet' };
const DISPATCH = { fast: 'cheap', standard: 'daily' };

/* 这个人格在这一档该用哪个型号(带协议前缀, 交给引擎的那个串)。agent 只读 accessMode / credentialId / gateway / preferredModel。 */
function modelFor(agent, kind, tier) {
  const model = agent.preferredModel || '';
  if (agent.accessMode === 'chatgpt') return chatgptModel(model);
  const useApi = agent.accessMode === 'api';
  const a = accessConfig(useApi, agent.gateway, agent.credentialId);
  if (!a) return kind === SDK_BUTLER ? modelForAccess(model, false, null, '', kind) : CC_ALIAS[tier];
  const wire = modelForAccess(model, useApi, agent.gateway, agent.credentialId, kind);
  try {
    const mt = require('./model-table');
    const table = mt.load();
    const t = mt.tierModels(table, wire, require('./model-list-cache').get(a, table), a);
    return t[DISPATCH[tier]] || wire;
  } catch (_) { return wire; }
}

/* 多轮对话压成一条 user 文本: 引擎的 prompt 只收 user 消息, 塞不进前面的 assistant 轮。只有一条时原样给。 */
function promptOf(messages) {
  if (messages.length === 1) return messages[0].content;
  const lines = messages.map((m) => `[${m.role}]\n${m.content}`);
  return `${lines.join('\n\n')}\n\n[assistant]\n(Write the assistant's next reply to the last user message. Output only the reply text.)`;
}

// → { ok, text, model, usage } | { ok:false, code, message }
async function complete(agent, { tier = 'fast', system = '', messages, maxTokens = 1024 } = {}) {
  const kind = await resolveSdkKind({ accessMode: agent.accessMode });
  const { query } = await loadSdk(kind);
  const model = modelFor(agent, kind, tier);
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  const options = {
    cwd: os.tmpdir(),                       // 不在人格目录跑: 免得读进它的 CLAUDE.md / skills
    pathToClaudeCodeExecutable: CLAUDE_BIN,
    abortController: ac,
    env: envWithProxy(buildEnv(model, agent.accessMode === 'api', agent.accessMode === 'chatgpt' ? null : agent.gateway, agent.credentialId), agent.useProxy),
    ...(model ? { model } : {}),
    systemPrompt: system || 'You are a helpful assistant.',
    tools: [],
    mcpServers: {},
    strictMcpConfig: true,
    settingSources: [],
    settings: { autoMemoryEnabled: false },
    permissionMode: 'bypassPermissions',
    maxTurns: 1,
    // 不思考: 这里要的是快(对话插件等着念下一句), 实测 haiku 默认先想 200 多 token 再开口
    thinking: { type: 'disabled' },
  };
  if (kind === SDK_BUTLER && fetchForProxy(agent.useProxy)) options.fetch = fetchForProxy(agent.useProxy);   // 人格设了不用代理: 这次补全也直连
  if (kind === SDK_BUTLER) {
    options.builtinTools = [];
    // 本引擎的思考开关是 { mode, style }; style 用人格实测过的写法, 没测过的协议就不发(服务端默认)
    options.thinking = { mode: 'off', ...(agent.thinking && agent.thinking.style ? { style: agent.thinking.style } : {}) };
    options.maxOutputTokens = maxTokens;
    if (agent.accessMode === 'chatgpt') { const ca = require('./chatgpt-auth').instance(); if (ca.usable()) options.chatgptToken = ca.tokenSource(); }
  }
  try {
    for await (const m of query({ prompt: promptOf(messages), options })) {
      if (!m || m.type !== 'result') continue;
      if (m.subtype !== 'success' || m.is_error) return { ok: false, code: 'llm_failed', message: String(m.result || m.subtype || '模型没回').slice(0, 300), model };
      return { ok: true, text: String(m.result || '').trim(), model, usage: m.usage || null };
    }
    return { ok: false, code: 'llm_failed', message: '模型没给结果', model };
  } catch (e) {
    return { ok: false, code: ac.signal.aborted ? 'timeout' : 'llm_failed', message: ac.signal.aborted ? `${TIMEOUT_MS / 1000} 秒没回` : String(e && e.message || e).slice(0, 300), model };
  } finally { clearTimeout(timer); }
}

module.exports = { complete, modelFor, promptOf };
