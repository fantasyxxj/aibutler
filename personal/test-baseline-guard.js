// test-baseline-guard.js — 授权三档的「默认」档(原来的撤不回动作底线授权, 12-25 并进 core/cautious-gate.js):
// 只问删除 · 联网 · 写库 · 改系统设置 · 授权三种(这一次 · 以后这条都允许 · 不允许) · 自己的目录不问 · 自动回合拦下 ·
// 业务调用和发消息不拦 · 不问档 · 换型号不再自动改回。跑法: node personal/test-baseline-guard.js
require('./host-wiring');
const fs = require('fs');
const path = require('path');
const G = require('../core/cautious-gate');
const GR = require('../core/guard-rules');
const GG = require('../core/guard-grants');

let pass = 0; let fail = 0;
const ok = (c, l) => { if (c) { console.log(`  ✓ ${l}`); pass++; } else { console.log(`  ✗ ${l}`); fail++; } };

const tmp = path.join(__dirname, '..', '.work', `test-bguard-${process.pid}`);
const home = path.join(tmp, 'persona'); const mem = path.join(home, '.memory'); fs.mkdirSync(mem, { recursive: true });
const agentOf = () => ({ name: 't', memoryDir: mem, homeDir: home, _turnSourceKind: 'user', _turnSeq: 1, _tasks: [] });
const deny = (v) => !!(v && v.deny);
const say = (a, text, kind = 'user') => { a._turnSeq++; a._turnSourceKind = kind; G.onUser(a, text, kind); };
const bash = (a, command) => G.decide(a, 'Bash', { command });
const RM = ['r', 'm'].join('');
const SYS_TMP = ['', 'tmp'].join('/');
const L = require('../core/guard-labels').L['zh-CN'];

console.log('\n[1] 不拦的: 业务调用 · 发消息 · 改文件 · 跑脚本 · 只读 · 自己的目录');
{
  const a = agentOf();
  ok(G.decide(a, 'mcp__butler__biz_bus', { op: 'apicall', args: { method: 'DELETE', path: '/x' } }) === null, 'biz_bus 不拦');
  ok(G.decide(a, 'mcp__butler__send_message', { text: 'hi' }) === null, '发消息不拦');
  ok(G.decide(a, 'Write', { file_path: '/srv/x.txt' }) === null && bash(a, 'mkdir -p /srv/a && cp a /srv/a/') === null, '改文件不拦');
  ok(bash(a, 'python3 /x/run.py > /x/run.log 2>&1') === null && bash(a, 'frobnicate --all') === null, '跑脚本、没见过的命令不拦');
  ok(bash(a, 'ls /srv && cat /etc/hosts') === null, '只读命令不拦');
  ok(bash(a, `${RM} -rf ${home}/.work/tmp`) === null, '删自己 .work 里的不问');
  ok(bash(a, `${RM} ${mem}/x.json`) === null, '删自己记忆目录里的不问');
  ok(bash(a, `${RM} -rf ${SYS_TMP}/cmp37 ${SYS_TMP}/r.json`) === null, '删系统临时目录下的不问');
  ok(bash(a, 'ssh my-server "tail -5 /var/log/x.log"') === null, 'ssh 只读不拦');
}

console.log('\n[1b] 判定细节(旧口径 delete / remote / write): ssh 只读白名单 · heredoc 正文不算命令');
{
  const V = G.bashVerdict;
  ok(V('ssh my-server "deploy-ib"') === 'remote', 'ssh 跑认不出的脚本 → 算改动');
  ok(V("ssh -o ConnectTimeout=10 root@1.2.3.4 'su - hadoop -c \"bash /x/daemonctl.sh restart\"'") === 'remote', 'su -c 里跑重启 → 改动');
  ok(V("ssh root@1.2.3.4 'su - hadoop -c \"tail -5 /x.log\"'") === null, 'su -c 里只读 → 放行');
  ok(V('ssh -o BatchMode=yes root@1.2.3.4 "grep -a daily /x/w.log | tail -30"') === null, 'grep | tail → 放行');
  ok(V('ssh h "systemctl status nginx; df -h"') === null, 'systemctl status / df → 放行');
  ok(V('ssh h "systemctl restart nginx"') === 'remote', 'systemctl restart → 改动');
  ok(V('ssh h "find /x -name a -delete"') === 'remote', 'find -delete → 改动');
  ok(V('ssh h "cat /a > /b"') === 'remote', '远程重定向写文件 → 改动');
  ok(V('ssh -i ~/.ssh/k -N -o ExitOnForwardFailure=yes -L 1:127.0.0.1:1 root@h') === null, '只开隧道 → 放行');
  ok(V('ssh root@h') === 'remote', '交互登录 → 改动');
  const host = GR.analyze('nohup ssh -i ~/.ssh/id_rsa -N -o ExitOnForwardFailure=yes -L 1:1:1 root@43.1.2.3 "reboot"')[0].needs[0].obj.value;
  ok(host === '43.1.2.3', '带值选项后面才是机器名');
  ok(V(`cat > /x/a.md <<'EOF'\n先 ${RM} 掉旧的, 再 ssh 上去看\nEOF`) === 'write', 'heredoc 正文里提到 rm/ssh 不算删除远程');
  ok(V(`python3 - <<'PY'\nimport os\nos.re${'move'}('/x/a')\nPY`) === 'delete', 'heredoc 里的 os.remove 仍算删除');
  ok(V('curl -s -X POST http://h/api -d "{}"') === 'remote', 'curl POST 仍算远程');
  const objs = (c) => GR.analyze(c).flatMap((s) => s.needs).map(GR.proposal).map((r) => (r ? `${r.kind}:${r.value}` : ''));
  ok(objs(`cd '/Users/x/job' && ${RM} -f out.json && python3 run.py`)[0] === 'dir:/Users/x/job', '相对路径按前面的 cd 补全');
  ok(objs(`${RM} -f a.json`)[0] === '', 'cd 去哪认不出 → 不给「以后都允许」');
}

