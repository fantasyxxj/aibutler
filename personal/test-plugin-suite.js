// test-plugin-suite.js — 插件套件(作者 12-15 定): packages.local 下一个文件 = 一个插件, 一个子目录 = 一个套件,
// 套件里的插件共用目录里的 data.sqlite, 套件之间不共享。
// 守: 扫描认子目录 · 单放与套件里重复时认套件那份 · 同表不同建表语句拦后来的 · 共用库/隔离 ·
// 搬进套件不用重启 · 旧库并进套件只并一次 · plugin-db/<套件名>.json 能指定套件库。不起 electron。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const packages = require('../core/packages');
const dbMod = require('../core/db');
const commands = require('../core/commands');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'suite-'));
const local = packages.ensureLocalDir(tmp);
const put = (rel, p) => { const f = path.join(local, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(p)); };
const ui = (id, setup) => ({ type: 'ui', id, version: '1.0.0', html: '<div></div>', await_result: false, ...(setup ? { db_setup: setup } : {}) });
const CASES = 'CREATE TABLE IF NOT EXISTS cases (id INTEGER PRIMARY KEY, title TEXT)';

console.log('\n[扫描: 文件是插件, 目录是套件]');
put('solo.json', ui('solo', ['CREATE TABLE IF NOT EXISTS notes (t TEXT)']));
put('aml/case_file.json', ui('case_file', [CASES]));
put('aml/evidence.json', ui('evidence', ['create   table if not exists CASES (id integer primary key,   title text)', 'CREATE TABLE IF NOT EXISTS ev (case_id INTEGER, note TEXT)']));
put('other/peek.json', ui('peek', [CASES]));
put('.backup/ghost.json', ui('ghost'));
let all = packages.loadAll({ dataDir: tmp });
const by = (id) => all.accepted.find((x) => x.id === id);
ok(by('solo') && !by('solo').suite, '单放的文件: 单独插件, 不属于套件');
ok(by('case_file').suite === 'aml' && by('evidence').suite === 'aml', '目录 aml 里的两个插件属于套件 aml');
ok(by('case_file').suite_db === path.join(local, 'aml', 'data.sqlite'), '套件库就在套件目录里');
ok(!by('ghost'), '不合规的目录名(.backup)不算套件');
ok(by('evidence'), '同一张表写法不同(大小写 · 空白)不算冲突');

console.log('\n[重复与冲突]');
put('evidence.json', ui('evidence'));
put('aml/bad.json', ui('bad', ['CREATE TABLE IF NOT EXISTS cases (id TEXT, title TEXT, extra TEXT)']));
all = packages.loadAll({ dataDir: tmp });
const rej = (code) => all.rejected.find((x) => x.code === code);
ok(rej('duplicate_in_suite') && rej('duplicate_in_suite').file === path.join(local, 'evidence.json'), '单放一份又在套件里一份: 认套件里的, 单放的说明原因不装');
ok(by('evidence') && by('evidence').suite === 'aml', '装上的是套件里那份');
const conf = rej('suite_table_conflict');
ok(conf && conf.id === 'bad' && /cases/.test(conf.message) && /case_file/.test(conf.message), '同套件同表不同建表语句: 拦后来的, 说清哪张表跟谁冲突');
ok(!by('bad'), '冲突的那个没装');
fs.unlinkSync(path.join(local, 'evidence.json'));
fs.unlinkSync(path.join(local, 'aml', 'bad.json'));

console.log('\n[共用库 · 隔离]');
const ctrl = path.join(tmp, 'ctrl');
const conn = dbMod.create({ controlDir: ctrl, dataDir: tmp });
commands.pkgCommandsReset();
commands.loadFromPackages(packages.loadAll({ dataDir: tmp }));
const run = (pkg, op, sql, params = []) => conn.runOp(pkg, op, sql, params);
run('case_file', 'run', CASES);
run('case_file', 'run', 'INSERT INTO cases (title) VALUES (?)', ['案件一']);
run('evidence', 'run', CASES);
const seen = run('evidence', 'query', 'SELECT title FROM cases');
ok(seen.ok && seen.rows.length === 1 && seen.rows[0].title === '案件一', '同套件另一个插件读得到案件表');
ok(fs.existsSync(path.join(local, 'aml', 'data.sqlite')), '库文件落在 packages.local/aml/data.sqlite');
run('peek', 'run', CASES);
const other = run('peek', 'query', 'SELECT * FROM cases');
ok(other.ok && other.rows.length === 0, '别的套件同名表是自己那份, 读不到 aml 的数据');
run('solo', 'run', 'CREATE TABLE IF NOT EXISTS notes (t TEXT)');
ok(fs.existsSync(path.join(ctrl, 'plugin-db', 'solo.sqlite')), '单独插件照旧用 plugin-db/<id>.sqlite');

