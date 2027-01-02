// test-compact-policy.js — 清空策略分层(12-31): 安装包 → 服务器 default → 服务器厂家 → 服务器型号 → 人格自设,
// 每档 { at, level, idleMin?, everyMin? } 生效到 compact-gate; 服务器表的 compact 段经 model-windows-remote 读进来。
'use strict';
const CT = require('../core/compact-templates');
const { compactGate } = require('../core/compact-gate');
const mw = require('../core/model-windows-remote');

let pass = 0, fail = 0;
const t = (name, ok, extra = '') => { if (ok) { pass++; console.log(`  ✅ ${name}${extra ? ' · ' + extra : ''}`); } else { fail++; console.error(`  ❌ ${name}${extra ? ' · ' + extra : ''}`); } };
const clearOf = (rows) => (rows.find((r) => r.level === 'clear') || {}).tok;

console.log('\n[1] 服务器表没拉到: 跟 1.3.10 一样(比例 15/30/45/80 + GPT 26 万价格线)');
CT.setRemote(() => null);
const base = CT.computeTiers('claude-opus-5-5', 1000000);
t('claude 1M: 四档 150k/300k/450k/800k', JSON.stringify(base.map((r) => r.tok)) === '[150000,300000,450000,800000]', JSON.stringify(base));
const gpt = CT.computeTiers('chatgpt/gpt-6.1-sol', 922000);
t('gpt: clear 压到 26 万, 提醒档等比缩', clearOf(gpt) === 260000 && gpt[0].tok === 48750, JSON.stringify(gpt));
t('gpt 默认闲置 25 分钟清空, claude 0', CT.idleClearMinFor({ model: 'gpt-6.1-sol' }) === 25 && CT.idleClearMinFor({ model: 'claude-opus-5-5' }) === 0);

console.log('\n[2] 服务器三层按 默认 → 厂家 → 型号 叠, 每层只盖它写了的字段');
const layers = { default: { tiers: [{ at: 0.2, level: 'soft' }, { at: 0.7, level: 'clear' }] },
  vendor: { clearTok: 150000, idleClearMin: 10 }, model: { idleClearMin: 5 } };
CT.setRemote((m) => (m.startsWith('grok') ? layers : { default: layers.default, vendor: null, model: null }));
const c1 = CT.computeTiers('claude-opus-5-5', 1000000);
t('默认层换了档位: 200k soft · 700k clear', JSON.stringify(c1) === JSON.stringify([{ tok: 200000, level: 'soft' }, { tok: 700000, level: 'clear' }]), JSON.stringify(c1));
const g1 = CT.computeTiers('grok-5', 2000000);
t('厂家层 clearTok 15 万压住 clear, soft 按 0.2/0.7 等比缩', clearOf(g1) === 150000 && g1[0].tok === Math.round(150000 / 0.7 * 0.2), JSON.stringify(g1));
t('型号层 idleClearMin 5 盖过厂家层 10', CT.idleClearMinFor({ model: 'grok-5' }) === 5);
t('人格自设 idleClearMin 0 盖过服务器(=关)', CT.idleClearMinFor({ model: 'grok-5', idleClearMin: 0 }) === 0);
CT.setRemote(() => ({ default: { tiers: [{ at: 0.5, level: 'soft' }] } }));
t('服务器给的档位表不合法(没有 clear)就不采用', JSON.stringify(CT.computeTiers('claude-opus-5-5', 1000000).map((r) => r.tok)) === '[150000,300000,450000,800000]');

console.log('\n[3] 人格自设: 比例写法跟着窗口走, token 写法是死数');
CT.setRemote(() => null);
const ratio = [{ at: 0.1, level: 'soft' }, { at: 0.5, level: 'clear' }];
t('比例档 200k 窗口 → 20k / 100k', JSON.stringify(CT.tiersFor({ compactTiers: ratio }, 200000).map((r) => r.tok)) === '[20000,100000]');
t('同一份换到 1M 窗口 → 100k / 500k', JSON.stringify(CT.tiersFor({ compactTiers: ratio }, 1000000).map((r) => r.tok)) === '[100000,500000]');
t('旧写法 {tok} 照认', clearOf(CT.tiersFor({ compactTiers: [{ tok: 90000, level: 'clear' }] }, 1000000)) === 90000);
t('有 compactTemplate 标记的旧抄本不认, 走现算', clearOf(CT.tiersFor({ model: 'claude-opus-5-5', compactTemplate: 'grok', compactTiers: [{ tok: 190000, level: 'clear' }] }, 1000000)) === 800000);

