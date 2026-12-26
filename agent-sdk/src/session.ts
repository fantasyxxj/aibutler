// 一次 query() 的全部状态: 模型、工具、历史、收件箱、输出通道。
// 历史只在内存里 —— butler 每次建流都是空白会话(resume 恒为 undefined), 续线程靠它自己的 wake。

import { Channel, Inbox } from './channel.js';
import { resolveModel, type Family } from './providers/resolve.js';
import { failureTap, type FailureTap } from './providers/failure-tap.js';
import { modelInfo } from './providers/models.js';
import { builtinEfforts, lockedReasoning, thinkingOptions, type ThinkingOpt } from './providers/thinking.js';
import { buildSystemPrompt } from './preset.js';
import { connectServers, type McpConnection, type McpTransportFactory } from './mcp/connect.js';
import { ToolRegistry, type BuiltinTool } from './tools/registry.js';
import { collectPreToolUse } from './hooks.js';
import { uuid, dropReasoning } from './loop.js';
import { Agent, TaskStop, SendMessage, SUBAGENT_SYSTEM, STRUCTURED_OUTPUT, NO_NESTING } from './tools/agent.js';
import { parseEngines, type EngineConf } from './tools/search-engines.js';
import { Background } from './background.js';

// 联网搜索二选一: 用户配了本机引擎就只给本机 WebSearch, 没配就只给模型服务端自带的 web_search(作者 11-06 定)
export class Session {
  readonly sessionId = uuid();
  out = new Channel<any>();   // 子代理每跑一轮换一个新的(留着续聊的子代理会跑好几轮)
  opts: any;
  env: Record<string, string | undefined>;
  readonly cwd?: string;
  readonly replay: boolean;
  readonly partial: boolean;
  readonly maxTurns: number;
  readonly preHooks: ReturnType<typeof collectPreToolUse>;
  readonly log: (s: string) => void;
  tap: FailureTap;   // 出错时把请求现场交给宿主(opts.onRequestFailure), 见 failure-tap.ts
  inbox!: Inbox<any>;

  model: any = null;
  modelId = '';
  family: Family = 'anthropic';
  providerOptions: any = undefined;
  baseOptions: any = undefined;   // 这家协议每次都要带的(ChatGPT 订阅的 store:false), 与 providerOptions 合并后发
  contextWindow = 200_000;
  windowKnown = false;   // 模型表认得这个型号才是真窗口; 认不出时 contextWindow 只是兜底值
  maxOutput = 16_384;
  system = '';
  registry: ToolRegistry | null = null;
  conns: McpConnection[] = [];
  mcpStatus: Array<{ name: string; status: string }> = [];
  history: any[] = [];
  lastInput = 0;
  toolKey = '';               // 上一步发出去的工具清单(名字串), 变了就要丢旧思考块
  reasoningAt = 0;            // 官网表 efforts 的下标；报错点名 reasoning 字段才升一档
  setupError: unknown = null;
  builtins: BuiltinTool[] = [];
  isChild = false;
  serverSearch: any = null;   // 服务端搜索工具; 只在没配本机引擎时给, 与本机 WebSearch 二选一
  localEngines: EngineConf[] = [];   // 用户在设置里加的本机搜索引擎, 排前的先试
  // Agent 起的子代理留在这里, SendMessage 按 agentId / name 找回来续聊
  readonly agents = new Map<string, AgentRec>();
  // 后台子代理 / 工作流; 收尾通知投进收件箱, 由它开新的一轮
  readonly bg = new Background((m) => this.emit(m), (text) => this.inbox?.push(synthetic(text)), () => this.sessionId, (s) => this.log(s));

  constructor(opts: any) {
    this.opts = opts || {};
    const proc: any = (globalThis as any).process;
    this.env = this.opts.env || (proc && proc.env) || {};
    this.localEngines = parseEngines(this.env.BUTLER_SEARCH_ENGINES);
    this.cwd = this.opts.cwd;
    this.replay = !!(this.opts.extraArgs && 'replay-user-messages' in this.opts.extraArgs);
    this.partial = !!this.opts.includePartialMessages;
    this.maxTurns = Number(this.opts.maxTurns) > 0 ? Number(this.opts.maxTurns) : 200;
    this.preHooks = collectPreToolUse(this.opts.hooks);
    this.log = typeof this.opts.logger === 'function' ? this.opts.logger : (s: string) => console.error(s);
    this.tap = failureTap(this.opts.fetch || fetch, this.opts.onRequestFailure);
  }

