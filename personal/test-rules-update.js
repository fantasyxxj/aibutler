// 规矩热更新 (rules-update.js) 回归测试
// 跑: node personal/test-rules-update.js
//
// 盯的是三条底线: 签名不对 / 版本不对不收; 变了的文件全部下完才一起换, 缺一个整版不换;
// 换了 app 版本上一版的更新层作废。再加: 只下载变了的文件, 退回上一版能回去。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ru = require('../core/rules-update');

let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log('  PASS ' + m)) : (fail++, console.log('  FAIL ' + m)); };

const WORK = path.join(__dirname, '..', '.work', 'test-rules-update');
fs.rmSync(WORK, { recursive: true, force: true });
const root = path.join(WORK, 'rules-update');
const live = path.join(root, 'live');
const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const APP = '9.9.9';
const silent = () => {};

// 假 hub: 内存里一张表, 记下每次被要了哪些 URL
let server = {}; let hits = [];
const fakeFetch = async (url) => {
  hits.push(url);
  const body = server[url];
  return {
    status: body == null ? 404 : 200, ok: body != null,
    json: async () => JSON.parse(body), arrayBuffer: async () => Buffer.from(body),
  };
};
function publish(version, filesByPath, { app = APP, key = privateKey, skip = [] } = {}) {
  server = {};
  const files = Object.entries(filesByPath).map(([p, txt]) => ({ path: p, sha256: ru.sha256(Buffer.from(txt)), size: Buffer.byteLength(txt) }));
  const m = { version, app, files };
  m.sig = crypto.sign(null, ru.signedPayload(m), key).toString('base64');
  server[`http://hub/${APP}/manifest.json`] = JSON.stringify(m);
  for (const [p, txt] of Object.entries(filesByPath)) if (!skip.includes(p)) server[`http://hub/${APP}/files/${ru.sha256(Buffer.from(txt))}`] = txt;
}
const pull = () => ru.check({ root, app: APP, base: 'http://hub', fetchImpl: fakeFetch, pubkey: publicKey, log: silent });
const read = (p) => { try { return fs.readFileSync(path.join(live, p), 'utf8'); } catch (_) { return null; } };

(async () => {
  console.log('[1] 首次拉取: 文件落进更新层, 清单记下版本');
  ru.prepare(root, APP, silent);
  publish(1, { 'prompts/a.md': 'A1', 'onboarding/knowledge/k.json': '{"items":[]}' });
  let r = await pull();
  ok(r.changed && r.version === 1, '换上版本 1');
  ok(read('prompts/a.md') === 'A1', 'prompts/a.md 已落地');
  ok(r.knowledge === true, '标明含出厂记忆(宿主据此当场同步)');

  console.log('\n[2] 同一版再拉: 不动');
  hits = []; r = await pull();
  ok(!r.changed && hits.length === 1, '只要了一次清单, 没下文件');

  console.log('\n[3] 只改一个文件: 只下那一个');
  publish(2, { 'prompts/a.md': 'A2', 'onboarding/knowledge/k.json': '{"items":[]}' });
  hits = []; r = await pull();
  ok(r.changed && r.files.length === 1 && r.files[0] === 'prompts/a.md', '只换了 prompts/a.md');
  ok(hits.filter((u) => u.includes('/files/')).length === 1, '只下载了 1 个文件');
  ok(r.knowledge === false, '没碰出厂记忆就不触发同步');

  console.log('\n[4] 缺一个文件: 整版不换');
  publish(3, { 'prompts/a.md': 'A3', 'main/b.md': 'B3' }, { skip: ['main/b.md'] });
  let err = null; try { await pull(); } catch (e) { err = e; }
  ok(!!err, '拉取报错');
  ok(read('prompts/a.md') === 'A2' && ru.state(root).version === 2, '还是版本 2, a.md 没被换成 A3');

  console.log('\n[5] 签名不对 / 不是本 app 版本 / 不许的路径: 都不收');
  const other = crypto.generateKeyPairSync('ed25519').privateKey;
  publish(4, { 'prompts/a.md': 'A4' }, { key: other });
  err = null; try { await pull(); } catch (e) { err = e; }
  ok(err && /signature/.test(err.message), '别的私钥签的不收');
  publish(4, { 'prompts/a.md': 'A4' }, { app: '1.0.0' });
  err = null; try { await pull(); } catch (e) { err = e; }
  ok(err && /app/.test(err.message), '别的 app 版本的清单不收');
  publish(4, { 'tools/descriptions.json': '{}' });
  err = null; try { await pull(); } catch (e) { err = e; }
  ok(err && /not allowed/.test(err.message), '工具说明不在热更范围');
  ok(read('prompts/a.md') === 'A2', '以上三次之后仍是版本 2');

  console.log('\n[6] 新包里没了的文件: 删掉退回出厂; 退回上一版能回去');
  publish(5, { 'onboarding/knowledge/k.json': '{"items":[1]}' });
  r = await pull();
  ok(r.changed && read('prompts/a.md') === null, 'prompts/a.md 已删(回到出厂那份)');
  ok(ru.rollback(root, silent) && read('prompts/a.md') === 'A2' && ru.state(root).version === 2, '退回版本 2, a.md 回来了');

  console.log('\n[7] 服务端没有这一版 app 的包: 什么都不做');
  server = {};
  r = await pull();
  ok(!r.changed && read('prompts/a.md') === 'A2', '404 不清本机更新层');

  console.log('\n[8] 换了 app 版本 / 上次切到一半: 更新层作废');
  ru.prepare(root, '9.9.10', silent);
  ok(!fs.existsSync(path.join(live, 'prompts')) && !ru.state(root), '换 app 版本后更新层清空');
  fs.mkdirSync(path.join(live, 'prompts'), { recursive: true });
  fs.writeFileSync(path.join(live, 'prompts', 'x.md'), 'half');
  ru.prepare(root, '9.9.10', silent);
  ok(!fs.existsSync(path.join(live, 'prompts', 'x.md')), '有文件没清单 → 清空');

  console.log('\n[9] 接进配置来源链: 用户覆盖 > 更新层 > 出厂');
  const { createConfigLoader } = require('../core/config-loader');
  const mk = (d, txt) => { fs.mkdirSync(path.join(WORK, d, 'prompts'), { recursive: true }); fs.writeFileSync(path.join(WORK, d, 'prompts', 'p.md'), txt); return path.join(WORK, d); };
  const cfgUser = path.join(WORK, 'user'); fs.mkdirSync(cfgUser, { recursive: true });
  const cfg = createConfigLoader({ sources: [cfgUser, mk('upd', 'from update'), mk('factory', 'from factory')] });
  ok(cfg.text('prompts/p') === 'from update', '更新层压过出厂');
  ok(cfg.whichFile('prompts/p').overridden === false, '更新层算出厂, 不报「被用户覆盖」');
  mk('user', 'from user'); cfg._clearCache();
  ok(cfg.text('prompts/p') === 'from user', '用户手改的照样赢');

  fs.rmSync(WORK, { recursive: true, force: true });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
