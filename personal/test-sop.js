// test-sop.js — 1.3 SOP formalization gate (plain node, does not start Electron).
//   [1] Step-table parsing: Chinese/English keywords · a missing loop count falls back to 3 and is marked default · errors carry line numbers · trailing notes after the table don't count · writing back/replacing keeps other paragraphs
//   [3] A run instance: starting copies the table · evidence is required · the same one doesn't reopen · all done = done · persisted to sop-runs/<slug>-<timestamp>.json
//   [4] Loop: on fail, go back to step N · count it · past K, stop and wait for the owner to decide · give more tries / skip / abort
//   [5] Conditional jump: a skipped step is recorded as skipped + reason = the condition
//   [6] Human steps: the AI's tick is refused (the tool's reply refuses too) · a human can tick it
//   [7] No blocks (removed 12-12 21:46) · every real turn carries a one-line note of the runs in progress
//   [8] Writing an SOP: a persona writing a new one → draft awaits the owner's save click; once the owner has saved it, the persona can edit it; factory ones are refused; a malformed step table is refused with a line number; the editor saving over a factory one → saved separately as _mine
//   [10] Ending a run: a step's 如果 … → 终止 · the persona ending it with a reason · the owner's abort — all recorded as who/why
//   [9] The sop tool: list emits a list-card event · start recognizes a title · the main-process side sop-ipc handles human steps/decisions/drafts
// Run with: node personal/test-sop.js
'use strict';
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const z = require('zod');
const { MemoryGraphV2 } = require('../core/memory-v2');
const S = require('../core/sop/steps');
const R = require('../core/sop/runs');
const L = require('../core/sop/library');
const T = require('../core/sop/tool');
const SAMPLE = require('../core/sop/release-seven-gates.json');

let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), `butler-sop-${p}-`));
const sop = (body, slug = 'sop_demo', title = 'Demo') => ({ slug, title, body });

