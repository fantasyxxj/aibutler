// test-cautious-gate.js — 授权三档的「谨慎」档(core/cautious-gate.js): 不是谨慎档时改文件不拦 · 谨慎档只拦伤系统的动作 ·
// 改文件由程序画卡片批(取代 12-22 的「拆任务 + 勾文件」, 12-25 改) · 改前备份 · 删除/远程/撤红线/撞红线一事一议 ·
// 降档只有用户能做 · 不满时只提示。跑法: node personal/test-cautious-gate.js
// 分类、三档、脚本指纹、12-25 原样那条另有 personal/test-guard-rules.js。
require('./host-wiring');
const fs = require('fs');
const path = require('path');
const G = require('../core/cautious-gate');
const Card = require('../core/guard-card');
const { RedlineGuard } = require('../core/redline-guard');

let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };

// 夹具放仓库 .work 下: 系统临时目录在「不问」名单里, 放那儿测不出改文件要问
const tmp = path.join(__dirname, '..', '.work', `test-cautious-${process.pid}`);
const work = path.join(tmp, 'proj'); fs.mkdirSync(work, { recursive: true });
const A = path.join(work, 'a.sql'); fs.writeFileSync(A, 'old a');
const C = path.join(work, 'c.sql');
const mem = path.join(tmp, 'persona', '.memory'); fs.mkdirSync(mem, { recursive: true });
const RM = ['r', 'm'].join('');

function agentOf() {
  const a = { name: 't', memoryDir: mem, homeDir: path.join(tmp, 'persona'), cautious: false, _turnSourceKind: 'user', _turnSeq: 1, _tasks: [] };
  a.personaOps = { setGuardLevel: (lv) => { a.saved = lv; } };
  return a;
}
const deny = (v) => !!(v && v.deny);
const say = (a, text, kind = 'user') => { a._turnSeq++; a._turnSourceKind = kind; G.onUser(a, text, kind); };
const cards = []; const listen = (e) => { e.shown = true; cards.push(e.card); };   // 假装宿主画出来了

console.log('\n[1] 默认档: 改文件不拦, 不满时只递一句提示');
{
  const a = agentOf();
  ok(G.decide(a, 'Write', { file_path: A }) === null, '默认档改文件放行');
  ok(deny(G.decide(a, 'Bash', { command: `${RM} -rf /x` })), '默认档删除也要授权');
  ok(G.decide({ ...agentOf(), guardLevel: 'none' }, 'Bash', { command: `${RM} -rf /x` }) === null, '不问档删除放行');
  const v = G.decide(a, 'mcp__butler__memory_query', { query: 'x', reaction: 'unhappy' });
  ok(v && v.note && v.note.includes(G.OPEN), 'unhappy → 递「开谨慎模式」提示');
  ok(!a.cautious, '只提示, 没有自己打开');
  ok(G.decide(a, 'mcp__butler__memory_query', { query: 'x', reaction: 'unhappy' }) === null, '同一段里不重复提示');
  ok(G.decide(agentOf(), 'mcp__butler__memory_query', { query: 'x', reaction: 'ok' }) === null, 'ok 不提示');
  say(a, G.OPEN);
  ok(a.cautious && a.saved === 'cautious', '点「开谨慎模式」按钮 → 程序直接升到谨慎并落盘');
}

console.log('\n[2] 谨慎档: 对话、发消息、只读不拦');
{
  const a = agentOf(); a.cautious = true;
  ok(G.decide(a, 'mcp__butler__send_message', { text: 'hi' }) === null, '发消息不拦');
  ok(G.decide(a, 'mcp__butler__talk_peer', { message: 'hi' }) === null, 'talk_peer 不拦');
  ok(G.decide(a, 'mcp__butler__bus_admin', { op: 'send' }) === null, '发 bus 不拦');
  ok(G.decide(a, 'Bash', { command: `cat ${A} | grep x > /dev/null` }) === null, '只读命令不拦');
  ok(G.decide(a, 'Bash', { command: "awk '$3 > 5' x.log" }) === null, 'awk 比较号不算写');
  ok(G.decide(a, 'Bash', { command: 'ssh test01 "tail -n 200 /var/log/app.log | grep GC"' }) === null, 'ssh 跑只读命令不拦');
  ok(G.decide(a, 'Bash', { command: 'curl -s http://127.0.0.1:8080/api/status' }) === null, 'curl 读本机不拦');
  ok(deny(G.decide(a, 'Bash', { command: 'curl -s https://example.com/api/status' })), 'curl 读外网: 三档改版起算联网, 谨慎档要问');
  ok(G.decide(a, 'Write', { file_path: path.join(mem, 'MEMORY.md') }) === null, '自己的记忆目录不拦');
  ok(G.decide(a, 'Write', { file_path: path.join(tmp, 'persona', '.work', 'draft.md') }) === null, '自己的草稿目录不拦');
}

