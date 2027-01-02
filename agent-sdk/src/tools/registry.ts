// 工具总表: 内置工具(宿主注册进来的, 例如 @butler/agent-sdk/node 的 Read/Bash…) + MCP 工具。
//
// 过滤语义对齐 Claude Agent SDK:
//   options.tools            —— 内置工具里开哪些(不给 = 宿主注册的全开)
//   options.allowedTools     —— 收紧 MCP 工具(名单外的模型看不见); 内置工具给了 tools 就只看 tools。
//                               permissionMode=bypassPermissions 时整份不起作用 —— CC 实测如此: butler 白名单里
//                               没有 Agent / plugin_open, 人格在 CC 下照样调得动
//   options.disallowedTools  —— 一律摘掉
// 延迟加载: 开了 ToolSearch 时, MCP 工具里没标 alwaysLoad 的只发占位(名字 + 首句), 模型用 ToolSearch 取 schema 后
// 照完整说明调用。工具清单整场不变, 顺序固定(内置按注册序, MCP 按全名排序), 前缀缓存才稳。

import { jsonSchema } from 'ai';
import type { McpConnection } from '../mcp/connect.js';
import type { BgStart } from '../background.js';

export interface ToolContent { type: string; text?: string; data?: string; mimeType?: string }
export interface ToolOutput { content: ToolContent[]; isError?: boolean }
export interface ToolContext {
  cwd?: string;
  signal: AbortSignal;
  env: Record<string, string | undefined>;
  // 宿主给的 fetch(人格设了不用代理时是直连那套); 没给就用全局 fetch。联网工具一律用它
  fetch?: typeof fetch;
  // 让工具借当前会话的模型做一次无工具的补全(WebFetch 读长页面用)
  complete?: (system: string, user: string) => Promise<string>;
  // 起一个子代理把 prompt 做完, 拿回它的最终答复(Agent / Workflow 工具用)
  runSubagent?: (prompt: string, o: SubagentOpts) => Promise<SubagentResult>;
  // 挂一个后台任务, 立即拿回任务号; 收尾时引擎自己通知主代理(见 background.ts)。子代理里没有
  startBackground?: (o: BgStart) => string;
  stopBackground?: (id: string) => boolean;
  // 给一个留着的子代理(Agent 起的, 按 agentId 或 name 找)发消息: 正在跑就并进它下一步, 跑完了就接着上下文在后台再跑一轮
  sendToAgent?: (to: string, message: string) => { status: 'queued' | 'resumed' | 'missing'; taskId?: string; agentId?: string };
  sessionId?: string;
  toolUseId?: string;
}

export interface SubagentOpts {
  type?: string;
  model?: string;
  schema?: Record<string, any>;   // 给了就要子代理按这个 JSON Schema 交结构化结果
  signal?: AbortSignal;           // 不给就跟这一轮走
  onProgress?: (toolName: string) => void;
  cwd?: string;                   // 子代理换个工作目录(isolation: worktree)
  agentId?: string;               // 给了就把这个子代理留着, 以后 SendMessage 能按它(或 name)续聊
  name?: string;
}
export interface SubagentResult { text: string; isError: boolean; structured?: any }

export interface BuiltinTool {
  name: string;
  description: string;
  inputSchema: Record<string, any>;   // JSON Schema
  // 冷门工具: 开了 ToolSearch 时只报名字, 用到才拉 schema(和 MCP 工具一样)
  deferred?: boolean;
  run(input: any, ctx: ToolContext): Promise<ToolOutput>;
  // 按会话定制(例如按 cwd 现找技能写进描述); 返回 null = 这个会话不开这个工具
  prepare?(opts: any): BuiltinTool | null;
}

export interface ToolEntry {
  name: string;
  description: string;
  inputSchema: Record<string, any>;
  kind: 'builtin' | 'mcp';
  deferred: boolean;
  searchHint?: string;
  readOnly?: boolean;
  run(input: any, ctx: ToolContext): Promise<ToolOutput>;
}

export const TOOL_SEARCH = 'ToolSearch';

// 只读的内置工具: 同一步里相邻的可以一起跑(和 Claude Code 一样)。Agent 也算 —— 子代理之间互不相干。
const READ_ONLY_BUILTINS = new Set(['Read', 'Glob', 'Grep', 'WebFetch', 'WebSearch', 'Agent', TOOL_SEARCH]);

