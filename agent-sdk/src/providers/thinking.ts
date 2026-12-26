// 思考开关 → 各家请求参数。宿主传 options.thinking = { mode: 'on'|'off', style }, 不传就什么都不发(走服务端默认)。
//
// style 是宿主实测出来的「这条凭据 + 这个型号认哪种写法」, 不是按厂家猜的 —— 同一个 deepseek 走 nova(vllm)
// 只认 chat_template_kwargs, 走 opencode 又是另一套默认(作者 12-02 实测, 见 butler 记忆 reference_compat_channel_sends_no_thinking_param):
//   anthropic  Messages 协议的 thinking {type: enabled|disabled}
//   template   vllm / SGLang 自部署: 请求体 chat_template_kwargs; 键名随模型的对话模板(DeepSeek 认 thinking, Qwen 认 enable_thinking), 两个一起发, 不认的模板会忽略
//   effort     OpenAI 写法 reasoning_effort(关 = low, 有的服务端没有真关)
import type { Family } from './resolve.js';

export type ThinkMode = 'on' | 'off';
export type ThinkStyle = 'anthropic' | 'template' | 'effort';
export interface ThinkingOpt { mode?: ThinkMode; style?: ThinkStyle; budgetTokens?: number }

const DEFAULT_BUDGET = 8000;

// 返回给 AI SDK 的 providerOptions; 认不出的组合回 undefined(= 不发, 等于服务端默认)
export function thinkingOptions(family: Family, t: ThinkingOpt | null | undefined): any {
  if (!t || (t.mode !== 'on' && t.mode !== 'off')) return undefined;
  const on = t.mode === 'on';
  if (family === 'anthropic') {
    return { anthropic: { thinking: on ? { type: 'enabled', budgetTokens: Math.max(1024, Math.floor(Number(t.budgetTokens) || DEFAULT_BUDGET)) } : { type: 'disabled' } } };
  }
  // compat 包会把 providerOptions.compat 里它不认识的键原样摊进请求体, reasoningEffort 则译成 reasoning_effort
  if (family === 'compat') {
    if (t.style === 'template') return { compat: { chat_template_kwargs: { thinking: on, enable_thinking: on } } };
    if (t.style === 'effort') return { compat: { reasoningEffort: on ? 'high' : 'low' } };
  }
  if ((family === 'openai' || family === 'chatgpt') && t.style === 'effort') return { openai: { reasoningEffort: on ? 'high' : 'low' } };
  return undefined;
}

// 尽量不思考。官网窗口表给了 efforts（从低到高）就用表里的第 at 档；表没有才用下面这份兜底。
// 思考开关盖不住。字段：Chat Completions / compat 是 reasoning_effort，Responses 是 reasoning.effort。
const LOW = ['low', 'medium', 'high', 'xhigh'];
const MINIMAL = ['minimal', ...LOW];
const NONE = ['none', ...MINIMAL];

export function builtinEfforts(modelId: string | undefined): string[] | undefined {
  if (!modelId) return undefined;
  const id = modelId.toLowerCase();
  if (/grok-4\.3/.test(id)) return ['none', 'low', 'medium'];
  if (/grok/.test(id)) return LOW;
  if (!/gpt/.test(id)) return undefined;
  if (/gpt-6\.1-sol/.test(id) || /gpt-6\.3-astra/.test(id)) return LOW;
  if (/gpt-6\.2-(sol|astra)/.test(id) || /gpt-6-astra/.test(id)) return MINIMAL;
  return NONE;
}

export function reasoningRejected(message: string | undefined): boolean {
  return /reasoning[._ ]effort/i.test(message || '');
}

export function lockedReasoning(modelId: string | undefined, family?: string, efforts?: string[] | null, at = 0): { compat?: { reasoningEffort: string }; openai?: { reasoningEffort: string } } | undefined {
  const list = efforts && efforts.length ? efforts : builtinEfforts(modelId);
  const effort = list && list[Math.max(0, at)];
  if (!effort) return undefined;
  const id = String(modelId || '').toLowerCase();
  const chat = family === 'compat' || id.startsWith('compat/');
  return chat ? { compat: { reasoningEffort: effort } } : { openai: { reasoningEffort: effort } };
}