  async setup(): Promise<void> {
    this.system = buildSystemPrompt(this.opts.systemPrompt, this.cwd);
    try {
      const r = resolveModel(this.opts.model, this.env, this.tap.fetch, this.sessionId, { chatgptToken: this.opts.chatgptToken, log: this.log });
      this.model = r.model; this.modelId = r.id; this.family = r.family; this.baseOptions = r.baseOptions;
      // 用户在设置里加了搜索引擎(且没勾禁用)就只走本机那几家, 否则只用模型服务端自带的(有就有, 没有就没有)
      if (r.serverSearch && !this.localEngines.length) this.serverSearch = r.serverSearch();
      const info = modelInfo(r.id);
      this.contextWindow = info.contextWindow;
      this.windowKnown = info.known;
      this.maxOutput = Number(this.opts.maxOutputTokens) > 0 ? Number(this.opts.maxOutputTokens) : info.maxOutput;
      // 推理开关照 CC 的口径: options.maxThinkingTokens 优先, 其次环境变量 MAX_THINKING_TOKENS; 不给就不开(默认行为不变)。
      // 先只接 Anthropic 家 —— 别家的推理参数各不相同, 用到再接。
      const think = Number(this.opts.maxThinkingTokens) || Number(this.env.MAX_THINKING_TOKENS) || 0;
      if (think > 0 && this.family === 'anthropic') {
        this.providerOptions = { anthropic: { thinking: { type: 'enabled', budgetTokens: Math.max(1024, Math.floor(think)) } } };
      } else if (this.env.BUTLER_THINK === 'off' && this.family === 'anthropic') {
        // 显式关: haiku-5-5 这类新模型不传参数默认就是自适应推理, 只有传 disabled 才真关(测试对照用)
        this.providerOptions = { anthropic: { thinking: { type: 'disabled' } } };
      }
      // 人格设置里的思考开关(宿主按实测的写法给 style), 有就压过上面两个测试口子
      if (this.opts.thinking) this.setThinking(this.opts.thinking);
    } catch (e) {
      this.setupError = e;
      this.modelId = this.opts.model || '';
    }
    const factory: McpTransportFactory | undefined = this.opts.mcpTransport;
    this.conns = await connectServers(this.opts.mcpServers, factory, this.log);
    const connected = new Set(this.conns.map((c) => c.server));
    this.mcpStatus = Object.keys(this.opts.mcpServers || {}).map((name) => ({ name, status: connected.has(name) ? 'connected' : 'failed' }));
    // Agent / TaskStop / SendMessage 由核心层自带; 宿主的 tools 名单里没列它就不会露出来(行业版 / 教育版就没有)
    this.builtins = [...(Array.isArray(this.opts.builtinTools) ? this.opts.builtinTools : []), Agent, TaskStop, SendMessage];
    this.registry = new ToolRegistry(this.opts, this.builtins, this.conns);
    // 宿主没放行 WebSearch(行业版等)就不给服务端搜索: 放行名单管的是「这个人格能不能上网搜」
    const searchAllowed = this.registry.entries.some((e) => e.name === 'WebSearch');
    if (!searchAllowed) this.serverSearch = null;
    // 没配本机引擎 → 本机 WebSearch 摘掉, 两个搜索工具不同时出现, 模型不用挑
    if (searchAllowed && !this.localEngines.length) {
      this.builtins = this.builtins.filter((t) => t.name !== 'WebSearch');
      this.registry = new ToolRegistry(this.opts, this.builtins, this.conns);
    }
    this.log(`[agent-sdk] ${this.modelId}: web search = ${!searchAllowed ? 'off'
      : this.localEngines.length ? `local (${this.localEngines.map((e) => e.type).join(' > ')})`
        : this.serverSearch ? 'provider only' : 'none (model has no built-in search, no local engine set)'}`);
  }

