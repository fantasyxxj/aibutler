// 出厂「用户本人」大类种子(personal_common 里的 reference_user_facts_*): 新用户事实(花生过敏、住哪)
// 库里还没有同类记忆可连时, 给它一个挂靠点 —— links 门禁不放松, 但查询总能查到一条说得通的(12-23 dev: 没有种子时被逼连到按钮写法说明)。
// 退化: 某一类已有 RETIRE_AT 条自己写的记忆手连上来, 种子就不再出现在 memory_query 结果里, 此后新事实连那几条真实记忆;
// 种子本身不删, 只在图里当连接点, 扩散照样经过它(进它的能量已被 hubDamp 按连接数压低)。
const SEED_PREFIX = 'reference_user_facts_';
const SEED_RETIRE_AT = 3;

function isRetiredSeed(g, r) {
  if (!r || !String(r.slug || '').startsWith(SEED_PREFIX)) return false;
  try {
    let n = 0;
    for (const e of g.store.edgesOf(r.id)) {
      if (e.made_by !== 'human') continue;   // 只数手连的: 共现自动边(co_used)跟这类事实无关
      const m = g.store.node(e.src === r.id ? e.dst : e.src);
      if (m && !m.is_factory && m.status !== 'superseded' && ++n >= SEED_RETIRE_AT) return true;
    }
  } catch (_) { /* 取不到边就照常摆出来, 不让检索失败 */ }
  return false;
}

module.exports = { isRetiredSeed, SEED_PREFIX, SEED_RETIRE_AT };
