// test-update-check.js — Update check: compare version numbers · two paths for finding the latest version · only prompts, doesn't download · remembers a dismissed version ·
// In-app download (origin → mirror · verify SHA-256 · delete on mismatch · an unverifiable mirror copy is not used · cancel · opens once done).
// 用法: node personal/test-update-check.js (假 fetch, 不联网)
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { create, newer, assetName, links } = require('./update-check');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS ' + m); } else { fail++; console.log('  FAIL ' + m); } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'));

const res = (status, body, headers = {}) => ({ ok: status >= 200 && status < 300, status, url: headers.url || '', json: async () => body, headers: { get: (k) => headers[k.toLowerCase()] || null } });
function rig(answers, current = '1.1.3') {
  const sent = [], opened = [], ui = [];
  const fetch = async (url, o) => { sent.push({ url, o }); const a = answers.shift(); if (a instanceof Error) throw a; return a; };
  const u = create({ fetch, current, stateFile: path.join(dir, `s-${Math.random()}.json`), sendUI: (ch, d) => ui.push([ch, d]), openExternal: (x) => opened.push(x) });
  return { u, sent, opened, ui };
}

(async () => {
  console.log('=== 比版本号 ===');
  ok(newer('1.1.10', '1.1.9'), '1.1.10 比 1.1.9 新(按数字段, 不按字符串)');
  ok(newer('v1.2.0', '1.1.9'), '带 v 前缀也认');
  ok(!newer('1.1.3', '1.1.3'), '一样不算新');
  ok(!newer('1.1.2', '1.1.3'), '旧的不算新');

  console.log('=== 安装包文件名与链接 ===');
  ok(assetName('1.1.4', 'win32') === 'aibutler-1.1.4-setup.exe', 'Windows');
  ok(assetName('1.1.4', 'darwin', 'arm64') === 'aibutler-1.1.4-arm64.dmg', 'Mac Apple 芯片');
  ok(assetName('1.1.4', 'darwin', 'x64') === 'aibutler-1.1.4-x64.dmg', 'Mac Intel');
  const l = links('1.1.4');
  ok(l.mirror === `https://gh-proxy.com/${l.direct}`, '备用镜像 = gh-proxy + 直链');

  console.log('=== API 查到新版: 挂提示, 不自动下载 ===');
  let r = rig([res(200, { tag_name: 'v1.1.4' })]);
  await r.u.check();
  ok(r.ui.at(-1)[0] === 'update-available' && r.ui.at(-1)[1].latest === '1.1.4', '推给界面 latest=1.1.4');
  ok(r.opened.length === 0, '没点之前不打开任何下载');
  ok(r.u.act({ action: 'browser' }).ok && r.opened[0] === links('1.1.4').direct, '「用浏览器下载」开直链');
  ok(r.u.act({ action: 'mirror' }).ok && r.opened[1] === links('1.1.4').mirror, '「备用镜像」在浏览器开镜像');

  console.log('=== API 不通: 看 releases/latest 跳到哪个 tag ===');
  r = rig([new Error('ECONNRESET'), res(302, null, { location: 'https://github.com/fantasyxxj/aibutler/releases/tag/v1.2.0' })]);
  await r.u.check();
  ok(r.u.view().latest === '1.2.0', '第二条路查到 1.2.0');
  ok(r.sent[1].o.redirect === 'manual', '第二条路不跟跳转, 读 location');

  console.log('=== 已是最新 / 两条路都不通: 不挂 ===');
  r = rig([res(200, { tag_name: 'v1.1.3' })]);
  await r.u.check();
  ok(r.u.view().latest === null, '同版本不挂');
  r = rig([new Error('x'), new Error('y')]);
  await r.u.check();
  ok(r.u.view().latest === null && r.ui.at(-1)[1].latest === null, '查不到不挂, 也不报错');

  console.log('=== 忽略这版: 记住, 更新的版本出来再报 ===');
  r = rig([res(200, { tag_name: 'v1.1.4' }), res(200, { tag_name: 'v1.1.4' }), res(200, { tag_name: 'v1.1.5' })]);
  await r.u.check();
  ok(r.u.act({ action: 'ignore' }).ok && r.u.view().latest === null, '点「忽略这版」后不再挂');
  await r.u.check();
  ok(r.u.view().latest === null, '再查到同一版仍不挂');
  await r.u.check();
  ok(r.u.view().latest === '1.1.5', '出了 1.1.5 照报');

  console.log('=== 程序内下载 ===');
  const PKG = Buffer.alloc(300 * 1024, 7), SHA = crypto.createHash('sha256').update(PKG).digest('hex');
  const name = assetName('1.1.4');
  const stream = (buf, opts = {}) => new Response(new ReadableStream({
    async start(c) {
      for (let i = 0; i < buf.length; i += 65536) { if (opts.hang && i > 0) return; c.enqueue(new Uint8Array(buf.subarray(i, i + 65536))); }
      c.close();
    },
  }), { status: 200, headers: { 'content-length': String(buf.length) } });
  const meta = (digest, body = '') => res(200, { assets: [{ name, digest }], body });
  // Download is routed by URL: what the origin / mirror each serve
  function rigDl({ digest = `sha256:${SHA}`, body = '', direct, mirror, into }) {
    const dlDir = fs.mkdtempSync(path.join(dir, 'dl-')), ui = [], opened = [], hits = [];
    const target = into ? path.join(dlDir, into) : dlDir;
    const fetch = async (url, o) => {
      hits.push(url);
      if (url.includes('/releases/latest')) return res(200, { tag_name: 'v1.1.4' });
      if (url.includes('/releases/tags/')) return meta(digest, body);
      const h = url.startsWith('https://gh-proxy.com/') ? mirror : direct;
      if (h instanceof Error) throw h;
      return typeof h === 'function' ? h(o) : h;
    };
    const u = create({ fetch, current: '1.1.3', stateFile: path.join(dlDir, 's.json'), sendUI: (ch, d) => ui.push([ch, d]),
      openExternal: () => {}, downloadsDir: target, openPath: (f) => opened.push(f) });
    return { u, ui, opened, hits, dlDir, file: path.join(dlDir, name) };
  }
  let d = rigDl({ direct: stream(PKG) });
  await d.u.check();
  let out = await d.u.download();
  ok(out.ok && fs.readFileSync(d.file).equals(PKG), '原址下完落进「下载」文件夹, 内容完整');
  ok(d.opened[0] === d.file, '下完替用户打开安装包');
  ok(d.ui.some(([c, x]) => c === 'update-progress' && x.state === 'downloading' && x.pct > 0 && x.pct < 100), '中途推了进度');
  ok(d.u.view().dl.state === 'done' && d.u.view().dl.verified === true, '核过 SHA-256 才算完成');
  ok(!fs.existsSync(`${d.file}.part`), '不留 .part');
  out = await d.u.download();
  ok(out.ok && d.hits.filter((h) => h.includes(name)).length === 1, '已有一份且哈希对得上: 不重下, 直接打开');

  d = rigDl({ direct: new Error('ECONNRESET'), mirror: stream(PKG) });
  await d.u.check(); out = await d.u.download();
  ok(out.ok && d.hits.some((h) => h.startsWith('https://gh-proxy.com/')) && d.u.view().dl.mirror === true, '原址失败自动换镜像, 核过后可用');

  d = rigDl({ direct: stream(Buffer.alloc(300 * 1024, 1)), mirror: stream(Buffer.alloc(300 * 1024, 2)) });
  await d.u.check(); out = await d.u.download();
  ok(!out.ok && d.u.view().dl.error === 'checksum_mismatch' && !fs.existsSync(d.file) && !d.opened.length, '两边哈希都对不上: 删掉、不打开、报校验不对');

  d = rigDl({ digest: '', direct: new Error('ECONNRESET'), mirror: stream(PKG) });
  await d.u.check(); out = await d.u.download();
  ok(!out.ok && d.u.view().dl.error === 'no_checksum' && !d.hits.some((h) => h.startsWith('https://gh-proxy.com/')), '没有可核的哈希时原址失败: 不碰镜像, 报 no_checksum');

  d = rigDl({ digest: '', body: `| ${name} | ${SHA} |`, direct: stream(PKG) });
  await d.u.check(); out = await d.u.download();
  ok(out.ok && d.u.view().dl.verified === true, 'asset 没有 digest 时从 release 说明里找到同名那行的哈希');

  d = rigDl({ digest: '', direct: stream(PKG) });
  await d.u.check(); out = await d.u.download();
  ok(out.ok && d.u.view().dl.verified === false, '原址下的包没有哈希可核: 照样可用, 标成未核对');

  d = rigDl({ direct: (o) => stream(PKG, { hang: true }) });
  await d.u.check();
  const p = d.u.download();
  await new Promise((r) => setTimeout(r, 300));
  d.u.act({ action: 'cancel' });
  out = await p;
  ok(out.cancelled && d.u.view().dl.state === 'idle' && !fs.existsSync(`${d.file}.part`) && !d.opened.length, '取消: 回到初始、删掉半截、不打开');

  // 12-15 review M1: the Downloads folder refuses the file -> fail cleanly, no hang, retry possible
  d = rigDl({ direct: stream(PKG), mirror: stream(PKG), into: 'no-such-folder' });
  await d.u.check();
  out = await Promise.race([d.u.download(), new Promise((r) => setTimeout(() => r('hang'), 5000))]);
  ok(out !== 'hang' && !out.ok && d.u.view().dl.state === 'failed', '下载文件夹写不进: 报失败, 不卡在下载中');
  ok(d.u.act({ action: 'download' }).ok, '写不进之后还能再点下载重试');

  // 12-15 review L2: Cancel while the checksum is still being looked up
  d = rigDl({ direct: stream(PKG) });
  await d.u.check();
  const p2 = d.u.download();
  d.u.act({ action: 'cancel' });
  out = await p2;
  ok(out.cancelled && d.u.view().dl.state === 'idle' && !d.opened.length, '查哈希那几秒点取消: 也能取消');

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`结果: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