  // 子代理: 同一套工具和闸、共用 MCP 连接, 空白历史, 不能再起子代理, 流不转发给宿主。
  // options.agents[type].prompt 给了就用它当子代理的系统提示词。模型: 调用时指定 > 类型定义里的 > 跟主代理同一个。
  // extra: 只给这个子代理的工具(工作流要结构化结果时的 StructuredOutput)
  static child(parent: Session, type?: string, model?: string, extra: BuiltinTool[] = [], cwd?: string): Session {
    const def = type && parent.opts.agents ? parent.opts.agents[type] : null;
    const tools = Array.isArray(parent.opts.tools) && extra.length ? [...parent.opts.tools, ...extra.map((t) => t.name)] : parent.opts.tools;
    const c = new Session({
      ...parent.opts,
      ...(cwd ? { cwd } : {}),
      tools,
      systemPrompt: ((def && def.prompt) || SUBAGENT_SYSTEM) + (extra.some((t) => t.name === STRUCTURED_OUTPUT)
        ? `\n- When you are done, call the ${STRUCTURED_OUTPUT} tool once with your result; that object is what gets returned.` : ''),
      includePartialMessages: false,
      extraArgs: undefined,
      disallowedTools: [...(parent.opts.disallowedTools || []), ...NO_NESTING],
    });
    c.isChild = true;
    c.model = parent.model; c.modelId = parent.modelId; c.family = parent.family; c.tap = parent.tap; c.baseOptions = parent.baseOptions;   // 同一个模型实例, 请求走的是主代理那层
    c.contextWindow = parent.contextWindow; c.windowKnown = parent.windowKnown; c.maxOutput = parent.maxOutput;
    const want = subagentModelId(parent, model || (def && def.model));
    if (want && want !== parent.modelId) {
      c.tap = failureTap(parent.opts.fetch || fetch, parent.opts.onRequestFailure);
      const r = resolveModel(want, parent.env, c.tap.fetch, c.sessionId, { chatgptToken: parent.opts.chatgptToken, log: parent.log });   // 认不出 / 缺 key 就抛, Agent 工具把它报成调用失败
      const info = modelInfo(r.id);
      c.model = r.model; c.modelId = r.id; c.family = r.family; c.baseOptions = r.baseOptions;
      c.contextWindow = info.contextWindow; c.windowKnown = info.known; c.maxOutput = info.maxOutput;
    }
    c.system = c.opts.systemPrompt;
    c.conns = parent.conns;
    c.mcpStatus = parent.mcpStatus;
    c.builtins = [...parent.builtins, ...extra];
    c.serverSearch = parent.serverSearch;
    c.registry = new ToolRegistry(c.opts, c.builtins, c.conns);
    c.inbox = new Inbox((async function* () { /* 子代理没有后续消息 */ })(), () => {});
    return c;
  }

  // 先完整解析, 再一次性替换。协议不同不能复用历史, 由宿主重建。
  switchModel(opts: any): void {
    const tap = failureTap(this.opts.fetch || fetch, opts.onRequestFailure);
    const r = resolveModel(opts.model, opts.env, tap.fetch, this.sessionId, { log: this.log });
    if (r.family !== this.family) throw new Error('provider changed');
    const info = modelInfo(r.id);
    const system = buildSystemPrompt(opts.systemPrompt, this.cwd);
    const search = this.serverSearch && r.serverSearch ? r.serverSearch() : null;
    const history = this.family === 'anthropic' ? dropReasoning(this.history) : this.history;
    this.opts = { ...this.opts, ...opts, thinking: null };
    this.env = opts.env; this.tap = tap; this.system = system;
    this.model = r.model; this.modelId = r.id; this.baseOptions = r.baseOptions;
    this.serverSearch = search; this.providerOptions = undefined;
    this.contextWindow = info.contextWindow; this.windowKnown = info.known;
    this.maxOutput = Number(this.opts.maxOutputTokens) > 0 ? Number(this.opts.maxOutputTokens) : info.maxOutput;
    this.history = history; this.setupError = null;
  }

  // 运行中换思考开关: 下一步请求就按新的发。mode 不是 on/off(= 跟随服务端默认)就清掉
  setThinking(t: ThinkingOpt | null | undefined): void {
    this.providerOptions = thinkingOptions(this.family, t);
    this.log(`[agent-sdk] ${this.modelId}: thinking = ${t && t.mode ? `${t.mode}${t.style ? ` (${t.style})` : ''}` : 'default'}${t && t.mode && !this.providerOptions ? ' — no parameter for this protocol, left at server default' : ''}`);
  }

  // 这一步实际发的 providerOptions: 协议必带的打底, 思考开关那份压在上面(同一家的键合并, 不整块覆盖)。
  // Grok / GPT 的最低档锁在最后，盖过开关。
  stepOptions(): any {
    const a = this.baseOptions, b = this.providerOptions;
    let out: any;
    if (!a) out = b;
    else if (!b) out = a;
    else {
      out = { ...a };
      for (const k of Object.keys(b)) out[k] = { ...(a[k] || {}), ...b[k] };
    }
    const lock = lockedReasoning(this.modelId, this.family, this.reasoningEfforts(), this.reasoningAt);
    if (!lock) return out;
    const base = out && typeof out === 'object' ? { ...out } : {};
    for (const k of Object.keys(lock)) base[k] = { ...(base[k] || {}), ...(lock as any)[k] };
    return base;
  }