console.log('\n[搬进套件: 不重启 · 旧数据并进来 · 只并一次]');
// 旧做法: intake 单放, 另一个 log 用 plugin-db/log.json 指向 intake 的库(钱安安现在就是这样配的)
put('intake.json', ui('intake'));
put('log.json', ui('log'));
fs.mkdirSync(path.join(ctrl, 'plugin-db'), { recursive: true });
fs.writeFileSync(path.join(ctrl, 'plugin-db', 'log.json'), JSON.stringify({ driver: 'sqlite', file: path.join(ctrl, 'plugin-db', 'intake.sqlite') }));
commands.loadFromPackages(packages.loadAll({ dataDir: tmp }));
run('intake', 'run', 'CREATE TABLE IF NOT EXISTS intake_rows (who TEXT)');   // 没主键: 并两次就会翻倍
run('intake', 'run', "INSERT INTO intake_rows VALUES ('甲'), ('乙')");
run('intake', 'run', CASES);
run('intake', 'run', 'INSERT INTO cases (id, title) VALUES (1, ?), (7, ?)', ['旧案件一(同号)', '旧案件七']);
ok(run('log', 'query', 'SELECT * FROM intake_rows').rows.length === 2, '搬之前: log 经配置读的是 intake 的旧库');
fs.renameSync(path.join(local, 'intake.json'), path.join(local, 'aml', 'intake.json'));
fs.renameSync(path.join(local, 'log.json'), path.join(local, 'aml', 'log.json'));
commands.pkgCommandsReset();
commands.loadFromPackages(packages.loadAll({ dataDir: tmp }));
const moved = run('intake', 'query', 'SELECT who FROM intake_rows ORDER BY who');
ok(moved.ok && moved.rows.length === 2, '同一个进程里搬进套件就换库, 旧表连数据并进来了');
ok(run('log', 'query', 'SELECT * FROM intake_rows').rows.length === 2, '指向同一旧库的第二个插件: 不重复并(没主键的表行数不翻倍)');
const cases = run('case_file', 'query', 'SELECT id, title FROM cases ORDER BY id').rows;
ok(cases.length === 2 && cases[0].title === '案件一' && cases[1].title === '旧案件七', '已有的表按主键 INSERT OR IGNORE: 套件里的不被旧的盖掉, 新的补进来');
ok(fs.existsSync(path.join(ctrl, 'plugin-db', 'intake.sqlite')), '旧库文件留着当备份');
const imp = run('case_file', 'query', 'SELECT source FROM _suite_imports');
ok(imp.rows.length === 1, '并过的来源记一笔, 只并一次');

console.log('\n[plugin-db/<套件名>.json 指定套件库: 人格自己的脚本也读写那个库]');
// 钱安安的做法: 脚本直接写 plugin-db/script.sqlite, 插件 ledger 原来就用它; 搬进套件 kit 后要跟脚本还是同一个文件
const scriptDb = path.join(ctrl, 'plugin-db', 'script.sqlite');
put('ledger.json', ui('ledger'));
fs.writeFileSync(path.join(ctrl, 'plugin-db', 'ledger.json'), JSON.stringify({ driver: 'sqlite', file: scriptDb }));
commands.loadFromPackages(packages.loadAll({ dataDir: tmp }));
run('ledger', 'run', 'CREATE TABLE IF NOT EXISTS rows (v TEXT)');
run('ledger', 'run', "INSERT INTO rows VALUES ('搬前')");
fs.writeFileSync(path.join(ctrl, 'plugin-db', 'kit.json'), JSON.stringify({ driver: 'sqlite', file: scriptDb }));
fs.mkdirSync(path.join(local, 'kit'), { recursive: true });
fs.renameSync(path.join(local, 'ledger.json'), path.join(local, 'kit', 'ledger.json'));
put('kit/viewer.json', ui('viewer'));
commands.pkgCommandsReset();
commands.loadFromPackages(packages.loadAll({ dataDir: tmp }));
run('ledger', 'run', "INSERT INTO rows VALUES ('搬后插件写')");
const { Database } = require('node-sqlite3-wasm');
const script = new Database(scriptDb);
script.run("INSERT INTO rows VALUES ('脚本写')");
script.close();
const vs = run('viewer', 'query', 'SELECT v FROM rows ORDER BY rowid');
ok(vs.ok && vs.rows.map((r) => r.v).join(',') === '搬前,搬后插件写,脚本写', '套件里另一个插件读到的就是脚本那个库: 搬前、插件写、脚本写三行都在, 一行不翻倍');
ok(!fs.existsSync(path.join(local, 'kit', 'data.sqlite')), '指定了库文件就不在套件目录另建 data.sqlite');
const conn2 = dbMod.create({ controlDir: path.join(tmp, 'ctrl2'), dataDir: tmp });
fs.mkdirSync(path.join(tmp, 'ctrl2', 'plugin-db'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'ctrl2', 'plugin-db', 'other.json'), JSON.stringify({ driver: 'mysql', host: 'x' }));
conn2.runOp('peek', 'run', CASES);
ok(fs.existsSync(path.join(local, 'other', 'data.sqlite')), '套件名配置写的不是 sqlite: 不认, 照旧用套件目录里的 data.sqlite');
conn2.close();

conn.close();
console.log(`\n${pass} 过 / ${fail} 挂`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
