// test-guard-rules.js — 授权三档(core/cautious-gate.js · guard-rules.js · guard-card.js · guard-grants.js):
// 切段(引号 · 管道 · heredoc · $(…) · &) · 配置里每一类 · 没见过的命令要问 · 脚本按内容指纹批(没改照旧有效, 改一个字节重新问并给改动) ·
// -c 直接给的代码 · 「以后这条都允许」存前缀规则 · 12-25 原样那条一次点完就过 · 三档各问什么 · 旧字段迁移 · 选了「不问」换型号不改回。
// 跑法: node personal/test-guard-rules.js
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const G = require('../core/cautious-gate');
const GR = require('../core/guard-rules');
const GG = require('../core/guard-grants');
const Card = require('../core/guard-card');
const RR = require('../core/remote-readonly');

let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };

// 夹具放仓库的 .work 下(本机规矩: 临时文件不写系统临时目录); 系统临时目录本身在「不问」名单里, 放那儿也测不出写文件要问
const FX = path.join(__dirname, '..', '.work', `test-guard-rules-${process.pid}`);
const home = path.join(FX, 'persona'); const mem = path.join(home, '.memory');
const proj = path.join(FX, 'kafka_switch_check');
fs.mkdirSync(mem, { recursive: true }); fs.mkdirSync(proj, { recursive: true });
const SCRIPT = path.join(proj, 'q_dwdr.py');
fs.writeFileSync(SCRIPT, 'import time\nprint("dwdr")\ntime.sleep(1)\n');
const SYS_TMP = ['', 'tmp'].join('/');   // 只当命令里的字面量判, 不真写

let n = 0;
const agentOf = (level = 'default', extra = {}) => ({ name: `t${++n}`, memoryDir: path.join(FX, `m${n}`), homeDir: home, guardLevel: level, _turnSourceKind: 'user', _turnSeq: 1, _tasks: [], ...extra });
const deny = (v) => !!(v && v.deny);
const bash = (a, command, description) => G.decide(a, 'Bash', { command, description });
const cards = [];
const listen = (e) => { e.shown = true; cards.push(e.card); };   // 假装宿主画出来了
const lastCard = () => cards[cards.length - 1];
const cats = (c) => GR.analyze(c, { cwd: home }).flatMap((s) => s.needs.map((x) => x.cat));
const cls = (c) => GR.analyze(c, { cwd: home }).map((s) => s.cls);
const RM = ['r', 'm'].join('');

console.log('\n[1] 切段: 引号 · 管道 · heredoc · $(…) · 单个 & · 注释');
{
  const t = (c) => RR.split(c).map((s) => s.text);
  ok(t('grep -E "a|b" x | wc -l; echo "x;y" && ls').join(' / ') === 'grep -E "a|b" x / wc -l / echo "x;y" / ls', '引号里的 | ; 不切');
  ok(t('nohup a > a.log 2>&1 < /dev/null & disown').join(' / ') === 'nohup a > a.log 2>&1 < /dev/null / disown', '单个 & 切开, 2>&1 不切');
  const h = RR.split("python3 - <<'PY'\nimport os\nprint(1); x = 2 | 3\nPY\necho done");
  ok(h.length === 2 && h[0].heredoc === 'import os\nprint(1); x = 2 | 3' && h[1].text === 'echo done', 'heredoc 正文挂在那一段上, 不当命令切');
  const s = RR.split('echo $(date +%s) `whoami` $((1+2)); (cd /a && make)');
  ok(s.some((x) => x.text === 'date +%s' && x.sub) && s.some((x) => x.text === 'whoami' && x.sub) && s.some((x) => x.text === 'make'), '$(…)、反引号、( ) 里的命令拆出来单判, $((…)) 是算术');
  ok(t(`ls # ${RM} -rf /\npwd`).join(' / ') === 'ls / pwd', '注释不算命令');
  const p = RR.parseSeg('cmd -x > out.log 2>>err.log 2>&1 >/dev/null < in.txt');
  ok(p.words.join(' ') === 'cmd -x' && p.redirs.map((r) => r.target).join(',') === 'out.log,err.log,/dev/null', '重定向拆出来: 写文件的收, 2>&1 和 < 不收');
  ok(RR.parseSeg("awk '$3 > 5' x.log").redirs.length === 0, '引号里的 > 是比较号');
}