  // 宿主每步现查官网表。表有 efforts 就用表，没有用内置兜底。
  reasoningEfforts(): string[] | undefined {
    const src = this.opts.reasoningEfforts;
    let from: unknown;
    try { from = typeof src === 'function' ? src(this.modelId) : src; } catch (_) { from = null; }
    if (Array.isArray(from) && from.length && from.every((x) => typeof x === 'string' && x)) return from as string[];
    return builtinEfforts(this.modelId);
  }

  // 当前请求因推理档被拒时升一档。已经是表里最高档就不再升。
  bumpReasoning(): boolean {
    const list = this.reasoningEfforts();
    if (!list || this.reasoningAt + 1 >= list.length) return false;
    this.reasoningAt++;
    this.log(`[agent-sdk] ${this.modelId}: reasoning effort → ${list[this.reasoningAt]}`);
    return true;
  }

  rememberAgent(rec: AgentRec): void {
    this.agents.set(rec.id, rec);
    if (rec.name) this.agents.set(rec.name, rec);
    // 留太多占内存: 超出就丢最早的、已经停下的
    const uniq = [...new Set(this.agents.values())];
    for (const old of uniq) {
      if (uniq.length <= MAX_AGENTS) break;
      if (old.running) continue;
      for (const [k, v] of this.agents) if (v === old) this.agents.delete(k);
      uniq.splice(uniq.indexOf(old), 1);
    }
  }

  emit(m: any): void { this.out.push(m); }

  emitEvent(ev: any): void {
    if (!this.partial) return;
    this.out.push({ type: 'stream_event', event: ev, parent_tool_use_id: null, session_id: this.sessionId, uuid: uuid() });
  }

  async close(): Promise<void> {
    this.bg.stopAll();
    if (!this.isChild) for (const c of this.conns) await c.close();
    this.out.close();
  }
}

export interface AgentRec { id: string; name?: string; child: Session; running: boolean }
const MAX_AGENTS = 20;

// 引擎自己投进收件箱的用户消息: 不回放给宿主(宿主没发过它)
export function synthetic(text: string): any {
  return { type: 'user', message: { role: 'user', content: [{ type: 'text', text }] }, parent_tool_use_id: null, isSynthetic: true };
}

// 派活按档说: cheap / daily / strong(haiku / sonnet / opus 是它们的同义词)。
// 宿主按同族挑好的三档放在 env.BUTLER_SUBAGENT_MODELS(带协议前缀, 别家也能用, 见 butler core/model-table.js), 先用它;
// 没给那一档时, 主代理走 Anthropic 协议就取 env 的 ANTHROPIC_DEFAULT_*_MODEL, 再没有用当前这代的官方型号;
// 走别家协议就沿用主模型。'inherit' 同 CC 的 agent 定义, 也是沿用。其余当完整型号。
const TIER_OF: Record<string, string> = { cheap: 'cheap', haiku: 'cheap', daily: 'daily', sonnet: 'daily', strong: 'strong', opus: 'strong' };
const ANTHROPIC_TIER: Record<string, [string, string]> = {
  cheap: ['ANTHROPIC_DEFAULT_HAIKU_MODEL', 'claude-haiku-5-5'],
  daily: ['ANTHROPIC_DEFAULT_SONNET_MODEL', 'claude-sonnet-5'],
  strong: ['ANTHROPIC_DEFAULT_OPUS_MODEL', 'claude-opus-5-5'],
};

function subagentModelId(parent: Session, want?: string): string {
  const w = String(want || '').trim();
  if (!w || w === 'inherit') return '';
  const tier = TIER_OF[w.toLowerCase()];
  if (!tier) return w;
  let picked: Record<string, string> = {};
  try { picked = JSON.parse(parent.env.BUTLER_SUBAGENT_MODELS || '{}') || {}; } catch (_) { /* 宿主给坏了就当没给 */ }
  if (picked[tier]) return picked[tier];
  const a = ANTHROPIC_TIER[tier];
  return parent.family === 'anthropic' ? (parent.env[a[0]] || a[1]) : '';
}
