// attachment-file.js — 用户拖/贴进来的非图片附件落盘(图片那份在 main.js saveImageAttachment)。
// 内容不再整份塞给模型, 人格拿路径自己读(PDF 按页读、Office 自己找工具) —— 12-15 起。
// 不落盘的话清空重启后人格手里只剩回顾里的头尾摘录, 又无文件可重读, 会以为"传输时被截断"。
// 落到 <人格目录>/attachments/YYYY-MM-DD/<hash8>-<原文件名>: 保留原名人和人格都认得, hash 前缀去重防同名覆盖。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function dateDir() { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }

// 返回绝对路径。文件名里 Windows 不收的字符和控制字符换成 _, 过长只留尾部(扩展名在尾部)。
function saveFileAttachment(homeDir, a) {
  const buf = Buffer.from(a.base64 || '', 'base64');
  const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8);
  const base = path.basename(String(a.name || 'file')).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(-120) || 'file';
  const dir = path.join(homeDir, 'attachments', dateDir());
  fs.mkdirSync(dir, { recursive: true });
  const full = path.join(dir, `${hash}-${base}`);
  if (!fs.existsSync(full)) fs.writeFileSync(full, buf);
  return full;
}

module.exports = { saveFileAttachment };
