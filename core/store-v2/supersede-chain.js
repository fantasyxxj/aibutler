'use strict';
// 取代链求末端(1.3 · 作废记忆改造): 从一条作废记忆出发, 顺着「取代」边往接替者走, 走到仍然有效的那条为止。
// 纯函数, 不碰库: 怎么查接替者、节点是什么状态由调用方给 —— 存储层(edge-journal.js 转边)按 SQL 查,
// 检索层(memory-v2/supersede-recall.js)按内存里的 idx 查, 两处用的是同一套走法, 不会一处认 A 一处认 B。
//
// 走法:
//   · 状态 superseded → 接着往它的接替者走; 其它状态(active 等)→ 就是末端; archived / 节点不存在 → 这一支断了
//   · 拆分时一条有几个接替者, 末端就可能有几条, 全要
//   · 成环 / 超过 max 层的那一支停下不要。数据坏了的情形(A 取代 B、B 又取代 A), 检索不能因此死循环,
//     转边也不能拿一个说不清的末端去接 —— 由体检报出来(cycles)让人处理
const MAX_HOPS = 5;

function activeEnds(id, { winners, state, max = MAX_HOPS }) {
  const out = [];
  const seen = new Set([id]);
  let layer = [id];
  for (let hop = 0; hop < max && layer.length; hop++) {
    const next = [];
    for (const x of layer) {
      for (const w of winners(x) || []) {
        if (seen.has(w)) continue;
        seen.add(w);
        const st = state(w);
        if (st === 'superseded') next.push(w);
        else if (st && st !== 'archived') out.push(w);
      }
    }
    layer = next;
  }
  return out;
}

// 取代边成环的节点(体检用): 从每条被取代的记忆往接替者走, 走回自己就是环。返回环上节点 id(去重)。
function cycles(supEdges) {
  const win = new Map();
  for (const e of supEdges) { if (!win.has(e.dst)) win.set(e.dst, []); win.get(e.dst).push(e.src); }
  const out = new Set();
  for (const start of win.keys()) {
    const seen = new Set();
    const stack = [...(win.get(start) || [])];
    while (stack.length) {
      const x = stack.pop();
      if (x === start) { out.add(start); break; }
      if (seen.has(x)) continue;
      seen.add(x);
      stack.push(...(win.get(x) || []));
    }
  }
  return [...out];
}

module.exports = { activeEnds, cycles, MAX_HOPS };
