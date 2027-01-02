#!/usr/bin/env node
// publish-rules.js — 把规矩热更新包发到 hub(core/rules-update.js 来拉)。
//
//   node scripts/publish-rules.js --app=1.3.6 --base-asar=<那一版 app.asar>   # 出包到 .work/rules-publish/<app>/, 不上传
//   node scripts/publish-rules.js --app=1.3.6 --base=<git 提交>                 # 基线也可以是打包那一刻的提交
//   … --upload                                                                  # 再传到 $RULES_HOST:/srv/rules/<app>/
//   … --edition=industry --app=<行业版版本>                                       # 行业版: 出包到 .work/rules-publish/industry/<版本>/, 传到 /srv/rules/industry/<版本>/
//
// 包里只放「跟那一版出厂不一样」的文件(prompts/*.md · main/*.md · main/guard_patterns.json · main/memory_*.json · onboarding/knowledge/*.json;
// 要推新的检索调参默认值, 把改过的键写进 main/memory_tuning.json, 装机端叠在 core/memory-tuning.json 之上、用户覆盖之下),
// 每次发布都是那一版 app 的完整更新集: 上一包里有、这次跟出厂一样了的文件, 不再列出, 装机端就删掉退回出厂。
// 行业版比的是「行业版实际生效的那份」: industry/config 里有就取它, 没有取 core/config; 出厂记忆不走这条路
// (行业版的出厂记忆由货架 core 包下发, scripts/build-core-pack.js)。
// 私钥在 ~/.secrets/butler-rules-ed25519.pem, 不进仓。
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { ALLOWED, signedPayload, sha256 } = require('../core/rules-update');

const arg = (n) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : null; };
const flag = (n) => process.argv.includes(`--${n}`);
const die = (m) => { console.error(`❌ ${m}`); process.exit(1); };

const ROOT = path.join(__dirname, '..');
const edition = arg('edition') || 'personal';
if (!['personal', 'industry'].includes(edition)) die('--edition 只能是 personal 或 industry');
const IND = edition === 'industry';
// 先命中先用, 跟装机端的来源链一致: 行业版 industry/config 盖在 core/config 上(industry/app/config-loader.js)
const LAYERS = IND ? ['industry/config', 'core/config'] : ['core/config'];
const allow = (rel) => ALLOWED.test(rel) && !(IND && rel.startsWith('onboarding/'));
const KEY = path.join(require('os').homedir(), '.secrets', 'butler-rules-ed25519.pem');
const REMOTE_DIR = IND ? '/srv/rules/industry' : '/srv/rules';
const HOST = process.env.RULES_HOST || 'rules-server';   // ssh 主机名(~/.ssh/config 里的别名)

const app = arg('app');
if (!/^\d+\.\d+\.\d+$/.test(app || '')) die(`要给 --app=<版本号>, 就是装机端 ${IND ? 'industry/' : ''}package.json 的 version`);
const baseAsar = arg('base-asar');
const baseRef = arg('base');
if (!baseAsar === !baseRef) die('--base-asar 和 --base 二选一: 基线必须是那一版真正打进包里的出厂');

// 基线里这个文件实际生效的内容(按 LAYERS 先命中先用); 没有返回 null
let readBase;
if (baseAsar) {
  const asar = require('@electron/asar');
  if (!fs.existsSync(baseAsar)) die(`找不到 ${baseAsar}`);
  const pkg = JSON.parse(asar.extractFile(baseAsar, 'package.json').toString());
  if (pkg.version !== app) die(`基线包是 ${pkg.version}, 不是 ${app}`);
  // 行业版包里 industry/config 落在 config/, core 落在 core/(或 node_modules/@butler/core/)
  const inAsar = IND ? ['config', 'core/config', 'node_modules/@butler/core/config'] : ['core/config'];
  readBase = (rel) => {
    for (const d of inAsar) { try { return asar.extractFile(baseAsar, `${d}/${rel}`); } catch (_) {} }
    return null;
  };
} else {
  readBase = (rel) => {
    for (const d of LAYERS) {
      try { return execFileSync('git', ['show', `${baseRef}:${d}/${rel}`], { cwd: ROOT, maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] }); } catch (_) {}
    }
    return null;
  };
}

// 只发已提交的东西: 工作区有没提交的改动就停, 免得发出去的跟仓里对不上
const dirty = execFileSync('git', ['status', '--porcelain', '--', ...LAYERS], { cwd: ROOT }).toString()
  .split('\n').filter(Boolean).map((l) => l.slice(3))
  .filter((p) => LAYERS.some((d) => p.startsWith(`${d}/`) && allow(p.slice(d.length + 1))));
if (dirty.length && !flag('allow-dirty')) die(`这些文件有没提交的改动:\n   ${dirty.join('\n   ')}`);

const walk = (dir, rel = '') => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []).flatMap((e) => {
  const r = rel ? `${rel}/${e.name}` : e.name;
  return e.isDirectory() ? walk(path.join(dir, e.name), r) : [r];
});
// 现在实际生效的那份: 每个相对路径取第一层有的
const current = new Map();
for (const d of LAYERS) {
  for (const rel of walk(path.join(ROOT, d)).filter(allow)) if (!current.has(rel)) current.set(rel, path.join(ROOT, d, rel));
}
const files = [];
for (const rel of [...current.keys()].sort()) {
  const buf = fs.readFileSync(current.get(rel));
  const base = readBase(rel);
  if (base && Buffer.compare(base, buf) === 0) continue;
  if (rel.endsWith('.json')) JSON.parse(buf.toString('utf8'));
  files.push({ path: rel, sha256: sha256(buf), size: buf.length, buf, isNew: !base });
}

const now = new Date();
const version = Number(now.toISOString().replace(/\D/g, '').slice(0, 12));   // YYYYMMDDHHmm(UTC)
const manifest = { version, app, files: files.map(({ path: p, sha256: s, size }) => ({ path: p, sha256: s, size })) };
if (!fs.existsSync(KEY)) die(`没有私钥 ${KEY}`);
manifest.sig = crypto.sign(null, signedPayload(manifest), fs.readFileSync(KEY, 'utf8')).toString('base64');

const out = path.join(ROOT, '.work', 'rules-publish', ...(IND ? ['industry'] : []), app);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'files'), { recursive: true });
for (const f of files) fs.writeFileSync(path.join(out, 'files', f.sha256), f.buf);
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));

console.log(`规矩包 ${IND ? '行业版 ' : ''}${app} · 版本 ${version} · ${files.length} 个文件跟出厂不同:`);
for (const f of files) console.log(`  ${f.isNew ? '新增' : '改动'}  ${f.path}  (${f.size} B)`);
console.log(`→ ${out}`);

if (flag('upload')) {
  // 先传文件, 清单最后传: 装机端只要拿到新清单, 它点名的文件一定已经在了
  execFileSync('ssh', [HOST, `mkdir -p ${REMOTE_DIR}/${app}/files`], { stdio: 'inherit' });
  execFileSync('rsync', ['-a', `${out}/files/`, `${HOST}:${REMOTE_DIR}/${app}/files/`], { stdio: 'inherit' });
  execFileSync('rsync', ['-a', `${out}/manifest.json`, `${HOST}:${REMOTE_DIR}/${app}/manifest.json`], { stdio: 'inherit' });
  console.log(`✅ 已传到 ${HOST}:${REMOTE_DIR}/${app}/`);
}
