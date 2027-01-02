// rules-update.js — 规矩热更新(个人版 · 行业版共用): 不重新打包, 从 hub 拉新的提示语 / 门禁文案 / 出厂记忆。
//
// 服务端(scripts/publish-rules.js 发布)按 app 版本各放一份; 行业版另走 <BASE>/industry/ 这一支(版本号是行业版自己的):
//   <BASE>/<app版本>/manifest.json   { version, app, files: [{ path, sha256, size }], sig }
//   <BASE>/<app版本>/files/<sha256>   文件本体, 按内容寻址
// 本机落在 <控制目录>/rules-update/live: 个人版排在用户覆盖层后、出厂层前(personal/config-loader.js);
// 行业版排在 industry/config 前面(industry/app/config-loader.js), 发布时按行业版实际生效的那份比对。
//
// 三条底线:
//   ① 跟 app 版本绑定 —— 规矩里写着工具怎么用, 旧 app 拿到新规矩会去调它没有的东西。
//      换了 app 版本, 上一版留下的更新层整个作废(新包自带更新的出厂)。
//   ② 只认我们私钥签过的清单, 文件逐个比 sha256 —— hub 被人动了也塞不进东西。
//   ③ 整版切换: 变了的文件全部下完、校验都过才一起换上; 缺一个就整版不换, 下次再拉。
// 只下载变了的文件; 出厂记忆落库由 factory-sync 按 slug 增量做, 没变的条目一行不碰。
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BASE = (process.env.BUTLER_RULES_URL || 'https://hub.aicreditup.com/rules').replace(/\/+$/, '');
// 私钥只在发布机上(~/.secrets/butler-rules-ed25519.pem), 这里只放公钥
const PUBKEY = crypto.createPublicKey({
  key: Buffer.from('MCowBQYDK2VwAyEAHdl9kJn0/L3HQ3XT7DIW0qqBQir0IpZBx+bH9+YU5sk=', 'base64'), format: 'der', type: 'spki',
});
// 能热更的只有这几类: 提示语、门禁文案、出厂记忆, 加上谨慎模式认命令的写法表(main/guard_patterns.json, 12-25);
// 代码、工具清单、模型表一律不走这条路
const ALLOWED = /^(prompts\/[\w.-]+\.md|main\/[\w.-]+\.md|main\/guard_patterns\.json|main\/memory_[\w.-]+\.json|onboarding\/knowledge\/[\w.-]+\.json)$/;   // main/memory_*.json: 记忆的参数、调参默认值(memory_tuning.json)与说明文字
const STATE = '.rules.json';

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return null; } };
const rmrf = (p) => { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} };

function dirs(root) {
  return { live: path.join(root, 'live'), stage: path.join(root, 'stage'), prev: path.join(root, 'prev') };
}

// 签的是 {version, app, files} 这三项按固定顺序序列化的结果, 发布端用同一个函数
function signedPayload(m) {
  return Buffer.from(JSON.stringify({ version: m.version, app: m.app, files: m.files }));
}

function checkManifest(m, app, pubkey = PUBKEY) {
  if (!m || typeof m !== 'object') return 'manifest is not an object';
  if (!Number.isInteger(m.version) || m.version <= 0) return 'bad version';
  if (m.app !== app) return `manifest is for app ${m.app}, this is ${app}`;
  if (!Array.isArray(m.files)) return 'files missing';
  for (const f of m.files) {
    if (!f || typeof f.path !== 'string' || !ALLOWED.test(f.path)) return `path not allowed: ${f && f.path}`;
    if (!/^[0-9a-f]{64}$/.test(String(f.sha256 || ''))) return `bad sha256 for ${f.path}`;
  }
  let ok = false;
  try { ok = crypto.verify(null, signedPayload(m), pubkey, Buffer.from(String(m.sig || ''), 'base64')); } catch (_) {}
  return ok ? null : 'signature check failed';
}

// 启动时同步调(config-loader 建来源链之前): 换了 app 版本就清掉上一版的更新层
function prepare(root, app, log = console.log) {
  const d = dirs(root);
  rmrf(d.stage);   // 上次没切完的半成品
  const st = readJson(path.join(d.live, STATE));
  if (st && st.app !== app) {
    rmrf(d.live); rmrf(d.prev);
    log(`[rules-update] app ${st.app} → ${app}: 上一版的规矩更新作废, 用新包自带的`);
  } else if (!st && fs.existsSync(d.live) && fs.readdirSync(d.live).length) {
    rmrf(d.live);   // 有文件没清单 = 上次切到一半断了, 说不清是哪一版, 整层作废退回出厂
    log('[rules-update] 更新层没有清单(上次切换中断), 已清空, 用出厂规矩');
  }
  fs.mkdirSync(d.live, { recursive: true });
  return d.live;
}

function state(root) { return readJson(path.join(dirs(root).live, STATE)); }