(async () => {
  console.log('\n[1] 步骤表解析');
  {
    const p = S.parseSteps(SAMPLE.body);
    ok(p.found && p.errors.length === 0 && p.steps.length === 7, `样本七道闸读出 7 步、没报错 (${p.errors.map((e) => e.msg)})`);
    ok(p.steps[4].human && !p.steps[4].done, '第 5 步「主人验收」是人来做');
    ok(!('block' in p.steps[5]) && !/拦/.test(SAMPLE.body), '样本里不再有拦(12-12 21:46 去掉)');
    ok(p.steps[3].loop && p.steps[3].loop.to === 1 && p.steps[3].loop.max === 3 && !p.steps[3].loop.defaulted, '第 4 步回路: 回到第 1 步, 最多 3 次');
    ok(p.steps[1].jump && p.steps[1].jump.to === 3 && p.steps[1].jump.cond === '这版没有新能力', '第 2 步条件跳转: 条件 → 到第 3 步');
    const en = S.parseSteps('intro\n## Steps\n1. Build | Done: built\n2. Test | Done: green | Fail: back to step 1\n3. Review | Human\n4. Ship | Done: out | If: nothing changed -> step 5');
    ok(en.errors.length === 0 && en.steps.length === 4, `英文关键字也认 (${en.errors.map((e) => e.msg)})`);
    ok(en.steps[1].loop.max === 3 && en.steps[1].loop.defaulted === true, '漏写次数 → 兜底 3 次并标 default');
    ok(en.steps[2].human && en.steps[3].jump.to === 5, 'Human / If … -> step N');
    const zh = S.parseSteps('## 步骤\n1. 甲 | 完成: 好了\n2. 乙 | 完成: 好了 | 没过: 回到第 1 步');
    ok(zh.steps[1].loop.defaulted && zh.steps[1].loop.max === 3, '中文「没过: 回到第 1 步」不写次数 → 默认 3 次');
    const bad = S.parseSteps('标题\n\n## 步骤\n1. 甲 | 完成: x\n3. 丙 | 完成: y\n这一行不是步骤\n4. 丁\n5. 戊 | 完成: z | 拦: 打包命令\n6. 己 | 完成: z | 如果: 没事 → 到第 2 步\n7. 庚 | 完成: z | 没过: 回到第 9 步, 最多 2 次');
    const at = (ln) => bad.errors.filter((e) => e.line === ln);
    ok(at(5).length && at(5)[0].msg.includes('expected 2'), `编号跳号报在第 5 行 (${JSON.stringify(at(5))})`);
    ok(at(6).length && /not a step row/.test(at(6)[0].msg), '不是步骤的行报在第 6 行');
    ok(at(7).some((e) => e.code === 'done'), '缺完成条件报在第 7 行(code=done)');
    ok(at(8).some((e) => e.code === 'other' && /unknown part/.test(e.msg)), '「拦:」不再是步骤的写法 → 报在第 8 行(unknown part)');
    ok(at(9).some((e) => e.code === 'jump'), '如果往回跳报在第 9 行(code=jump)');
    ok(at(10).some((e) => e.code === 'loop'), '没过回到后面的步骤报在第 10 行(code=loop)');
    ok(!S.parseSteps('没有表').found, '没有步骤段 → found=false');
    const tail = S.parseSteps('## 步骤\n1. 甲 | 完成: x\n\n后面是说明, 不是步骤。');
    ok(tail.errors.length === 0 && tail.steps.length === 1, '表后空一行的说明文字不算错');
    const round = S.parseSteps(S.formatSteps(p.steps));
    ok(JSON.stringify(round.steps.map(({ line, ...x }) => x)) === JSON.stringify(p.steps.map(({ line, ...x }) => x)), '写回表格再读 → 同一张表');
    const r2 = S.parseSteps(S.formatSteps(zh.steps));
    ok(r2.steps[1].loop.defaulted, '默认次数写回时不写死, 读回来仍标 default');
    const swapped = S.replaceSteps('前言\n\n## 步骤\n1. 甲 | 完成: x\n\n## 备注\n别动我', [{ name: '乙', done: 'y' }]);
    ok(/前言/.test(swapped) && /## 备注\n别动我/.test(swapped) && /1\. 乙 \| 完成: y/.test(swapped) && !/甲/.test(swapped), '只换步骤段, 前后段落原样');
  }

  console.log('\n[3] 执行实例');
  const mem = tmp('runs');
  {
    const r = R.start(mem, sop(SAMPLE.body, SAMPLE.slug, SAMPLE.title));
    ok(r.ok && r.run.status === 'running' && r.run.steps.every((s) => s.state === 'todo'), '开始: 抄一份步骤表, 全是 todo');
    ok(fs.existsSync(path.join(mem, 'sop-runs', `${r.run.id}.json`)) && /^sop_release_seven_gates-\d{8}-\d{6}$/.test(r.run.id), `落盘 sop-runs/<slug>-<时间>.json (${r.run.id})`);
    const again = R.start(mem, sop(SAMPLE.body, SAMPLE.slug, SAMPLE.title));
    ok(again.existing && again.run.id === r.run.id, '同一条 SOP 已在跑 → 交回那一份, 不重开');
    ok(!R.check(mem, null, 1, '').ok, '不带凭据不许勾');
    ok(R.check(mem, null, 1, 'gate.js: 只剩基线红').ok, '带凭据勾第 1 步');
    ok(!R.start(mem, sop('## 步骤\n1. x')).ok, '步骤表有错不许开始');
    ok(!R.start(mem, sop('只有散文')).ok, '没步骤表不许开始');
    R.decide(mem, r.run.id, 'abort');
    ok(R.load(mem, r.run.id).status === 'aborted', '终止');
    const short = R.start(mem, sop('## 步骤\n1. a | 完成: x\n2. b | 完成: y', 'sop_short'));
    R.check(mem, short.run.id, 1, 'ok'); const d = R.check(mem, short.run.id, 2, 'ok');
    ok(d.run.status === 'done', '全部做完 → done');
  }

  console.log('\n[4] 回路 · 超限停下');
  {
    const m = tmp('loop');
    const body = '## 步骤\n1. 写代码 | 完成: 写完\n2. 跑测试 | 完成: 全绿 | 没过: 回到第 1 步, 最多 2 次\n3. 发布 | 完成: 发了';
    const r = R.start(m, sop(body, 'sop_loop'));
    R.check(m, null, 1, '写完了');
    let f = R.fail(m, null, 2, '红了 3 个');
    ok(f.outcome === 'back' && f.run.steps[0].state === 'todo' && f.run.loops[2] === 1, '没过 → 回到第 1 步(第 1 步重新变 todo), 计 1 次');
    R.check(m, null, 1, '改了'); f = R.fail(m, null, 2, '还红 1 个');
    ok(f.outcome === 'back' && f.run.loops[2] === 2, '第 2 次回去');
    R.check(m, null, 1, '再改'); f = R.fail(m, null, 2, '又红了');
    ok(f.outcome === 'stopped' && f.run.status === 'stopped' && f.run.stop.step === 2, '超过最多 2 次 → 停在第 2 步');
    ok(f.run.stop.reasons.length === 3 && f.run.stop.reasons[0] === '红了 3 个', '每次没过的原因都留着给人看');
    ok(!R.check(m, null, 2, '这次绿了').ok, '停下后 AI 不能自己勾这一步');
    ok(/stopped at step 2, waiting for the owner/.test(R.runNote(m)), '停下等人定时, 每轮提醒写明停在第 2 步等主人');
    const more = R.decide(m, r.run.id, 'more', { more: 2 });
    ok(more.ok && more.run.status === 'running' && more.run.extra[2] === 2 && more.run.steps[0].state === 'todo', '再给 2 次 → 接着跑, 回到第 1 步');
    R.check(m, null, 1, 'x'); f = R.fail(m, null, 2, 'a');
    ok(f.outcome === 'back', '多给的次数算进上限(点「再给 2 次」那一下就是第 1 次)');
    R.check(m, null, 1, 'x'); f = R.fail(m, null, 2, 'b');
    ok(f.outcome === 'stopped', '用完又停');
    ok(!R.decide(m, r.run.id, 'skip', { reason: '' }).ok, '跳过必须填理由');
    const sk = R.decide(m, r.run.id, 'skip', { reason: '测试环境坏了, 人工验过' });
    ok(sk.ok && sk.run.steps[1].state === 'skipped' && sk.run.steps[1].by === 'owner' && sk.run.status === 'running', '人跳过这一步 → 记理由, 接着跑');
  }

  console.log('\n[5] 条件跳转');
  {
    const m = tmp('jump');
    const body = '## 步骤\n1. 改代码 | 完成: x\n2. 截图 | 完成: 截了 | 如果: 这次没改界面 → 到第 4 步\n3. 看图 | 完成: 看了\n4. 提交 | 完成: 提了';
    R.start(m, sop(body, 'sop_jump'));
    R.check(m, null, 1, '改了');
    ok(!R.jump(m, null, 1).ok, '没有「如果」的步骤不许跳');
    const j = R.jump(m, null, 2, '只改了 core/');
    ok(j.ok && j.skipped.join() === '2,3', `跳过第 2、3 步 (${j.skipped})`);
    ok(j.run.steps[2].state === 'skipped' && j.run.steps[2].reason === '这次没改界面', '跳过的理由 = 那条条件');
    ok(R.check(m, null, 4, '提了').ok, '前序都做了或跳过 → 第 4 步能勾');
  }

  console.log('\n[6] 人来做');
  {
    const m = tmp('human');
    R.start(m, sop(SAMPLE.body, SAMPLE.slug, SAMPLE.title));
    const c = R.check(m, null, 5, '主人说可以');
    ok(!c.ok && c.error === 'human', 'AI 勾人来做的步骤 → 拒');
    const fake = { memoryDir: m, memory: null };
    ok(/human step/.test(T.sopOp(fake, 'check', { step: 5, evidence: 'ok' })), 'sop 工具回执说明只有主人能勾');
    ok(!R.human(m, null, 4, 'done').ok, '人只在人来做的步骤上点完成');
    const early = R.human(m, null, 5, 'done');
    ok(!early.ok && early.error === 'order' && early.missing.n === 1, '前面没做完 → 人也不能先勾第 5 步');
    R.check(m, null, 1, 'ok'); R.jump(m, null, 2, '没新能力'); R.check(m, null, 3, 'ok'); R.check(m, null, 4, 'ok');
    const h = R.human(m, null, 5, 'done');
    ok(h.ok && h.run.steps[4].state === 'done' && h.run.steps[4].by === 'owner', '主人在卡上勾完成');
    ok(!R.human(m, null, 5, 'skip', '').ok, '人跳过也要理由');
  }

  console.log('\n[7] 拦已去掉 · 每轮提醒进行中的执行');
  {
    const src = fs.readFileSync(path.join(__dirname, '../core/agent.js'), 'utf8');
    ok(!/sop_block/.test(src) && !require('../core/config/main/rule_registry.json').rules.some((x) => x.id === 'sop_block'), 'core/agent.js 和规矩登记表里都没有 sop_block 了');
    ok(!T.blockHook && !R.blockFor && !S.invalidations, 'blockHook / blockFor / invalidations 都删了');
    const m = tmp('note');
    ok(R.runNote(m) === '', '没有进行中的执行 → 不附提醒');
    const r = R.start(m, sop(SAMPLE.body, SAMPLE.slug, SAMPLE.title));
    let note = R.runNote(m);
    ok(/SOP in progress/.test(note) && /next is step 1 "全量门禁"/.test(note) && note.includes(r.run.id), `开始后每轮提醒: 在执行哪个、下一步第 1 步 (${note.trim().split('\n')[1]})`);
    R.check(m, null, 1, 'ok'); R.jump(m, null, 2, '没新能力'); R.check(m, null, 3, 'ok'); R.check(m, null, 4, 'ok');
    ok(/next is step 5 "主人验收" — a human step/.test(R.runNote(m)), '轮到人来做的步骤: 提醒写明要主人在卡上勾');
    R.end(m, null, null, '不发了');
    ok(R.runNote(m) === '', '执行结束(终止/完成)后不再提醒');
    const st = fs.readFileSync(path.join(__dirname, '../core/agent/stream.js'), 'utf8');
    ok(/require\('\.\.\/sop\/runs'\)\.runNote\(this\.memoryDir\)/.test(st) && /\$\{_recall\}\$\{_sop\}/.test(st), 'stream.js 每个非心跳轮把提醒拼在召回后面');
  }

  console.log('\n[7b] 按顺序走');
  {
    const m = tmp('order');
    R.start(m, sop(SAMPLE.body, SAMPLE.slug, SAMPLE.title));
    let r = R.check(m, null, 3, 'ok');
    ok(!r.ok && r.error === 'order' && r.missing.n === 1, '第 1 步没做 → 不许先勾第 3 步');
    ok(!R.fail(m, null, 4, 'x').ok && !R.jump(m, null, 2, 'x').ok, '没轮到的步骤也不许报没过 / 跳转');
    ok(/do step 1 "全量门禁" first/.test(T.sopOp({ memoryDir: m, memory: null }, 'check', { step: 3, evidence: 'ok' })), '回执说先做第 1 步');
    R.check(m, null, 1, 'ok');
    ok(!R.check(m, null, 3, 'ok').ok, '第 2 步还没处理 → 仍不许勾第 3 步');
    R.jump(m, null, 2, '没新能力');
    ok(R.check(m, null, 3, 'ok').ok, '第 2 步按「如果」跳过 → 算已处理, 第 3 步可以勾');
    R.check(m, null, 4, 'ok');
    r = R.check(m, null, 6, 'ok');
    ok(!r.ok && r.missing.n === 5 && r.missing.human, '人来做的第 5 步没勾 → 第 6 步不许勾');
    ok(/only the owner can tick it/.test(T.sopOp({ memoryDir: m, memory: null }, 'check', { step: 6, evidence: 'ok' })), '缺的是人来做的步骤 → 回执叫它去问主人');
    R.human(m, null, 5, 'skip', '主人口头说过可以');
    ok(R.check(m, null, 6, 'ok').ok, '人在卡上跳过第 5 步 → 第 6 步可以勾');
  }

  console.log('\n[8] 写 SOP: 新的要主人点保存 · 出厂只读 · 编辑器另存');
  {
    const dir = tmp('write');
    const g = new MemoryGraphV2(dir);
    const { registerMemoryToolsV2 } = require('../core/memory-tools-v2');
    const agent = { memoryDir: dir, memory: g, model: 'test' };
    const tools = registerMemoryToolsV2({ tool: (name, d, sc, handler) => ({ name, handler }), z, graph: g, agent });
    const up = tools.find((t) => t.name === 'memory_upsert');
    const drafts = []; const onDraft = (e) => drafts.push(e); R.events.on('draft', onDraft);
    const text = async (a) => { const r = await up.handler(a); return r.content[0].text; };
    let t = await text({ id: 'sop_release_seven_gates', type: 'sop', title: SAMPLE.title, claim: SAMPLE.claim, keywords: SAMPLE.keywords, body: SAMPLE.body });
    ok(/owner's approval/.test(t) && !g.resolve('sop_release_seven_gates'), '人格写新 SOP → 不落库, 回执说等主人过目');
    ok(drafts.length === 1 && drafts[0].draft.slug === 'sop_release_seven_gates', '发出草稿事件(宿主据此画确认卡)');
    t = await text({ id: 'sop_bad', type: 'sop', claim: 'x', keywords: 'x y', body: '## 步骤\n1. a\n2. b | 完成: y | 乱写: 打包' });
    ok(/line 2/.test(t) && /line 3/.test(t) && !fs.existsSync(path.join(dir, 'sop-drafts', 'sop_bad.json')), '步骤表写错 → 拒, 报行号, 不存草稿');
    const ap = L.approveDraft(g, dir, 'sop_release_seven_gates');
    ok(ap.ok && g.resolve('sop_release_seven_gates') && g.store.node(g.resolve('sop_release_seven_gates')).type === 'sop', '主人点保存 → 写进记忆, type=sop');
    ok(!fs.existsSync(path.join(dir, 'sop-drafts', 'sop_release_seven_gates.json')), '草稿删掉');
    const hash = g.wholeBody('sop_release_seven_gates').hash;
    t = await text({ id: 'sop_release_seven_gates', claim: SAMPLE.claim, body: SAMPLE.body.replace('最多 3 次', '最多 4 次'), base_hash: hash });
    ok(/saved to memory/.test(t), `主人同意过的 SOP, 人格可以改 (${t.slice(0, 80)})`);
    ok(/最多 4 次/.test(g.store.bodiesOf([g.resolve('sop_release_seven_gates')]).get(g.resolve('sop_release_seven_gates'))), '改动落库');
    t = await text({ id: 'sop_release_seven_gates', claim: SAMPLE.claim, body: '## 步骤\n1. 只有名字', base_hash: 'x' });
    ok(/needs a step table/.test(t), '改坏步骤表 → 拒');
    g.upsert({ slug: 'sop_factory_demo', type: 'sop', is_factory: 1, title: '出厂流程', claim: '出厂流程两步', keywords: '出厂 流程', body: '说明\n\n## 步骤\n1. 甲 | 完成: x\n2. 乙 | 完成: y' });
    t = await text({ id: 'sop_factory_demo', claim: '改一下', body: '## 步骤\n1. 甲 | 完成: x' });
    ok(/factory SOP/.test(t), '人格改出厂 SOP → 拒, 叫主人在 SOP 标签页改');
    const sv = L.saveFromEditor(g, { slug: 'sop_factory_demo', title: '出厂流程', steps: [{ name: '甲', done: 'x' }, { name: '乙', done: 'y', human: true }, { name: '丙', done: 'z' }] });
    ok(sv.ok && sv.slug === 'sop_factory_demo_mine', '编辑器存出厂 SOP → 另存 sop_factory_demo_mine');
    ok(/2\. 乙 \| 完成: y/.test(g.store.bodiesOf([g.resolve('sop_factory_demo')]).get(g.resolve('sop_factory_demo'))) && !/丙/.test(g.store.bodiesOf([g.resolve('sop_factory_demo')]).get(g.resolve('sop_factory_demo'))), '出厂那条原样不动');
    const found = L.findSop(g, '出厂流程');
    ok(found && found.slug === 'sop_factory_demo_mine' && /说明/.test(found.body) && /3\. 丙/.test(found.body), '按标题找 → 交回主人那份(保留原正文其他段落)');
    const ls = L.listSops(g);
    ok(ls.find((x) => x.slug === 'sop_factory_demo').overridden_by === 'sop_factory_demo_mine' && ls.find((x) => x.slug === 'sop_factory_demo_mine').override_of === 'sop_factory_demo', '列表标出谁覆盖了谁');
    const bad = L.saveFromEditor(g, { slug: 'sop_factory_demo', steps: [{ name: '', done: '' }] });
    ok(!bad.ok && bad.errors.some((e) => e.code === 'name'), '编辑器存坏表 → 不存, 带错误码');
    const nw = L.saveFromEditor(g, { title: '周报', steps: [{ name: '收集', done: '齐了' }] });
    ok(nw.ok && /^sop_owner_\d+$/.test(nw.slug) && g.store.node(g.resolve(nw.slug)).type === 'sop', '主人在编辑器里新建 SOP 直接存(不用过目)');
    R.events.off('draft', onDraft);

    console.log('\n[9] sop 工具 · 主进程口');
    const lists = []; const onList = (e) => lists.push(e); R.events.on('list', onList);
    t = T.sopOp(agent, 'list', {});
    ok(lists.length === 1 && lists[0].sops.length >= 3, 'list → 发列表卡事件(宿主画卡, 不经模型)');
    ok(/do not list them again/.test(t) && /sop_release_seven_gates/.test(t), '回执叫它别再列一遍, 只给它 id');
    R.events.off('list', onList);
    ok(/Missing sop/.test(T.sopOp(agent, 'start', {})), '缺参数 → 回参数表');
    t = T.sopOp(agent, 'start', { sop: '发版七道闸' });
    ok(/Started/.test(t) && /← next/.test(t), '按标题开始');
    const IPC = require('./sop-ipc');
    const sid = '/tmp/x-persona';
    const submitted = [];
    const sess = { butler: { homeDir: sid, memoryDir: dir, memory: g, submit: async (x) => { submitted.push(x); } }, convo: [], persist: () => {} };
    IPC.init(() => ({ sessions: new Map([[sid, sess]]), sidOf: (d) => d, sendUI: () => {}, cfg: require('./config-loader') }));
    const run = R.listRuns(dir, { active: true })[0];
    R.check(dir, run.id, 1, 'ok'); R.jump(dir, run.id, 2, 'x'); R.check(dir, run.id, 3, 'ok'); R.check(dir, run.id, 4, 'ok');
    const hd = IPC.human({ sid, id: run.id, step: 5, action: 'done' });
    ok(hd.ok && hd.run.steps[4].state === 'done', 'sop-ipc: 人在卡上勾第 5 步');
    ok(submitted.length === 1 && /ticked step 5/.test(submitted[0]), '勾完告诉人格一声(带现状)');
    const ck = IPC.checkSteps({ steps: [{ name: 'a', done: 'x' }, { name: 'b', done: 'y', jump: { cond: 'c', to: 4 } }, { name: 'd', done: 'z', stopIf: { cond: 'e' } }] });
    ok(ck.ok && /如果: e → 终止/.test(ck.text) && !('warnings' in ck), 'sop-check: 编辑器每改一格读回表格(含终止条件), 不再有拦的失效提示');
    R.decide(dir, run.id, 'abort');
    // Draft: the persona drafts it → the host draws a card → the owner clicks save
    await text({ id: 'sop_weekly', type: 'sop', title: '周会', claim: '周会三步', keywords: '周会 meeting', body: '## 步骤\n1. 订会议室 | 完成: 订好\n2. 发议程 | 完成: 发了\n3. 记纪要 | 完成: 记了' });
    const dv = IPC.draftGet({ sid, slug: 'sop_weekly' });
    ok(dv.ok && dv.state === 'pending' && dv.draft.steps.length === 3, 'sop-draft-get: 草稿待保存');
    const da = IPC.draftAct({ sid, slug: 'sop_weekly', action: 'approve' });
    ok(da.ok && g.resolve('sop_weekly') && /approved and saved/.test(submitted[submitted.length - 1]), '主人点保存 → 写进记忆并告诉人格');
    T.sopOp(agent, 'start', { sop: 'sop_weekly' });
    ok(sess.convo.some((x) => x.kind === 'sop-draft') && sess.convo.some((x) => x.kind === 'sop-card' && /^sop_weekly-/.test(x.sopRun)), '会话历史里记下草稿卡与进度卡(重开窗口照样画)');
    g.close();
  }

  console.log('\n[10] 终止: 步骤写的「如果 … → 终止」· 人格带理由主动终止 · 主人在卡上终止');
  {
    const body = '## 步骤\n1. 备料 | 完成: 备好\n2. 开工 | 完成: 开了 | 如果: 这批料不合格 → 终止 | 如果: 已经做过 → 到第 4 步\n3. 收尾 | 完成: 收好';
    const p = S.parseSteps(body);
    ok(p.errors.length === 0 && p.steps[1].stopIf && p.steps[1].stopIf.cond === '这批料不合格' && p.steps[1].jump && p.steps[1].jump.to === 4, `一步里可同时写跳转和终止 (${p.errors.map((e) => e.msg)})`);
    ok(S.parseSteps('## Steps\n1. A | Done: x | If: owner says no -> stop').steps[0].stopIf.cond === 'owner says no', '英文 If … -> stop 也认');
    ok(S.parseSteps(S.formatSteps(p.steps)).steps[1].stopIf.cond === '这批料不合格', '写回步骤表再读回, 终止条件还在');
    ok(S.parseSteps('## 步骤\n1. A | 完成: x | 如果: 甲 → 终止 | 如果: 乙 → 终止').errors.some((e) => e.code === 'jump'), '同一步两个终止条件 → 报错');

    const m = tmp('end');
    R.start(m, sop(body, 'sop_end'));
    ok(!R.end(m, null, 1, '').ok && R.end(m, null, 1, '').error === 'no_stop', '没写终止条件的步骤不能按步骤终止');
    ok(R.end(m, null, 2, '').error === 'order', '还没轮到第 2 步: 不许按它的条件终止');
    R.check(m, null, 1, '备好了');
    const e1 = R.end(m, null, 2, '霉了');
    ok(e1.ok && e1.run.status === 'aborted' && e1.run.ended.by === 'ai' && e1.run.ended.step === 2 && /这批料不合格 — 霉了/.test(e1.run.ended.reason), '第 2 步条件成立: 整次执行终止, 理由 = 条件 + 看到的');
    ok(/ended by you at step 2: 这批料不合格/.test(R.statusText(e1.run)), '状态里写明谁在哪一步终止、为什么');
    ok(!R.check(m, e1.run.id, 3, 'x').ok, '终止后不能再打勾');

    const m2 = tmp('end2');
    R.start(m2, sop(body, 'sop_end2'));
    ok(R.end(m2, null, null, ' ').error === 'reason', '不带步骤主动终止: 没理由 → 拒');
    const e2 = R.end(m2, null, null, '主人说这周不做了');
    ok(e2.ok && e2.run.status === 'aborted' && e2.run.ended.step === 0 && e2.run.ended.reason === '主人说这周不做了', '不带步骤: 随时可终止, 记下理由');

    const m3 = tmp('end3');
    const r3 = R.start(m3, sop(body, 'sop_end3'));
    const d3 = R.decide(m3, r3.run.id, 'abort');
    ok(d3.ok && d3.run.ended.by === 'owner' && /ended by the owner/.test(R.statusText(d3.run)), '主人在卡上点终止: 记成主人终止');

    const agent = { memoryDir: tmp('end-tool'), memory: null };
    R.start(agent.memoryDir, sop(body, 'sop_end_tool'));
    ok(/end without a step needs reason/.test(T.sopOp(agent, 'end', {})), '工具: end 不带 step 也不带 reason → 回执说要理由');
    ok(/no 如果 … → 终止 rule/.test(T.sopOp(agent, 'end', { step: 1 })), '工具: 那一步没写终止条件 → 回执教它不带 step 写理由');
    const out = T.sopOp(agent, 'end', { reason: '发现客户已经取消订单' });
    ok(/⏹ Run ended\./.test(out) && /ended by you: 发现客户已经取消订单/.test(out), '工具: 带理由终止 → 回执写明已终止和理由');
    ok(T.OPS.end && /end/.test(fs.readFileSync(path.join(__dirname, '..', 'core', 'config', 'main', 'sop_format.md'), 'utf8')), 'sop_format 教了 → 终止 和 end');
  }

  console.log(`\n${fail === 0 ? '✅' : '❌'} sop: ${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
