// 订阅登录被本机 Claude Code 设置文件里的另一把凭据/协议开关盖过时, 找出是哪个文件、哪个键。
// 🔴 绝不读出或记录键值 —— 返回值、日志、界面文案都只带文件路径和键名。
//
// 背景(2026-12-17 Windows 真实用户): core/agent/env.js 的 applyAccessEnv 订阅模式会显式清掉
// 进程环境里的 ANTHROPIC_*, 但 Claude Code CLI 启动后按用户/项目级 settings.json 的 env 块
// 又把它们设回去, 子进程里实测收到
//   "claude.ai connectors are disabled because ANTHROPIC_API_KEY or another auth source
//    is set and takes precedence over your claude.ai login"
// 而订阅登录本身 `claude auth status` 一直回 loggedIn=true —— 病根在设置文件, 不在凭证。
const fs = require('fs');
const path = require('path');
const os = require('os');

// env 块里能盖过订阅登录的键。前三个是 core/agent/env.js GATEWAY_ENV_KEYS 同一组(订阅模式会
// 显式清掉它们, 但 settings.json 的 env 在 CLI 启动后又设回去); 后三个是 Claude Code 认的另一类
// "整条换掉凭据来源"开关 —— 已核实 bundled SDK `node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs`
// 里同一个判定点(`Ud` 函数)并列检查这三个变量名, 语义是"这次请求走 Bedrock/Vertex/Foundry",
// 与走 claude.ai 订阅登录互斥, 所以与前三个同等对待。
const ENV_KEYS = [
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY',
];
// 后三个走布尔开关语义(CLI 把 0/false/no/off 统一按"关"解析, 同 core/agent/env.js 里那条
// triBool 注释); 其余三个是"非空字符串即生效", 没有"设成 false 表示关闭"这回事。
const BOOL_KEYS = new Set(['CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY']);
const FALSY = new Set(['0', 'false', 'no', 'off', '']);
function isSet(key, v) {
  if (v == null) return false;
  if (BOOL_KEYS.has(key)) return !FALSY.has(String(v).trim().toLowerCase());
  return String(v).trim() !== '';
}

// stderr 原文里 CLI 自己报的信号(实测句, 2026-12-17 Windows): "...takes precedence over your claude.ai login"
const OVERRIDE_SIGNAL = /takes precedence over (?:your )?claude\.ai login/i;

// CLI 自己也按这个变量搬家(core/registry.js 等多处同一判据), 没设就是默认的 ~/.claude。
function claudeConfigDir() {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

// 四个候选文件: 用户级 settings / settings.local, 人格目录(cwd) .claude/ 下同名两份。
// personaDir 不传就只查用户级(例如 ensureClaudeAuth 启动时还没有特定人格可查)。
function candidateFiles(personaDir) {
  const dir = claudeConfigDir();
  const files = [path.join(dir, 'settings.json'), path.join(dir, 'settings.local.json')];
  if (personaDir) {
    files.push(path.join(personaDir, '.claude', 'settings.json'));
    files.push(path.join(personaDir, '.claude', 'settings.local.json'));
  }
  return files;
}

// 读一个 settings 文件, 挑出会盖过订阅登录的键名(不含值)。文件不存在 → null(没什么好报的);
// 坏 JSON → [](跳过这个文件, 别把"解析失败"误报成"查出冲突")。
function conflictKeysIn(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (_) { return null; }
  let obj;
  try { obj = JSON.parse(raw); } catch (_) { return []; }
  if (!obj || typeof obj !== 'object') return [];
  const keys = [];
  const env = obj.env;
  if (env && typeof env === 'object') {
    for (const k of ENV_KEYS) if (isSet(k, env[k])) keys.push(`env.${k}`);
  }
  if (isSet('apiKeyHelper', obj.apiKeyHelper)) keys.push('apiKeyHelper');
  return keys;
}

// 扫用户级(+ personaDir 给了就再扫人格目录)最多四个文件, 返回 [{file, keys}] ——
// 只列真查出键的那几份, 没有就是空数组。🔴 这是本模块唯一的对外入口与唯一返回形状,
// 调用方(日志/界面)可以放心直接把整个返回值打印/传递, 绝不会带出键值。
function detect(personaDir) {
  const out = [];
  for (const file of candidateFiles(personaDir)) {
    const keys = conflictKeysIn(file);
    if (keys && keys.length) out.push({ file, keys });
  }
  return out;
}

module.exports = { detect, candidateFiles, claudeConfigDir, OVERRIDE_SIGNAL, ENV_KEYS };