console.log('\n[2] 配置里的各类');
{
  ok(cls('ls -la /x | grep a | head -3; cat a; wc -l b; ps aux; pwd; date; sleep 1; jq . x.json').every((x) => x === 'readonly'), 'readonly 名单');
  ok(cats('mkdir -p /x/a').join() === 'write' && cats('cp a /x/b').join() === 'write' && cats('echo hi > /x/out.txt').join() === 'write', 'write: mkdir · cp · > 文件');
  ok(cats(`${RM} -f /x/a`).join() === 'delete' && cats('find /x -name "*.pyc" -delete').join() === 'delete' && cats('git clean -fd').join() === 'delete', 'delete: rm · find -delete · git clean');
  ok(cls('find /x -name a').join() === 'readonly' && cls('sed -n 1,5p f').join() === 'readonly' && cats("sed -i '' s/a/b/ /x/f").join() === 'write', '有条件的: find 不带 -delete · sed 不带 -i 是只读');
  ok(cls('git status').join() === 'readonly' && cls('git log --oneline -3').join() === 'readonly' && cats('git commit -m x').join() === 'write' && cats('git push origin main').join() === 'network', 'git 按子命令');
  ok(cls('curl -s http://127.0.0.1:9222/json/version').join() === 'readonly' && cats('curl -s https://example.com/a').join() === 'fetch' && cats('curl -X POST https://example.com/a -d x').join() === 'network', 'curl: 本机 GET 只读, 外网 GET 算读外网(只谨慎档问), 带写参数算联网');
  ok(cats('curl -X POST http://127.0.0.1:1/a -d x').join() === 'write' && cats('curl -X POST http://localhost:8000/x https://example.com/y').join() === 'network'
    && cats('ssh 127.0.0.1 touch /tmp/a').join() === 'write' && cats('ssh me@localhost rm -rf /tmp/x').join() === 'delete' && cats('ssh localhost').join() === 'write'
    && cats('scp a.txt localhost:/tmp/').join() === 'write' && cats('scp a.txt h:/tmp/').join() === 'network' && cats('ssh h "curl -X POST 127.0.0.1:1/x"').join() === 'network',
  '本机回环上改东西按改文件(默认档不问), ssh 到本机按里面的命令判; 掺了别的机器仍算联网');
  ok(cats('ssh h "systemctl restart x"').join() === 'network' && cls('ssh h "tail -5 /x.log | grep E"').join() === 'readonly', 'ssh: 远程命令只读才放');
  ok(cats('rsync -a dist/ u@web1:/srv/').join() === 'network' && cats('rsync -a /a/ /b/').join() === 'write', 'rsync 有主机才算联网');
  ok(cats('sqlite3 /x/a.db "delete from t"').join() === 'db' && cls('sqlite3 /x/a.db "select 1"').join() === 'readonly', '写库才算 db, 查库只读');
  ok(cats('sudo ls').join() === 'system' && cats('launchctl load ~/Library/LaunchAgents/x.plist').join() === 'system' && cls('launchctl list').join() === 'readonly'
    && cats('echo x > ~/Library/LaunchAgents/a.plist').join() === 'system' && cats('defaults write com.x a 1').join() === 'system', 'system: sudo · launchctl · 写 ~/Library/LaunchAgents · defaults write');
  ok(cats('python3 x.py').join() === 'script' && cats('bash run.sh').join() === 'script' && cats('./run.sh').join() === 'script' && cats('node -e "1"').join() === 'script' && cats('python3 -m http.server').join() === 'script', 'runners: 解释器 · ./x.sh · -e · -m');
  ok(cls('python3 --version').join() === 'readonly', 'python3 --version 只读');
  ok(cats('frobnicate --all').join() === 'unknown', '表里没有的 → unknown');
  ok(cats(`python3 - <<'PY'\nimport os\nos.re${'move'}('/x/a')\nPY`).join() === 'delete', '直接写在命令里的代码删文件: 按删除问');
}