console.log('\n[2] 拦的: 删除 · 远程写 · 写库 · 改系统设置, 按钮三个');
{
  const a = agentOf();
  const v = bash(a, `${RM} /Users/x/proj/a.sql`);
  ok(deny(v) && v.deny.includes(L.once) && v.deny.includes(L.always_rule) && v.deny.includes(L.deny), '删除 → 三个按钮');
  ok(deny(bash(a, 'ssh my-server "systemctl restart ib-admin"')), 'ssh 远程改动要授权');
  ok(deny(bash(a, 'curl -X POST https://api.x.com/v1/a -d "{}"')), '往外 POST 要授权');
  ok(deny(bash(a, 'sqlite3 /Users/x/a.db "delete from t"')), '写库要授权');
  ok(deny(bash(a, 'launchctl unload ~/Library/LaunchAgents/x.plist')), '改系统设置要授权');
  ok(deny(bash({ ...agentOf(), _turnSourceKind: 'auto' }, `${RM} /Users/x/a`)), '自动回合拦下');
}

console.log('\n[3] 这一次允许: 只放原样那一次');
{
  const a = agentOf();
  bash(a, `${RM} /Users/x/a.sql`);
  say(a, L.once);
  ok(bash(a, `${RM} /Users/x/a.sql`) === null, '原样再调放行');
  ok(deny(bash(a, `${RM} /Users/x/a.sql`)), '第二次又要问');
  bash(a, `${RM} /Users/x/z.sql && ls -la /Users/x 2>&1`); say(a, L.once);
  ok(bash(a, `${RM} /Users/x/z.sql`) === null, '重发时去掉了附带的 ls, 同一个删除对象照样认');
  bash(a, `${RM} /Users/x/b.sql`); say(a, L.once); say(a, '别的话');
  ok(deny(bash(a, `${RM} /Users/x/b.sql`)), '隔了一句话就不算');
}

console.log('\n[4] 以后这条都允许: 落盘, 子目录也算, 撤销后重新问');
{
  const a = agentOf();
  bash(a, `${RM} /Users/x/proj/a.sql`);
  say(a, L.always_rule);
  ok(bash(a, `${RM} /Users/x/proj/sub/b.sql`) === null, '这个目录和子目录都放');
  ok(deny(bash(a, `${RM} /Users/x/other/b.sql`)), '别的目录还问');
  ok(deny(bash(a, `${RM} /Users/x/projX/b.sql`)), '名字前缀相同的兄弟目录不算');
  bash(a, 'ssh my-server "systemctl restart ib-admin"'); say(a, L.always_rule);
  ok(bash(a, 'ssh my-server "systemctl restart other"') === null, '远程认机器');
  say(a, L.always_rule);
  ok(GG.rules(mem).length === 2, '没有待批的卡时点了也不添规则');
  const id = GG.rules(mem).find((r) => r.kind === 'dir').id;
  ok(GG.revoke(mem, id) && deny(bash(agentOf(), `${RM} /Users/x/proj/a.sql`)), '撤销后重新问');
  fs.unlinkSync(GG.file(mem));
}

console.log('\n[5] 按钮跟界面语言走, 认的时候哪种语言都认');
{
  const GL = require('../core/guard-labels');
  const a = { ...agentOf(), language: { ui: 'ja' } };
  const v = bash(a, `${RM} /Users/x/q/a.sql`);
  ok(v.deny.includes('{{btn:今回だけ許可}}') && v.deny.includes('{{btn:今後これは許可}}') && !v.deny.includes(L.once), '日文界面 → 日文按钮');
  say(a, '今回だけ許可');
  ok(bash(a, `${RM} /Users/x/q/a.sql`) === null, '点日文「今回だけ許可」放行');
  const e = { ...agentOf(), language: { ui: 'en' } };
  bash(e, `${RM} /Users/x/q/b.sql`); say(e, 'Always allow this');
  ok(bash(e, `${RM} /Users/x/q/c.sql`) === null, '英文「Always allow this」落盘生效');
  fs.unlinkSync(GG.file(mem));
  const c = G.decide({ ...agentOf(), cautious: true, language: { ui: 'zh-TW' } }, 'Bash', { command: `${RM} /Users/x/a` });
  ok(c.deny.includes('{{btn:這一次允許}}'), '谨慎档打回也跟界面语言(繁中)');
  ok(GL.langOf({ language: { ui: 'zh-Hant' } }) === 'zh-TW' && GL.langOf({ language: { ui: 'fr' } }) === 'en', '语言归一');
}

console.log('\n[6] 不问档与换型号');
{
  ok(bash({ ...agentOf(), guardLevel: 'none' }, `${RM} /Users/x/a`) === null, '不问档不拦');
  ok(bash({ ...agentOf(), guardExempt: true }, `${RM} /Users/x/a`) === null, '旧字段 guardExempt 当不问档');
  const B = require('../core/baseline-guard');
  const cur = { model: 'claude-opus-5-5', guardLevel: 'none' };
  const n1 = { ...cur, model: 'deepseek-v4.1-flash' };
  ok(!B.exemptAfterModelChange(cur, n1) && n1.guardLevel === 'none', '换到清单外型号 → 不再自动改回(三档改版)');
  const W = require('../core/model-windows-remote');
  ok(W.guardTrusted('claude-opus-4-7[1m]') && W.guardTrusted('anthropic/claude-opus-5') && !W.guardTrusted('claude-sonnet-5') && !W.guardTrusted('gpt-6.2'), '型号前缀判定(设置里的提示按它)');
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
