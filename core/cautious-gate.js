'use strict';
// 授权三档(作者 12-25 定, 取代「谨慎模式开关 + 撤不回动作豁免」两个勾)。PreToolUse, 两版常挂:
//   cautious 谨慎: 改东西(写 · 删 · 联网 · 写库 · 改系统设置)、跑脚本、没见过的命令, 以及 Write/Edit 改人格自己目录以外的文件, 都要用户点头; 撤红线一事一议
//   default  默认: 只问 删除 · 联网 · 写库 · 改系统设置(原来撤不回动作底线授权那一层), 其余放行
//   none     不问: 这几类都不问(红线照旧, 在 core/redline-guard.js)
// 每档问哪几类在配置 main/guard_patterns.json commands.levels, 命令怎么分类见 core/guard-rules.js, 卡片和点按钮见 core/guard-card.js。
//
// 档位存一个字段 guardLevel(个人版在人格登记簿, 行业版在店的配置); 旧的 cautious / guardExempt 两个勾由 levelOfEntry 换算。
// 升到谨慎: 用户在设置里选, 或人格调 cautious_mode(on=true)。降档只有用户能做(顶栏「授权」按钮 · 人格设置)。
// 选了「不问」换到弱一点的型号也不自动改回(以前 exemptAfterModelChange 会), 设置里给一句提示就够了。
// 用户不满时(memory_query 的 reaction 是 unhappy)只提示可以开谨慎, 不自动开。
// 自动回合(起床/提醒/定时)没人能点: 卡片照样放着等用户, 打回叫它记进任务。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { HAS_EXTERNAL_TEXT } = require('./agent/util');
const GR = require('./guard-rules');
const Card = require('./guard-card');
const GL = require('./guard-labels');

const LEVELS = ['cautious', 'default', 'none'];
const OPEN = GL.L['zh-CN'].open;
const ALLOW_ONCE = GL.L['zh-CN'].once;
const ALWAYS_RULE = GL.L['zh-CN'].always_rule;
const DENY = GL.L['zh-CN'].deny;
const HINT_EVERY = 10;   // 不满提示: 两次之间至少隔这么多回合
const FILE_TOOLS = /^(Write|Edit|MultiEdit|NotebookEdit)$/;

// 档位: 运行时的 cautious(人格自己开的、旧代码设的)压过一切; 否则 guardLevel; 都没有按旧的 guardExempt
function levelOf(agent) {
  if (agent && agent.cautious) return 'cautious';
  if (agent && LEVELS.includes(agent.guardLevel)) return agent.guardLevel;
  return agent && agent.guardExempt ? 'none' : 'default';
}
// 登记簿里的一条人格 → 档位(迁移: 没有 guardLevel 的老条目按 cautious / guardExempt 换算)
function levelOfEntry(entry) {
  const e = entry || {};
  if (LEVELS.includes(e.guardLevel)) return e.guardLevel;
  return e.cautious ? 'cautious' : e.guardExempt ? 'none' : 'default';
}

function cg(agent) {
  if (!agent._cg) agent._cg = { pending: new Set(), once: new Set(), hintSeq: -Infinity, backupDir: null };
  return agent._cg;
}

// 换档。personaOps.setGuardLevel 由宿主给(个人版落盘 + 刷标签); 没有就只改运行时
function setLevel(agent, level) {
  const lv = LEVELS.includes(level) ? level : 'default';
  const ops = agent.personaOps;
  if (ops && typeof ops.setGuardLevel === 'function') ops.setGuardLevel(lv);
  agent.guardLevel = lv; agent.cautious = lv === 'cautious';
  if (lv !== 'cautious') { const st = cg(agent); st.pending.clear(); st.once.clear(); }
  console.log(`[cautious] ${agent.name} 授权档位 → ${lv}`);
  return lv;
}
// 老口子: 开 = 谨慎, 关 = 默认
const setCautious = (agent, on) => setLevel(agent, on ? 'cautious' : 'default');

// 用户每说一句(stream.js 记原话那一处调): 认按钮的字(卡片屏幕不在时), 让一次性钥匙作废
function onUser(agent, text, kind) {
  if (!HAS_EXTERNAL_TEXT(kind)) return;
  const st = cg(agent);
  const head = String(text || '').trim().split('\n')[0].trim();
  if (GL.is(head, 'open')) { if (levelOf(agent) !== 'cautious') setLevel(agent, 'cautious'); return; }
  if (GL.is(head, 'once')) { st.once = st.pending; st.pending = new Set(); }   // 红线那一组(谨慎档撞线 / 撤红线)
  else st.once.clear();
  Card.onUser(agent, head);
}

