// persona-stream.js — 人格包的流式分卷读写(界面导出/导入走这条; 格式定义与校验在 persona-transfer.js)。
//
// 为什么要流式(12-16 作者实机撞到「导出人格卡死、闪退」): 旧路在主进程里同步 readFileSync 全部文件 →
// Buffer.concat → gzipSync, 几百 MB 的人格窗口一卡几十秒, 内存峰值约原始体积 3 倍。这里改成:
//   · 遍历、读文件、压缩、写盘全是异步流, 主进程一直能响应, 内存只占一两个块
//   · 总量不设上限; 输出写满 VOLUME_SIZE 就换下一卷: X.butlerpersona, X.part2.butlerpersona, …
//     (卷只是把同一条 gzip 字节流切开, 导入时按顺序接回去就是原样)
//   · 导入同样边解压边落盘, 校验和在最后核; 任何一步失败就删掉这次新建的目录, 不留半个人格
'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { Readable, Writable } = require('stream');
const { pipeline } = require('stream/promises');
const T = require('./persona-transfer');

const PART_RE = /\.part(\d+)\.butlerpersona$/i;
const CHUNK = 1 << 20;

// 第 n 卷的文件名。第 1 卷就是用户在保存框里选的那个名字。
function volumeName(first, n) {
  if (n === 1) return first;
  const base = first.toLowerCase().endsWith(T.EXT) ? first.slice(0, -T.EXT.length) : first;
  return `${base}.part${n}${T.EXT}`;
}

// 用户选了任意一卷 → 整套卷(从第 1 卷起连续存在的那些)
function volumePaths(any) {
  const first = PART_RE.test(any) ? any.replace(PART_RE, T.EXT) : any;
  const out = [];
  for (let n = 1; fs.existsSync(volumeName(first, n)); n++) out.push(volumeName(first, n));
  return out;
}

const aborted = (signal) => { if (signal && signal.aborted) throw new Error('已取消'); };

// 异步版 collectFiles: 同一套跳过规则和 wantRel, 只是不堵主进程(finance 那种 50 万文件的目录)。
async function walkAsync(rootDir, include, signal) {
  const out = [];
  const stack = [[path.resolve(rootDir), '']];
  while (stack.length) {
    aborted(signal);
    const [dir, prefix] = stack.pop();
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch (_) { continue; }
    const files = [];
    for (const e of entries) {
      if (e.isSymbolicLink() || T.shouldSkip(e.name, e.isDirectory())) continue;
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      const w = T.wantRel(rel, include);
      if (!w) continue;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) stack.push([abs, rel]);
      else if (e.isFile() && w === 'all') files.push({ path: rel, abs });
    }
    await Promise.all(files.map(async (f) => {
      try { f.size = (await fsp.stat(f.abs)).size; out.push(f); } catch (_) {}
    }));
  }
  out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return out;
}

// 一个目录(或文件)按导出跳过规则算出来的体积。选择窗逐行异步要, 关窗即停。
async function entrySize(abs, signal) {
  let total = 0;
  const stack = [abs];
  while (stack.length) {
    aborted(signal);
    const p = stack.pop();
    let st;
    try { st = await fsp.lstat(p); } catch (_) { continue; }
    if (st.isFile()) { total += st.size; continue; }
    if (!st.isDirectory()) continue;
    let entries;
    try { entries = await fsp.readdir(p, { withFileTypes: true }); } catch (_) { continue; }
    const files = [];
    for (const e of entries) {
      if (e.isSymbolicLink() || T.shouldSkip(e.name, e.isDirectory())) continue;
      if (e.isDirectory()) stack.push(path.join(p, e.name));
      else if (e.isFile()) files.push(path.join(p, e.name));
    }
    const sizes = await Promise.all(files.map((f) => fsp.stat(f).then((s) => s.size, () => 0)));
    for (const s of sizes) total += s;
  }
  return total;
}

