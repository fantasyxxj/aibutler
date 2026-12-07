// 请求出错时把现场交给宿主存下来: 发出去的请求头和完整请求体, 外加网关回的原文。
//
// 为什么要有: 引擎原先出错只记一行「状态码 + 错误前 600 字」, 会话历史又只在内存 ——
// 网关回 400 说请求坏了, 事后既看不到当时发了什么, 也重建不出来, 没法分析(小高 11-05 那次 400)。
// 引擎核心不碰文件系统, 只把记录交给宿主的 opts.onRequestFailure, 存哪儿、留几份由宿主定。
//
// 何时交:
//   - 网关回 HTTP ≥ 400(429 / 529 除外: 那是限流和过载, 跟请求内容无关, 存了只会挤掉有用的)
//   - 请求没发出去(断网、超时、连接被拒)
//   - 回了 200 但流到一半报错: 状态码看不出, 由 loop.ts 判定最终失败时调 dumpLast() 补交
// 正常请求只留一个引用(请求体本来就在内存里), 不复制、不落盘。

export interface FailureRecord {
  at: string;
  reason: 'http' | 'network' | 'stream';
  url: string;
  status: number | null;
  error: string;
  requestHeaders: Record<string, string>;
  requestBody: any;          // 能解析就是 JSON 对象, 否则原串
  responseBody?: string;
}

export type FailureSink = (rec: FailureRecord) => void;

const SKIP = new Set([429, 529]);
const SECRET = /^(authorization|x-api-key|api-key|proxy-authorization|cookie)$/i;
const RESP_CAP = 20000;

// key 打码, 只留最后 4 位 —— 够认出是哪把, 文件发出去也不泄露
function mask(v: string): string {
  const s = String(v);
  return s.length > 8 ? `***${s.slice(-4)}` : '***';
}

function headersOf(h: any): Record<string, string> {
  const out: Record<string, string> = {};
  if (!h) return out;
  const put = (k: string, v: any) => { out[k] = SECRET.test(k) ? mask(v) : String(v); };
  if (typeof h.forEach === 'function' && !Array.isArray(h)) h.forEach((v: any, k: string) => put(k, v));
  else if (Array.isArray(h)) for (const [k, v] of h) put(k, v);
  else for (const k of Object.keys(h)) put(k, h[k]);
  return out;
}

function bodyOf(b: any): any {
  if (typeof b !== 'string') return b == null ? null : `[${typeof b}]`;
  try { return JSON.parse(b); } catch { return b; }
}

export interface FailureTap {
  fetch: typeof fetch;
  // 流中途失败时由 loop 调: 最近一次请求还没因 HTTP 错误交过, 就按 stream 交一份
  dumpLast(error: string): void;
}

export function failureTap(base: typeof fetch, sink?: FailureSink): FailureTap {
  let last: { url: string; init: any; dumped: boolean } | null = null;
  const give = (rec: FailureRecord) => { try { sink && sink(rec); } catch (_) { /* 记录失败不能拖垮请求 */ } };
  const record = (reason: FailureRecord['reason'], url: string, init: any, status: number | null, error: string, responseBody?: string): FailureRecord => ({
    at: new Date().toISOString(), reason, url, status, error,
    requestHeaders: headersOf(init && init.headers), requestBody: bodyOf(init && init.body),
    ...(responseBody != null ? { responseBody } : {}),
  });

  const f = (async (url: any, init?: any) => {
    if (!sink) return base(url, init);
    const u = String(url && url.url ? url.url : url);
    last = { url: u, init, dumped: false };
    let res: Response;
    try {
      res = await base(url, init);
    } catch (e: any) {
      if (!(init && init.signal && init.signal.aborted)) {   // 用户打断不算故障
        last.dumped = true;
        give(record('network', u, init, null, String(e && e.message || e)));
      }
      throw e;
    }
    if (res.status >= 400) last.dumped = true;   // 429 / 529 也算交过, 免得 loop 再按 stream 补交
    if (res.status >= 400 && !SKIP.has(res.status)) {
      let text = '';
      try { text = await res.clone().text(); } catch (_) {}
      give(record('http', u, init, res.status, `HTTP ${res.status}`, text.length > RESP_CAP ? `${text.slice(0, RESP_CAP)}…(+${text.length - RESP_CAP})` : text));
    }
    return res;
  }) as typeof fetch;

  return {
    fetch: f,
    dumpLast(error: string) {
      if (!sink || !last || last.dumped) return;
      last.dumped = true;
      give(record('stream', last.url, last.init, null, error));
    },
  };
}