export class ToolRegistry {
  readonly entries: ToolEntry[] = [];
  private byName = new Map<string, ToolEntry>();
  private loaded = new Set<string>();
  readonly deferralOn: boolean;

  constructor(opts: any, builtins: BuiltinTool[], conns: McpConnection[]) {
    const wantBuiltins: string[] | null = Array.isArray(opts.tools) ? opts.tools : null;
    const allowed: Set<string> | null = Array.isArray(opts.allowedTools) && opts.permissionMode !== 'bypassPermissions' ? new Set(opts.allowedTools) : null;
    const denied = new Set<string>(Array.isArray(opts.disallowedTools) ? opts.disallowedTools : []);
    const visible = (n: string) => !denied.has(n) && (!allowed || allowed.has(n) || n === TOOL_SEARCH);
    const builtinVisible = (n: string) => wantBuiltins ? !denied.has(n) : visible(n);

    this.deferralOn = !!wantBuiltins && wantBuiltins.includes(TOOL_SEARCH) && !denied.has(TOOL_SEARCH);

    const prepared = builtins.map((b) => (b.prepare ? b.prepare(opts) : b)).filter(Boolean) as BuiltinTool[];
    // 宿主点名改按需加载的内置工具(butler 的 main/builtin_deferred): 只报名字, 用到时 ToolSearch 取 schema。
    // 冷门的写代码工具常驻一份就是每次调用都付钱(12-23 实测 Agent/Grep/Glob/Edit/Write 共约 1.2k token)
    const deferNames = new Set<string>(Array.isArray(opts.deferredBuiltins) ? opts.deferredBuiltins : []);
    const pool = new Map(prepared.map((b) => [b.name, b]));
    const order = wantBuiltins ? wantBuiltins : prepared.map((b) => b.name);
    for (const n of order) {
      const b = pool.get(n);
      if (!b || !builtinVisible(n)) continue;
      this.add({ name: b.name, description: b.description, inputSchema: b.inputSchema, kind: 'builtin', deferred: this.deferralOn && (!!b.deferred || deferNames.has(b.name)), run: (i, c) => b.run(i, c) });
    }
    if (this.deferralOn) this.add(this.toolSearchEntry());

    const mcp = conns.flatMap((c) => c.tools.map((t) => ({ c, t })))
      .sort((a, b) => (a.t.fullName < b.t.fullName ? -1 : a.t.fullName > b.t.fullName ? 1 : 0));
    for (const { c, t } of mcp) {
      if (!visible(t.fullName)) continue;
      this.add({
        name: t.fullName, description: t.description, inputSchema: t.inputSchema, kind: 'mcp',
        deferred: this.deferralOn && !t.alwaysLoad, searchHint: t.searchHint, readOnly: t.readOnly,
        run: (input, ctx) => c.call(t.name, input || {}, ctx.signal),
      });
    }
  }

  private add(e: ToolEntry): void {
    if (this.byName.has(e.name)) return;
    this.entries.push(e);
    this.byName.set(e.name, e);
  }

  get(name: string): ToolEntry | undefined { return this.byName.get(name); }

  isReadOnly(name: string): boolean {
    const e = this.byName.get(name);
    return !!e && (e.kind === 'builtin' ? READ_ONLY_BUILTINS.has(e.name) : !!e.readOnly);
  }

  isLoaded(e: ToolEntry): boolean { return !e.deferred || this.loaded.has(e.name); }

  deferredNames(): string[] { return this.entries.filter((e) => e.deferred).map((e) => e.name); }

  // 本步发给模型的工具定义(AI SDK ToolSet, 不带 execute —— 执行由 loop 自己做)。
  // 延迟工具从头到尾只发占位(名字 + 首句 + 去掉说明文字的参数骨架), 加载与否都不变: 完整 schema 只经 ToolSearch 的结果进历史。
  // 清单整场不变, 前缀缓存才不断 —— Chat Completions 家(Grok/DeepSeek)工具排在历史前面, 中途改清单整段历史重算(12-31 实测)。
  toolSet(): Record<string, any> {
    const out: Record<string, any> = {};
    for (const e of this.entries) {
      out[e.name] = e.deferred
        ? { description: `[deferred] ${firstSentence(e.description)}`, inputSchema: jsonSchema(bareSchema(normalizeSchema(e.inputSchema))) }
        : { description: e.description, inputSchema: jsonSchema(normalizeSchema(e.inputSchema)) };
    }
    return out;
  }

