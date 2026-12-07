// Grep 不把二进制和被忽略的目录带进对话, 总量封顶(12-02 一次 Grep 扫到浏览器缓存带回 563 万字撑爆上下文)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Grep } from '../dist/node/index.js';

const text = (r) => r.content.map((c) => c.text).join('');
const grep = (cwd, input) => Grep.run(input, { cwd }).then(text);

function repo() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'grep-'));
  fs.mkdirSync(path.join(d, '.git'));
  fs.writeFileSync(path.join(d, '.gitignore'), '# 测试产物\n_test/\n*.log\n!keep.log\n');
  fs.mkdirSync(path.join(d, 'src/sub'), { recursive: true });
  fs.writeFileSync(path.join(d, 'src/a.css'), '.nav-group { color: red }\n');
  fs.mkdirSync(path.join(d, '_test/profile/Cache_Data'), { recursive: true });
  fs.writeFileSync(path.join(d, '_test/profile/Cache_Data/text_cache'), '.nav-group{}\n');
  fs.writeFileSync(path.join(d, 'src/run.log'), 'nav-group\n');
  fs.writeFileSync(path.join(d, 'src/keep.log'), 'nav-group\n');
  // 空字节在 8000 字节之后: 旧判法只看开头, 会当成文字读进来
  fs.writeFileSync(path.join(d, 'src/data_3'), Buffer.concat([Buffer.from('x'.repeat(9000) + ' nav-group '), Buffer.alloc(10), Buffer.from('tail')]));
  fs.writeFileSync(path.join(d, 'src/sub/.gitignore'), 'gen.css\n');
  fs.writeFileSync(path.join(d, 'src/sub/gen.css'), '.nav-group{}\n');
  return d;
}

test('照 .gitignore 跳过(含 ! 取消、子目录规则、从子目录搜也认上层规则), 整份有空字节的跳过', async () => {
  const d = repo();
  const out = await grep(d, { pattern: 'nav-group' });
  assert.match(out, /src[\/\\]a\.css/);
  assert.match(out, /keep\.log/);
  for (const bad of ['Cache_Data', 'run.log', 'data_3', 'gen.css']) assert.ok(!out.includes(bad), `${bad} 不该出现:\n${out}`);
  const sub = await grep(path.join(d, 'src'), { pattern: 'nav-group' });
  assert.ok(!sub.includes('run.log') && sub.includes('keep.log'), sub);
});

test('不在仓库里也认起点自己的 .gitignore', async () => {
  const d = repo();
  fs.rmSync(path.join(d, '.git'), { recursive: true });
  const out = await grep(d, { pattern: 'nav-group' });
  assert.ok(!out.includes('Cache_Data'), out);
});

test('一行超长只带回前 500 字, 总量封顶 3 万字并注明原长', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'grep-'));
  fs.writeFileSync(path.join(d, 'min.js'), 'nav-group' + 'y'.repeat(200_000) + '\n');
  for (let i = 0; i < 200; i++) fs.writeFileSync(path.join(d, `f${i}.txt`), 'nav-group ' + 'z'.repeat(400) + '\n');
  const one = await grep(d, { pattern: 'nav-group', path: path.join(d, 'min.js'), output_mode: 'content' });
  assert.ok(one.length < 1000, `单行该截到 500 字左右, 实际 ${one.length}`);
  assert.match(one, /more characters on this line/);
  const all = await grep(d, { pattern: 'nav-group', output_mode: 'content' });
  assert.ok(all.length <= 30_200, `总量该封顶, 实际 ${all.length}`);
  assert.match(all, /output truncated at 30000 of \d+ characters/);
});
