'use strict';
// 存量补一次转边(1.3 · 作废记忆改造 ⑥)。升级后第一次冷启动由 wake.js 的出厂同步之后跑:
// 库里每条已经作废的记忆补做「判作废时转边」(store-v2/edge-journal.js 的 reconcile), 跑完把转了多少、合并了多少写进日志。
//   · 先整库备份: VACUUM INTO <记忆目录>/backups/memory.v2.<时间>.db —— 跟记忆窗口编辑模式同一个目录同一种名字,
//     出了问题主人在记忆窗口「备份」里就看得到这一份
//   · meta `supersede_edges` 记着跑过的结果, 跑过就不再跑; 动作本身幂等, 删掉这个 meta 重跑第二次一条不动
//   · 没有作废记忆的库(新人格)不备份不记账, 只落 meta
const fs = require('fs');
const path = require('path');
const { reconcileAll, sweep } = require('../store-v2/edge-journal');

const META = 'supersede_edges';
const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };

function backup(store) {
  const dir = path.join(store.dir, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const to = path.join(dir, `memory.v2.${stamp()}.db`);
  store.db.run(`VACUUM INTO '${to.replace(/'/g, "''")}'`);
  return to;
}

// force: 不看 meta 再跑一遍(测试 / 手工补跑)。返回 null = 跑过了没动; 否则 { moved, merged, dropped, retired, nodes, stuck, backup }
function upgradeSupersedeEdges(store, { force = false, log = () => {}, doBackup = true } = {}) {
  if (!force && store.getMeta(META)) return null;
  const n = store.db.get("SELECT COUNT(*) AS n FROM nodes WHERE status = 'superseded'").n;
  let bak = '';
  if (n && doBackup && store.dir) { try { bak = backup(store); } catch (e) { log(`[supersede-edges] 备份失败, 不动库: ${e && e.message}`); return null; } }
  const t = n ? reconcileAll(store, { actor: 'upgrade' }) : { moved: 0, merged: 0, dropped: 0, retired: 0, nodes: 0, stuck: new Set() };
  const out = { at: new Date().toISOString(), superseded: n, moved: t.moved, merged: t.merged, dropped: t.dropped, retired: t.retired,
    nodes: t.nodes, stuck: [...t.stuck], backup: bak ? path.basename(bak) : '' };
  store.setMeta(META, JSON.stringify(out));
  if (n) log(`[supersede-edges] 作废记忆 ${n} 条 · 动了 ${t.nodes} 条: 转边 ${t.moved} · 合并 ${t.merged} · 新旧之间丢弃 ${t.dropped}`
    + ` · 退休拆掉 ${t.retired}${t.stuck.size ? ` · 取代链成环/断了没动 ${t.stuck.size}` : ''} · 备份 ${out.backup}`);
  return out;
}

// 每次冷启动(出厂同步之后)都扫一遍: 出厂同步按包补边时会把出厂知识的边补回到已被人格判作废的出厂节点上(dev 实测),
// 别的记忆新连到作废记忆上也一样 —— 扫到就按作废的规矩摆好。没有要摆的就是一条 SQL。
function sweepSupersededEdges(store, { log = () => {} } = {}) {
  const t = sweep(store);
  if (t.nodes) log(`[supersede-edges] 作废记忆又长出边 ${t.nodes} 条, 已摆好: 转边 ${t.moved} · 合并 ${t.merged} · 丢弃 ${t.dropped} · 拆掉 ${t.retired}(账上已有的补回边直接拆, 不重记)`);
  return t;
}

module.exports = { upgradeSupersedeEdges, sweepSupersededEdges, META };
