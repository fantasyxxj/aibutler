// test-user-seeds.js — 出厂「用户本人」大类种子的退化(core/memory-v2/user-seeds.js)
// 跑法: node personal/test-user-seeds.js
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { MemoryGraphV2 } = require('../core/memory-v2');
const { isRetiredSeed, SEED_PREFIX, SEED_RETIRE_AT } = require('../core/memory-v2/user-seeds');

let pass = 0, fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-user-seeds-'));
const g = new MemoryGraphV2(dir);
const SEED = SEED_PREFIX + 'diet_health';
g.upsert({ slug: SEED, type: 'reference', is_factory: 1, keywords: '过敏 忌口 饮食', claim: '用户本人的饮食和健康情况记成 user_ 记忆, 新记这一类事实时连到这一条' });
const row = () => ({ id: g.resolve(SEED), slug: SEED });

console.log('\n[1] 同类记忆不到门槛 → 种子照常摆出来');
ok(!isRetiredSeed(g, row()), '没有任何连线');
for (let i = 1; i < SEED_RETIRE_AT; i++) g.upsert({ slug: `user_food_${i}`, type: 'user', claim: `不吃第 ${i} 样东西`, links: [SEED] });
ok(!isRetiredSeed(g, row()), `连着 ${SEED_RETIRE_AT - 1} 条自己的记忆`);

console.log('\n[2] 出厂条目、作废的、自动共现边都不算数');
g.upsert({ slug: 'reference_factory_food', type: 'reference', is_factory: 1, claim: '出厂的饮食说明', links: [SEED] });
g.upsert({ slug: 'user_food_old', type: 'user', claim: '以前不吃香菜', links: [SEED], status: 'superseded' });
g.upsert({ slug: 'user_unrelated', type: 'user', claim: '住在横滨' });
g.store.addEdge(g.resolve('user_unrelated'), g.resolve(SEED), 'co_used', 'engine');
ok(!isRetiredSeed(g, row()), '仍不到门槛');

console.log('\n[3] 第三条自己的记忆手连上来 → 种子退出查询结果');
g.upsert({ slug: 'user_peanut_allergy', type: 'user', claim: '用户对花生过敏', links: [SEED] });
ok(isRetiredSeed(g, row()), `连着 ${SEED_RETIRE_AT} 条 → 退化`);

console.log('\n[4] 不是种子的节点永远不受影响');
ok(!isRetiredSeed(g, { id: g.resolve('user_peanut_allergy'), slug: 'user_peanut_allergy' }), '普通节点');
ok(!isRetiredSeed(g, null), '空行不报错');

console.log('\n[5] 出厂包里确有 6 条种子, 四语齐全');
const pack = JSON.parse(fs.readFileSync(path.join(__dirname, '../core/config/onboarding/knowledge/personal_common.json'), 'utf8'));
const seeds = pack.items.filter((i) => i.slug.startsWith(SEED_PREFIX));
ok(seeds.length === 6, `个人版出厂包种子数 ${seeds.length}`);
ok(seeds.every((s) => ['ja', 'en', 'zh-TW'].every((l) => s.translations && s.translations[l] && s.translations[l].claim)), '每条都有 ja/en/zh-TW');
ok(seeds.every((s) => !/[他她]/.test(s.title + s.claim)), '种子文案不猜用户性别');

console.log('\n[6] 查重不拿种子当重复项');
const tools = fs.readFileSync(path.join(__dirname, '../core/memory-tools-v2.js'), 'utf8');
ok(/kind: 'dedupe'[\s\S]{0,200}SEED_PREFIX/.test(tools), '查重命中先滤掉 reference_user_facts_*');

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${fail ? '❌' : '✅'} test-user-seeds: ${pass} 过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
