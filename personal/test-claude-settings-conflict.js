// test-claude-settings-conflict.js — core/claude-settings-conflict.js 的行为回归。跑: node test-claude-settings-conflict.js
//
// 背景(2026-12-17 Windows 真实用户): 订阅登录成功(`claude auth status` 回 loggedIn=true), 但每轮
// 报「Not logged in · Please run /login」—— 真因是用户自己 ~/.claude/settings.json 的 env 里有
// ANTHROPIC_AUTH_TOKEN, CLI 启动后按它覆盖了 butler 清过的环境变量。这个模块负责"找出是哪个文件、
// 哪个键"(绝不碰值), 本测试锁住四个查找位置、各类键、坏 JSON 兜底、以及"返回值里绝不含键值"。
require('./host-wiring');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { detect, candidateFiles, OVERRIDE_SIGNAL, ENV_KEYS } = require('../core/claude-settings-conflict');

let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log('  PASS ' + m)) : (fail++, console.log('  FAIL ' + m)); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-cc-conflict-'));
const configDir = path.join(tmp, 'cc-config');
const personaDir = path.join(tmp, 'persona');
fs.mkdirSync(configDir, { recursive: true });
fs.mkdirSync(path.join(personaDir, '.claude'), { recursive: true });
process.env.CLAUDE_CONFIG_DIR = configDir;

const write = (file, content) => fs.writeFileSync(file, content, 'utf8');
const userSettings = path.join(configDir, 'settings.json');
const userLocal = path.join(configDir, 'settings.local.json');
const personaSettings = path.join(personaDir, '.claude', 'settings.json');
const personaLocal = path.join(personaDir, '.claude', 'settings.local.json');

console.log('\n=== 四个候选文件位置都查到 ===');
{
  ok(candidateFiles(personaDir).length === 4, '查 4 个文件: 用户级两份 + 人格目录两份');
  ok(candidateFiles().length === 2, '不传人格目录就只查用户级两份');
  const files = candidateFiles(personaDir);
  ok(files[0] === userSettings && files[1] === userLocal, '用户级走 CLAUDE_CONFIG_DIR');
  ok(files[2] === personaSettings && files[3] === personaLocal, '人格目录走 <personaDir>/.claude/');
}

console.log('\n=== 一个文件都没有 → 空数组, 不报错 ===');
{
  ok(JSON.stringify(detect(personaDir)) === '[]', '什么都没写时返回空数组');
}

console.log('\n=== env 里三把官方网关键各自认得出 ===');
{
  for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL']) {
    write(userSettings, JSON.stringify({ env: { [k]: 'sk-ant-secret-value-should-not-leak' } }));
    const got = detect(personaDir);
    ok(got.length === 1 && got[0].file === userSettings && got[0].keys.length === 1 && got[0].keys[0] === `env.${k}`,
      `env.${k} 单独出现时认得出(file=${got[0] && got[0].file})`);
    fs.unlinkSync(userSettings);
  }
}

console.log('\n=== 另一类"整条换凭据来源"开关(Bedrock/Vertex/Foundry) ===');
{
  for (const k of ['CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY']) {
    write(userSettings, JSON.stringify({ env: { [k]: '1' } }));
    ok(detect(personaDir).some((c) => c.keys.includes(`env.${k}`)), `env.${k}=1 判定为冲突`);
    write(userSettings, JSON.stringify({ env: { [k]: 'false' } }));
    ok(!detect(personaDir).some((c) => c.keys.includes(`env.${k}`)), `env.${k}=false 不判定为冲突(CLI 按关解析)`);
    fs.unlinkSync(userSettings);
  }
  ok(ENV_KEYS.length === 6, '六个键的清单齐(三把官方网关键 + 三个换凭据来源开关)');
}

console.log('\n=== apiKeyHelper(顶层键, 不在 env 里) ===');
{
  write(userSettings, JSON.stringify({ apiKeyHelper: '/usr/local/bin/get-key.sh' }));
  const got = detect(personaDir);
  ok(got.length === 1 && got[0].keys[0] === 'apiKeyHelper', '顶层 apiKeyHelper 认得出, 键名就叫 apiKeyHelper');
  fs.unlinkSync(userSettings);
}

console.log('\n=== 四个位置各自独立查、能同时命中多个 ===');
{
  write(userSettings, JSON.stringify({ env: { ANTHROPIC_API_KEY: 'x' } }));
  write(userLocal, JSON.stringify({ apiKeyHelper: '/bin/x' }));
  write(personaSettings, JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'https://x' } }));
  write(personaLocal, JSON.stringify({ env: { ANTHROPIC_AUTH_TOKEN: 'y' } }));
  const got = detect(personaDir);
  ok(got.length === 4, `四个文件各命中一条, 一共 4 条(实得 ${got.length})`);
  ok(got.every((c) => c.file && Array.isArray(c.keys) && c.keys.length), '每条都有 file 和非空 keys');
  [userSettings, userLocal, personaSettings, personaLocal].forEach((f) => fs.unlinkSync(f));
}

console.log('\n=== 坏 JSON 跳过该文件, 不报错, 不当成冲突 ===');
{
  write(userSettings, '{ this is not json');
  ok(JSON.stringify(detect(personaDir)) === '[]', '坏 JSON 的文件直接跳过(不是"查出 0 个键"而是整条记录都不出现)');
  fs.unlinkSync(userSettings);

  // 没有 env 块 / env 不是对象 / 空对象: 都不该抛错
  write(userSettings, JSON.stringify({ permissions: { allow: ['Bash'] } }));
  ok(JSON.stringify(detect(personaDir)) === '[]', '没有 env 块也没有 apiKeyHelper → 空数组');
  write(userSettings, JSON.stringify({ env: 'not-an-object' }));
  ok(JSON.stringify(detect(personaDir)) === '[]', 'env 不是对象(写成字符串之类) → 不抛错, 当没有');
  fs.unlinkSync(userSettings);
}

console.log('\n=== 🔴 返回值绝不含键值 ===');
{
  const SECRET = 'sk-ant-THIS-VALUE-MUST-NEVER-LEAK-0xDEADBEEF';
  write(userSettings, JSON.stringify({ env: { ANTHROPIC_AUTH_TOKEN: SECRET }, apiKeyHelper: SECRET + '-helper' }));
  const got = detect(personaDir);
  const dump = JSON.stringify(got);
  ok(!dump.includes(SECRET), '🔴 detect() 返回值里完全不出现写进去的那个 key 值');
  ok(dump.includes('env.ANTHROPIC_AUTH_TOKEN') && dump.includes('apiKeyHelper'), '但键名(不是值)照常报出来');
  fs.unlinkSync(userSettings);
}

console.log('\n=== stderr 信号正则: CLI 自己报的那句话 ===');
{
  ok(OVERRIDE_SIGNAL.test('claude.ai connectors are disabled because ANTHROPIC_API_KEY or another auth source is set and takes precedence over your claude.ai login'),
    '🔴 2026-12-17 Windows 实测原文命中');
  ok(OVERRIDE_SIGNAL.test('... takes precedence over claude.ai login ...'), '不带 your 的变体也命中');
  ok(!OVERRIDE_SIGNAL.test('Not logged in · Please run /login'), '普通未登录文案不命中这条信号(两者是不同病根)');
}

delete process.env.CLAUDE_CONFIG_DIR;
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${fail === 0 ? 'PASS' : 'FAIL'} ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
