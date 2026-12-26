// test-suite-schema.js — 套件的表结构(作者 12-16 定, 见 core/suite-schema.js):
// 有 schema.json 的套件表只在那一处声明、加字段加一版、插件不许自带建表也不许运行时改表;
// 没有 schema.json 的老套件, 同一张表写法不一致时看库里现有的表比列, 不看文件修改时间。不起 electron。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const packages = require('../core/packages');
const dbMod = require('../core/db');
const commands = require('../core/commands');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'suite-schema-'));
const local = packages.ensureLocalDir(tmp);
const put = (rel, p) => { const f = path.join(local, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(p)); };
const ui = (id, setup) => ({ type: 'ui', id, version: '1.0.0', html: '<div></div>', await_result: false, ...(setup ? { db_setup: setup } : {}) });
const conn = dbMod.create({ controlDir: path.join(tmp, 'ctrl'), dataDir: tmp });
let all;
const reload = () => { all = packages.loadAll({ dataDir: tmp }); commands.pkgCommandsReset(); commands.loadFromPackages(all); };
const by = (id) => all.accepted.find((x) => x.id === id);
const rej = (id) => all.rejected.find((x) => x.id === id);
const run = (pkg, op, sql, params = []) => conn.runOp(pkg, op, sql, params);

const V1 = { v: 1, sql: ['CREATE TABLE cases (id INTEGER PRIMARY KEY, title TEXT)'] };
const V2 = { v: 2, sql: ['ALTER TABLE cases ADD COLUMN amount REAL'] };

console.log('\n[有 schema.json 的套件]');
put('aml/schema.json', { schema_version: 1, migrations: [V1] });
put('aml/case_file.json', ui('case_file'));
put('aml/evidence.json', ui('evidence'));
put('aml/rogue.json', ui('rogue', ['CREATE TABLE IF NOT EXISTS cases (id INTEGER PRIMARY KEY, title TEXT)']));
reload();
ok(!all.accepted.some((x) => x.type === 'schema'), 'schema.json 不当插件装');
ok(by('case_file') && by('case_file').suite_schema && by('case_file').suite_schema.schema_version === 1, '套件里的插件带着套件的表结构声明');
ok(!by('rogue') && rej('rogue') && rej('rogue').code === 'suite_schema_owns_tables' && /schema\.json/.test(rej('rogue').message), '自带 db_setup 的插件不装, 说明移进 schema.json');
let r = run('case_file', 'run', 'INSERT INTO cases (title) VALUES (?)', ['案件一']);
ok(r.ok, '表按 schema.json 第 1 版建好, 直接能写');
r = run('evidence', 'query', 'SELECT title FROM cases');
ok(r.ok && r.rows.length === 1 && r.rows[0].title === '案件一', '同套件另一个插件读得到');
r = run('evidence', 'run', 'ALTER TABLE cases ADD COLUMN sneaky TEXT');
ok(!r.ok && r.code === 'ddl_forbidden' && /schema\.json/.test(r.message), '插件运行时改表被拦, 提示去 schema.json 加一版');
r = run('evidence', 'run', 'CREATE TABLE IF NOT EXISTS side (x TEXT)');
ok(!r.ok && r.code === 'ddl_forbidden', '插件运行时建新表也被拦');

console.log('\n[加字段 = 加一版]');
put('aml/schema.json', { schema_version: 2, migrations: [V1, V2] });
reload();
r = run('case_file', 'run', 'UPDATE cases SET amount = ? WHERE title = ?', [5000, '案件一']);
ok(r.ok && r.changes === 1, '不重启, 第 2 版补跑上去, 新字段能写');
r = run('evidence', 'query', 'SELECT title, amount FROM cases');
ok(r.ok && r.rows[0].title === '案件一' && r.rows[0].amount === 5000, '旧数据还在, 新字段有值');
r = run('evidence', 'query', 'SELECT version FROM _schema_version');
ok(r.ok && r.rows[0].version === 2, '库里记着现在是第 2 版');
reload();
r = run('evidence', 'query', "SELECT count(*) AS n FROM pragma_table_info('cases') WHERE name = 'amount'");
ok(r.ok && r.rows[0].n === 1, '再装一遍不重跑已跑过的版本');

console.log('\n[声明写坏 · 升级失败]');
put('aml/schema.json', { schema_version: 3, migrations: [V1, V2] });
reload();
ok(all.rejected.some((x) => x.code === 'bad_suite_schema' && /schema_version/.test(x.message)), '版本号跟 migrations 对不上: 报出来');
put('aml/schema.json', { schema_version: 3, migrations: [V1, V2, { v: 3, sql: ['ALTER TABLE nope ADD COLUMN x TEXT'] }] });
reload();
r = run('case_file', 'query', 'SELECT * FROM cases');
ok(!r.ok && /升级失败/.test(r.message) && /v=3/.test(r.message), '某一版跑不过: 不带着半截结构读写, 说清停在哪一版');
put('aml/schema.json', { schema_version: 3, migrations: [V1, V2, { v: 3, sql: ['ALTER TABLE cases ADD COLUMN owner TEXT'] }] });
reload();
r = run('case_file', 'query', 'SELECT title, amount, owner FROM cases');
ok(r.ok && r.rows.length === 1, '把那一版改对再装: 不重启就恢复, 数据还在');

console.log('\n[没有 schema.json 的老套件: 看库里现有的表]');
const OLD = 'CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY, title TEXT)';
put('old/a.json', ui('a', [OLD]));
reload();
run('a', 'run', OLD);
run('a', 'run', 'ALTER TABLE ledger ADD COLUMN memo TEXT');   // 老套件运行时改表照旧不拦
put('old/b.json', ui('b', ['CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY, memo TEXT)']));
put('old/c.json', ui('c', ['CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY, amount REAL)']));
reload();
ok(by('b'), '声明的列库里都有: 装(写法跟别人不一样也没关系)');
ok(!by('c') && rej('c') && rej('c').code === 'suite_table_conflict' && /库里现有/.test(rej('c').message) && /amount/.test(rej('c').message), '库里没有的列: 不装, 说清缺哪几列');
const later = new Date(Date.now() + 60000);
fs.utimesSync(path.join(local, 'old', 'a.json'), later, later);   // 更新了最早那个插件
reload();
ok(by('a') && by('b'), '改了最早那个插件(修改时间变最新)也不会被误拒');

console.log(`\n${pass} 过 / ${fail} 挂`);
conn.close();
process.exit(fail ? 1 : 0);
