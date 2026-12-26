// suite-schema.js — 插件套件的表结构由谁说了算(作者 12-16 定)。
//
// 套件 = packages.local 下一个子目录, 里面的插件共用目录里那个 data.sqlite(见 core/packages.js)。
// 表结构有两种管法:
//   ① 套件目录里放 schema.json(SCHEMA_FILE): 整个套件的表只在这一处声明 ——
//      schema_version + migrations[{v, sql:[…]}], 跟行业库的 schema 包同一个形状、同一个 migrate
//      (core/schema-packages.js)。加字段 = 加一版。此时插件不许自带 db_setup(建表归 schema.json 管),
//      运行时也不许改表结构(core/db.js 把套件库当 managed 库拦 DDL)。
//   ② 没有 schema.json 的老套件: 插件照旧用 db_setup 建表。同一张表几个插件写法不一样时,
//      看库里现在那张表本身 —— 插件声明的列库里都有就装, 缺列的拒装并说清缺哪几列。
//      库里还没这张表(套件刚建)时才按先来后到(文件落盘时间)。
'use strict';

const fs = require('fs');
const path = require('path');
const schemaPackages = require('./schema-packages');

const SCHEMA_FILE = 'schema.json';

/* 读套件目录里的 schema.json。没有 → null; 有但写坏了 → { error }。
   id 不必写, 缺省就是套件名; type 缺省 schema。形状检查与行业 schema 包共用一份。 */
function readSuiteSchema(suiteDir, suite) {
  const file = path.join(suiteDir, SCHEMA_FILE);
  if (!fs.existsSync(file)) return null;
  let p;
  try { p = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return { file, error: `schema.json 不是合法 JSON: ${e.message}` }; }
  if (!p || typeof p !== 'object') return { file, error: 'schema.json 是空的' };
  const payload = { ...p, type: p.type || 'schema', id: p.id || suite };
  const bad = schemaPackages.checkPayload(payload);
  if (bad) return { file, error: `schema.json: ${bad}` };
  return { file, payload, tables: tablesOf(payload.migrations.flatMap((m) => m.sql)) };
}

function tableOf(stmt) {
  const m = /^\s*create\s+table\s+(?:if\s+not\s+exists\s+)?["`[]?([A-Za-z_]\w*)/i.exec(String(stmt));
  return m ? m[1].toLowerCase() : null;
}
function tablesOf(stmts) { return new Set(stmts.map(tableOf).filter(Boolean)); }

/* 建表语句里声明的列名(小写)。只认括号里顶层逗号分开的各项, 跳过表级约束。 */
function columnsOf(stmt) {
  const s = String(stmt);
  const open = s.indexOf('(');
  if (open < 0) return [];
  let depth = 0, cur = '';
  const items = [];
  for (const ch of s.slice(open + 1)) {
    if (ch === '(') depth++;
    if (ch === ')') { if (depth === 0) break; depth--; }
    if (ch === ',' && depth === 0) { items.push(cur); cur = ''; continue; }
    cur += ch;
  }
  items.push(cur);
  const out = [];
  for (const it of items) {
    const m = /^\s*["`[]?([A-Za-z_]\w*)/.exec(it);
    if (!m) continue;
    if (/^(primary|unique|check|foreign|constraint)$/i.test(m[1])) continue;
    out.push(m[1].toLowerCase());
  }
  return out;
}

/* 库里现有的表 → 列名集合。库文件还没有就返回空 Map。只读打开, 用完就关。 */
function existingColumns(dbFile) {
  const out = new Map();
  if (!dbFile || !fs.existsSync(dbFile)) return out;
  let db;
  try {
    const { Database } = require('node-sqlite3-wasm');
    db = new Database(dbFile, { readOnly: true });
    const tables = db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
    for (const { name } of tables) {
      const cols = db.all(`PRAGMA table_info("${String(name).replace(/"/g, '""')}")`).map((c) => String(c.name).toLowerCase());
      out.set(String(name).toLowerCase(), new Set(cols));
    }
  } catch (e) {
    console.error(`[suite] 读不了 ${dbFile} 的表结构: ${e && e.message}`);
  } finally { try { if (db) db.close(); } catch (_) {} }
  return out;
}

/* 套件里该拒装的插件。list = 已收下的插件(带 suite / suite_db / suite_schema)。
   返回 [{ pkg, code, message }]。 */
function suiteConflicts(list) {
  const out = [];
  const members = list.filter((x) => x.suite);
  // ① 有 schema.json 的套件: 插件自带建表语句一律不装
  for (const p of members) {
    if (!p.suite_schema || !Array.isArray(p.db_setup) || !p.db_setup.length) continue;
    const owned = [...tablesOf(p.db_setup)];
    out.push({ pkg: p, code: 'suite_schema_owns_tables',
               message: `套件 ${p.suite} 的表结构由 ${SCHEMA_FILE} 统一管, ${p.id} 不能自带 db_setup`
                        + (owned.length ? `(${owned.join(', ')})` : '')
                        + ` —— 把这几句建表移进 ${SCHEMA_FILE} 的 migrations(新表或加字段就加一版), 再删掉插件里的 db_setup` });
  }
  // ② 没有 schema.json 的老套件: 按库里现有的表比列
  const bySuite = new Map();
  for (const p of members) {
    if (p.suite_schema || out.some((o) => o.pkg === p)) continue;
    if (!bySuite.has(p.suite_db)) bySuite.set(p.suite_db, []);
    bySuite.get(p.suite_db).push(p);
  }
  const mt = (f) => { try { return fs.statSync(f).mtimeMs; } catch (_) { return 0; } };
  for (const [dbFile, ps] of bySuite) {
    const have = existingColumns(dbFile);
    const firstDecl = new Map();   // 库里还没有的表: 先来那个插件声明的列
    for (const p of ps.slice().sort((a, b) => mt(a.file) - mt(b.file))) {
      for (const stmt of Array.isArray(p.db_setup) ? p.db_setup : []) {
        const t = tableOf(stmt);
        if (!t) continue;
        const want = columnsOf(stmt);
        let ref = have.get(t), refWho = '库里现有的';
        if (!ref) {
          const first = firstDecl.get(t);
          if (!first) { firstDecl.set(t, { pkg: p, cols: new Set(want) }); continue; }
          if (first.pkg === p) continue;
          ref = first.cols; refWho = `${first.pkg.id} 建的`;
        }
        const missing = want.filter((c) => !ref.has(c));
        if (!missing.length) continue;
        out.push({ pkg: p, code: 'suite_table_conflict',
                   message: `套件 ${p.suite} 里${refWho}表 ${t} 没有 ${p.id} 要用的列 ${missing.join(', ')} —— `
                            + `改插件按现有的列读写, 或者给这个套件写 ${SCHEMA_FILE} 正式加字段` });
        break;
      }
    }
  }
  return out;
}

module.exports = { SCHEMA_FILE, readSuiteSchema, suiteConflicts, columnsOf, tablesOf };
