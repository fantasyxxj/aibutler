// test-pkg-local-recipients.js — 本机插件目录变了告诉谁(core/agent/tool-log.js localPkgRecipients)。运行: node test-pkg-local-recipients.js
//
// 守主人 12-13 定的规矩: 谁在改、谁在用就告诉谁, 不管原作者 ——
// ① 参数里写了这个目录 + 变了的文件名 → 改的人 ② plugin_open 过变了的 id → 用的人
// ③ 只是碰过别处的 packages.local(截图实例 /tmp/x/packages.local)或只提到目录名的 → 谁都不算 ④ 同一人格只收一次, 改的身份优先。
require('./host-wiring');
const toolLog = require('../core/agent/tool-log');

let pass = 0, fail = 0;
const t = (name, ok, extra = '') => { if (ok) { pass++; console.log(`  ✅ ${name}${extra ? ' · ' + extra : ''}`); } else { fail++; console.error(`  ❌ ${name}${extra ? ' · ' + extra : ''}`); } };

const DIR = '/Users/u/Library/Application Support/butler/packages.local';
let n = 0;
const call = (persona, name, input) => toolLog.start(persona, { id: `tu${++n}`, name, input });

call('老师', 'Write', { file_path: `${DIR}/jp_quiz.json`, content: '{}' });
call('码上飞', 'Bash', { command: 'ls /tmp/shot-dark/packages.local/jp_quiz.json' });
call('码上飞', 'mcp__butler__memory_upsert', { claim: `插件放在 ${DIR} 里` });
call('小雨', 'mcp__butler__plugin_open', { id: 'jp_quiz' });
call('老师', 'mcp__butler__plugin_open', { id: 'jp_quiz' });
call('Nova', 'mcp__butler__plugin_open', { id: 'tetris' });

const r = toolLog.localPkgRecipients(DIR, ['jp_quiz.json'], ['jp_quiz']);
const by = Object.fromEntries(r.map((x) => [x.persona, x.role]));
t('写了这个文件的是改的人', by['老师'] === 'editor');
t('打开过它的是用的人', by['小雨'] === 'user');
t('改的人也打开过, 只收一次且按改的人算', r.filter((x) => x.persona === '老师').length === 1 && by['老师'] === 'editor');
t('碰的是别处的 packages.local / 只提到目录, 不算', !('码上飞' in by), JSON.stringify(r));
t('开的是别的插件, 不算', !('Nova' in by));
t('谁都没碰过的变动 → 空', toolLog.localPkgRecipients(DIR, ['other.json'], ['other']).length === 0);
t('超出时间窗 → 空', toolLog.localPkgRecipients(DIR, ['jp_quiz.json'], ['jp_quiz'], -1, -1).length === 0);

// 12-15 review M2: a Windows path arrives with backslashes (JSON.stringify used to double them) -> still the editor
const WIN = 'C:\\Users\\u\\AppData\\Roaming\\butler\\packages.local';
call('文秘', 'Write', { file_path: `${WIN}\\memo.json`, content: '{}' });
const w = toolLog.localPkgRecipients(WIN, ['memo.json'], ['memo']);
t('Windows 路径(反斜杠)写的插件, 改的人认得出', w.some((x) => x.persona === '文秘' && x.role === 'editor'), JSON.stringify(w));
const HOME = require('os').homedir();
call('小管', 'Edit', { file_path: '~/Library/Application Support/butler/packages.local/tilde.json' });
const tl = toolLog.localPkgRecipients(`${HOME}/Library/Application Support/butler/packages.local`, ['tilde.json'], ['tilde']);
t('写成 ~/ 的路径也认得出', tl.some((x) => x.persona === '小管'), JSON.stringify(tl));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