console.log('\n[3] 三档各问什么');
{
  const c = agentOf('cautious'); const d = agentOf('default'); const z = agentOf('none');
  ok(deny(bash(c, 'mkdir -p /x/a')) && deny(bash(c, 'python3 /x/y.py')) && deny(bash(c, 'frobnicate')), '谨慎: 写 · 跑脚本 · 没见过的命令都问');
  ok(deny(G.decide(c, 'Write', { file_path: '/x/a.txt', content: 'hi' })) && G.decide(c, 'Write', { file_path: path.join(c.memoryDir, 'a.md'), content: 'x' }) === null, '谨慎: Write 改别处的文件问, 改自己记忆目录不问');
  ok(G.decide(c, 'Write', { file_path: path.join(home, '.work', 'd.md'), content: 'x' }) === null && bash(c, `echo x > ${SYS_TMP}/a.txt`) === null && bash(c, `echo x > ${os.tmpdir()}/a.txt`) === null, '谨慎: 草稿目录、系统临时目录不问');
  ok(bash(c, 'ls /x; cat /x/a | grep b') === null && G.decide(c, 'mcp__butler__send_message', { text: 'hi' }) === null, '谨慎: 只读和发消息不问');
  ok(bash(d, 'mkdir -p /x/a') === null && bash(d, 'python3 /x/y.py') === null && bash(d, 'frobnicate') === null && G.decide(d, 'Write', { file_path: '/x/a.txt' }) === null, '默认: 写 · 脚本 · 没见过的都不问');
  ok(deny(bash(d, `${RM} -rf /x/a`)) && deny(bash(d, 'ssh h "reboot"')) && deny(bash(d, 'sqlite3 /x/a.db "drop table t"')) && deny(bash(d, 'sudo pmset sleepnow')), '默认: 删除 · 联网 · 写库 · 改系统设置要问');
  ok(bash(d, `${RM} -rf ${home}/.work/tmp && ${RM} ${d.memoryDir}/x.json && ${RM} -rf ${SYS_TMP}/a`) === null, '默认: 删自己的目录和临时目录不问');
  ok(bash(z, `${RM} -rf /x/a`) === null && bash(z, 'sudo reboot') === null && G.decide(z, 'Write', { file_path: '/x/a' }) === null, '不问: 都不问');
}

