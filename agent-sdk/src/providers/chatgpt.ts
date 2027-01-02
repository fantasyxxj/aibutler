// ChatGPT 订阅(Sign in with ChatGPT)这条路: 模型写成 `chatgpt/<slug>`, 打官方 Responses API,
// 钱从用户自己的 ChatGPT Plus / Pro 里出。规矩全照官方文档(developers.openai.com/siwc/token-sharing-open-source,
// 2026-12-10 核):
//   - 只许 POST https://api.openai.com/v1/responses, 头 Authorization: Bearer <OAuth access token>
//   - 每次都要 store:false + stream:true, input 必须是数组, 历史自己带(不许 previous_response_id)
//   - 这些字段一个都不许带: background conversation max_output_tokens max_tool_calls metadata moderation
//     multi_agent prompt prompt_cache_retention safety_identifier temperature top_logprobs top_p truncation user
//   - 不许显式的 system 角色消息, 用 instructions(或 developer 消息)
//   - 函数工具要「装进 namespace」或经 additional_tools 交; 托管工具(生图 / 文件检索 / 代码解释器 / 托管 MCP /
//     tool_search)一律不行
// token 由宿主给(它负责登录、续期、落盘), 这里每次请求现取一次: 宿主手里那把总是最新的, 会话再长也不会拿着过期的发。
// 宿主之外的代码不碰 token, 也不读 env —— 跟其余几家一样守住「凭据只从调用方来」那条边界。

export const CHATGPT_BASE = 'https://api.openai.com/v1';

// 宿主给的取 token 口子。force = 刚被 401 拒过, 要宿主别用缓存、真去续一次。
// 续不上时抛错: 错误对象带 transient:true = 临时的(断网 / 5xx, 凭据还在), 不带 = 登录已失效要重登
export type ChatgptTokenSource = (opts?: { force?: boolean }) => Promise<string>;

const DROP = ['background', 'conversation', 'max_output_tokens', 'max_tool_calls', 'metadata', 'moderation', 'multi_agent',
  'prompt', 'prompt_cache_retention', 'safety_identifier', 'temperature', 'top_logprobs', 'top_p', 'truncation', 'user',
  'previous_response_id'];

// 函数工具统一装进这一个 namespace(文档: function/custom 工具要分组进 namespace)。
// 模型回来的 function_call 带 namespace + 裸名, AI SDK 按裸名认工具, 下一轮回放历史时我们补上同一个 namespace。
export const TOOL_NAMESPACE = 'aibutler';
const NAMESPACE_DESC = 'Tools provided by the aibutler desktop app.';
const LOCAL_TOOL_TYPES = new Set(['function', 'custom']);

function partsText(content: any): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((p: any) => (typeof p === 'string' ? p : (p && typeof p.text === 'string' ? p.text : ''))).filter(Boolean).join('\n');
}

// 请求体改写(纯函数, 测试直接调)。传进来的对象不改, 返回新的。
export function rewriteChatgptBody(src: any): any {
  if (!src || typeof src !== 'object') return src;
  const b: any = { ...src };
  for (const k of DROP) delete b[k];
  b.store = false;
  b.stream = true;
  // input: 字符串包成一条用户消息; system / developer 角色的消息(连同原有 instructions)按原顺序合成 input 开头的一条 developer 消息。
  // 不放顶层 instructions: OpenAI 文档(developers.openai.com/api/docs/guides/prompt-caching, 12-30 核)写明顶层 instructions
  // 每次都按未缓存价计费、GPT-6.2 起还被追加到 input 之后; 可复用的指令要放第一条 developer 消息才进得了提示缓存。
  let input: any[] = Array.isArray(b.input) ? b.input : (typeof b.input === 'string' ? [{ role: 'user', content: b.input }] : []);
  const sys: string[] = [];
  if (typeof b.instructions === 'string' && b.instructions.trim()) sys.push(b.instructions);
  input = input.filter((it: any) => {
    if (it && (it.role === 'system' || it.role === 'developer') && (it.type == null || it.type === 'message')) {
      const t = partsText(it.content);
      if (t.trim()) sys.push(t);
      return false;
    }
    return true;
  });
  // 历史里我们自己工具的调用补上 namespace(模型回来时带的, AI SDK 回放时可能丢了)
  const ours = new Set<string>();
  const tools: any[] = Array.isArray(b.tools) ? b.tools : [];
  const local = tools.filter((t: any) => t && LOCAL_TOOL_TYPES.has(t.type));
  const nested = tools.filter((t: any) => t && t.type === 'namespace');
  for (const t of local) ours.add(t.name);
  input = input.map((it: any) => (it && it.type === 'function_call' && !it.namespace && (ours.has(it.name) || !local.length)
    ? { ...it, namespace: TOOL_NAMESPACE } : it));
  b.input = input;
  delete b.instructions;
  if (sys.length) input.unshift({ role: 'developer', content: [{ type: 'input_text', text: sys.join('\n\n') }] });
  // 工具: 本地函数装进 namespace, 已经是 namespace 的原样留, 托管工具全部摘掉(这条路不收)
  if (Array.isArray(b.tools)) {
    const out: any[] = [...nested];
    if (local.length) out.unshift({ type: 'namespace', name: TOOL_NAMESPACE, description: NAMESPACE_DESC, tools: local });
    if (out.length) b.tools = out;
    else { delete b.tools; delete b.tool_choice; delete b.parallel_tool_calls; }
    // tool_choice 指名某个函数时, 名字已在 namespace 里, allowed_tools 那种写法认不到 —— 退回 auto
    if (b.tool_choice && typeof b.tool_choice === 'object') b.tool_choice = 'auto';
  }
  return b;
}

