'use strict';
// 1.2.0 错题账: 被人纠正一次记一笔, 同一条规矩累计到门槛就升一级力度(① 记着 → ② 递上 → ③ 打回)。
//
// 谁判「这是在纠正我」: 助手。它读对方这句话时本来就看得出是批评, 而且被纠正后本来就会去改写那条规矩
// —— 所以只在 memory_upsert 上多一个 corrected 参数, 不另调模型, 也不拿关键词猜意图。
// 谁记、谁数、谁升级: 程序。助手要是记得住自己错在哪, 一开始就不会犯。
// 账不进记忆图: 批评是一件发生过的事, 不是知识; 当节点存, 同一类批评会堆成一串去挤检索名额。
// 升到 ② 要助手给出「在哪个动作那一刻递上」(工具名:正则), 程序写进人格 hooks.json(core/index-guard.js 热读)。
// ③(12-07): 已挂钩子还被纠正到 redline_at 次 = 递到眼前也没管住, 程序拿同一个触发把它升成红线硬拒
// (core/redline-guard.js), 替代动作就是这条规矩本身。写不出程序判据的规矩(没钩子)停在 ①/②。
const fs = require('fs');
const path = require('path');

const FILE = 'rule-ledger.jsonl';
const HOOKS = 'hooks.json';
const MAX_LINES = 2000;   // 账只增不改; 超了砍掉最老的一半, 免得一个文件越长越慢

function append(dir, entry) {
  const p = path.join(dir, FILE);
  fs.appendFileSync(p, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
  try {
    const lines = fs.readFileSync(p, 'utf8').split('\n').filter(Boolean);
    if (lines.length > MAX_LINES) fs.writeFileSync(p, lines.slice(-Math.floor(MAX_LINES / 2)).join('\n') + '\n');
  } catch (_) { /* 修剪失败不影响记账 */ }
}

function read(dir) {
  try {
    return fs.readFileSync(path.join(dir, FILE), 'utf8').split('\n').filter(Boolean)
      .map((l) => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(Boolean);
  } catch (_) { return []; }
}

// 被纠正的次数。规矩被 arbitrate 换了名(source='renamed', from → slug), 旧名上的账接着算(11-30 e2e deepseek 每纠正一次换一个 slug)
function countFor(dir, slug, seen = new Set(), all = read(dir)) {
  if (seen.has(slug)) return 0;
  seen.add(slug);
  let n = 0;
  for (const e of all) {
    if (e.slug !== slug || e.source === 'gate' || e.source === 'nohook') continue;
    n += e.source === 'renamed' ? countFor(dir, e.from, seen, all) : 1;
  }
  return n;
}

// 最常撞的闸(体检用, 规矩登记表第二步记的 source='gate'): [{ rule, count, models }]
function gateTop(dir, n = 5, sinceDays = 7) {
  const since = Date.now() - sinceDays * 86400e3; const by = new Map();
  for (const e of read(dir)) {
    if (e.source !== 'gate' || Date.parse(e.at) < since) continue;
    const cur = by.get(e.rule) || { rule: e.rule, count: 0, models: new Set() };
    cur.count++; if (e.model) cur.models.add(e.model); by.set(e.rule, cur);
  }
  return [...by.values()].sort((a, b) => b.count - a.count).slice(0, n).map((e) => ({ ...e, models: [...e.models] }));
}

// 最常被纠正的几条(体检用): [{ slug, count, last, what }]
function top(dir, n = 5, sinceDays = 30) {
  const since = Date.now() - sinceDays * 86400e3;
  const by = new Map();
  for (const e of read(dir)) {
    if (e.source === 'gate' || e.source === 'renamed' || e.source === 'nohook' || Date.parse(e.at) < since) continue;   // 闸的命中另算(gateTop), 换名、不挂钩子都不是一次纠正
    const cur = by.get(e.slug) || { slug: e.slug, count: 0, last: '', what: '' };
    cur.count++; cur.last = e.at; cur.what = e.what || cur.what;
    by.set(e.slug, cur);
  }
  return [...by.values()].sort((a, b) => b.count - a.count).slice(0, n);
}

const hookKey = (slug) => `rule_${slug}`;
function readHooks(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir, HOOKS), 'utf8')); } catch (_) { return null; } }
const hookOf = (dir, slug) => ((readHooks(dir) || {}).hooks || []).find((h) => h.key === hookKey(slug)) || null;
const hasHook = (dir, slug) => !!hookOf(dir, slug);
// 助手答过「这条管的是回复本身, 没有工具调用可挂」(hook='none'): 不再催它挂
const saidNoHook = (dir, slug) => read(dir).some((e) => e.slug === slug && e.source === 'nohook');

