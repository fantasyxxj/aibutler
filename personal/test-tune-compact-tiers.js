// test-tune-compact-tiers.js — persona_admin(op='tune', field='compactTiers') 能让人格自己调清空档位(1.3.10)
//
// 1.3.9 以前 tune 白名单里没有 compactTiers, 人格只能请用户关掉程序手改 personas.json。
// 这里走真的工具调用链(Butler.buildMcp → tools/call), 登记簿落在临时数据目录, 不碰真机数据。
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-tune-tiers-'));
process.env.BUTLER_DATA_DIR = data;
require('./host-wiring');
const registry = require('../core/registry');
const { tiersFor } = require('../core/compact-templates');
const { Butler } = require('../core/agent');

let pass = 0, fail = 0;
const t = (name, ok, extra = '') => { if (ok) { pass++; console.log(`  ✅ ${name}${extra ? ' · ' + extra : ''}`); } else { fail++; console.error(`  ❌ ${name}${extra ? ' · ' + extra : ''}`); } };

(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-tune-home-'));
  registry.upsert({ id: 'p-tiers', name: '档位测试', homeDir: home, model: 'chatgpt/gpt-6.1-sol', compactTemplate: 'gpt' });
  const b = new Butler(home, { name: '档位测试' });
  const server = await b.buildMcp();
  const handlers = server.instance.server._requestHandlers;
  const sig = { signal: new AbortController().signal };
  const call = async (a) => ((await handlers.get('tools/call')({ method: 'tools/call', params: { name: 'persona_admin', arguments: { op: 'tune', ...a } } }, sig)).content || [])
    .filter((c) => c && c.type === 'text').map((c) => c.text).join('\n');
  const cur = () => registry.loadRegistry().personas.find((p) => p.id === 'p-tiers');

  console.log('\n[1] 合法档位表: 写进登记簿, 旧的 compactTemplate 标记一起删, 现算按它走');
  const tiers = [{ tok: 260000, level: 'clear' }, { tok: 48750, level: 'soft' }, { tok: 146250, level: 'urgent' }, { tok: 97500, level: 'tight' }];
  const r1 = await call({ field: 'compactTiers', value: tiers });
  t('回执是成功', r1.startsWith('✅'), r1.split('\n')[0]);
  t('按 at 升序存', JSON.stringify(cur().compactTiers.map((x) => x.at)) === '[48750,97500,146250,260000]');
  t('compactTemplate 标记删掉了', !('compactTemplate' in cur()));
  t('tiersFor 用这份覆盖(清空线 26 万)', tiersFor(cur(), 922000).find((x) => x.level === 'clear').tok === 260000);

  console.log('\n[2] JSON 字符串也收(模型常把数组写成字符串)');
  const r2 = await call({ field: 'compactTiers', value: JSON.stringify([{ tok: 200000, level: 'clear' }, { tok: 50000, level: 'soft' }]) });
  t('字符串数组照收', r2.startsWith('✅') && cur().compactTiers.length === 2, r2.split('\n')[0]);

  console.log('\n[3] 不合法的一律退回, 登记簿不动');
  const before = JSON.stringify(cur().compactTiers);
  for (const [label, v] of [
    ['没有 clear', [{ tok: 100000, level: 'soft' }]],
    ['两个 clear', [{ tok: 100000, level: 'clear' }, { tok: 200000, level: 'clear' }]],
    ['clear 不是最高', [{ tok: 100000, level: 'clear' }, { tok: 200000, level: 'soft' }]],
    ['level 写错', [{ tok: 100000, level: 'warn' }, { tok: 200000, level: 'clear' }]],
    ['tok 不是正整数', [{ tok: -5, level: 'soft' }, { tok: 200000, level: 'clear' }]],
    ['空数组', []],
    ['数字', 260000],
  ]) {
    const r = await call({ field: 'compactTiers', value: v });
    t(`${label} → 退回`, r.startsWith('⚠️') && r.includes('compactTiers 收数组'), r.split('\n')[0].slice(0, 60));
  }
  t('退回时登记簿没被改', JSON.stringify(cur().compactTiers) === before);

  console.log('\n[4] value=null 删掉覆盖, 回到按型号现算');
  const r4 = await call({ field: 'compactTiers', value: null });
  t('回执是成功', r4.startsWith('✅'), r4.split('\n')[0]);
  t('compactTiers 字段删掉了', !('compactTiers' in cur()));
  t('现算回到 GPT 价格线 26 万', tiersFor(cur(), 922000).find((x) => x.level === 'clear').tok === 260000);

  console.log(`\n${pass} passed, ${fail} failed`);
  try { fs.rmSync(data, { recursive: true, force: true }); fs.rmSync(home, { recursive: true, force: true }); } catch (_) {}
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