// ── 报错 → 人话 ──
// kind 与 errors.ts 的 ApiErrorKind 同一套; retryable 照文档的处置: 限额满别再发 · 没资格别重试也别反复登录 ·
// 暂时查不了额度保留凭据、有限退避 · 不支持的能力别拿同一个请求体再试 · 用户失效 = 要重新登录。
export interface ChatgptErrorInfo { kind: 'authentication_failed' | 'billing_error' | 'invalid_request' | 'server_error'; retryable: boolean; text: string }
export const CHATGPT_ERRORS: Record<string, ChatgptErrorInfo> = {
  subscription_sharing_usage_limit_exceeded: { kind: 'billing_error', retryable: false,
    text: 'ChatGPT plan usage limit reached (your plan, or the limit you set for this app). Check usage in ChatGPT Settings → Usage: https://chatgpt.com/#settings' },
  subscription_sharing_user_not_eligible: { kind: 'authentication_failed', retryable: false,
    text: 'This ChatGPT account or workspace is not eligible to use its plan in other apps. Signing in again will not change that.' },
  subscription_sharing_usage_unavailable: { kind: 'server_error', retryable: true,
    text: 'ChatGPT could not check plan usage right now; retrying shortly.' },
  subscription_sharing_user_unavailable: { kind: 'server_error', retryable: true,
    text: 'ChatGPT account information is temporarily unavailable; retrying shortly.' },
  subscription_sharing_unsupported_capability: { kind: 'invalid_request', retryable: false,
    text: 'This request uses something the ChatGPT plan does not support (see the parameter named in the error).' },
  subscription_sharing_route_not_supported: { kind: 'invalid_request', retryable: false,
    text: 'This ChatGPT plan route is not supported (wrong endpoint or method).' },
  subscription_sharing_invalid_user: { kind: 'authentication_failed', retryable: false,
    text: 'ChatGPT could not validate this sign-in. Sign in with ChatGPT again in Settings.' },
  chatpass_v2_scope_not_authorized: { kind: 'authentication_failed', retryable: false,
    text: 'This ChatGPT sign-in is not authorized for plan usage (client or grant configuration).' },
  chatpass_v2_invalid_authorization_context: { kind: 'authentication_failed', retryable: false,
    text: 'This ChatGPT sign-in is not authorized for plan usage (client or grant configuration).' },
  chatgpt_not_signed_in: { kind: 'authentication_failed', retryable: false,
    text: 'Not signed in with ChatGPT. Sign in under Settings → Model services → ChatGPT plan.' },
  // 宿主续 token 时断网 / 授权服务器 5xx: 凭据还在, 过一会儿再试(文档: 临时故障别清凭据)
  chatgpt_token_unavailable: { kind: 'server_error', retryable: true,
    text: 'Could not renew the ChatGPT sign-in right now (network or auth server); retrying shortly.' },
};
const CODE_RE = /\b(subscription_sharing_[a-z_]+|chatpass_v2_[a-z_]+|chatgpt_not_signed_in|chatgpt_token_unavailable)\b/;