// trigger 照 index-guard 的写法「工具名[,工具名…]:正则」; 我们自己的工具补 mcp__butler__ 前缀
const FILE_WRITERS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const fullTool = (n) => (/^[a-z][a-z0-9_]*$/.test(n) && !n.includes('__') ? `mcp__butler__${n}` : n);
function normalizeTrigger(t) {
  const i = String(t || '').indexOf(':');
  if (i <= 0) return null;
  const tools = t.slice(0, i).split(',').map((x) => x.trim()).filter(Boolean);
  const pattern = t.slice(i + 1);
  if (!tools.length || !pattern) return null;
  try { new RegExp(pattern); } catch (_) { return null; }
  // 写文件的规矩也要管住 Bash: 11-29 dev 上 deepseek 常用 Bash 跑脚本写插件文件, 只认 Write 的钩子触发不到
  if (tools.some((x) => FILE_WRITERS.has(x)) && !tools.includes('Bash') && !tools.includes('*')) tools.push('Bash');
  return `${tools.map((x) => (x === '*' ? '*' : fullTool(x))).join(',')}:${pattern}`;
}

// 同 key 覆盖。返回写进去的那条, trigger 写不对返回 null
function attachHook(dir, slug, trigger, query) {
  const t = normalizeTrigger(trigger);
  if (!t) return null;
  const cur = readHooks(dir) || { hooks: [] };
  const entry = { key: hookKey(slug), trigger: t, query, from: 'ledger' };
  const hooks = (cur.hooks || []).filter((h) => h.key !== entry.key);
  hooks.push(entry);
  fs.writeFileSync(path.join(dir, HOOKS), JSON.stringify({ ...cur, hooks }, null, 2));
  return entry;
}

// memory_upsert 存成之后调: 有 corrected 记一笔, 到门槛请助手给出触发; 有 hook 就挂上。返回附在回执后的文字。
// conf = main/memory_ledger.json, render = cfg.render(文案键, 变量)
// redline = { has(): 这条已是红线, set(trigger): 升成红线 } —— 图在调用方手里(memory-tools-v2.js ledgerNote)
function afterUpsert({ dir, a, r, model, conf, render, keywords, redline }) {
  if (!conf || conf.enabled === false || !dir) return '';
  let out = '';
  const at = conf.escalate_at || 2;
  if (a.corrected && String(a.corrected).trim()) {
    append(dir, { slug: r.slug, what: String(a.corrected).trim().slice(0, 200), model: model || '' });
  }
  const n = countFor(dir, r.slug);
  // 升级由账上的次数定, 不由助手定: 11-29 dev 上 deepseek 在教规矩那一轮就主动挂钩子, 等于跳过了「先记着, 反复犯才递上」
  // 规矩管的是回复内容(措辞 · 按钮 · 格式), 不经过任何工具调用: 钩子没处挂(11-30 e2e 回执催挂后模型去试红线、翻插件目录)
  if (a.hook && /^none$/i.test(String(a.hook).trim())) {
    if (!saidNoHook(dir, r.slug)) append(dir, { slug: r.slug, source: 'nohook', model: model || '' });
    out += `\n\n${render('main/rule_ledger_no_hook', { slug: r.slug })}`;
  } else if (a.hook) {
    if (n < at) out += `\n\n${render('main/rule_ledger_hook_early', { slug: r.slug, count: n, at })}`;
    else {
      const h = attachHook(dir, r.slug, a.hook, keywords || r.slug);
      out += `\n\n${render(h ? 'main/rule_ledger_hooked' : 'main/rule_ledger_bad_hook', { slug: r.slug, trigger: h ? h.trigger : a.hook })}`;
    }
  } else if (a.corrected && n >= at && !hasHook(dir, r.slug) && !saidNoHook(dir, r.slug)) {
    out += `\n\n${render('main/rule_ledger_escalate', { slug: r.slug, count: n })}`;
  } else if (a.corrected && conf.redline_at && n >= conf.redline_at && redline && hasHook(dir, r.slug) && !redline.has()) {
    const h = hookOf(dir, r.slug);
    try { redline.set(h.trigger); out += `\n\n${render('main/rule_ledger_redlined', { slug: r.slug, count: n, trigger: h.trigger })}`; }
    catch (e) { console.error('[rule-ledger] 升红线失败:', e && e.message); }
  }
  return out;
}

module.exports = { append, read, countFor, top, gateTop, hasHook, hookOf, saidNoHook, attachHook, normalizeTrigger, hookKey, afterUpsert, FILE };
