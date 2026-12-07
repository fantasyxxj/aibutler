'use strict';
// 输出口的四条规矩(登记在 main/rule_registry.json, 按表序由 core/rule-registry.js outputVerdict 调):
// 回合收尾时判这一轮能不能放行。命中返回 { tag, text, opts }(打回时对模型说的话与补提选项), 不命中返回 null;
// outputVerdict 跑完所有条, 命中几条就合成一次补提, 由 consume.js 走 retryOrReleaseTurn(第二步: 同一轮撞两条不再只说前一条)。
const { cfg } = require('../host');
const { detectLostToolCall } = require('./lost-toolcall');
// 界面命令目录的名字: 用来分开合法按钮 `{{cmd:biz_do|…}}` 和写成按钮的工具调用。取不到就不判那种漏法。
const commandNameSet = () => { try { return new Set(Object.keys(require('../commands').catalog() || {})); } catch (_) { return null; } };

// 空回合兜底: 模型只产 thinking block、没开 text block 就 end_turn(API 允许, SDK 报 success 无 error)。
// 关键: 这里【不】emit onResult、【不】resolve _askPending, 把它们留给补提那轮。
// askOnce 是出生教育喂课和清空前沉淀的唯一通道, resolve('') 等于整课/整次沉淀无声丢失。
// _allowEmptyTurn: 内务轮(体检)有意保持沉默, 不是卡住 —— 见 stream.js 那行注释。
// 放行但**留一行日志**: "它自己决定不说"和"它坏了"在日志里必须分得开。
function emptyTurn({ agent: a, finalText, interrupted }) {
  if (!interrupted && !String(finalText || '').trim() && a._turnHadThinking && a._allowEmptyTurn) {
    console.log(`[empty-turn] ${a.name} 内务轮无话可说 → 按设计放行, 不补提`);
  } else if (!interrupted && !String(finalText || '').trim() && a._turnHadThinking) {
    if (!a._emptyTurnRetried) {
      a._emptyTurnRetried = true;
      console.error(`[empty-turn] ${a.name} 只产 thinking 无正文 → 自动补提一次 (askPending=${a._askPending.length})`);
      a._emit('onActivity', '(上一轮只思考没出声, 正在追问一次)');
      return { tag: 'empty-turn', text: cfg.text('main/empty_turn_retry'), opts: { _emptyTurnRetry: true } };
    }
    // 补提那轮又空: 不再补(防打转), 照常往下走 resolve('')。但必须让人看见, 别再静默。
    console.error(`[empty-turn] ${a.name} 补提后仍是空回合, 放弃补提 (askPending=${a._askPending.length})`);
    a._emit('onActivity', '⚠️ 连续两轮只思考没出声, 已放弃追问 — 请换个问法重发');
  }
  return null;
}

// 强制沉淀(回合不放行): 本轮拿到新知识却零 memory_* → 这一轮不结束, 追一条指令让它先补沉。
// 与 nudge 的本质差别: nudge 只是下一轮的一句文字, AI 可以不理; 这里是【不 emit onResult】,
// 复用 empty-turn 那条补提通道 —— 对用户是折叠的一次来回, 对 AI 是必须先做完的事。
// 限一次, 免补提又不沉打转; enabled=false 可一键关(它是唯一上线即生效的行为类改动)。
function forceSediment({ agent: a, interrupted }) {
  if (interrupted || !a._turnKnowledgeHits.length || a._turnMemoryOps !== 0 || a._forceSedimentRetried) return null;
  let fsCfg = null;
  try { fsCfg = cfg.json('main/force_sediment'); } catch (_) {}
  if (!fsCfg || !fsCfg.enabled) return null;
  a._forceSedimentRetried = true;
  const hits = [...new Set(a._turnKnowledgeHits.map((n) => String(n).replace(/^mcp__[a-z]+__/, '')))].join('、');
  console.error(`[force-sediment] ${a.name} 拿到新知识(${hits})却零 memory_* → 不放行, 追一条补沉指令`);
  a._emit('onActivity', '(本轮有新知识没沉, 正在补沉一次)');
  return { tag: 'force-sediment', text: String(fsCfg.template || '').replace('{hits}', hits), opts: { _forceSediment: true } };
}

// 输出侧红线(双通路的另一半): 动作侧拦不住的那些 —— 自称 Claude / 给文件不给绝对路径 /
// 默认包 speak。走同一条补提通道: 【不 emit onResult】+ 追一条打回指令让它重说。
// ⚠️ 这一轮的文字已经流式显示出去了, 用户会看到"错的 + 改对的"两段 —— 输出侧的固有代价,
// 换不掉: 要么等整轮说完才显示(牺牲逐字流式), 要么接受这个。
function redlineOutput({ agent: a, finalText, interrupted }) {
  if (interrupted || !finalText || a._redlineRetried) return null;
  let rlCfg = null;
  try { rlCfg = cfg.json('main/redline_output'); } catch (_) {}
  const verdict = (rlCfg && rlCfg.enabled) ? a.redlineGuard.decideOutput(finalText) : null;
  if (!verdict) return null;
  a._redlineRetried = true;
  console.error(`[redline-out] ${a.name} 输出撞红线「${verdict.redline.slug}」→ 不放行, 打回重说`);
  a._emit('onActivity', '(上一轮撞了红线, 正在重说一遍)');
  return { tag: 'redline-out', text: String(rlCfg.template || '{reason}').replace('{reason}', verdict.reason), opts: { _redlineRetry: true } };
}

// 工具调用漏成正文: 这一轮的正文里躺着一段完整的调用体, 而它从没变成 tool_use ——
// 那次调用等于没发出, 模型却以为调过了, 后面的话建在空气上。走同一条补提通道,
// 明确告诉它没调成(刻意不静默: 作者要的就是"让它知道自己砍空了")。
function lostToolcall({ agent: a, finalText, interrupted }) {
  if (interrupted || !finalText || a._lostToolRetried) return null;
  let ltCfg = null;
  try { ltCfg = cfg.json('main/lost_toolcall_retry'); } catch (_) {}
  const lost = (ltCfg && ltCfg.enabled) ? detectLostToolCall(finalText, a._knownToolNames, commandNameSet()) : null;
  if (!lost) return null;
  a._lostToolRetried = true;
  console.error(`[lost-toolcall] ${a.name} 对「${lost.name}」的调用漏成了正文(${lost.via}), 从未发出 → 不放行, 让它重调`);
  a._emit('onActivity', '(上一轮有个工具没真调出去, 正在让它重调)');
  return { tag: 'lost-toolcall', text: String(ltCfg.template || '').replaceAll('{tool}', lost.name), opts: { _lostToolRetry: true } };
}

const OUTPUT_CHECKS = { empty_turn: emptyTurn, force_sediment: forceSediment, redline_output: redlineOutput, lost_toolcall: lostToolcall };

module.exports = { OUTPUT_CHECKS, emptyTurn, forceSediment, redlineOutput, lostToolcall };
