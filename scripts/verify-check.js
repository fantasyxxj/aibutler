#!/usr/bin/env node
// 打包前查验收清单 verify/<package.json 版本>.md: 没有这份文件、或哪条改动缺「凭据」「出厂知识/规矩」那一行, 就报红退出。
// 一个 `## ` 小节里写了「- 验法」就算一条改动; 门禁 / 成品验收这类不写验法的小节不查。
// 「出厂知识/规矩」一行写改了哪几条, 或「不涉及」加理由 —— 光写「不涉及」不算填了(作者 12-23 定: 这一行和凭据一样, 空着不许打包)。
//
// 用法: node scripts/verify-check.js [版本号]     dist.js 打包前自动跑。
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

// 行首「- 标签: 内容」, 冒号全角半角都认; 返回内容(去掉首尾空白), 没有这一行返回 null。
function field(lines, label) {
  const re = new RegExp(`^-\\s*${label.replace(/[/]/g, '\\/')}\\s*[:：]\\s*(.*)$`);
  for (const l of lines) { const m = l.match(re); if (m) return m[1].trim(); }
  return null;
}

function check(text) {
  const problems = [];
  const sections = text.split(/^## /m).slice(1);
  for (const s of sections) {
    const lines = s.split('\n');
    const title = lines[0].trim();
    if (field(lines, '验法') === null) continue;
    const proof = field(lines, '凭据');
    if (!proof) problems.push(`「${title}」缺凭据`);
    const fk = field(lines, '出厂知识/规矩');
    if (!fk) problems.push(`「${title}」缺「出厂知识/规矩」一行`);
    else if (/^不涉及[\s。.,，;；]*$/.test(fk)) problems.push(`「${title}」写了不涉及但没写理由`);
  }
  return problems;
}

function main(version) {
  const file = path.join(ROOT, 'verify', `${version}.md`);
  if (!fs.existsSync(file)) return [`没有验收清单 verify/${version}.md`];
  return check(fs.readFileSync(file, 'utf8'));
}

if (require.main === module) {
  const version = process.argv[2] || require(path.join(ROOT, 'package.json')).version;
  const problems = main(version);
  if (problems.length) {
    console.error(`[verify-check] ❌ verify/${version}.md 不许打包:\n${problems.map((p) => '  - ' + p).join('\n')}`);
    process.exit(1);
  }
  console.log(`[verify-check] ✅ verify/${version}.md 每条改动都有凭据和出厂知识/规矩`);
}

module.exports = { check, main };
