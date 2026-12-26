// test-guard-patterns.js — 授权三档认命令的写法表(core/guard-patterns.js + core/config/main/guard_patterns.json, 分类在 core/guard-rules.js):
// 12-25 回放 1.3.6 之后真实被拦的命令(误拦的要放行、拦对的照拦且「以后都允许」的对象要对) · 改覆盖层当场生效 ·
// 某一项写坏只那一项退回出厂 · 热更新收这份文件。跑法: node personal/test-guard-patterns.js
// 12-25 三档改版后按新设计改了期望的四条(其余照旧): curl -G 查外网算联网(只读 GET 只放本机) · 删的东西散在两个目录给两条目录规则 ·
// python -c 里删文件存成这段代码的指纹规则 · ssh 双引号里的 $(…) 是本机 shell 先跑的, 按里面那条判
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const host = require('../core/host');
const { createConfigLoader, FACTORY_CONFIG_DIR } = require('../core/config-loader');
const G = require('../core/cautious-gate');
const GR = require('../core/guard-rules');
const RR = require('../core/remote-readonly');

let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'guardpat-'));
const over = path.join(tmp, 'override');
fs.mkdirSync(path.join(over, 'main'), { recursive: true });
const cfg = createConfigLoader({ sources: [over, FACTORY_CONFIG_DIR] });
host.install({ config: cfg });
const abs = (p) => path.resolve(String(p).replace(/^~\//, os.homedir() + '/'));
const V = (c) => G.bashVerdict(c);
// 撤不回那几类(删除 · 联网 · 写库)点「以后这条都允许」会存成什么, 几条用空格连起来; 认不准的不给
const O = (c) => [...new Set(GR.analyze(c).flatMap((s) => s.needs).filter((n) => /^(delete|network|db)$/.test(n.cat))
  .map(GR.proposal).filter(Boolean).map((r) => `${r.kind}:${r.value}`))].join(' ');

(async () => {
  console.log('\n[1] 误拦的六类: 放行(或只算改本机文件)');
  ok(V(`ssh -o ConnectTimeout=10 ec2-user@10.0.0.1 'grep -E "g_settle\\b|g_settle " /x/daemon.log | grep -E "slot=?(19|20)|20:|19:" | tail -40' 2>&1 | tail -45`) === null,
    '只读 ssh: 引号里的 | 不当管道');
  ok(V(`ssh root@10.0.0.2 'cd /home/*/logs; grep -i explain w.log | tail -6; echo ----; grep -nE "ERROR|Exception" e.log | tail -15; date'`) === null,
    '只读 ssh: cd + 多段 grep');
  ok(V('W=/x/dev; R=/x/src; rsync -a --exclude config.js $R/extension/ $W/tool/extension/ && cp $R/package.json $W/tool/') === 'write',
    '两端都是本机的 rsync 算改文件, 不算远程');
  ok(V(`cd /x/repo; sed -i '' 's/0.3.0/0.3.1/' package.json; rsync -a server package.json "$HOME/tools/"; git commit -qm "Profile vault 0.3.1: add a password"`) === 'write',
    '本机 rsync + 提交说明里的「0.3.1:」不当主机');
  ok(V('for i in $(seq 1 20); do curl -s -m 2 http://127.0.0.1:9222/json/version >/dev/null && break; sleep 2; done; pgrep -f "Electron \\." | wc -l') === null,
    'curl GET 后面的 pgrep -f 不当 curl -F');
  ok(V(`cd /x; python3 -c "\nimport sqlite3\nc=sqlite3.connect(':memory:')\nc.execute('create table t(a)')\nprint(1)\n"`) === null,
    'python 内存库 create table 不算写库');

  console.log('\n[2] 拦对的照拦, 「一直允许」的对象要对');
  ok(V('ssh root@10.0.0.2 "systemctl restart x"') === 'remote' && O('ssh root@10.0.0.2 "systemctl restart x"') === 'host:10.0.0.2', '会改东西的 ssh 照拦, 对象是那台机器');
  ok(V('rsync -a dist/ deploy@web1.example.com:/srv/app/') === 'remote' && O('rsync -a dist/ deploy@web1.example.com:/srv/app/') === 'host:web1.example.com', '往别的机器 rsync 照拦');
  ok(V('scp a.txt $H:/tmp/') === 'remote', '目标是 $H:/x 认不出哪台, 按远程算');
  ok(V(`sqlite3 ~/.dev/secretary/data.sqlite "delete from interaction"`) === 'remote' && O(`sqlite3 ~/.dev/secretary/data.sqlite "delete from interaction"`) === `db:${abs('~/.dev/secretary/data.sqlite')}`, 'sqlite3 写库照拦, 对象是库文件');
  const ins = 'DB="/x/app/plugin-db/aml_laws.sqlite"; cp "$DB" /x/bak.sqlite\nsqlite3 "$DB" "insert into penalties(id,url) values(1,\'https://www.nfra.gov.cn/a\')"';
  ok(V(ins) === 'remote' && O(ins) === 'db:/x/app/plugin-db/aml_laws.sqlite', 'SQL 数据里的网址不当主机, 对象按 $DB 展开成库文件');
  ok(V('sqlite3 /x/a.db <<EOF\ninsert into t values(1);\nEOF') === 'remote', 'heredoc 喂进 sqlite3 的写语句照拦');
  ok(V('python3 - <<EOF\nimport sqlite3\nc=sqlite3.connect("/x/a.db")\nc.execute("delete from t")\nEOF') === 'remote', 'python 连本机库文件写库照拦');
  ok(V('T=$(cat ~/.tk); curl -s -X POST -H "Authorization: Bearer $T" https://api.example.com/run -d @a.json') === 'remote' && O('T=$(cat ~/.tk); curl -s -X POST https://api.example.com/run -d @a.json') === 'host:api.example.com', 'curl POST 照拦, 对象是那台机器');
  ok(V("curl -s -G https://api.example.com/q -d 'a=1'") === null && V("curl -s -G http://127.0.0.1:8080/q -d 'a=1'") === null, 'curl -G 是查询: 查外网算读外网(只谨慎档问), 默认档不拦');
  const rmW = 'W=/Users/u/verify/m1; cd /Users/u/tools; rm -rf $W && mkdir -p $W; cat > $W/m.js <<E\nrequire("/Applications/全能管家.app/Contents/MacOS/x")\nE';
  ok(V(rmW) === 'delete' && O(rmW) === 'dir:/Users/u/verify', 'rm -rf $W 按 W=… 展开, 不去抓 heredoc 里的路径');
  ok(O('S=/x/.work/secv8; rm -rf $S/pkgcopy && cp ~/.dev/a.sqlite $S/pkgcopy/') === 'dir:/x/.work/secv8', 'rm -rf $S/sub 展开');
  ok(V('rm -r $T/mono') === 'delete' && O('rm -r $T/mono') === '', '变量没赋值: 照拦, 但不给「一直允许」');
  ok(O('cd /x/jobs && rm -f a.log; nohup bash w.sh > w.out 2>&1 &') === 'dir:/x/jobs', '相对路径按 cd 补全');
  ok(O('rm -f /x/a/1.txt /y/b/2.txt') === 'dir:/x/a dir:/y/b', '删的东西散在两个目录: 各给一条目录规则, 不拿一个目录顺带放过别处');
  ok(/^inline:[0-9a-f]{64}$/.test(O('python3 -c "import os; os.remove(\'/x/a.txt\')"')), 'python -c 里删文件: 路径认不准, 存成这段代码的指纹');
  ok(V('ssh h "cat $(rm -rf /x)"') === 'delete', '双引号里的 $(…) 是本机先跑的: 拆出来照删除判');
  ok(V('ssh h "grep a b > /x/out"') === 'remote', '远程重定向写文件照拦');

  console.log('\n[3] 写法表在配置里: 改覆盖层当场生效, 写坏的一项退回出厂');
  ok(V('fancyrm /x/a') === null, '改之前: 不认识 fancyrm');
  const f = JSON.parse(fs.readFileSync(path.join(FACTORY_CONFIG_DIR, 'main', 'guard_patterns.json'), 'utf8'));
  f.commands.delete.push('fancyrm');
  f.commands.args.curl = [{ if: '([', class: 'network', _doc: '故意写坏' }];
  const errs = []; const ce = console.error; console.error = (...a) => errs.push(a.join(' '));
  fs.writeFileSync(path.join(over, 'main', 'guard_patterns.json'), JSON.stringify(f));
  await sleep(400);   // config-loader 监听目录, 100ms 防抖后清缓存
  ok(V('fancyrm /x/a') === 'delete', '覆盖层加了 fancyrm, 不重启就认');
  ok(O('fancyrm /x/a') === 'dir:/x', '新加的删除命令, 「一直允许」的对象也认得出');
  ok(V('curl -s -X POST https://a.example.com -d x') === 'remote' && V('curl -s http://127.0.0.1:1/x') === null, 'curl 的规则写坏了, 这一项退回出厂, 照样分得清');
  console.error = ce;
  ok(errs.some((e) => /commands\.curl 写坏了/.test(e)), '写坏的那一项报了一行日志');
  fs.writeFileSync(path.join(over, 'main', 'guard_patterns.json'), '{ broken');
  await sleep(400);
  console.error = () => {};
  ok(V('rm /x/a') === 'delete' && V('fancyrm /x/a') === null, '整份不是 JSON: 退回出厂, 不会全放行');
  console.error = ce;
  fs.rmSync(path.join(over, 'main', 'guard_patterns.json'));
  cfg._clearCache();   // 规矩热更新换上新版后就是这么清的(core/rules-update.js)
  ok(V('rm /x/a') === 'delete', '删掉覆盖、清缓存后回到出厂');

  console.log('\n[4] 规矩热更新收这份文件, 不收别的 json');
  const { ALLOWED } = require('../core/rules-update');
  ok(ALLOWED.test('main/guard_patterns.json'), '收 main/guard_patterns.json');
  ok(!ALLOWED.test('main/builtin_tools.json') && !ALLOWED.test('main/rule_registry.json'), '工具清单、规矩登记表不收');

  console.log('\n[5] 切段工具');
  ok(RR.segments('a "x|y" | b; c && d').length === 4, '引号里的 | 不切');
  ok(RR.firstCmd('do sudo /opt/homebrew/bin/mysql -e x') === 'mysql', '跳过 do/sudo, 取程序名');
  ok(RR.assignments('export A=/x; B=$A/y; C=$Z').get('B') === '/x/y' && !RR.assignments('C=$Z').has('C'), '变量赋值能接着展开, 认不出的不记');

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
