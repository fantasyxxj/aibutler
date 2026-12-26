// test-log-windows.js — the two record windows opened from a persona card (personal/log-windows.js): MCP log (filters · paging ·
// day files · 30-day pruning) and chat log (paging back by timestamp · keyword search with context). Plain node, no Electron.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'logwin-data-'));
process.env.BUTLER_DATA_DIR = DATA;
require('./host-wiring');
const registry = require('../core/registry');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'logwin-p-'));
registry.ensureEntry(home, { name: 'LogP' });
const Q = require('./mcp-questions');
const W = require('./log-windows');
const store = require('../core/chat-store');
const mem = require('../core/persona').resolveMemoryDir(home);

let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };

console.log('\n[1] MCP 记录: 按天一个文件 · 筛选 · 翻页');
const ids = [];
for (let i = 0; i < 120; i++) {
  const r = Q.create(mem, { question: `问题 ${i}${i % 10 === 0 ? ' 咖啡' : ''}`, from: i % 3 === 0 ? 'CRM' : 'Calendar' });
  ids.push(r.id);
  if (i % 2 === 0) Q.answer(mem, r.id, `回答 ${i}`);
}
const files = fs.readdirSync(path.join(mem, Q.DIR));
ok(files.length === 1 && /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(files[0]), `120 个问题写进同一天的一个文件 (${files.join(',')})`);
ok(Q.get(mem, ids[4]).answer === '回答 4' && Q.get(mem, ids[5]).status === 'pending', '按编号取: 答了的带回答, 没答的 pending');
let p1 = W.mcpQuery({ homeDir: home });
ok(p1.ok && p1.items.length === 50 && p1.more && p1.name === 'LogP', '第一页 50 条, 还有更多');
ok(p1.froms.join() === 'CRM,Calendar'.split(',').sort().join(), `程序清单: ${p1.froms}`);
const p2 = W.mcpQuery({ homeDir: home, after: p1.items[49].id });
const p3 = W.mcpQuery({ homeDir: home, after: p2.items[49].id });
const seen = [...p1.items, ...p2.items, ...p3.items].map((r) => r.id);
ok(!p2.froms && p3.items.length === 20 && !p3.more, '翻三页: 50 + 50 + 20, 第二页起不再带程序清单');
ok(seen.length === 120 && new Set(seen).size === 120 && seen.slice().sort().reverse().join() === [...ids].sort().reverse().join(), '三页拼起来正好 120 个, 不漏不重(同一毫秒进来的也一样)');
ok(W.mcpQuery({ homeDir: home, from: 'CRM' }).items.every((r) => r.from === 'CRM'), '按程序筛');
ok(W.mcpQuery({ homeDir: home, status: 'pending' }).items.every((r) => r.status === 'pending'), '只看还没回答的');
const kw = W.mcpQuery({ homeDir: home, q: '咖啡' });
ok(kw.items.length === 12 && !kw.more, `搜关键词: 12 条 (${kw.items.length})`);
ok(W.mcpQuery({ homeDir: home, day: '2000-01-01' }).items.length === 0, '选一天没有记录 → 空');

console.log('\n[2] 过期清理: 只留 30 天');
const old = path.join(mem, Q.DIR, '2000-01-01.jsonl');
fs.writeFileSync(old, JSON.stringify({ t: 'ask', id: 'q20000101-000000-aaaa', from: 'X', question: '老的', at: 946652400000 }) + '\n');
ok(W.mcpQuery({ homeDir: home, q: '老的' }).items.length === 1, '老文件在时查得到');
Q.create(mem, { question: '触发清理' });
ok(!fs.existsSync(old), '再有新问题进来时, 30 天前的那天整个删掉');

console.log('\n[3] 聊天记录: 往前翻页 · 跳日期 · 搜索');
const hist = path.join(mem, 'history');
const t0 = new Date(2026, 11, 10, 9, 0).getTime();
const msgs = [];
for (let i = 0; i < 250; i++) msgs.push({ ts: t0 + i * 60000 + (i >= 200 ? 24 * 3600 * 1000 : 0), role: i % 2 ? 'assistant' : 'user', text: `第 ${i} 句${i === 77 ? ' 发版' : ''}` });
store.appendHistory(hist, msgs);
let c1 = W.chatPage({ homeDir: home, limit: 100 });
ok(c1.ok && c1.msgs.length === 100 && c1.more && c1.msgs[99].text === '第 249 句', '打开: 最新 100 条, 正序, 还有更早的');
const c2 = W.chatPage({ homeDir: home, before: c1.msgs[0].ts, limit: 100 });
ok(c2.msgs.length === 100 && c2.msgs[99].text === '第 149 句' && c2.more, '往前翻 100 条, 接得上');
const c3 = W.chatPage({ homeDir: home, before: c2.msgs[0].ts, limit: 100 });
ok(c3.msgs.length === 50 && !c3.more && c3.msgs[0].text === '第 0 句', '翻到头: 剩 50 条, 没有更早的了');
const jump = W.chatPage({ homeDir: home, before: new Date(2026, 11, 11).getTime(), limit: 100 });
ok(jump.msgs[jump.msgs.length - 1].text === '第 199 句', '跳到 12-10: 从那天最后一句往前');
const s = W.chatSearch({ homeDir: home, q: '发版' });
ok(s.total === 1 && s.hits[0].text.includes('第 77 句') && s.hits[0].prev.text === '第 76 句' && s.hits[0].next.text === '第 78 句', '搜索: 命中带前后一句');

console.log(`\n${pass} passed, ${fail} failed`);
for (const d of [DATA, home]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) {} }
process.exit(fail ? 1 : 0);
