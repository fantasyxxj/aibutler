'use strict';
// test-memory-dir-migrate.js — 人格记忆从 <人格目录>/.claude/memory 挪到 <人格目录>/.memory(core/persona.js migrateLegacyMemory)。
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const persona = require('../core/persona');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'memmig-'));
const mk = (name, files) => {
  const h = path.join(root, name);
  for (const [rel, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(h, rel)), { recursive: true }); fs.writeFileSync(path.join(h, rel), body); }
  return h;
};
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const log = console.log; console.log = (...a) => { if (!String(a[0]).startsWith('[memory]')) log(...a); }; console.warn = () => {};

t('旧位置整目录挪到 .memory, 空了的 .claude 删掉', () => {
  const h = mk('a', { '.claude/memory/MEMORY.md': 'm', '.claude/memory/memory.v2.db': 'db', '.claude/memory/sub/x.txt': 'x' });
  assert.strictEqual(persona.resolveMemoryDir(h), path.join(h, '.memory'));
  assert.strictEqual(fs.readFileSync(path.join(h, '.memory/memory.v2.db'), 'utf8'), 'db');
  assert.ok(fs.existsSync(path.join(h, '.memory/sub/x.txt')));
  assert.ok(!fs.existsSync(path.join(h, '.claude')));
});
t('.claude 里别的东西(settings.json · skills)原样留着', () => {
  const h = mk('b', { '.claude/memory/MEMORY.md': 'm', '.claude/settings.json': '{}', '.claude/skills/s/SKILL.md': 's' });
  assert.strictEqual(persona.resolveMemoryDir(h), path.join(h, '.memory'));
  assert.ok(fs.existsSync(path.join(h, '.claude/settings.json')) && fs.existsSync(path.join(h, '.claude/skills/s/SKILL.md')));
  assert.ok(!fs.existsSync(path.join(h, '.claude/memory')));
});
t('新位置已有 → 不动旧的, 用新的', () => {
  const h = mk('c', { '.claude/memory/MEMORY.md': 'old', '.memory/MEMORY.md': 'new' });
  assert.strictEqual(persona.resolveMemoryDir(h), path.join(h, '.memory'));
  assert.strictEqual(fs.readFileSync(path.join(h, '.claude/memory/MEMORY.md'), 'utf8'), 'old');
});
t('git 仓里的人格不挪, 继续用 .claude/memory', () => {
  const h = mk('d', { '.claude/memory/MEMORY.md': 'm', '.git/HEAD': 'ref' });
  assert.strictEqual(persona.resolveMemoryDir(h), path.join(h, '.claude/memory'));
  assert.ok(!fs.existsSync(path.join(h, '.memory')));
});
t('git 仓的子目录也不挪', () => {
  mk('g', { '.git/HEAD': 'ref' }); const h = mk('g/sub', { '.claude/memory/MEMORY.md': 'm' });
  assert.strictEqual(persona.resolveMemoryDir(h), path.join(h, '.claude/memory'));
});
t('新人格默认 .memory, 不建 .claude', () => {
  const h = path.join(root, 'e'); fs.mkdirSync(h);
  const d = persona.resolveMemoryDir(h); persona.ensureMemory(d, 'x');
  assert.strictEqual(d, path.join(h, '.memory')); assert.ok(!fs.existsSync(path.join(h, '.claude')));
});
t('显式覆盖不迁移', () => {
  const h = mk('f', { '.claude/memory/MEMORY.md': 'm' });
  assert.strictEqual(persona.resolveMemoryDir(h, 'mem2'), path.join(h, 'mem2'));
  assert.ok(fs.existsSync(path.join(h, '.claude/memory/MEMORY.md')));
});
fs.rmSync(root, { recursive: true, force: true });
console.log = log; console.log(`memory-dir-migrate: ${n} passed`);
