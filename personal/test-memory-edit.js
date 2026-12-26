// test-memory-edit.js — Memory edit mode (1.3): core/store-v2/purge.js's whole-batch execution · personal/persona-freeze.js's freeze queueing ·
// personal/memory-edit-ipc.js's enter → apply (backup first) → exit (repair note first, then queued messages) · Q10 matching against deleted entries.
// Does not start Electron: host capabilities (offline / online / delivery) are stubbed; what's being checked is these modules' own behavior. Run with: node personal/test-memory-edit.js
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { MemoryStoreV2 } = require('../core/memory-store-v2');
const { applyEdits, deletedMatch, claimHash } = require('../core/store-v2/purge');
const freeze = require('./persona-freeze');
const edit = require('./memory-edit-ipc');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

function seed(memoryDir) {
  const st = new MemoryStoreV2(memoryDir);
  const add = (slug, extra = {}) => st.upsertNode({ slug, title: slug.toUpperCase(), claim: `${slug} 的命题`, type: 'reference', ...extra });
  const A = add('ref_a'), B = add('ref_b'), C = add('ref_c', { body: '参见 [[ref_a]] 那条。' }), D = add('ref_d'), E = add('ref_e');
  const F = add('ref_factory', { is_factory: 1 });
  st.addEdge(A, B); st.addEdge(B, C); st.addEdge(D, A); st.addEdge(E, A); st.addEdge(C, D);
  st.putVector(A, { dim: 2, vec: [1, 0], model: 'm', srcHash: 'x' });
  st.setPinned(A);
  return { st, A, B, C, D, E, F };
}

