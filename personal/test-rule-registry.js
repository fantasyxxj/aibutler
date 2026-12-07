// test-rule-registry.js — 1.2.0 规矩登记表: 表本身合法; 动作口与输出口按表序分派; 第二步起跑完所有适用规矩
// 合成一个结论、每次命中记进错题账。跑法: node personal/test-rule-registry.js
//
// 为什么要这道门禁: 表序就是执行顺序, 改表序就是改行为(谁先拦谁说了算) —— 必须钉死在测试里。
require('./host-wiring');
const fs = require('fs');
const path = require('path');
const R = require('../core/rule-registry');
const { OUTPUT_CHECKS } = require('../core/agent/output-rules');

let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };

console.log('\n[1] 表本身合法');
const all = R.rules();
const ids = all.map((r) => r.id);
ok(all.length >= 10, `读到登记表(${all.length} 条)`);
ok(new Set(ids).size === ids.length, 'id 不重复');
ok(all.every((r) => R.PORTS.includes(r.port)), 'port 只有 action / output / host');
ok(all.every((r) => [1, 2, 3, 4].includes(r.strength)), 'strength 只有 1-4');
ok(all.every((r) => ['action', 'output', 'context'].includes(r.kind)), 'kind 只有 action / output / context');
ok(all.every((r) => r.check && r.text), '每条都写了 check 与 text 在哪');
ok(all.every((r) => (r.after || []).every((d) => ids.includes(d) && ids.indexOf(d) < ids.indexOf(r.id))), 'after 依赖的规矩存在且排在前面');

console.log('\n[2] 动作口: 按表序取钩子, 与搬家前顺序一致');
const mk = (tag) => { const f = async () => ({}); f.tag = tag; return f; };
const fake = {
  fs_path: () => mk('fs'), persona_file: () => mk('persona'), self_lock: () => mk('self'),
  escape_cjk: () => mk('escape'), redline_action: () => mk('redline'), query_first: () => mk('qf'), index_hint: () => mk('index'),
};
ok(R.actionHooks(fake).map((f) => f.tag).join(',') === 'fs,persona,self,escape,redline,qf,index',
  '行业闸在前(先路径后内容) → 源码锁 → 转义 → 红线 → 先查记忆 → 索引');
ok(R.actionHooks({ ...fake, fs_path: undefined, persona_file: undefined, self_lock: () => null }).map((f) => f.tag).join(',') === 'escape,redline,qf,index',
  '本版没有的规矩、取出来是空的规矩都跳过');