// 报错文本里认出上面那些码 → 处置; 认不出回 null(交还给通用分类)。param 一并捞出来, 不支持的能力要说清是哪个参数
export function chatgptErrorOf(text: string): (ChatgptErrorInfo & { code: string; param?: string }) | null {
  const m = CODE_RE.exec(String(text || ''));
  if (!m || !CHATGPT_ERRORS[m[1]]) return null;
  const p = /"param"\s*:\s*"([^"]+)"/.exec(String(text));
  return { ...CHATGPT_ERRORS[m[1]], code: m[1], ...(p ? { param: p[1] } : {}) };
}

// 自造一个跟官方同形的错误响应(没登录 / 宿主续不上 token): 让它像真的 401 一样走 AI SDK 的报错通道, 不重试
function errorResponse(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { message, type: 'invalid_request_error', code, param: null } }),
    { status, headers: { 'content-type': 'application/json' } });
}

// 每个请求一行诊断(给拿不到现场的远端测试者回传日志用): 方法 · 路径 · 状态 · 耗时 · x-request-id;
// 出错再加 OpenAI 的 error.code / param / type / message 前 300 字。只记这些, token 和请求正文一概不进日志。
async function diagLine(res: Response, path: string, ms: number): Promise<string> {
  const rid = res.headers.get('x-request-id') || res.headers.get('openai-request-id') || '-';
  let line = `[chatgpt] POST ${path} → HTTP ${res.status} · ${ms}ms · request_id=${rid}`;
  if (res.status >= 400) {
    const text = await res.clone().text().catch(() => '');
    let e: any = null;
    try { const j = JSON.parse(text); e = j && (j.error || j); } catch (_) { /* 非 JSON(网关页 / {"detail"}) */ }
    line += e && typeof e === 'object'
      ? ` · code=${e.code ?? '-'} · param=${e.param ?? '-'} · type=${e.type ?? '-'} · message=${String(e.message ?? e.detail ?? '').slice(0, 300)}`
      : ` · body=${text.slice(0, 300)}`;
  }
  return line;
}

// fetch 包一层: 每次现取 token、改写请求体; 401 先让宿主强制续一次再发一遍(文档: 确认过吊销才要求重新登录)
// log 给了就每个请求记一行诊断(见 diagLine)
export function withChatgptAuth(base: typeof fetch, token: ChatgptTokenSource | undefined, log?: (s: string) => void): typeof fetch {
  return (async (url: any, init?: any) => {
    if (!token) return errorResponse(401, 'chatgpt_not_signed_in', CHATGPT_ERRORS.chatgpt_not_signed_in.text);
    let body = init && init.body;
    if (typeof body === 'string' && /\/responses(\?|$)/.test(String(url && url.url ? url.url : url))) {
      try { body = JSON.stringify(rewriteChatgptBody(JSON.parse(body))); } catch (_) { /* 不是 JSON 就原样发 */ }
    }
    const send = async (force: boolean) => {
      let tok = '';
      try { tok = await token(force ? { force: true } : undefined); }
      catch (e: any) {
        // 宿主抛的错带 transient = 临时续不上(凭据没丢), 按 503 走有限退避; 其余 = 登录已失效
        const code = e && e.transient ? 'chatgpt_token_unavailable' : 'chatgpt_not_signed_in';
        return errorResponse(e && e.transient ? 503 : 401, code, `${CHATGPT_ERRORS[code].text} (${String(e && e.message || e)})`);
      }
      if (!tok) return errorResponse(401, 'chatgpt_not_signed_in', CHATGPT_ERRORS.chatgpt_not_signed_in.text);
      const headers = new Headers(init && init.headers);
      headers.set('authorization', `Bearer ${tok}`);
      const t0 = Date.now();
      const res = await base(url, { ...init, headers, body });
      if (log) { try { log(await diagLine(res, new URL(String(url && url.url ? url.url : url)).pathname, Date.now() - t0)); } catch (_) { /* 诊断不能拖垮请求 */ } }
      return res;
    };
    const res = await send(false);
    if (res.status !== 401 || (init && init.signal && init.signal.aborted)) return res;
    // 自造的「没登录」不再追一次; 真 401 让宿主强制续一次 token 再发(续不上它会抛, 就成了「没登录」)
    const text = await res.clone().text().catch(() => '');
    if (/chatgpt_not_signed_in/.test(text)) return res;
    if (log) log('[chatgpt] HTTP 401 → 请宿主强制续一次 token 再发');
    return send(true);
  }) as typeof fetch;
}