async function fetchOk(fetchImpl, url, as) {
  const res = await fetchImpl(url, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return as === 'json' ? res.json() : Buffer.from(await res.arrayBuffer());
}

// 拉一次。返回 { changed, version, files, knowledge }; 没新版或服务端没这一版的包 → changed:false
async function check({ root, app, base = BASE, fetchImpl = globalThis.fetch, pubkey = PUBKEY, log = console.log } = {}) {
  const d = dirs(root);
  const m = await fetchOk(fetchImpl, `${base}/${app}/manifest.json`, 'json');
  if (!m) return { changed: false, reason: 'no manifest for this app version' };
  const bad = checkManifest(m, app, pubkey);
  if (bad) throw new Error(`[rules-update] 清单不收: ${bad}`);
  const cur = state(root) || { version: 0, files: {} };
  if (m.version <= cur.version) return { changed: false, version: cur.version };

  const want = Object.fromEntries(m.files.map((f) => [f.path, f.sha256]));
  const fileSha = (p) => { try { return sha256(fs.readFileSync(path.join(d.live, p))); } catch (_) { return null; } };
  const fetchList = m.files.filter((f) => fileSha(f.path) !== f.sha256);
  const drop = Object.keys(cur.files || {}).filter((p) => !(p in want));

  // ① 全部下进 stage 并逐个校验; 任何一个不对就整版放弃
  rmrf(d.stage);
  for (const f of fetchList) {
    const buf = await fetchOk(fetchImpl, `${base}/${app}/files/${f.sha256}`);
    if (!buf) throw new Error(`[rules-update] 缺文件 ${f.path}`);
    if (sha256(buf) !== f.sha256) throw new Error(`[rules-update] 校验不符 ${f.path}`);
    if (f.path.endsWith('.json')) JSON.parse(buf.toString('utf8'));   // 坏 JSON 不许进来, 否则读配置那刻才炸
    const out = path.join(d.stage, f.path);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, buf);
  }

  // ② 一起换上: 被换掉 / 删掉的旧文件挪进 prev, 留一版可退
  rmrf(d.prev);
  const moveOut = (p) => {
    const src = path.join(d.live, p);
    if (!fs.existsSync(src)) return;
    const dst = path.join(d.prev, p);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.renameSync(src, dst);
  };
  if (fs.existsSync(path.join(d.live, STATE))) moveOut(STATE);
  for (const p of drop) moveOut(p);
  for (const f of fetchList) {
    moveOut(f.path);
    const dst = path.join(d.live, f.path);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.renameSync(path.join(d.stage, f.path), dst);
  }
  fs.writeFileSync(path.join(d.live, STATE), JSON.stringify({ version: m.version, app, files: want, at: new Date().toISOString() }, null, 1));
  rmrf(d.stage);

  const files = [...fetchList.map((f) => f.path), ...drop];
  const knowledge = files.some((p) => p.startsWith('onboarding/knowledge/'));
  log(`[rules-update] 规矩已更新到 ${m.version}: 换了 ${fetchList.length} 个 · 删了 ${drop.length} 个${knowledge ? ' · 含出厂记忆' : ''}`);
  return { changed: files.length > 0, version: m.version, files, knowledge };
}

// 退回上一版: 本版新增的文件删掉, prev 里的挪回去
function rollback(root, log = console.log) {
  const d = dirs(root);
  const before = readJson(path.join(d.prev, STATE));
  const cur = state(root);
  if (!before || !cur) return false;
  for (const p of Object.keys(cur.files || {})) rmrf(path.join(d.live, p));
  rmrf(path.join(d.live, STATE));
  const walk = (dir, rel = '') => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = path.join(rel, e.name);
      if (e.isDirectory()) { walk(path.join(dir, e.name), r); continue; }
      const dst = path.join(d.live, r);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.renameSync(path.join(dir, e.name), dst);
    }
  };
  walk(d.prev);
  rmrf(d.prev);
  log(`[rules-update] 已退回 ${before.version}`);
  return true;
}

// 宿主接线(两版 main.js 各一行): 启动后 30 秒拉一次, 之后每 6 小时一次。只在更新层开着时跑(config-loader.js 定)。
// 换上之后清配置缓存 —— 提示语从下一次读起就是新的; 含出厂记忆就给每个开着的人格当场同步一次, 不用重启。
function start({ cfg, sessions = new Map(), root, app, base = BASE, log = console.log }) {
  if (!cfg.sources().includes(path.join(root, 'live'))) return null;
  let busy = false;
  const run = async () => {
    if (busy) return; busy = true;
    try {
      const r = await check({ root, app, base, log });
      if (!r.changed) return;
      cfg._clearCache();
      try { require('./memory-v2/tuning').reloadTuning(); } catch (_) {}   // 推下来的 main/memory_tuning.json 当场生效
      if (!r.knowledge) return;
      for (const s of sessions.values()) {
        try { if (s && s.butler && s.butler.refreshFactoryFromPacks) s.butler.refreshFactoryFromPacks(); }
        catch (e) { console.error(`[rules-update] ${s.butler && s.butler.name} 出厂同步失败:`, e && e.message); }
      }
    } catch (e) { console.error('[rules-update] 这次没拉成, 下次再试:', e && e.message); }
    finally { busy = false; }
  };
  const t0 = setTimeout(run, 30 * 1000);
  const t1 = setInterval(run, 6 * 3600 * 1000);
  [t0, t1].forEach((t) => t.unref && t.unref());
  return { run, stop: () => { clearTimeout(t0); clearInterval(t1); } };
}

module.exports = { prepare, check, rollback, start, state, checkManifest, signedPayload, sha256, ALLOWED, BASE };