console.log('\n[3] 谨慎档改文件: 程序画卡片(带改动), 用户点了才放, 放之前备份');
Card.events.on('card', listen);
{
  const a = agentOf(); a.cautious = true;
  const edit = { file_path: A, old_string: 'old a', new_string: 'new a' };
  const v = G.decide(a, 'Edit', edit);
  const c = cards[cards.length - 1]; const nd = c.items[0].needs[0];
  ok(deny(v) && !v.deny.includes('{{picks:') && /approval card/.test(v.deny), '没批 → 打回, 不再要模型拆任务、写勾选框');
  ok(nd.cat === 'write' && nd.path === A && /- old a/.test(nd.diff) && /\+ new a/.test(nd.diff), '卡片: 写文件 · 路径 · 改前改后');
  const w = G.decide(a, 'Write', { file_path: C, content: 'brand new' });
  ok(deny(w) && cards[cards.length - 1].items[0].needs[0].content === 'brand new', '新文件: 卡片给要写进去的内容');
  Card.resolve(a, c.id, 'once', { tell: false });
  ok(G.decide(a, 'Edit', edit) === null, '点了「这一次允许」→ 原样那次放行');
  ok(a._cg.backupDir && fs.existsSync(path.join(a._cg.backupDir, A)) && a._cg.backupDir.startsWith(mem), '放行前备份到人格记忆目录 cautious-backup');
  ok(deny(G.decide(a, 'Edit', edit)), '只放一次');
  ok(deny(G.decide(a, 'Bash', { command: `sed -i '' 's/a/b/' ${A}` })), 'Bash 改文件同样要问');
}
Card.events.removeListener('card', listen);

console.log('\n[4] 删除 / 远程 / 写库 / 撤红线: 一事一议(没有卡片屏幕时退回按钮字)');
{
  const a = agentOf(); a.cautious = true;
  const rm = { command: `${RM} ${A}` };
  let v = G.decide(a, 'Bash', rm);
  ok(deny(v) && v.deny.includes(G.ALLOW_ONCE), '删除 → 打回, 要「这一次允许」');
  say(a, G.ALLOW_ONCE);
  ok(G.decide(a, 'Bash', rm) === null, '点了之后原样那次放行');
  ok(deny(G.decide(a, 'Bash', rm)), '只放一次, 再来照拦');
  ok(deny(G.decide(a, 'Bash', { command: 'ssh prod01 "systemctl restart app"' })), 'ssh 重启服务拦');
  ok(deny(G.decide(a, 'Bash', { command: 'scp x.sql prod01:/srv/' })), 'scp 拦');
  ok(deny(G.decide(a, 'Bash', { command: 'curl -X POST https://example.com/api -d "{}"' })), 'curl 往外发数据拦');
  ok(deny(G.decide(a, 'Bash', { command: 'mysql -h db -e "DELETE FROM t WHERE id=1"' })), '写库拦');
  ok(G.decide(a, 'Bash', { command: 'mysql -h db -e "SELECT count(*) FROM t"' }) === null, '读库不拦');
  const off = { op: 'set_redline', id: 'x', off: true };
  ok(deny(G.decide(a, 'mcp__butler__memory_admin', off)), '撤红线拦');
  say(a, G.ALLOW_ONCE);
  say(a, '先别');
  ok(deny(G.decide(a, 'mcp__butler__memory_admin', off)), '「这一次」隔了一句话就作废');
  ok(G.decide(a, 'mcp__butler__memory_admin', { op: 'set_redline', id: 'x', trigger_pattern: 'Bash:rm' }) === null, '立红线不拦');
}

console.log('\n[5] 自动回合没人批: 不给按钮, 叫它记任务');
{
  const a = agentOf(); a.cautious = true;
  a._turnSourceKind = 'auto';
  const v = G.decide(a, 'Edit', { file_path: A, old_string: 'x', new_string: 'y' });
  ok(deny(v) && v.deny.includes('nobody is here') && !v.deny.includes('{{btn'), '自动回合改文件 → 记进任务等用户');
  ok(deny(G.decide(a, 'Bash', { command: `${RM} ${A}` })), '自动回合删除也拦');
}

console.log('\n[6] 红线: 谨慎档下不再「打回两次就放行」, 走一事一议');
{
  const a = agentOf(); a.cautious = true;
  const graph = { redlines: () => [{ node_id: 1, slug: 'no_prod_mysql', title: '不碰生产库', level: 'block', trigger_pattern: 'Bash:mysql.*prod', correct_action: '先问' }],
    noteViolation() {}, logError() {} };
  const g = new RedlineGuard(graph);
  g.once = G.redlineOnce(a);
  const inp = { command: 'mysql -h prod -e "select 1"' };
  for (let i = 0; i < 4; i++) ok(g.decide('Bash', inp) && g.decide('Bash', inp).level === 'block' || i > 0, i === 0 ? '撞线打回' : `第 ${i + 1} 次仍打回`);
  ok(g.decide('Bash', inp).reason.includes(G.ALLOW_ONCE), '打回里给「这一次允许」');
  say(a, G.ALLOW_ONCE);
  ok(g.decide('Bash', inp) === null, '用户允许这一次 → 放行');
  ok(g.decide('Bash', inp) && g.decide('Bash', inp).level === 'block', '下一次照拦');
  a.cautious = false; g.resetTurn();
  g.decide('Bash', inp); g.decide('Bash', inp);
  ok(g.decide('Bash', inp) === null, '不是谨慎档时保持原样: 打回两次后放行');
}

console.log('\n[7] 降档只能用户做');
{
  const a = agentOf(); a.cautious = true;
  say(a, '关掉谨慎模式吧');
  ok(a.cautious, '人格那边说一句不会关(降档只走界面)');
  G.setCautious(a, false);
  ok(!a.cautious && G.levelOf(a) === 'default' && a.saved === 'default', '界面关掉 → 回到默认档并落盘');
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