// 红线守卫用(core/redline-guard.js): 谨慎档撞线不再「打回两次就放行」, 一事一议(按钮字样跟界面语言)
const onceText = (agent, what) => `Cautious mode: ${what} is decided case by case by the user. It was NOT executed. Do not retry it another way. Show the user the exact call and why it is needed, end with {{btn:${GL.labels(agent).once}}} and stop. After they click it, make exactly the same call once more — only that one call gets through.`;
function redlineOnce(agent) {
  return {
    strict: () => levelOf(agent) === 'cautious',
    take: (key) => cg(agent).once.delete(`redline|${key}`),
    ask: (key) => { cg(agent).pending.add(`redline|${key}`); },
    get tail() { return onceText(agent, 'crossing a redline'); },   // 现取: 界面语言可能中途换了
  };
}

const exemptDirs = (agent) => [agent.memoryDir, agent.homeDir && path.join(agent.homeDir, '.work'), '/tmp', '/private/tmp', os.tmpdir()].filter(Boolean);

// 谨慎档放行改文件前备份一份, 改坏了能找回(<记忆目录>/cautious-backup/<时刻>/<原路径>)
function backup(agent, p) {
  try {
    if (!agent.memoryDir || !fs.existsSync(p) || !fs.statSync(p).isFile()) return;
    const st = cg(agent);
    if (!st.backupDir) st.backupDir = path.join(agent.memoryDir, 'cautious-backup', String(Date.now()));
    const dst = path.join(st.backupDir, p);
    if (fs.existsSync(dst)) return;
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(p, dst);
  } catch (e) { console.error('[cautious] 备份失败:', e.message); }
}

// 返回 null = 放行; { deny } = 打回; { note } = 放行并递一句话
function decide(agent, toolName, input) {
  const name = String(toolName || '');
  const inp = input || {};
  const lv = levelOf(agent);
  const st = cg(agent);
  const human = HAS_EXTERNAL_TEXT(agent._turnSourceKind) || Card.humanNear(agent);

  if (lv !== 'cautious' && /memory_query$/.test(name) && /^unhappy$/i.test(String(inp.reaction || '').trim())
    && HAS_EXTERNAL_TEXT(agent._turnSourceKind) && (agent._turnSeq || 0) - st.hintSeq >= HINT_EVERY) {
    st.hintSeq = agent._turnSeq || 0;
    return { note: `The person seems unhappy with how this is going. Somewhere in this reply offer cautious mode in one plain sentence (in cautious mode I ask before changing files, running scripts, deleting, or touching remote systems), with the button {{btn:${GL.labels(agent).open}}}. Only offer it — do not turn it on yourself.` };
  }

  // 撤红线 / 把红线降成只提醒: 谨慎档一事一议
  if (lv === 'cautious' && /memory_admin$/.test(name) && inp.op === 'set_redline' && (inp.off || String(inp.level || '') === 'warn')) {
    const key = `${name}|${JSON.stringify(inp).slice(0, 400)}`;
    if (st.once.delete(key)) return null;
    if (!human) return { deny: 'Cautious mode: nobody is here to approve lifting a redline right now, so it was NOT executed. Record it with the task tool and stop.' };
    st.pending.add(key);
    return { deny: onceText(agent, 'lifting or softening a redline') };
  }

  const cats = require('./guard-patterns').get().cmds.levels[lv];
  if (!cats || !cats.size) return null;
  const ctx = { cwd: agent.homeDir, exempt: exemptDirs(agent) };
  let needs;
  if (name === 'Bash') needs = GR.analyze(inp.command, ctx).flatMap((s) => s.needs.map((n) => ({ ...n, seg: s.text })));
  else if (FILE_TOOLS.test(name) && lv === 'cautious') needs = GR.toolNeeds(name, inp, ctx).map((n) => ({ ...n, seg: `${name} ${n.obj.value}` }));
  else return null;
  needs = needs.filter((n) => cats.has(n.cat));
  if (!needs.length) return null;
  const deny = Card.gate(agent, needs, { human, tool: name, input: inp });
  if (deny) return { deny };
  if (lv === 'cautious') needs.filter((n) => n.obj.kind === 'file' && n.obj.sure).forEach((n) => backup(agent, n.obj.value));
  return null;
}

function hook(agent) {
  return async (input) => {
    let v = null;
    try { v = decide(agent, input && input.tool_name, input && input.tool_input); }
    catch (e) { console.error('[cautious] 异常, 放行:', e.message); return {}; }
    if (!v) return {};
    if (v.note) return { hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: v.note } };
    console.log(`[cautious] 打回 ${input.tool_name}: ${JSON.stringify(input.tool_input || {}).slice(0, 300)}`);
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: v.deny } };
  };
}

// 旧口径: 一条 Bash 是 delete / remote / write / null(规矩热更新的门禁拿它验写法表换上了没有)
const bashVerdict = (cmd) => GR.verdict(cmd);

module.exports = { decide, hook, onUser, setLevel, setCautious, levelOf, levelOfEntry, redlineOnce, bashVerdict, LEVELS, ALLOW_ONCE, ALWAYS_RULE, DENY, OPEN };
