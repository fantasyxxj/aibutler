#!/usr/bin/env node
// test-recall-pointers.js — 常驻教材里每句 memory_query "..." 都是一条承诺: 照它查就能查到东西。
//
// 用法: node test-recall-pointers.js
// 每次跑都在 /tmp 建全新空库, 灌进出厂知识包, 不碰任何真实记忆库。
//
// 为什么要有这一层(2026-08-20 实撞):
//   presentation.md 教「memory_query "画图 svg 可点 动画"」, 但真按这句查, 讲动画怎么写的那条
//   进不了 top-K —— 被几条同族的开发史(消毒器 bug 修复记录)挤掉了。于是 AI 查了一遍发现没有,
//   转头去翻源码。整个过程**完全静默**: 没有报错, 库里也确实有那条知识, 只是拿不到。
//
//   指路词是写的时候看着合理, 然后随着库长大慢慢失效的。这正是门禁该守的形状。

const fs = require('fs');
const path = require('path');
const { MemoryGraphV2 } = require('../core/memory-v2');

const DIR = '/tmp/test-recall-pointers';
fs.rmSync(DIR, { recursive: true, force: true });

let pass = 0; const fails = [];
const ok = (c, m, detail = '') => {
  if (c) { pass++; console.log(`  ✓ ${m}`); }
  else { fails.push(m); console.log(`  ✗ ${m}${detail ? `\n      ${detail}` : ''}`); }
};

// —— 灌出厂知识包(个人版人格装完机手里就是这两包: 核心 + 个人版通用) ——
const KDIR = path.join(__dirname, '../core/config/onboarding/knowledge');
const core = JSON.parse(fs.readFileSync(path.join(KDIR, 'leaf_core.json'), 'utf8'));
const pack = { version: core.version, items: [...core.items, ...JSON.parse(fs.readFileSync(path.join(KDIR, 'personal_common.json'), 'utf8')).items] };
const g = new MemoryGraphV2(DIR);
g.actor = 'gate';
for (const it of pack.items) {
  // force: 与 factory-sync 的真实灌入路径口径一致 —— 出厂包整批搬运不吃体积闸。
  // 不给的话这里会因为包里几条超闸的存量欠账整个崩掉, 而这个门禁要验的是【指路词捞不捞得到】,
  // 不是包的体积(那个由 test-onboarding 的存量豁免名单守着)。
  g.upsert({ slug: it.slug, title: it.title || it.slug, type: it.type || 'reference',
    importance: it.importance || 'med', claim: it.claim || it.slug,
    keywords: it.keywords || '', body: it.body || '', force: true });
}
console.log(`[灌入] 出厂条目 ${pack.items.length} 条 (pack v${pack.version})\n`);

// —— 每句指路词, 期望它能捞到哪一族 ——
// slug 正则 = 这一族的核心知识。指路词至少要在 top-K 里带出 min 条来, 否则等于指了个空地方。
const K = 8;
const POINTERS = [
  { q: 'chart table flowchart comparison file path', fam: /table|chart|formula|math|mermaid|path|absolute/i, min: 2 },
  { q: 'form widget input dropdown slider button', fam: /widget|button|form|slider|input/i, min: 3 },
  { q: 'svg color fill stroke animate clickable', fam: /svg/i, min: 3 },
  // memory_engine.md · persona_skeleton.md: 命题怎么写、沉前查重、正文放什么(12-25 实撞: 照这句查只捞到无关条目)
  { q: 'memory discipline', fam: /claim|dedupe|body|sink_criterion|one_node|link_related|double_brackets/i, min: 3 },
  { q: 'write my own plugin', fam: /write_your_own_plugin/i, min: 1 },
  // memory-tools-v2.js 工具说明里的指路
  // memory_upsert 不再指路: 怎么记全写在它自己的参数说明里(12-28 作者定只留一份标准)
  { q: 'memory_section', fam: /memory_section|claim_is_the_index/i, min: 1 },
  { q: 'memory_write', fam: /memory_write/i, min: 1 },
  { q: 'memory_admin', fam: /memory_admin|arbitrate|link_related|navigation/i, min: 2 },
];

// 常驻文本里写的每句指路词都必须在这张表里 —— 新加一句忘了登记, 或改了措辞忘了改门禁, 都当场红。
// 扫的是 AI 每轮都看得到的地方: 常驻提示 · 人格骨架 · 记忆工具说明。
console.log('[1] 常驻文本里的指路词与本门禁同步');
const SRC = [
  ...fs.readdirSync(path.join(__dirname, '../core/config/prompts')).filter((f) => f.endsWith('.md')).map((f) => `core/config/prompts/${f}`),
  'core/config/main/persona_skeleton.md', 'core/memory-tools-v2.js', 'core/config/main/memory_tool_text.json',
];
// .json(记忆工具说明已从代码搬进 main/memory_tool_text.json)按解析后的字符串值扫, 不扫转义过的原文
const textOf = (f) => { const raw = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  if (!f.endsWith('.json')) return raw; const out = []; (function walk(v) { if (typeof v === 'string') out.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); })(JSON.parse(raw)); return out.join('\n'); };
const inDoc = [...new Set(SRC.flatMap((f) => [...textOf(f)
  .matchAll(/(?:memory_query|search)\s*\(?\s*"([^"]+)"/g)].map((m) => m[1])))];
for (const q of inDoc) ok(POINTERS.some((p) => p.q === q), `"${q}" 已登记进门禁`, '常驻文本里有这句, 门禁表里没有 —— 登记它并写明该捞到哪一族');
for (const p of POINTERS) ok(inDoc.includes(p.q), `"${p.q}" 确实写在常驻文本里`, `常驻现有: ${inDoc.join(' / ')}`);

console.log('\n[2] 照着指路词查, 真能查到那一族');
for (const p of POINTERS) {
  const hits = g.query(p.q, { k: K, semantic: false, minTier: 'low' }) || [];
  const fam = hits.filter((h) => p.fam.test(h.slug));
  ok(fam.length >= p.min,
    `"${p.q}" → top-${K} 里有 ${p.min}+ 条同族 (实得 ${fam.length})`,
    `捞到的是: ${hits.map((h) => h.slug).join(', ') || '(空)'}`);
}

// 指路词的意义在于"不用想也能查到该查的东西"。第一条就跑偏, 说明这句词的信号是散的。
console.log('\n[3] 第一条就得是同族 —— 排在后面等于要 AI 自己挑');
for (const p of POINTERS) {
  const hits = g.query(p.q, { k: K, semantic: false, minTier: 'low' }) || [];
  ok(hits.length > 0 && p.fam.test(hits[0].slug),
    `"${p.q}" 的 top-1 是同族`, `top-1 实为: ${hits[0] ? hits[0].slug : '(空)'}`);
}

g.close();
fs.rmSync(DIR, { recursive: true, force: true });

console.log(`\n${fails.length ? '💥' : '✅'} test-recall-pointers: ${pass} 过 / ${fails.length} 败`);
if (fails.length) fails.forEach((f) => console.log(`   - ${f}`));
// 必须显式退出: sqlite-wasm 一直吊着事件循环, 全绿时不退 = 批量跑门禁时这条永远卡到超时被杀,
// 而它自己明明是 10 过 0 败 —— 表现成"红", 排查方向全错。
process.exit(fails.length ? 1 : 0);