console.log('\n[4] 档位表校验');
t('没有 clear → 不合法', !!CT.tiersProblem([{ at: 0.3, level: 'soft' }]));
t('clear 不是最高(同单位) → 不合法', !!CT.tiersProblem([{ at: 0.3, level: 'clear' }, { at: 0.5, level: 'soft' }]));
t('混写比例和 token 不比高低', CT.tiersProblem([{ at: 0.3, level: 'soft' }, { at: 90000, level: 'clear' }]) === null);
t('token 写小数 → 不合法', !!CT.tiersProblem([{ at: 1.5, level: 'clear' }]));
t('idleMin 负数 → 不合法', !!CT.tiersProblem([{ at: 0.8, level: 'clear', idleMin: -1 }]));
t('规整后按 at 升序', JSON.stringify(CT.normalizeTiers([{ at: 0.8, level: 'clear' }, { tok: 0.2, level: 'soft' }]).map((r) => r.at)) === '[0.2,0.8]');

console.log('\n[5] 每档自己的 idleMin / everyMin 生效到 compact-gate');
const rows = CT.tiersFor({ compactTiers: [{ at: 0.1, level: 'soft', everyMin: 60 }, { at: 0.3, level: 'urgent', idleMin: 3 }, { at: 0.5, level: 'clear', idleMin: 2 }] }, 1000000);
const gSoft = compactGate(150000, rows), gUrg = compactGate(350000, rows), gClr = compactGate(600000, rows);
t('soft 提醒间隔 60 分钟', gSoft.nudgeIntervalMs === 3600000, JSON.stringify(gSoft));
t('urgent 等闲 3 分钟(默认是 0)', gUrg.idleMin === 3, JSON.stringify(gUrg));
t('clear 等闲 2 分钟(默认 0 = 不等)', gClr.clear && gClr.idleMin === 2, JSON.stringify(gClr));
const plain = compactGate(350000, CT.tiersFor({ compactTiers: [{ at: 0.3, level: 'urgent' }, { at: 0.5, level: 'clear' }] }, 1000000));
t('没写就用默认: urgent idleMin 0 · 5 分钟提醒', plain.idleMin === 0 && plain.nudgeIntervalMs === 300000);

console.log('\n[6] 服务器表的 compact 段经 model-windows-remote 读进来');
CT.setRemote(null);   // 回到默认: 问 model-windows-remote
const raw = { updated: '2026-12-31', models: { 'gpt-6.1-sol': { input: 922000, compact: { clearTok: 200000 } } },
  compact: { default: { tiers: [{ at: 0.2, level: 'soft' }, { at: 0.8, level: 'clear' }] }, vendors: [{ match: '^gpt', clearTok: 260000, idleClearMin: 20 }] } };
const cleaned = mw.clean(raw);
t('clean 保留 compact 段', cleaned && cleaned.compact && cleaned.compact.vendors.length === 1);
const fs = require('fs'), os = require('os'), path = require('path');
const cache = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'butler-compact-policy-')), 'model-windows.json');
fs.writeFileSync(cache, JSON.stringify(raw));
mw.init({ cacheFile: cache });
const L = mw.compactLayers('chatgpt/gpt-6.1-sol');
t('compactLayers 拿到三层', L && L.default && L.vendor && L.vendor.clearTok === 260000 && L.model && L.model.clearTok === 200000, JSON.stringify(L));
const viaSite = CT.computeTiers('chatgpt/gpt-6.1-sol', 922000);
t('型号层 20 万盖过厂家层 26 万, soft 按 0.2 等比', clearOf(viaSite) === 200000 && viaSite[0].tok === 50000, JSON.stringify(viaSite));
t('厂家层闲置 20 分钟', CT.idleClearMinFor({ model: 'chatgpt/gpt-6.1-sol' }) === 20);
t('没收录的型号只吃默认层', JSON.stringify(CT.computeTiers('claude-opus-5-5', 1000000).map((r) => r.tok)) === '[200000,800000]');

console.log(`\n${fail ? '❌' : '✅'} test-compact-policy: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