(async () => {
  console.log('\n[1] purge: 整单先校验, 一条不合法就一条都不执行');
  let home = fs.mkdtempSync(path.join(os.tmpdir(), 'memedit-'));
  let dir = path.join(home, '.memory');
  let { st, A } = seed(dir);
  let threw = null;
  try { applyEdits(st, [{ op: 'delete', slug: 'ref_b' }, { op: 'delete', slug: 'ref_factory' }]); } catch (e) { threw = e; }
  ok(threw && threw.code === 'invalid_ops' && /出厂/.test(threw.message), '删出厂节点被拒(只能停用)');
  ok(!!st.nodeBySlug('ref_b'), '同一张单里合法的那条也没执行');
  threw = null;
  try { applyEdits(st, [{ op: 'update', slug: 'ref_factory', set: { claim: '改掉' } }]); } catch (e) { threw = e; }
  ok(threw && /只能改状态/.test(threw.message), '出厂节点不许改内容');
  ok(applyEdits(st, [{ op: 'update', slug: 'ref_factory', set: { status: 'archived' } }]).updated.includes('ref_factory')
    && st.nodeBySlug('ref_factory').status === 'archived', '出厂节点可以停用');
  threw = null;
  try { applyEdits(st, [{ op: 'update', slug: 'ref_b', set: { claim: '  ' } }]); } catch (e) { threw = e; }
  ok(threw && /命题不能为空/.test(threw.message), '命题不许清空');

  console.log('\n[2] purge: 删 · 改 · 常驻 · 连边 一个事务');
  const r = applyEdits(st, [
    { op: 'delete', slug: 'ref_a' },
    { op: 'update', slug: 'ref_b', set: { title: 'B 新标题', claim: 'B 新命题' }, pinned: true },
    { op: 'update', slug: 'ref_c', removeEdges: [{ other: 'ref_d', rel: 'relates', out: true }], addEdges: [{ to: 'ref_b', rel: 'refines' }] },
  ]);
  ok(!st.nodeBySlug('ref_a'), 'ref_a 真删了');
  ok(st.db.get('SELECT COUNT(*) AS c FROM edges WHERE src = ? OR dst = ?', [A, A]).c === 0, '连着 ref_a 的边跟着没了');
  ok(st.db.get('SELECT COUNT(*) AS c FROM vectors WHERE node_id = ?', [A]).c === 0, '向量跟着没了');
  ok(st.db.get('SELECT COUNT(*) AS c FROM pinned WHERE node_id = ?', [A]).c === 0, '常驻跟着没了');
  ok(st.db.get('SELECT COUNT(*) AS c FROM history WHERE node_id = ?', [A]).c === 0, '修订历史跟着没了');
  const b = st.nodeBySlug('ref_b');
  ok(b.title === 'B 新标题' && b.claim === 'B 新命题' && st.isPinned(b.id), 'ref_b 改了标题命题并常驻');
  const hist = st.historyOf(b.id, 20).filter((h) => h.op === 'user_edit');
  ok(hist.some((h) => h.field === 'claim') && hist.some((h) => h.field === 'title') && hist.every((h) => h.actor === 'user'), '改动记进修订历史(op=user_edit, actor=user)');
  ok(hist.filter((h) => h.field === 'claim').length === 1, '命题那条只记一次(不重复)');
  const c = st.nodeBySlug('ref_c'), d = st.nodeBySlug('ref_d');
  ok(!st.edgesOf(c.id).some((e) => e.dst === d.id) && st.edgesOf(c.id).some((e) => e.dst === b.id && e.rel === 'refines'), 'ref_c 断了 → ref_d, 连上 → ref_b');
  const del = r.deleted[0];
  ok(del.slug === 'ref_a' && del.neighbors.sort().join() === 'ref_b,ref_d,ref_e' && del.backlinks.join() === 'ref_c', '删除结果带原邻居和正文反链');
  ok(del.claim_hash === claimHash('ref_a 的命题') && !('claim' in del), '只带命题指纹, 不带原文');
  ok(r.isolated.sort().join() === 'ref_d,ref_e', '删完一条边都不剩的邻居列为孤点');
  st.close();

  console.log('\n[3] 冻结: 标记 · 拦打开 · 来信排队 · 解冻交还');
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'memedit-'));
  dir = path.join(home, '.memory');
  ({ st } = seed(dir)); st.close();
  ok(!freeze.isFrozen(home), '一开始没冻结');
  freeze.mark(home, { name: '小安' });
  ok(freeze.isFrozen(home), '标记后冻结');
  threw = null;
  try { freeze.assertOpen(home); } catch (e) { threw = e; }
  ok(threw && threw.frozen && /小安/.test(threw.message), 'openPersona 那道门拦住并说出是谁');
  const q = freeze.queue(home, { kind: 'peer', from: '老师', text: '在吗' });
  ok(q.ok && q.queued && !q.delivered && /小安/.test(q.note), '人格来信排队, 回发件方「稍后送达」');
  freeze.queue(home, { kind: 'poke', from: 'cron.py', text: '跑完了' });

  console.log('\n[4] memory-edit-ipc: 进入 → 执行(先备份)→ 退出');
  const calls = [];
  let reopenFails = false;
  edit.init({
    closeForEdit: async (h) => { calls.push(['close', h]); return { ok: true }; },
    reopen: (h) => { calls.push(['reopen', h]); if (reopenFails) throw new Error('boom'); return { sid: h }; },
    submit: async (_s, text, o) => { calls.push(['submit', text, o]); },
    broadcast: (ch, d) => calls.push(['broadcast', ch, d.frozen]),
    cfg: require('./config-loader'),
  });
  ok((await edit.beginHandler({ homeDir: home })).already === true, '已经冻结的再进一次不重复下线');
  ok(edit.applyHandler({ homeDir: home, ops: [] }).error === 'no_ops', '空清单不执行');
  const ar = edit.applyHandler({ homeDir: home, ops: [{ op: 'delete', slug: 'ref_a' }, { op: 'update', slug: 'ref_b', set: { keywords: 'k1 k2' } }] });
  ok(ar.ok && ar.deleted.join() === 'ref_a' && ar.updated.join() === 'ref_b', '执行成功');
  const baks = edit.backupsHandler({ homeDir: home }).backups;
  ok(baks.length === 1 && baks[0].name === ar.backup && baks[0].size > 0, '执行前整库备了一份');
  const bakDb = new (require('node-sqlite3-wasm').Database)(path.join(dir, 'backups', ar.backup), { readOnly: true });
  ok(!!bakDb.get("SELECT 1 AS x FROM nodes WHERE slug = 'ref_a'"), '备份里还有删之前的 ref_a');
  bakDb.close();
  ok(fs.readFileSync(path.join(dir, 'deletions.jsonl'), 'utf8').includes('"slug":"ref_a"'), '删除记录落盘');
  ok(edit.backupDeleteHandler({ homeDir: home, name: '../memory.v2.db' }).error === 'bad_name', '删备份不许借名字走出备份目录');
  // 12-15 review M3: the reopen fails -> stay frozen, the queue is still on disk, try again later
  reopenFails = true;
  const bad = await edit.endHandler({ homeDir: home });
  ok(!bad.ok && freeze.isFrozen(home) && fs.existsSync(path.join(dir, freeze.INBOX)), '重开失败: 保持冻结, 排队来信还在');
  reopenFails = false;
  const er = await edit.endHandler({ homeDir: home });
  ok(er.ok && er.repaired && er.queued === 2, '退出: 有修复说明, 交还 2 条排队来信');
  ok(!freeze.isFrozen(home), '退出后解冻');
  const subs = calls.filter((x) => x[0] === 'submit');
  ok(subs.length === 3 && /deleted these entries/.test(subs[0][1]) && /ref_a/.test(subs[0][1]), '第一条送的是修复说明, 点名删了 ref_a');
  ok(/ref_d|ref_e/.test(subs[0][1]) && /ref_c → \[\[ref_a\]\]/.test(subs[0][1]), '修复说明列出孤点和正文断链');
  ok(/老师/.test(subs[1][1]) && /在吗/.test(subs[1][1]) && /cron\.py/.test(subs[2][1]), '然后按顺序送排队的来信');
  ok(calls.some((x) => x[0] === 'reopen'), '退出时把人格重新打开');
  ok(!fs.existsSync(path.join(dir, freeze.INBOX)), '排队文件清掉了');

  console.log('\n[5] Q10: 撞已删比对');
  ok(deletedMatch(dir, { slug: 'ref_a' }).slug === 'ref_a', '同 slug 认得出');
  ok(deletedMatch(dir, { slug: 'other', claim: '  REF_A   的命题 ' }).slug === 'ref_a', '命题指纹相同(大小写空白不同)也认得出');
  ok(deletedMatch(dir, { slug: 'other', claim: '别的' }) === null, '不相干的不报');

  fs.rmSync(home, { recursive: true, force: true });
  console.log(`\n${fail ? '❌' : '✅'} test-memory-edit: ${pass} 过 / ${fail} 败`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