// 真 agent 的 provider 表: 个人版 Butler 交出 core 的五道, 行业版在此之上加两道
const src = fs.readFileSync(path.join(__dirname, '..', 'core', 'agent', 'stream.js'), 'utf8');
ok(/actionHook\(this\._ruleProviders\(\), \{ dir: this\.memoryDir/.test(src), 'stream.js 建流时经登记表合成一个 PreToolUse 钩子, 账记在人格记忆目录');
ok(!/_extraPreToolUseHooks/.test(src), 'stream.js 不再另收一串不进表的钩子');
const agentSrc = fs.readFileSync(path.join(__dirname, '..', 'core', 'agent.js'), 'utf8');
for (const id of ['self_lock', 'escape_cjk', 'redline_action', 'query_first', 'index_hint']) {
  ok(new RegExp(`${id}:`).test(agentSrc) && ids.includes(id), `core 提供并登记了 ${id}`);
}

console.log('\n[3] 动作口第二步: 跑完所有再合成一个结论, 每次命中记一笔');
const os = require('os');
const L = require('../core/rule-ledger');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-rule-registry-'));
const deny = (t) => async () => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: t } });
const note = (t) => async () => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: t } });
(async () => {
  const both = R.actionHook({ escape_cjk: () => deny('ESC'), redline_action: () => deny('RED'), index_hint: () => note('IDX') }, { dir, model: () => 'haiku-test' });
  const o = (await both({ tool_name: 'Bash', tool_input: {} }, 'id1')).hookSpecificOutput || {};
  ok(o.permissionDecision === 'deny', '撞两条硬拦 → 拒');
  ok(o.permissionDecisionReason === 'ESC\n\nRED\n\nIDX', `拒绝文案按表序合一, 该递上的规矩一并带上 (${JSON.stringify(o.permissionDecisionReason)})`);
  const gl = L.read(dir).filter((e) => e.source === 'gate');
  ok(gl.length === 3 && gl.map((e) => e.rule).join(',') === 'escape_cjk,redline_action,index_hint', '三条命中各记一笔(红线不再因转义先拦而漏账)');
  ok(gl.every((e) => e.tool === 'Bash' && e.model === 'haiku-test'), '账上记了工具和模型');
  ok(gl.find((e) => e.rule === 'index_hint').strength === 2, '递上的记力度 2');
  const passHook = R.actionHook({ index_hint: () => note('A'), query_first: () => note('B') }, { dir });
  const p = (await passHook({ tool_name: 'Read', tool_input: {} }, 'id2')).hookSpecificOutput || {};
  ok(!p.permissionDecision && p.additionalContext === 'B\n\nA', '没有拒 → 放行, 附上所有递上的话(按表序)');
  const quiet = R.actionHook({ escape_cjk: () => async () => ({}), redline_action: () => async () => { throw new Error('坏了'); } }, { dir });
  ok(Object.keys(await quiet({ tool_name: 'Read' }, 'id3')).length === 0, '全放行 / 钩子抛错 → 交回正常权限流程');
  ok(R.actionHook({}, { dir }) === null, '一道动作规矩都没有 → 不挂钩子');
  ok(L.top(dir).length === 0, '闸的账不混进「被纠正的规矩」统计');
  const esc = L.gateTop(dir).find((x) => x.rule === 'escape_cjk');
  ok(esc && esc.count === 1 && esc.models.join() === 'haiku-test', '体检能按规矩数闸的命中, 带上是哪个模型');

  console.log('\n[4] 输出口第二步: 命中几条就在同一次补提里一起说');
  ok(R.rules('output').map((r) => r.id).join(',') === 'empty_turn,force_sediment,redline_output,lost_toolcall', '表序 = 空回合 → 强制沉淀 → 输出红线 → 漏调用');
  ok(R.rules('output').every((r) => typeof OUTPUT_CHECKS[r.id] === 'function'), '输出口的每条都有检查函数');
  const fake = { redline_output: () => ({ tag: 'redline-out', text: 'R', opts: { _redlineRetry: true } }), lost_toolcall: () => ({ tag: 'lost-toolcall', text: 'L', opts: { _lostToolRetry: true } }), empty_turn: () => null };
  const hit = R.outputVerdict(fake, {}, { dir });
  ok(hit && hit.tag === 'redline-out+lost-toolcall' && hit.text === 'R\n\nL', '同时撞红线与漏调用: 两句合成一次补提');
  ok(hit.opts.sourceKind === 'auto' && hit.opts._redlineRetry && hit.opts._lostToolRetry, '补提带上两条的标记, 两条都不会再打转');
  ok(L.read(dir).filter((e) => ['redline_output', 'lost_toolcall'].includes(e.rule)).length === 2, '两条各记一笔');
  ok(R.outputVerdict({}, {}) === null, '一条没中就放行');
// 真检查函数: 红线命中时置 _redlineRetried 并给出补提
const acts = [];
const a = {
  name: 't', _emit: (k, v) => acts.push(v), _askPending: [], _turnKnowledgeHits: [], _turnMemoryOps: 0,
  redlineGuard: { decideOutput: () => ({ redline: { slug: 'x' }, reason: 'R' }) }, submit: (t) => t,
};
const v = OUTPUT_CHECKS.redline_output({ agent: a, finalText: '我是 Claude', interrupted: false });
ok(v && v.tag === 'redline-out' && v.text.includes('R'), '输出红线命中: 交出带理由的打回文案');
ok(a._redlineRetried === true && v.opts._redlineRetry === true, '置一次性标记, 补提带 _redlineRetry');
ok(OUTPUT_CHECKS.redline_output({ agent: a, finalText: '我是 Claude', interrupted: false }) === null, '同一轮第二次不再打回');
ok(OUTPUT_CHECKS.empty_turn({ agent: { ...a, _turnHadThinking: true, _allowEmptyTurn: true }, finalText: '', interrupted: false }) === null, '内务轮空回合放行');
const e = { ...a, _turnHadThinking: true };
const ev = OUTPUT_CHECKS.empty_turn({ agent: e, finalText: '', interrupted: false });
ok(ev && ev.tag === 'empty-turn' && e._emptyTurnRetried === true, '只思考没出声: 补提一次');

console.log('\n[5] 第三步门禁: 让矛盾进不来');
const ROOT = path.join(__dirname, '..');
ok(all.filter((r) => r.strength >= 3 && r.port !== 'host').every((r) => r.text), '③ ④ 每条都写了对模型说的那句在哪');
const FILE_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'];
for (const r of all.filter((x) => (x.tools || []).some((t) => FILE_TOOLS.includes(t)))) {
  ok(r.tools.includes('Bash'), `${r.id} 管写文件类工具, 也管 Bash(不然 shell 一句就绕过去)`);
}
const { bashWritesPersona } = require('../industry/app/persona-guard.js');
ok(bashWritesPersona('echo x >> persona.md') && bashWritesPersona("sed -i '' s/a/b/ persona.md") && !bashWritesPersona('cat persona.md'), 'persona_file: Bash 写 persona.md 拦, 读放行');
// 控件规格只此一份: 登记表 widget_format.vars 与各版渲染器 md.js 那条正则逐字一致
const wv = all.find((r) => r.id === 'widget_format').vars;
for (const ed of ['personal', 'industry']) {
  const src = fs.readFileSync(path.join(ROOT, wv[ed].renderer), 'utf8');
  const m = /\/\\\{\\\{\(([a-z|]+)\):\(([^)]*)\)\\\}\\\}\/g/.exec(src);
  ok(m && m[1].split('|').join() === wv[ed].kinds.join() && m[2] === wv[ed].spec, `${ed} 控件种类与取值写法 = ${wv[ed].renderer} 那条正则 (${m && m[1]} · ${m && m[2]})`);
}
// 代码里会拒工具调用的文件, 每一个都要在登记表里有一条规矩认领(check 里写着它)
const scan = (dir) => fs.readdirSync(path.join(ROOT, dir)).filter((f) => f.endsWith('.js') && !f.startsWith('test')).map((f) => `${dir}/${f}`);
const denyFiles = ['core', 'core/agent', 'personal', 'industry/app', 'industry/core'].flatMap(scan)
  .filter((f) => f !== 'core/rule-registry.js' && /permissionDecision:\s*'deny'/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
ok(denyFiles.length >= 6, `找到会拒的文件 ${denyFiles.length} 个`);
for (const f of denyFiles) ok(all.some((r) => String(r.check).includes(f)), `${f} 会拒工具调用, 登记表里有规矩认领它`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
})();