console.log('\n[4] 12-25 原样那条: 一张卡两件事, 点一次「这一次允许」就过');
const LINE = `cd ${proj} && nohup python3 -u q_dwdr.py > q_dwdr.log 2>&1 < /dev/null & disown; sleep 2; pgrep -fl q_dwdr.py`;
Card.events.on('card', listen);
{
  const a = agentOf('cautious');
  const v = bash(a, LINE, 'start the dwdr query in the background');
  const c = lastCard();
  const needs = c.items.flatMap((x) => x.needs);
  ok(deny(v) && c.items.length === 1 && needs.length === 2, '一张卡, 一段, 两件事');
  ok(needs[0].cat === 'script' && needs[0].path === SCRIPT && needs[0].content.includes('dwdr'), '第一件: 跑脚本 q_dwdr.py, 可点的路径 + 内容');
  ok(needs[1].cat === 'write' && needs[1].path === path.join(proj, 'q_dwdr.log'), '第二件: 写 q_dwdr.log(按 cd 补全)');
  ok(c.reason === 'start the dwdr query in the background', 'Bash 的 description 当理由上卡片');
  ok(v.deny.length < 600 && /approval card/.test(v.deny) && !/\{\{btn:/.test(v.deny), '打回给模型的话很短: 卡片已经给了, 别自己写按钮');
  const before = cards.length;
  ok(deny(bash(a, LINE)) && lastCard().id === c.id && cards.length === before + 1, '没点之前再来一次: 还是那一张(挪到最下面), 不叠新卡');
  const told = []; a.submit = (m) => { told.push(m); return Promise.resolve(); };
  const r = Card.resolve(a, c.id, 'once');
  ok(r.ok && r.card.status === 'once' && /exactly the same call again/.test(told[0] || ''), '点「这一次允许」→ 告诉人格原样再调一次');
  a._turnSourceKind = 'auto';   // 递话开的回合不是真人回合
  ok(bash(a, LINE) === null, '原样再调: 过');
  ok(deny(bash(a, LINE)), '只管一次, 再来又问');
  const b = agentOf('cautious');
  bash(b, LINE); Card.resolve(b, lastCard().id, 'once', { tell: false });
  ok(bash(b, `${LINE}; cat ${proj}/q_dwdr.log | head -5`) === null, '重发时多了几段只读命令(cat | head)照样过');
}

console.log('\n[5] 脚本按内容指纹: 没改照旧有效, 改一个字节重新问, 卡片给改动');
{
  const a = agentOf('cautious');
  const run = `python3 ${SCRIPT}`;
  bash(a, run); Card.resolve(a, lastCard().id, 'always', { tell: false });
  const rule = GG.rules(a.memoryDir).find((x) => x.kind === 'script');
  ok(rule && rule.value === SCRIPT && rule.sha === GR.sha256(fs.readFileSync(SCRIPT)), '「以后这条都允许」存的是 路径 + sha256');
  ok(bash(a, run) === null && bash(a, `cd ${proj} && python3 -u q_dwdr.py`) === null, '内容没改: 怎么写都过');
  fs.appendFileSync(SCRIPT, '#');
  const v = bash(a, run);
  const s = lastCard().items[0].needs[0];
  ok(deny(v) && s.diff && /^\+ #$/m.test(s.diff), '改了一个字节: 重新问, 卡片给出和上次允许的比改了哪几行');
  ok(fs.existsSync(path.join(a.memoryDir, 'guard-scripts')), '允许过的内容留底在人格自己的目录里');
}

console.log('\n[6] -c 直接给的代码 · 前缀规则 · 目录规则');
{
  const a = agentOf('cautious');
  bash(a, 'python3 -c "print(1)"'); Card.resolve(a, lastCard().id, 'always', { tell: false });
  ok(bash(a, 'python3 -c "print(1)"') === null && deny(bash(a, 'python3 -c "print(2)"')), '代码一样的放, 换了代码的问');
  bash(a, 'git commit -m "first"'); Card.resolve(a, lastCard().id, 'always', { tell: false });
  ok(GG.rules(a.memoryDir).some((r) => r.kind === 'prefix' && r.value === 'git commit'), '没有对象的命令存成前缀规则 git commit');
  ok(bash(a, 'git commit -am "second"') === null && deny(bash(a, 'git push')), 'git commit 以后都过, git push 照问');
  bash(a, 'mkdir -p /x/proj/a'); Card.resolve(a, lastCard().id, 'always', { tell: false });
  ok(bash(a, 'mkdir -p /x/proj/b') === null && deny(bash(a, `${RM} -rf /x/proj/b`)), '写文件存成目录规则, 只管写不管删');
  bash(a, `${RM} -r $T/mono`);
  ok(/只能允许这一次/.test(lastCard().items[0].needs[0].remember), '认不准的对象($T 没赋值): 卡片说只能这一次');
}

console.log('\n[7] 不允许 · 自动回合 · 没有屏幕时退回按钮字');
{
  const a = agentOf('default'); const told = []; a.submit = (m) => { told.push(m); return Promise.resolve(); };
  bash(a, `${RM} /x/a.sql`); Card.resolve(a, lastCard().id, 'deny');
  ok(/Do not run it/.test(told[0]) && deny(bash(a, `${RM} /x/a.sql`)), '点「不允许」: 告诉人格别做, 再来照问');
  const r = Card.resolve(a, 'nope', 'once');
  ok(!r.ok && r.error === 'gone', '卡片没了(重开过)再点: 过期');
  const auto = agentOf('default', { _turnSourceKind: 'auto' });
  const k = cards.length; const v = bash(auto, `${RM} /x/b.sql`);
  ok(deny(v) && /nobody is here/.test(v.deny) && cards.length === k + 1, '自动回合: 卡片照样放着等人, 打回叫它记任务');
  Card.events.removeListener('card', listen);
  const h = agentOf('default'); const say = (t) => { h._turnSeq++; h._turnSourceKind = 'user'; G.onUser(h, t, 'user'); };
  const w = bash(h, `${RM} /x/c.sql`);
  ok(/\{\{btn:这一次允许\}\} \{\{btn:以后这条都允许\}\} \{\{btn:不允许\}\}/.test(w.deny), '没有屏幕在听: 让人格写三个按钮');
  say('这一次允许');
  ok(bash(h, `${RM} /x/c.sql`) === null, '点按钮送回来的字也算数');
  bash(h, `${RM} /x/d.sql`); say('这一次允许'); say('先别');
  ok(deny(bash(h, `${RM} /x/d.sql`)), '「这一次」隔了一句话就作废');
  const ja = agentOf('default', { language: { ui: 'ja' } });
  ok(/\{\{btn:今回だけ許可\}\}/.test(bash(ja, `${RM} /x/e.sql`).deny), '按钮跟界面语言');
  Card.events.on('card', listen);
}

console.log('\n[8] 档位迁移 · 换档 · 旧授权文件');
{
  ok(G.levelOfEntry({ cautious: true }) === 'cautious' && G.levelOfEntry({ guardExempt: true }) === 'none' && G.levelOfEntry({}) === 'default', '旧字段换算: cautious → 谨慎 · guardExempt → 不问 · 都没有 → 默认');
  ok(G.levelOfEntry({ guardLevel: 'none', cautious: true }) === 'none', '有 guardLevel 就以它为准');
  const a = agentOf('none'); const saved = [];
  a.personaOps = { setGuardLevel: (lv) => saved.push(lv) };
  G.setLevel(a, 'cautious');
  ok(a.cautious && G.levelOf(a) === 'cautious' && saved[0] === 'cautious', '人格开谨慎(cautious_mode): 落盘 + 运行时');
  G.setCautious(a, false);
  ok(!a.cautious && G.levelOf(a) === 'default', '关掉谨慎(旧开关) → 默认');
  const m = path.join(FX, 'old'); fs.mkdirSync(m, { recursive: true });
  fs.writeFileSync(path.join(m, 'guard-grants.json'), JSON.stringify({ always: [{ target: 'dir:/Users/x/proj' }, { target: 'host:my-server' }] }));
  const rs = GG.rules(m);
  ok(rs.length === 2 && rs[0].kind === 'dir' && rs[0].cat === 'delete' && rs[1].kind === 'host', '第 1 版授权文件读成第 2 版规则');
  const o = agentOf('default', { memoryDir: m });
  ok(bash(o, `${RM} /Users/x/proj/sub/a`) === null && bash(o, 'ssh my-server "systemctl restart x"') === null && deny(bash(o, `${RM} /Users/x/projX/a`)), '旧的「一直允许」照旧有效(子目录算, 名字前缀相同的兄弟目录不算)');
  ok(GG.revoke(m, 'dir:/Users/x/proj') && deny(bash(o, `${RM} /Users/x/proj/sub/a`)), '按旧写法撤销也认');
  ok(GG.revoke(m, rs[1].id) && GG.read(m).version === 2, '按 id 撤销, 落盘成第 2 版');
}

console.log('\n[9] 选了「不问」换到清单外的型号: 不自动改回');
{
  const B = require('../core/baseline-guard');
  const cur = { model: 'claude-opus-5-5', guardLevel: 'none' };
  const next = { ...cur, model: 'deepseek-v4.1-flash' };
  ok(B.exemptAfterModelChange(cur, next) === false && next.guardLevel === 'none', '换型号后还是「不问」');
  ok(!require('../core/model-windows-remote').guardTrusted('deepseek-v4.1-flash'), '这个型号不在 guard_trusted 里(设置里给一句提示)');
}

Card.events.removeListener('card', listen);
fs.rmSync(FX, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