// 把 gzip 输出切成卷写盘。written 收集已建的卷, 失败时调用方据此清理。
function volumeWriter(first, volumeSize, written) {
  let n = 0, fh = null, used = 0;
  const next = async () => {
    if (fh) await fh.close();
    n += 1; used = 0;
    const p = volumeName(first, n);
    fh = await fsp.open(p, 'w');
    written.push(p);
  };
  return new Writable({
    write(chunk, _enc, cb) {
      (async () => {
        let off = 0;
        while (off < chunk.length) {
          if (!fh || used >= volumeSize) await next();
          const take = Math.min(chunk.length - off, volumeSize - used);
          const { bytesWritten } = await fh.write(chunk, off, take);
          off += bytesWritten; used += bytesWritten;
        }
      })().then(() => cb(), cb);
    },
    final(cb) { (async () => { if (!fh) await next(); await fh.close(); fh = null; })().then(() => cb(), cb); },
    destroy(err, cb) { const h = fh; fh = null; (h ? h.close() : Promise.resolve()).catch(() => {}).then(() => cb(err)); },
  });
}

function throttled(fn, total) {
  let done = 0, last = 0;
  return (n) => {
    done += n;
    const now = Date.now();
    if (fn && (now - last > 150 || done >= total)) { last = now; fn({ done, total }); }
  };
}

// —— 导出 ——
// opts 同 packPersona(extraFiles · memory · butlerVersion · include)。返回 { paths, size, files }
async function packToVolumes(homeDir, entry, outPath, opts = {}) {
  const { onProgress, signal } = opts;
  const volumeSize = opts.volumeSize || T.VOLUME_SIZE;
  const root = path.resolve(homeDir);
  if (!fs.existsSync(root)) throw new Error(`人格目录不存在: ${root}`);
  const extra = opts.extraFiles || {};
  T.checkMemoryExport(root, extra);
  const all = T.mergeEntries(await walkAsync(root, opts.include, signal), T.extraList(extra));
  if (!all.length) throw new Error('这个人格目录里没有可导出的文件');

  // 同名旧导出留下的后续卷必须清掉, 否则导入时会把旧包的尾巴接到新包后面
  for (let n = 2; fs.existsSync(volumeName(outPath, n)); n++) await fsp.unlink(volumeName(outPath, n));

  const total = all.reduce((s, f) => s + f.size, 0);
  const tick = throttled(onProgress, total);
  const hash = crypto.createHash('sha256');
  async function* source() {
    yield T.headerBytes(entry, opts, all);
    for (const f of all) {
      aborted(signal);
      if (f.buf) { hash.update(f.buf); tick(f.buf.length); yield f.buf; continue; }
      // 读到头部登记的字节数为止: 文件导出途中变大了截在登记处, 变小了就报错(头部已经写出去了, 对不上)
      let got = 0;
      if (f.size > 0) {
        for await (const c of fs.createReadStream(f.abs, { start: 0, end: f.size - 1, highWaterMark: CHUNK })) {
          got += c.length; hash.update(c); tick(c.length); yield c;
        }
      }
      if (got !== f.size) throw new Error(`文件在导出过程中变小了, 请重试: ${f.path}`);
    }
    yield hash.digest();
  }
  const written = [];
  try {
    await pipeline(Readable.from(source()), zlib.createGzip(), volumeWriter(outPath, volumeSize, written));
  } catch (e) {
    for (const p of written) { try { await fsp.unlink(p); } catch (_) {} }
    throw e;
  }
  let size = 0;
  for (const p of written) size += (await fsp.stat(p)).size;
  return { paths: written, size, files: all.length };
}

