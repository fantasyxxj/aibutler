#!/usr/bin/env node
// test-persona-stream.js — 人格导出的流式分卷与选择范围(persona-stream.js + persona-transfer.js 的范围划分)。
// 由来: 12-16 作者实机「导出人格卡死、闪退」—— 旧路在主进程同步读、拼、压整包。作者同晚定的口径:
//   ① 记忆和人格本身固定导出, 其他第一层资料由用户勾, 默认不勾
//   ② 总量不设上限, 只限单个输出文件: 写满一卷换下一卷
//   ③ 导入选任意一卷都行; 缺卷要说清楚, 且不留半个人格目录
//   ④ 旧的 /2 包照样能导入
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const crypto = require('crypto');
const T = require('./persona-transfer');
const S = require('./persona-stream');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ✓ ${m}`); } else { fail++; console.log(`  ✗ ${m}`); } };
const rejects = async (p, re, m) => {
  try { await p; fail++; console.log(`  ✗ ${m} (没抛错)`); }
  catch (e) { if (!re || re.test(e.message)) { pass++; console.log(`  ✓ ${m}`); } else { fail++; console.log(`  ✗ ${m} — 抛的是: ${e.message}`); } }
};

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'persona-stream-test-'));
const HOME = path.join(TMP, 'home');
const mk = (rel, content) => { const a = path.join(HOME, rel); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, content); };
mk('.memory/MEMORY.md', '# 索引');
mk('.memory/persona.md', '我是测试');
mk('.memory/backups/old.bin', crypto.randomBytes(150000));
mk('.memory/memory.v2.db', 'DB');
mk('schedule.json', '{}');
mk('.session.json', '逐字对话');
mk('work/big.bin', crypto.randomBytes(400000));
mk('docs/readme.md', 'hello');
mk('loose.txt', 'loose');
mk('node_modules/x/index.js', 'x');
const MEM_REL = '.memory/memory.export.json';
const EXTRA = { [MEM_REL]: Buffer.from('{"nodes":[],"edges":[],"pinned":[],"redlines":[]}') };
const ENTRY = { name: '测试人格', plugins: { tg: { bot_token: 'SECRET-TOKEN-123' } } };

(async () => {
  console.log('\n[选择窗: 固定项与可选项]');
  const ch = T.exportChoices(HOME);
  ok(ch.core.includes('.memory') && ch.core.includes('schedule.json'), `记忆目录和根目录人格文件固定导出 (${ch.core.join(', ')})`);
  const names = ch.optional.map((o) => o.name);
  ok(names.includes('work') && names.includes('docs') && names.includes('loose.txt'), `其他第一层目录和文件都给勾 (${names.join(', ')})`);
  ok(!names.includes('.memory') && !names.includes('node_modules') && !names.includes('.session.json'), '固定项和本来就不进包的不出现在可选里');
  ok(names.indexOf('docs') < names.indexOf('loose.txt'), '目录排在文件前面');
  {
    const legacy = path.join(TMP, 'legacy');
    fs.mkdirSync(path.join(legacy, '.claude/memory'), { recursive: true });
    fs.mkdirSync(path.join(legacy, '.claude/projects'), { recursive: true });
    fs.writeFileSync(path.join(legacy, '.claude/memory/MEMORY.md'), 'm');
    fs.writeFileSync(path.join(legacy, '.claude/projects/s.jsonl'), 'session');
    const c2 = T.exportChoices(legacy);
    ok(c2.core.includes('.claude/memory') && c2.optional.some((o) => o.name === '.claude'), '记忆在 .claude/memory 时: 记忆固定, .claude 其余部分照样给勾');
    const only = T.collectFiles(legacy, { core: c2.core, picked: [] }).map((f) => f.path);
    ok(only.includes('.claude/memory/MEMORY.md') && !only.includes('.claude/projects/s.jsonl'), '没勾 .claude 时只带记忆那一支');
  }
  ok(await S.entrySize(path.join(HOME, 'work')) === 400000, '体积按导出规则算(work = 400000 字节)');
  ok(await S.entrySize(path.join(HOME, '.memory')) === fs.statSync(path.join(HOME, '.memory/backups/old.bin')).size + Buffer.byteLength('# 索引') + Buffer.byteLength('我是测试'),
    '记忆目录体积不含库文件(库不进包, 走记录清单)');

  console.log('\n[流式分卷导出: 只带固定项 + 勾的]');
  const OUT = path.join(TMP, 'out', '测试人格.butlerpersona');
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(S.volumeName(OUT, 9), 'stale');   // 不连续的旧卷不影响
  fs.writeFileSync(S.volumeName(OUT, 2), 'stale');   // 同名旧导出的第 2 卷必须被清掉
  const include = { core: T.coreRels(HOME), picked: ['work'] };
  let last = null;
  const r = await S.packToVolumes(HOME, ENTRY, OUT, { extraFiles: EXTRA, include, volumeSize: 100000, butlerVersion: 't', onProgress: (p) => { last = p; } });
  ok(r.paths.length > 1 && r.paths[0] === OUT && /\.part2\.butlerpersona$/.test(r.paths[1]), `写满一卷换下一卷 (${r.paths.length} 卷)`);
  ok(r.paths.slice(0, -1).every((p) => fs.statSync(p).size === 100000), '除最后一卷外每卷正好写满');
  ok(last && last.done === last.total && last.total > 400000, '进度报到 100%');
  const bytes = Buffer.concat(r.paths.map((p) => fs.readFileSync(p)));
  ok(!zlib.gunzipSync(bytes).includes('SECRET-TOKEN-123'), '🔴 凭据不在包里');

  console.log('\n[导入: 选任意一卷都行, 内容一字不差]');
  const DST = path.join(TMP, 'dst');
  const u = await S.unpackFromVolumes(r.paths[1], { resolveTarget: (h) => { ok(h.persona.name === '测试人格', '先拿到头部再决定落在哪'); return DST; } });
  ok(u.volumes === r.paths.length, '自动找齐所有卷');
  ok(u.header.format === T.FORMAT, '格式号是 /3');
  ok(fs.readFileSync(path.join(DST, 'work/big.bin')).equals(fs.readFileSync(path.join(HOME, 'work/big.bin'))), '勾选的大文件一字不差');
  ok(fs.existsSync(path.join(DST, MEM_REL)) && fs.existsSync(path.join(DST, 'schedule.json')), '记录清单和固定文件都在');
  ok(!fs.existsSync(path.join(DST, 'docs')) && !fs.existsSync(path.join(DST, 'loose.txt')), '没勾的不带');
  ok(!fs.existsSync(path.join(DST, '.session.json')) && !fs.existsSync(path.join(DST, '.memory/memory.v2.db')), '🔴 逐字对话和库文件不带');
  ok(T.readPackage(bytes).files.size === u.files.length, '内存版读包读同一套卷的结果一致');

  console.log('\n[坏包: 失败不留半个人格]');
  await rejects(S.unpackFromVolumes(OUT, { resolveTarget: () => DST }), /非空/, '目标目录非空就拒绝');
  const lastVol = r.paths[r.paths.length - 1];
  const keep = fs.readFileSync(lastVol);
  fs.unlinkSync(lastVol);
  const D2 = path.join(TMP, 'dst2');
  await rejects(S.unpackFromVolumes(OUT, { resolveTarget: () => D2 }), /不完整.*卷/, '🔴 缺最后一卷 → 说清楚包不完整');
  ok(!fs.existsSync(D2), '🔴 失败后新建的目录被清掉');
  fs.writeFileSync(lastVol, keep);
  await rejects(S.unpackFromVolumes(path.join(TMP, 'out', '不存在.butlerpersona'), { resolveTarget: () => D2 }), /找不到/, '第 1 卷不在就说找不到');

  console.log('\n[兼容: 旧 /2 包照样导入]');
  {
    const body = Buffer.from('旧包内容');
    const h = Buffer.from(JSON.stringify({ format: T.FORMAT_V2, persona: { name: '旧人格' }, files: [{ path: 'a.txt', size: body.length }],
      sha256: crypto.createHash('sha256').update(body).digest('hex') }), 'utf8');
    const l = Buffer.alloc(4); l.writeUInt32LE(h.length, 0);
    const v2 = path.join(TMP, 'old.butlerpersona');
    fs.writeFileSync(v2, zlib.gzipSync(Buffer.concat([T.MAGIC, l, h, body])));
    const D3 = path.join(TMP, 'dst3');
    const u3 = await S.unpackFromVolumes(v2, { resolveTarget: () => D3 });
    ok(u3.header.format === T.FORMAT_V2 && fs.readFileSync(path.join(D3, 'a.txt')).equals(body), '/2 包流式导入成功');
  }

  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${fail ? '❌' : '✅'} test-persona-stream: ${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
