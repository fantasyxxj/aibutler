// 新记法(12-28): 非 project 不收 timeline · 改写 user/reference 命题时回执并排新旧问两问 · memory_admin(op='promote') 事实升级成 project 并从修改记录带出历史
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const z = require('zod');
const { MemoryGraphV2 } = require('../core/memory-v2');
const { registerMemoryToolsV2 } = require('../core/memory-tools-v2');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-promote-'));
const g = new MemoryGraphV2(dir);
let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };
const tools = registerMemoryToolsV2({ tool: (name, desc, schema, handler) => ({ name, handler }), z, graph: g });
const T = (n) => [].concat(tools.tools || tools).find((t) => t && t.name === n);

(async () => {
  g.upsert({ slug: 'user_tom_studio_search', type: 'user', keywords: 'Tom 舞蹈室 店面', claim: 'Tom 在找舞蹈室的店面' });
  const up = T('memory_upsert').handler;
  console.log('\n[1] user 节点不收 timeline');
  let t = (await up({ id: 'user_tom_studio_search', claim: 'Tom 在找舞蹈室的店面', timeline: '2026-12-01 | 看了两处' })).content[0].text;
  ok(/timeline not saved/.test(t), '回执说时间线没存');
  ok(!g.store.db.get("select id from nodes where slug like 'user_tom_studio_search__t%'"), '库里没有挂出子条目');
  console.log('\n[2] 改写 user 命题, 回执并排新旧');
  t = (await up({ id: 'user_tom_studio_search', claim: 'Tom 看中了市中心一处舞蹈室店面' })).content[0].text;
  ok(/claim rewritten/.test(t) && /before: Tom 在找舞蹈室的店面/.test(t) && /op='promote'/.test(t), '回执有 before/now 和 promote 指引');
  console.log('\n[3] promote: 升级成 project, 旧命题变成历史');
  const ad = T('memory_admin').handler;
  t = (await ad({ op: 'promote', id: 'user_tom_studio_search', claim: 'Tom 签了市中心舞蹈室的租约, 下一步装修', exit_criteria: '舞蹈室开张' })).content[0].text;
  ok(/promoted user_tom_studio_search → project project_tom_studio_search/.test(t), `回执 (${t.split('\n')[0]})`);
  const n = g.store.node(g.resolve('project_tom_studio_search'));
  ok(n && n.type === 'project' && /签了/.test(n.claim) && n.exit_criteria === '舞蹈室开张', 'type/claim/exit_criteria 都换了');
  const kids = g.store.db.all("select claim from nodes where slug like 'project_tom_studio_search__t%' order by id").map((r) => r.claim);
  ok(kids.length === 2 && /在找/.test(kids[0]) && /看中/.test(kids[1]), `历史两条按旧到新 (${kids.join(' / ')})`);
  ok(!g.resolve('user_tom_studio_search') || g.resolve('user_tom_studio_search') === n.id, '旧名字不再是另一条节点');
  console.log('\n[4] project 照常收 timeline');
  t = (await up({ id: 'project_tom_studio_search', claim: 'Tom 的舞蹈室在装修', timeline: '2026-12-20 | 开始装修' })).content[0].text;
  ok(/timeline \+1/.test(t) && !/timeline not saved/.test(t), 'project 挂上了');
  console.log('\n[5] 往老事实后面续写另一件事: 退回不存');
  g.upsert({ slug: 'user_ana_cat', type: 'user', keywords: 'Ana 猫 过敏', claim: 'Ana 对猫过敏, 一碰就打喷嚏' });
  t = (await up({ id: 'user_ana_cat', claim: 'Ana 对猫过敏, 一碰就打喷嚏; 她还在学日语, 每周去两次语言学校, 打算明年去大阪留学一年' })).content[0].text;
  ok(/not saved/.test(t) && /own/.test(t), '回执说没存、让单独存');
  ok(g.store.node(g.resolve('user_ana_cat')).claim === 'Ana 对猫过敏, 一碰就打喷嚏', '原命题没被改');
  t = (await up({ id: 'user_ana_cat', claim: 'Ana 对猫不过敏了, 去年脱敏治好了' })).content[0].text;
  ok(!/not saved/.test(t), '同一件事换了值照常改写');
  console.log(`\n${pass} passed · ${fail} failed`);
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