// —— 导入 ——
// resolveTarget(header) → 目标人格目录(必须不存在或为空)。边解压边落盘, 最后核校验和。
// 返回 { header, homeDir, files: [相对路径], volumes }
async function unpackFromVolumes(anyPath, { resolveTarget, onProgress } = {}) {
  const vols = volumePaths(anyPath);
  if (!vols.length) throw new Error(`找不到人格包的第 1 卷: ${anyPath.replace(PART_RE, T.EXT)}`);
  let totalIn = 0;
  for (const v of vols) totalIn += (await fsp.stat(v)).size;
  const tick = throttled(onProgress, totalIn);
  async function* readVols() {
    for (const v of vols) for await (const c of fs.createReadStream(v, { highWaterMark: CHUNK })) { tick(c.length); yield c; }
  }
  const src = Readable.from(readVols());
  const unz = zlib.createGunzip();
  src.on('error', (e) => unz.destroy(e));
  src.pipe(unz);

  const incomplete = () => new Error(`人格包不完整: 只找到 ${vols.length} 卷, 后面的卷缺失或损坏`);
  let head = Buffer.alloc(0), header = null, files = [], idx = 0, remaining = 0, fh = null, homeDir = null, created = false;
  const tail = [];
  const hash = crypto.createHash('sha256');
  const openNext = async () => {
    while (idx < files.length) {
      const f = files[idx];
      const abs = path.join(homeDir, f.path);
      if (!abs.startsWith(homeDir + path.sep)) throw new Error(`不安全的路径: ${f.path}`);
      await fsp.mkdir(path.dirname(abs), { recursive: true });
      fh = await fsp.open(abs, 'w');
      remaining = Number(f.size);
      if (remaining > 0) return;
      await fh.close(); fh = null; idx += 1;
    }
  };
  try {
    for await (let chunk of unz) {
      if (!header) {
        head = Buffer.concat([head, chunk]);
        if (head.length >= T.MAGIC.length && !head.subarray(0, T.MAGIC.length).equals(T.MAGIC)) throw new Error('这不是一个人格包');
        if (head.length < T.MAGIC.length + 4 || head.length < T.MAGIC.length + 4 + head.readUInt32LE(T.MAGIC.length)) continue;
        const parsed = T.parseHeader(head);
        header = parsed.header; files = header.files || [];
        homeDir = path.resolve(await resolveTarget(header));
        if (fs.existsSync(homeDir) && fs.readdirSync(homeDir).length) throw new Error(`目标目录非空: ${homeDir}`);
        await fsp.mkdir(homeDir, { recursive: true });
        created = true;
        chunk = head.subarray(parsed.offset); head = null;
        await openNext();
      }
      let off = 0;
      while (off < chunk.length) {
        if (idx >= files.length) { tail.push(chunk.subarray(off)); break; }
        const piece = chunk.subarray(off, off + Math.min(remaining, chunk.length - off));
        hash.update(piece); await fh.write(piece);
        off += piece.length; remaining -= piece.length;
        if (remaining === 0) { await fh.close(); fh = null; idx += 1; await openNext(); }
      }
    }
    if (!header) throw new Error('这不是一个人格包');
    if (idx < files.length) throw incomplete();
    const rest = Buffer.concat(tail);
    const digest = hash.digest();
    const good = header.format === T.FORMAT_V2
      ? !rest.length && (!header.sha256 || digest.toString('hex') === header.sha256)
      : rest.length === 32 && rest.equals(digest);
    if (!good) throw (header.format === T.FORMAT && rest.length < 32 ? incomplete() : new Error('人格包校验和不符, 内容可能已损坏'));
    return { header, homeDir, files: files.map((f) => f.path), volumes: vols.length };
  } catch (e) {
    if (fh) { try { await fh.close(); } catch (_) {} }
    if (created) { try { await fsp.rm(homeDir, { recursive: true, force: true }); } catch (_) {} }
    if (e && (e.code === 'Z_BUF_ERROR' || /unexpected end of file/i.test(e.message || ''))) throw incomplete();
    if (e && e.code && /^Z_/.test(e.code)) throw new Error('文件损坏或不是人格包(解压失败)');
    throw e;
  }
}

module.exports = { volumeName, volumePaths, walkAsync, entrySize, packToVolumes, unpackFromVolumes };
