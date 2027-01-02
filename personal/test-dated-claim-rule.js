// 「命题带日期该改」只管 user / feedback 主记忆(12-31 新记法): reference(某天发生的事)和 project(到期日)的命题本该带日期,
// 时间线条目「日期 · 内容」的日期就是命题本身。四处用同一个判据: 体检 doctor · 标用过时的点名(browse.js) ·
// 醒来派的命题卫生功课(wake.js) · 它的计数(store-v2/ops.js claimHygiene)。
'use strict';
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Butler } = require('../core/agent');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'datedrule-'));
const b = new Butler(home, { name: '日期判据' });
const g = b.memory, st = g.store;

st.upsertNode({ slug: 'user_dated', type: 'user', claim: '林悦 2026-12-20 起在杭州读研', use_count: 9 });
st.upsertNode({ slug: 'feedback_dated', type: 'feedback', claim: '2026-12-01 起回复一律用中文', use_count: 9 });
st.upsertNode({ slug: 'reference_event', type: 'reference', claim: '2026-12-26 林悦通过了开题答辩', use_count: 9 });
st.upsertNode({ slug: 'project_due', type: 'project', claim: '支付系统上线, 2027-01-01 交付', exit_criteria: '上线', use_count: 9 });
st.upsertNode({ slug: 'user_plain', type: 'user', claim: '林悦学建筑', use_count: 9 });

console.log('\n[体检]');
const p = (g.doctor().problems || []).find((x) => x.kind === 'claim line contains a date');
ok(p && p.sample.includes('user_dated') && p.sample.includes('feedback_dated'), 'user / feedback 带日期的被圈出');
ok(p && !p.sample.includes('reference_event') && !p.sample.includes('project_due'), 'reference 事件和 project 到期日不圈');

console.log('\n[标用过时的点名]');
const t = g.touch(['user_dated', 'reference_event', 'project_due', 'user_plain']);
const dirty = (s) => ((t.find((x) => x.slug === s) || {}).dirty || []).some((d) => /date/.test(d));
ok(dirty('user_dated'), 'user 带日期: 点名');
ok(!dirty('reference_event') && !dirty('project_due'), 'reference / project: 不点');
ok(!dirty('user_plain'), '没日期的 user: 不点');

console.log('\n[命题卫生计数]');
const hy = st.claimHygiene();
ok(hy.dated === 2 && hy.datedHot === 2, `只数 user / feedback(得到 dated=${hy.dated} datedHot=${hy.datedHot}, 要 2/2)`);

try { fs.rmSync(home, { recursive: true, force: true }); } catch (_) {}
console.log(`\n结果: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