  // 延迟工具说明: 接在系统提示词末尾。整场会话不变, 不破坏前缀缓存。
  deferredNotice(): string {
    if (!this.deferredNames().length) return '';
    return `\n\n# Deferred tools\nTools whose description starts with [deferred] show no parameters. `
      + `Call ${TOOL_SEARCH} with query "select:<name>[,<name>...]" (or keywords) to load their full parameters before calling them.`;
  }

  private toolSearchEntry(): ToolEntry {
    return {
      name: TOOL_SEARCH,
      description: 'Fetches full schema definitions for deferred tools so they can be called. '
        + 'Query forms: "select:A,B" fetches these exact tools; keywords search names and descriptions; '
        + '"+word" requires word in the name.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'select:<name>[,<name>...] or keywords' },
          max_results: { type: 'number', description: 'max results for keyword search (default 5)' },
        },
        required: ['query'],
      },
      kind: 'builtin',
      deferred: false,
      run: async (input) => this.search(String(input?.query || ''), Number(input?.max_results) || 5),
    };
  }

  search(query: string, max: number): ToolOutput {
    const deferred = this.entries.filter((e) => e.deferred);
    let hits: ToolEntry[];
    if (query.startsWith('select:')) {
      const want = query.slice(7).split(',').map((s) => s.trim()).filter(Boolean);
      hits = want.map((w) => deferred.find((e) => e.name === w || e.name.endsWith(`__${w}`))).filter(Boolean) as ToolEntry[];
    } else {
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      const must = words.filter((w) => w.startsWith('+')).map((w) => w.slice(1));
      const rest = words.filter((w) => !w.startsWith('+'));
      hits = deferred
        .filter((e) => must.every((w) => e.name.toLowerCase().includes(w)))
        .map((e) => {
          const hay = `${e.name} ${e.description} ${e.searchHint || ''}`.toLowerCase();
          return { e, s: rest.reduce((n, w) => n + (e.name.toLowerCase().includes(w) ? 3 : hay.includes(w) ? 1 : 0), 0) };
        })
        .filter((x) => x.s > 0 || !rest.length)
        .sort((a, b) => b.s - a.s)
        .slice(0, max)
        .map((x) => x.e);
    }
    if (!hits.length) return { content: [{ type: 'text', text: `No deferred tools matched "${query}".` }] };
    for (const h of hits) this.loaded.add(h.name);
    const lines = hits.map((h) => `<function>${JSON.stringify({ description: h.description, name: h.name, parameters: h.inputSchema })}</function>`);
    return { content: [{ type: 'text', text: `<functions>\n${lines.join('\n')}\n</functions>` }] };
  }
}

// 延迟工具的占位参数: 留参数名、类型、必填与枚举, 摘掉说明文字(大头在这)。不能整个放宽成空对象 ——
// 12-31 实测 grok-4.7 拿到 {properties:{}} 时, 读过完整说明照样把 topic:"rain" 填成 topic:1, 连错 5 次。
const PROSE = new Set(['description', 'title', 'examples', '$comment']);
function bareSchema(s: any): any {
  if (Array.isArray(s)) return s.map(bareSchema);
  if (!s || typeof s !== 'object') return s;
  const out: any = {};
  for (const [k, v] of Object.entries(s)) {
    if (PROSE.has(k) && typeof v !== 'object') continue;
    if (k === 'examples') continue;
    // properties / $defs 底下的键是参数名(可能就叫 description), 只往值里递归
    out[k] = (k === 'properties' || k === '$defs' || k === 'definitions') && v && typeof v === 'object'
      ? Object.fromEntries(Object.entries(v).map(([n, x]) => [n, bareSchema(x)]))
      : bareSchema(v);
  }
  return out;
}

// 占位描述只留第一句(工具说明本来就以「什么时候用」开头), 最长 160 字
function firstSentence(s: string): string {
  const line = String(s || '').trim().split('\n')[0];
  const m = /^(.+?[.。!?！？])(\s|$)/.exec(line);
  const out = (m ? m[1] : line).trim();
  return out.length > 160 ? `${out.slice(0, 159)}…` : out;
}

// MCP 列出来的 schema 偶尔缺 type / properties, 有的家会直接 400。补齐成一个合法的 object schema。
function normalizeSchema(s: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = { ...(s || {}) };
  if (!out.type) out.type = 'object';
  if (out.type === 'object' && !out.properties) out.properties = {};
  delete out.$schema;
  return out;
}
