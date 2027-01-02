// memory-tools-v2.js — 记忆 MCP 工具的 v2 版, 集中一处。
// 常用六件独立注册, 冷门十七件并进 memory_admin(op, args) —— 分法的依据见文件末尾 OPS 上方。
//
// 为什么单开一个模块而不是就地改 agent.js 里那 500 行:
//   · v1 路径一行不改 = 零回归风险, dev 没测通之前生产照常跑(#18 是硬闸门)
//   · v2 工具集中一处便于逐个核对 —— 作者要的是"一个一个做一个一个核对"
//   · 切换只是 agent.js 里挂载哪一份的问题, 回滚也是一行
//
// 对我(AI)可见的三处语义变化, 是整个底座改造的产品意义所在:
//   1. description(摘要) → claim(命题)。摘要说"这篇讲了什么", 命题说"我主张什么"。
//      只有命题能判真假, 所以才谈得上矛盾、推翻、支持。
//   2. importance 不再有 pinned 档。pinned 是"最常查"、红线是"一旦用到必须遵守"、
//      importance 是"有多重要" —— 三个正交的维度, 从今往后各挂各的表, 配额各算各的。
//   3. 一切返回值都带 claim + slug。数字主键对人不可读, 返回值不带命题我就成了瞎子。
//
// 入参里的 id 仍收人可读的 slug(也收数字) —— 我嘴里说得出的是 slug, 库里连的是数字,
// 解析交给引擎。这样我的使用习惯不用跟着底座改。

// 引导类文案(挡门三选一 / 查不到怎么办 / 兜底段怎么用)一律走 config, 不写死在这。
// 判据: 会随观察反复调的 → config; `✅ 沉淀: #12 xxx` 那种机械回执 → 留代码里(外置只增加跳转成本)。
// 装机版改这些文案不用重新打包, 见 config-loader 的覆盖层。
const { cfg } = require('./host'); const { sectionWithGuard } = require('./memory-session-guard');

// memory_* 工具的常驻说明(desc)和每个参数的说明(params)住在 core/config/main/memory_tool_text.json,
// 随规矩热更新下发, 改文字只改那里。🔴 常驻说明只写【什么时候该想起这个工具】, 怎么传参、有什么坑写进出厂知识
// 的 reference_tool_* 条目(常驻每一轮都在付钱); 冷门的 op 要在 memory_admin 说明里逐个点名, op 名本身就是触发条件,
// 每件的参数表由工具自己在报错里给, 细则 memory_query "memory_admin"。
const toolText = () => cfg.json('main/memory_tool_text');
const P_ = (k) => { const t = (toolText().params || {})[k]; if (typeof t !== 'string') throw new Error(`memory_tool_text.json 缺参数说明 ${k}`); return t; };
const defaultDesc = () => ({ ...(toolText().desc || {}) });

// 保留这个导出名给既有调用方/测试; 真值来自 memory-tuning.json, 这里只是启动时的快照。
// 判决点用 T().pre_query_threshold 现取, 所以热改配置对挡门同样生效。
const PRE_QUERY_THRESHOLD = 200;

// 把一条检索结果渲染成给 AI 看的文本。命题占主位, slug 次之 —— 反过来就又回到
// "看 id 就下结论不查内容"的老路上了(那正是语义 id 骗过我 4 次的机制)。
// 命题判没判过真假 —— **只标 =2, 不标 =1**, 这是个刻意的取舍不是漏了:
//   =2 讨论中的临时命题, 生命周期几小时, 稀少, 且拿它当依据会当场出错 → 值得强提示
//   =1 迁移时机器垫的历史欠账, 存量 974/1450 = 67%。三分之二的结果都挂同一个标, 两天就被
//      读成背景花纹, 到那时连 =2 的强提示都跟着一起失效 —— 标记的成本是【把别的标记也稀释掉】。
//      这批改走 memory_admin(op=doctor) 分批催(一次 5 条 · 按热度 · 带补法), 那条路不占检索结果的注意力。
const provMark = (r) => (Number(r.claim_provisional) === 2 ? ' ⚠️provisional·unverified' : '');

// 1.2.0 来源标记(main/memory_owner_first): 主人教的 / 出厂默认。两种同时出现时模型多半听出厂的(11-28 深色背景 A/B),
// 所以标出来, 并在结果末尾说一句谁优先 —— 只在两种都出现时说, 平时一个字不多。
const OWNER_TYPES = ['feedback', 'user'];
function sourceOf(g, id) {
  const m = g && g._activeIdx ? g._activeIdx().nodes[id] : null;
  if (!m) return '';
  if (m.is_factory) return 'factory';
  return OWNER_TYPES.includes(m.type) ? 'owner' : '';
}

function renderHit(r, src = '') {
  const mark = r.status === 'superseded' ? ' ⛔superseded' : (r.status === 'done' ? ' ✔done' : '');
  const pin = r.pinned ? ' [rule]' : '';
  // 🔴 中档必须当面写出"不确定"三个字, 不能只给个 0.31 让我自己悟。
  // 分档如果只体现为一个小数, 我读的时候仍然会把所有返回项一视同仁地当依据 ——
  // 那三分档就退化成了一列没人看的元数据。
  const tier = r.tier === 'med' ? ' ⚠️uncertain' : (r.tier === 'high' ? '' : ' ·weak');
  const srcMark = src === 'owner' ? ' 👤owner-set' : (src === 'factory' ? ' 🏭factory-default' : '');
  const head = `[${r.score} ${r.via}${tier}]${mark}${provMark(r)}${pin}${srcMark} #${r.id} ${r.slug || ''}${r._time || ''}`;
  const over = (r.overturned_by || []).length
    ? `\n    ⛔ superseded by → ${r.overturned_by.map((o) => `${o.slug}: ${o.claim}`).join(' / ')}`
    : '';
  // 🔴 锚点必须在这里露出来, 不能只躺在正文里等人去读。要核对的那一刻多一跳, 结果就是
  // 直接去 grep —— 记忆给命题而验证它要从零翻找, 两条路代价差一个数量级, 贵的那条没人走。
  const anc = r.anchors ? `\n    ↳ verify: ${r.anchors}` : '';
  // 🔴 标注在这里露出来才有用: 它要在【正要照着这条动手】那一刻提醒「这条只在那几个项目里验过」。
  // 刻意只陈述事实不下判断 —— 它是参考不是闸, 同一条结论在别的项目成立与否得当场自己判。
  const prj = r.projects ? `\n    ↳ 验于: ${r.projects}` : '';
  return `${head}\n    ${r.claim || '(no claim)'}${anc}${prj}${over}${r._prev || ''}`;
}

// 12-30 实验: 命题被改写过的, 命中行由程序带出改过几次 + 最早一版 + 上一版 —— 模型答「以前 / 一开始」时不会自己去调 revisions
function prevLine(g, id) {
  const rows = (g && g.store && g.store.historyOf ? g.store.historyOf(id, 100) : [])
    .filter((h) => h.field === 'claim' && h.op !== 'create' && h.before && h.before !== h.after);
  if (!rows.length) return '';
  const cut = (t) => { t = String(t); return t.length > 160 ? t.slice(0, 160) + '…' : t; };
  const last = rows[0], first = rows[rows.length - 1], day = (h) => String(h.at || '').slice(0, 10);
  const firstPart = rows.length > 1 ? ` first: ${cut(first.before)} (until ${day(first)}) ·` : '';
  return `\n    ↳ earlier wordings of this claim (${rows.length} rewrite${rows.length > 1 ? 's' : ''}); where they conflict with the claim above, the claim above wins; what it no longer mentions may still hold:${firstPart} last: ${cut(last.before)} (until ${day(last)})`;
}

// 兜底条目: 够不上闭嘴线, 但仍摆出来让 AI 自己判。渲染压到一行 —— 它的定位是线索不是依据,
// 占的篇幅必须明显小于正经命中, 否则读起来会和够格的条目一样重。
function renderWeak(r) {
  const mark = r.status === 'superseded' ? ' ⛔superseded' : (r.status === 'done' ? ' ✔done' : '');
  const pin = r.pinned ? ' [rule]' : '';
  return `  ○ [${r.via} ${r.confidence}]${mark}${provMark(r)}${pin} #${r.id} ${r.slug || ''} — ${r.claim || '(no claim)'}`;
}

// 1.2.0 cheatsheet expansion: a query recognised as a known kind of task gets that cheatsheet and every aspect
// it needs, looked up in-process (core/memory-v2/cheatsheets.js). Aspects already in the plain list are
// not repeated. No cheatsheet nodes in the store (every library before 1.2.0) → empty string, nothing changes.
function cheatsheetBlock(g, query, rows, QO, onHit, srcs = null) {
  if (!g.matchCheatsheet || !QO.cheatsheet_head) return '';
  let sk;
  try { sk = g.matchCheatsheet(query); } catch (_) { return ''; }
  if (!sk) return '';
  const shown = new Set(rows.map((r) => r.id));
  const aspects = g.expandCheatsheet(sk, query, { exclude: shown, ownerFirst: !!srcs });
  const tag = (row) => { const s = srcs ? sourceOf(g, row.id) : ''; if (srcs && s) srcs.add(s); return s === 'owner' ? ' 👤owner-set' : (s === 'factory' ? ' 🏭factory-default' : ''); };
  const lines = aspects.map((a) => {
    if (!a.row) return `  · ${a.name} → ${QO.cheatsheet_missing || ''}`;
    if (a.shown) return `  · ${a.name} → #${a.row.id} ${a.row.slug} (${QO.cheatsheet_shown || 'listed below'})`;
    return `  · ${a.name} →${tag(a.row)} #${a.row.id} ${a.row.slug} — ${a.row.claim}`;
  });
  for (const a of aspects) if (a.row && !a.shown) onHit(a.row.id);
  onHit(sk.id);
  return `${QO.cheatsheet_head.replace('{{title}}', sk.title || sk.slug)}#${sk.id} ${sk.slug} — ${sk.claim}\n${lines.join('\n')}\n\n`;
}

// 兜底名额 / 默认条数 / 查重挡门线都是标定值, 统一从 memory-tuning.json 取(见 memory-v2.js)。
// 每次调用时读而不是模块加载时快照: reloadTuning() 改完要能当场生效。
// 兜底名额的意义: 多给的代价是几十 token 扫一眼, 漏掉的代价是永久丢失且我不会知道自己丢过 ——
// 代价不对称所以默认给, 但仍要封顶, 无限兜底 = 把全库倒进上下文, 那等于没有检索。
const { currentTuning } = require('./memory-v2');
const { msg } = require('./memory-v2/messages');
const { opsShape, gather } = require('./agent/flat-args');
const { getLang, langName } = require('./memory-v2/lang'); const { head } = require('./lone-surrogate'); // 截给模型看的文字不切开 emoji
// 认原话的文字是哪门语言 —— 只用来把退回提示写成人话, 判断本身只看有没有非 ASCII 字。
const scriptName = (t) => (/[\u3040-\u30ff]/.test(t) ? 'Japanese' : /[\uac00-\ud7af]/.test(t) ? 'Korean'
  : /[\u4e00-\u9fff]/.test(t) ? 'Chinese' : 'their language');
const T = () => currentTuning();
// 记忆写法辅导开关(main/memory_coaching.json): 行业版关掉, 店小二会把辅导当成店主的话回给店主。
// 出厂节点不让人格写: factory-sync 对 is_factory=1 的节点按包整条覆盖, 写进去的店主规矩下次升级就无声消失
// (10-14 dev: 「来店说生日就送甜品」被写进了出厂的纪念日 SOP)。只堵 AI 的两个写口, factory-sync / birth 直调图不受影响。
const isFactory = (g, ref) => { const id = g.resolve(ref); const m = id && g.store.node(id); return !!(m && m.is_factory); };
const coachingOn = () => { try { return cfg.json('main/memory_coaching').enabled !== false; } catch (_) { return true; } };
// 新建的现状类条目连着更早的同类 → 回执问是不是新值、是就 arbitrate(core/memory-v2/correct-check.js afterCreateState)
// This newly created entry collides with one the user deleted by hand in memory editing (Q10): warn only, don't block — it's also possible the user said it again this time
const deletedNote = (g, a, r) => { try {
  if (!r.is_new) return '';
  const hit = require('./store-v2/purge').deletedMatch(g.store.dir, { slug: r.slug, claim: a.claim });
  return hit ? `\n\n${cfg.render('main/memory_deleted_hint', { slug: hit.slug, at: String(hit.at || '').slice(0, 10), mine: r.slug })}` : '';
} catch (_) { return ''; } };
const supersedeNote = (g, a, r, skip) => { try {
  return require('./memory-v2/correct-check').afterCreateState({ g, a, r, cfg, skip, linked: String(a.links || '').split(/[\s,、]+/).filter(Boolean).map((l) => g.resolve(l)) });
} catch (e) { console.error('[supersede-note] 失败(不影响沉淀):', e && e.message); return ''; } };
const ledgerNote = (g, a, r, model) => { if (!a.corrected && !a.hook) return ''; try {
  const node = g.store.node(r.id) || {};
  const redline = { has: () => !!g.store.redline(r.id), set: (trigger) => g.setRedline(r.id, { trigger_pattern: trigger, correct_action: node.claim || '', level: 'block' }) };
  return require('./rule-ledger').afterUpsert({ dir: g.dir, a, r, model, conf: cfg.json('main/memory_ledger'),
    render: (k, v) => cfg.render(k, v), keywords: a.keywords || node.keywords || '', redline });
} catch (e) { console.error('[rule-ledger] 记账失败(不影响沉淀):', e && e.message); return ''; } };
// 1.2.0 速查卡入口二: 主人又交代了一遍已存过的要求 → 记一笔; 够数时提议挂到 agent 上, 回合结束由宿主贴到界面(core/memory-v2/cheatsheet-repeat.js)
const BOOT = Date.now().toString(36);
// 不算「又交代一遍」的: 带 corrected 的保存(那是改错, 11-30 e2e 两模型都被纠正两次就弹了卡片) · 本回合刚建的那条(教的那一轮撞上自己刚存的)
// · 本回合刚因纠正改过的那条(改完接着单挂钩子再存一次, 11-30 第二轮 e2e haiku)
const repeatNoteFor = (agent) => (g, ids, a) => { if (!agent || (a && a.corrected)) return; try {
  const m = agent._turnMem && agent._turnMem.seq === agent._turnSeq ? agent._turnMem : null;
  if (m) ids = ids.filter((id) => !m.created.has(id) && !m.fixed.has(id));
  const o = require('./memory-v2/cheatsheet-repeat').record({ g, ids, turn: `${BOOT}:${agent._turnSeq}`, cfg, sourceKind: agent._turnSourceKind });
  if (o) agent._cheatsheetRepeatOffer = { seq: agent._turnSeq, ...o };
} catch (e) { console.error('[cheatsheet-repeat] 记账失败(不影响沉淀):', e && e.message); } };
const aspectsCfg = () => { try { return { cap: 12, hop_k: 3, hop_floor: 0.1, ...cfg.json('main/memory_aspects') }; } catch (_) { return { enabled: false }; } };

// 新命题是不是「旧命题几乎原样 + 又续上一截别的」: 旧命题的词 ≥60% 还在, 且新增的词 ≥8 个(汉字假名按半个算)
function claimWords(t) { return String(t).toLowerCase().match(/[a-z0-9]+|[\u3040-\u30ff\u4e00-\u9fff]/g) || []; }
function appendedOnto(oldC, newC) {
  const o = claimWords(oldC); if (o.length < 4) return false;
  const oset = new Set(o); const nw = claimWords(newC); const nset = new Set(nw);
  if (o.filter((w) => nset.has(w)).length / o.length < 0.6) return false;
  const added = nw.filter((w) => !oset.has(w)).reduce((n, w) => n + (/[\u3040-\u9fff]/.test(w) ? 0.5 : 1), 0);
  return added >= 8;
}

function registerMemoryToolsV2({ tool, z, graph, descriptions = {}, onHit = () => {}, agent = null }) {
  const D = { ...defaultDesc(), ...descriptions };
  const repeatNote = repeatNoteFor(agent);
  // 「同一件事只有一条」: 新命题抄了连着的主人教的要求才退回问一次(core/memory-v2/same-thing.js)
  // 候选再加上本回合 memory_query 够格查到的: 库里原有的 project 不一定连着那几条要求(11-30 ab15 deepseek 更新时照抄, 候选为空)
  const sameThingCheck = (g, a, ids) => { try {
    const seen = agent && agent._turnQueried && agent._turnQueried.seq === agent._turnSeq ? (agent._turnQueried.solid || []).map((x) => g.resolve(x)) : [];
    const r = require('./memory-v2/same-thing').check({ g, a, ids: [...ids, ...seen], agent, cfg });
    if (!r) return '';
    repeatNote(g, r.ids, a);   // 助手要把主人教的要求再写一遍 = 主人又交代了一遍, 速查卡入口二记一笔
    const b = turnBag(); if (b && a.corrected) for (const id of r.ids) b.corrected.set(id, a.corrected);   // 改存到老要求时补回 corrected
    return r.text; } catch (e) { console.error('[same-thing]', e && e.message); return ''; } };
  // 本回合的账: created = 这回合新建的节点 · corrected = 带 corrected 却被闸退回、还没存成的(id/slug → 错在哪)
  const turnBag = () => { if (!agent) return null;
    if (!agent._turnMem || agent._turnMem.seq !== agent._turnSeq) agent._turnMem = { seq: agent._turnSeq, created: new Set(), fixed: new Set(), corrected: new Map() };
    return agent._turnMem; };
  // 带 corrected 的保存被闸退回后, 重存时模型常把它丢掉(11-30 e2e deepseek: 同一件事那一问让它改存老节点, 账上少一笔, 钩子没挂) —— 程序补回去
  const carryCorrected = (g, a) => { const b = turnBag(); if (!b || !a.id) return;
    const id = g.resolve(a.id);
    if (a.corrected && String(a.corrected).trim()) { b.corrected.set(a.id, a.corrected); if (id) b.corrected.set(id, a.corrected); return; }
    const w = b.corrected.get(a.id) || (id && b.corrected.get(id));
    if (w) a.corrected = w; };
  const G = () => (typeof graph === 'function' ? graph() : graph);
  const txt = (s) => ({ content: [{ type: 'text', text: s }] });
  const textOf = (r) => ((r && r.content) || []).map((c) => c.text || '').join('');
  // 回复写完才存的: 回执里说一句「说完了就收」。不说, 模型收到回执常再补一句收尾、把按钮重放一遍
  // (12-05 老师写完考前总结存一笔「已发」, 又补「总结发完了…」+ 同一按钮)。只看本段(上次非记账工具之后)说了没说话。
  const afterReply = () => { if (!agent) return ''; try {
    const said = String(agent._cur || '').slice(agent._segStart || 0).replace(/\{\{[^}]*\}\}/g, '').trim();
    return said.length >= 40 ? `\n\n${cfg.render('main/memory_saved_after_reply', {}).trim()}` : '';
  } catch (_) { return ''; } };
  const splitIds = (s) => (s ? s.split(/[\s,、]+/).filter(Boolean) : undefined);
  // 閂で差し戻された保存を回合ごとに控える。差し戻しのあと書き直さずに「記録しました」と答えて終わる
  // (10-14 新生 dev: 常連の規則が関連付けの閂で 2 回戻され、そのまま未保存)。回合末に wake.js が拾って次の回合で追う。
  const trackUnsaved = (fn) => async (a) => {
    const res = await fn(a);
    if (agent && a && a.id) {
      const t = (res && res.content && res.content[0] && res.content[0].text) || '';
      if (!agent._turnUnsaved || agent._turnUnsaved.seq !== agent._turnSeq) agent._turnUnsaved = { seq: agent._turnSeq, ids: new Map() };
      if (/saved to memory/.test(t)) agent._turnUnsaved.ids.delete(a.id);
      else if (/^⚠️/.test(t)) agent._turnUnsaved.ids.set(a.id, a.claim || '');
    }
    return res;
  };

  const memQuery = tool('memory_query', D.memory_query,
    { query: z.string().optional().describe(P_('memory_query.query')),
      open: z.string().optional().describe(P_('memory_query.open')),
      used: z.string().optional().describe(P_('memory_query.used')),
      force: z.boolean().optional().describe(P_('memory_query.force')),
      k: z.number().optional().describe(P_('memory_query.k')),
      hops: z.number().optional().describe(P_('memory_query.hops')),
      // 用户反应(core/memory-v2/reaction-gate.js): 真人回合首查必填, 每回合最多打回一次
      reaction: z.string().optional().describe(P_('memory_query.reaction')) },
    async ({ query, k, hops, reaction, open, used, force }) => {
      { const held = require('./memory-v2/reaction-gate').check(agent, reaction, cfg); if (held) return txt(held); }
      // 读正文 / 标用过 / 看最近活跃 并进这里(作者 12-23 定 5 并 3): 各段按 用过 → 正文 → 检索 的顺序拼在一起
      const parts = [];
      if (used) parts.push(textOf(await touchRun({ ids: used })));
      if (open) parts.push(textOf(await sectionRun({ node: open, force })));
      if (query && String(query).trim()) parts.push(textOf(await search({ query, k, hops })));
      else if (!open && !used) parts.push(textOf(await hotRun({ k })));
      return txt(parts.join('\n\n'));
    },
    { alwaysLoad: true, searchHint: 'search memory graph' });

  async function search({ query, k, hops }) {
      const g = G();
      const flat = hops === 0;
      // 语义层: 查询向量先算好(跨进程跑 wasm), 同步主路才吃得到。算不出就静默降级成纯关键词 ——
      // 语义是增强不是前置条件, 缺了不该让检索失败。
      const { default_k: DK, fallback_max: FALLBACK_MAX } = T();
      const K = k || DK;
      // 1.2.0 方面查询(core/memory-v2/aspect-recall.js): 顺着命中记忆的 keywords 再查一轮, 程序截到 cap 条。
      // 开关 main/memory_aspects.json, 行业版 / 企业版 / 教育版覆盖成关。hops=0 是要扁平检索, 不走它。
      const AS = aspectsCfg();
      let all, asp = null;
      // 🔴 minTier:'low' = 让引擎把够不上闭嘴线的也交出来, 分层由这一层做。
      // 理由不是"多给点保险": ①代价不对称 —— 漏检永久且我不会知道自己丢过, 误检只是扫一眼
      // ②检索是多轮的, 兜底条目的价值不止"它可能是答案", 更是"下一次该换什么词查"的线索。
      if (AS.enabled && !flat && g.aspectQuery) {
        asp = await g.aspectQuery(query, { k: K, extra: FALLBACK_MAX, hops: hops == null ? 2 : hops, cap: AS.cap, hopK: AS.hop_k, hopFloor: AS.hop_floor,
          prepare: g.prepareSemantic ? (qq) => g.prepareSemantic(qq) : null });
        all = [...asp.solid, ...asp.weak];
      } else {
        const release = g.prepareSemantic ? await g.prepareSemantic(query) : () => {};
        try { all = g.query(query, { k: K + FALLBACK_MAX, hops: hops == null ? 2 : hops, flat, minTier: 'low' }); }
        finally { release(); }
      }
      // 出厂用户大类种子已有足够同类记忆时不再摆出来(core/memory-v2/user-seeds.js), 新事实去连那几条真实记忆
      { const { isRetiredSeed } = require('./memory-v2/user-seeds'); const keep = (r) => !isRetiredSeed(g, r);
        all = all.filter(keep); if (asp) asp = { ...asp, solid: asp.solid.filter(keep), weak: asp.weak.filter(keep) }; }
      // 名额在这里重分配, 不能让引擎按分数一路切到 K —— 把握度序和绝对分序不是同一个序,
      // 低档条目会挤掉够格的。够格的先占满 K, 兜底另开预算。
      // 记下这一轮查出过哪些节点 —— 新建记忆的 links 要从这里挑(见 memory_upsert 的「先查再挂」)。
      if (agent) {
        if (!agent._turnQueried || agent._turnQueried.seq !== agent._turnSeq) agent._turnQueried = { seq: agent._turnSeq, ids: new Set(), solid: [], strong: [] };
        for (const r of all) agent._turnQueried.ids.add(r.id);
        for (const r of all) if (r.tier !== 'low' && r.slug && !agent._turnQueried.solid.includes(r.slug)) { agent._turnQueried.solid.push(r.slug); if (r.tier === 'high') (agent._turnQueried.strong = agent._turnQueried.strong || []).push(r.slug); }
      }
      const solid = asp ? asp.solid : all.filter((r) => r.tier !== 'low').slice(0, K);
      const weak = (asp ? asp.weak : all.filter((r) => r.tier === 'low')).slice(0, FALLBACK_MAX);
      // 连兜底都空 = 是真的没有。以前这句在"够格的没有"时就说了, 而那时候库里往往是有东西的。
      const QO = cfg.json('main/memory_query_output');
      if (!solid.length && !weak.length) return txt(`${cheatsheetBlock(g, query, [], QO, onHit)}${cfg.fill(QO.empty, { query })}`);
      // 只强化够格的。兜底条目是"摆出来供判断", 摆一次不等于用了 → 心法 4。
      for (const r of solid) onHit(r.id);
      const rows = solid;
      // 🔴 查询**不带疑似冲突明细**。这活体检那条路已经在干, 而且做法是对的:
      // idle-watcher 普扫后只报个数, 明细让人格自己跑 memory_admin(op='conflict_scan')
      // 取实时的。查询是热路径, 每一轮都在付这笔钱, 而真要处理冲突的只占极少数轮 ——
      // 同「工具说明只留触发条件」是一个判据。实测某人格近 200 次查询里 148 次「返回未用」,
      // 每次还要为这段付 400–800 token。
      const suspectLine = '';
      // 🔴 兜底段必须写清"怎么用", 光摆条目我会把它们和够格的一视同仁 —— 那就把分档白做了。
      // 尤其要按 via 分岔提醒: 关键词误命中(can⊂cancel)是两条风马牛不相及的记忆, 一眼分得出;
      // 语义误命中恰恰是"字面不像意思近", 似是而非才最容易被我信以为真。
      const weakLine = weak.length
        ? cfg.fill(QO.weak_head, { count: weak.length })
          + weak.map(renderWeak).join('\n')
          + QO.weak_tail
        : '';
      const srcs = cfg.json('main/memory_owner_first').enabled ? new Set() : null;
      const hit = (r) => { r = { ...r, _prev: prevLine(g, r.id), _time: require('./memory-v2/recall-time').recallTime(g, r.id, r.happened, QO) }; if (!srcs) return renderHit(r); const s = sourceOf(g, r.id); if (s) srcs.add(s); return renderHit(r, s); };
      const card = cheatsheetBlock(g, query, rows, QO, onHit, srcs);
      const RS = require('./memory-v2/rule-slots');   // 做法位: 调参表 rule_slots 条; 已排进前 3 的不重复列
      const ruleBlock = RS.ruleSlotBlock(RS.ruleSlots(g, query, new Set(rows.slice(0, 3).map((r) => r.id))), cfg.render('main/memory_rule_slots', {}));
      const head = rows.length
        ? `top-${rows.length} for "${query}":\n${rows.map(hit).join('\n')}`
        : cfg.fill(QO.no_solid, { query });
      const ownerLine = srcs && srcs.has('owner') && srcs.has('factory') && QO.owner_first ? QO.owner_first : '';
      return txt(`${require('./memory-v2/cheatsheet-offer').offer({ g, rows, cfg, sourceKind: agent && agent._turnSourceKind })}${card}${ruleBlock}${head}${ownerLine}${suspectLine}${weakLine}`);
  }

  const memUpsert = tool('memory_upsert', D.memory_upsert,
    { id: z.string().describe(P_('memory_upsert.id')),
      title: z.string().optional(),
      // string 不用 enum: enum 填错只回一句"不在列表里", 24 次 type='task' 都没看到「待办去 task」那句(10-14 dev)
      // 12-05 老师 188 条 user 里 151 条是成绩·弱点·某天的事: 旧写法「user = who this person is (… habits)」把弱点读成了 user,
      // 且 type 选填时按名字前缀推。离线对照(scripts/wip/probe-memory-type.js, 20 条 × 2 轮): haiku 12-13 → 18-19, deepseek flash 9-13 → 20
      // 同日改边界: 「下周还成立吗」只分得出 project, 分不出 feedback; 目标带日期归 project; 「怎么给他看」归 feedback; 家人算 user。
      // 复跑: haiku 19 ×4, deepseek flash 20 ×2(现稿 19/20 · 20/20)
      type: z.string().optional().describe(P_('memory_upsert.type')),
      importance: z.enum(['high', 'med', 'low']).optional().describe(P_('memory_upsert.importance')),
      // 🔴 claim 保持**必填**, 而且是刻意的: 改正文时被迫把命题复述一遍, 正好逼出"这次改动之后
      // 这句还准吗"那一问 —— #1433 那次(正文已被推翻而命题行仍以旧口径出现在每次检索里)就是
      // 没人问这一句造成的。自定义 error 是为了让漏传时看见的是这一问, 而不是一句类型错误。
      // ⚠️ 用 `error` 不是 `required_error`: zod v4 把后者删了, 写了不报错也不生效, 静默回落成默认文案。
      claim: z.string({ error: 'What claim are you saving? State it now — after editing the body the old claim is often no longer accurate, '
        + 'and search results only surface the claim line. It must be one falsifiable assertion that still holds when the body is deleted. '
        + 'If you only want to edit the body and leave the claim unchanged, pass the current claim back as-is.' })
        .describe(P_('memory_upsert.claim')),
      // 🔴 2026-10-11 行业版调教实测: 只写「会被什么词查到」时, 人格把教它那一次的例子词原样铺进去
      // (値段 田中さん 再来週の金曜), 换个说法重启后四条规则一条都查不回来。所以要点明「例子只是其中一种」。
      keywords: z.string().optional().describe(P_('memory_upsert.keywords')),
      anchors: z.string().optional().describe(P_('memory_upsert.anchors')),
      // 🔴 describe 每轮全价注入(#2450), 所以只留一句定义。为什么是多值、空值什么意思,
      // 这些写在 schema 注释和记忆里, 不占每轮的钱。
      projects: z.string().optional().describe(P_('memory_upsert.projects')),
      body: z.string().optional().describe(P_('memory_upsert.body')),
      base_hash: z.string().optional().describe(P_('memory_upsert.base_hash')),
      // 字符串而非数组: 带 z.array 的参数会让模型的 tool 入参整个丢成 {}(记忆 #1305, 88k 次普查)
      // 1.2.0 新建还是改老条的判据放在这: 填 links 那一刻老条就在眼前(11-30 老师副本: 查到老要求只当「相关」连上, 照样另建)
      links: z.string().optional().describe(P_('memory_upsert.links')),
      exit_criteria: z.string().optional().describe(P_('memory_upsert.exit_criteria')),
      scope: z.string().optional().describe(P_('memory_upsert.scope')),
      review_due: z.string().optional().describe(P_('memory_upsert.review_due')), timeline: z.string().optional().describe(P_('memory_upsert.timeline')),
      provisional: z.number().optional().describe(P_('memory_upsert.provisional')),
      status: z.enum(['active', 'done', 'superseded']).optional().describe(P_('memory_upsert.status')),
      confirm_new: z.boolean().optional().describe(P_('memory_upsert.confirm_new')),
      // 1.2.0 错题账(core/rule-ledger.js): 判「在纠正我」归助手, 记账 / 数次数 / 挂钩子归程序
      corrected: z.string().optional().describe(P_('memory_upsert.corrected')),
      hook: z.string().optional().describe(P_('memory_upsert.hook')) },
    trackUnsaved(async (a) => {
      { const sg = require('./sop/library').upsertGate(G(), a, (agent && agent.memoryDir) || G().dir); if (sg) return txt(sg); if (a.type === 'sop') delete a.type; }   // 1.3 SOP: a new one goes to the owner for review first (draft + confirmation card); once the owner has approved it, edits go through as usual (core/sop/library.js)
      if (a.type && !['feedback', 'reference', 'project', 'user', 'cheatsheet'].includes(a.type)) {
        return txt(`⚠️ Not saved: type '${a.type}' does not exist — it is user / reference / feedback / project, as the \`type\` parameter describes.`
          + (/task|todo|remind/i.test(a.type) ? ' Something to do is not a memory: at a time → `reminder`; later → the todo board; the job in hand → `task`.' : ''));
      }
      const g = G();
      carryCorrected(g, a);
      // 速查卡的正文要能读出「## 方面」: 读不出, 认出这类事时一面都带不回(12-01 行业版真机: 写成表格 + 流程, 卡白做)
      const isSheet = a.type === 'cheatsheet' || (a.body !== undefined && (g.store.node(g.resolve(a.id)) || {}).type === 'cheatsheet');
      if (isSheet && (a.body !== undefined || !g.resolve(a.id)) && !require('./memory-v2/cheatsheets').parseAspects(a.body).length) {
        return txt(cfg.render('main/memory_cheatsheet_body', { slug: a.id }));
      }
      const exists = !!g.resolve(a.id);   // 新建必须带 keywords: 检索只看 title/claim/keywords(10-11 店小二实测)
      if (exists && isFactory(g, a.id)) return txt(cfg.render('main/memory_factory_readonly', { slug: a.id }));
      if (!exists && !(a.keywords || '').trim()) return txt(cfg.render('main/memory_keywords_required', { slug: a.id }));
      // 新建必须带 type: 省了就按名字前缀推, 上面那段四类说明整个被绕过(12-05 老师: 40 次存 user_ 有 24 次没带 type)
      if (!exists && !(a.type || '').trim()) return txt(cfg.render('main/memory_type_required', { slug: a.id }));
      // 关键词要带一个主人那门语言的词: 检索按词面撞, 主人用日语问时一行全英文的关键词撞不上
      // (10-14 行业版 dev: 新店助手把「日曜のラストオーダー 22 時」存成纯英文, 用「ラストオーダー」查不到)。
      // 看的是**这一轮对方实际说话的字**, 界面语言只在没有原话可看时(收工 · 唤醒)兜底 —— 新装的店界面默认英文,
      // 店主照样用日语说话, 只看界面就整道放行了(10-14 dev 第 4 轮)。
      const ui = getLang();
      const said = agent && typeof agent._turnUserText === 'string' ? agent._turnUserText : '';
      const speaksNonAscii = /[^\x00-\x7F]/.test(said);
      if (!exists && (speaksNonAscii || (!said && ui && !/^en/i.test(ui))) && !/[^\x00-\x7F]/.test(a.keywords)) {
        return txt(cfg.render('main/memory_keywords_lang', { slug: a.id, lang: speaksNonAscii ? scriptName(said) : langName(ui) }));
      }
      // 新建必须表态连到哪: 讲「怎么做」的规则跟被问的事很少同词, 只能靠连线被扩散带出来(10-11 称呼加様实测)。
      const noLinks = /^\s*none\s*$/i.test(a.links || '');
      if (!exists && !noLinks && !(a.links || '').trim()) return txt(cfg.render('main/memory_links_required', { slug: a.id }));
      // 编出来的名字会被静默丢掉, 照样零连线(10-11 实测填了个不存在的 shop_rules) —— 一条都对不上就同样退回。
      if (!exists && !noLinks && !(splitIds(a.links) || []).some((l) => g.resolve(l))) {
        return txt(`${cfg.render('main/memory_links_required', { slug: a.id })}\n\nNone of these exist in memory: ${a.links.trim()} — find real ones with memory_query.`);
      }
      // 先查再挂: 新建记忆的 links 至少一条出自本轮 memory_query 的结果。程序不判挂得对不对, 只查这一步走没走 ——
      // 10-13 行业版 dev 5 次教店规: 先查的都挂对了, 没查的直接拿召回提示行点名的通用守则或上一条店规来挂。
      // links="none" 也要查过才算数 —— 它的意思是「查了, 真没有可挂的」; 10-13 dev 被退回一次后就拿 none 跳过查询。
      if (!exists && agent) {
        // 按节点 id 比: 模型照检索结果里的 `#351` 填编号也是查来的(10-13 只认 slug 时把对的编号全退回, 它被逼成填 none)。
        const seen = (agent._turnQueried && agent._turnQueried.seq === agent._turnSeq) ? agent._turnQueried.ids : null;
        if (!seen || (!noLinks && !(splitIds(a.links) || []).some((l) => seen.has(g.resolve(l))))) {
          return txt(cfg.render('main/memory_links_from_query', { slug: a.id }));
        }
        // none = 「查了, 真没有可挂的」。只拿把握高(tier high)的结果打回: 10-14 dev 填 none 跳过挂接复考全忘; 12-23 带 ⚠️uncertain 的也算时, 存新事被逼去连毫不相干的测试残留。
        const solid = agent._turnQueried.strong || [];
        if (noLinks && solid.length) {
          return txt(cfg.render('main/memory_links_none_but_found', { slug: a.id, found: solid.slice(0, 6).join(' ') }));
        }
        // 問いの答えは問いを書いた暫定エントリを書き直す。別に建てると「推測」と「答え」が両方残り、
        // 後で両方引かれる(10-14 dev: 暑い日に「値引き」入りの暫定 #494 が残ったまま #496 を新設)。
        // 判据は「暫定エントリへ繋ごうとしている」: 答えは問いに繋がれる(#496→#494)。検索に出ただけの無関係な暫定は拾わない。
        const pending = a.confirm_new ? [] : (splitIds(a.links) || []).filter((l) => {
          const m = g.resolve(l) && g.store.node(g.resolve(l)); return m && Number(m.claim_provisional) === 2 && !m.is_factory;
        });
        if (pending.length) return txt(cfg.render('main/memory_rewrite_provisional', { found: pending.slice(0, 3).join(' ') }));
        // 同一件事判一次: 11-29 真机 8 次, 老要求次次排在查询前 4, 模型照样另建一条把它抄进去(7/8)。同一回合同一 id 只问一次。
        const same = sameThingCheck(g, a, (splitIds(a.links) || []).map((l) => g.resolve(l)));
        if (same) return txt(same);
        const b = turnBag();   // 新建连到老要求却没带 corrected → 问一次是不是被纠正(该改老条)
        const fix = require('./memory-v2/correct-check').beforeCreate({ g, a, agent, cfg,
          linked: (splitIds(a.links) || []).map((l) => g.resolve(l)), created: b && b.created, fixed: b && b.fixed });
        if (fix) return txt(fix);
      }
      // 查重挡门: 只挡新建, 老节点直接落。只看扁平直接命中 top-1(图跳不算重复)。
      if (!a.confirm_new && !exists) {
        const q = `${a.title || ''} ${a.claim || ''} ${a.keywords || ''}`.trim();
        // 🔴 minTier:'low' = 查重这一路【不过分档】。它有自己的判据(PRE_QUERY_THRESHOLD 绝对分),
        // 两套闸叠加的话, 一条真重复的老节点会因为把握度不够而被悄悄滤掉, 挡门就静默失效了。
        // superseded:true —— 查重照样看得见作废的(普通召回已经看不见了): 新写的正是一条被推翻过的旧说法时, 点名它已被谁取代,
        // 别把推翻过的当成新的又写回去。这正是作废记忆留着不删的初衷(1.3 作废记忆改造 ④)。
        // 出厂用户大类种子只是挂靠点, 新事实跟它词面重合是本意, 不算重复(12-23 dev: 存花生过敏被饮食种子挡下)
        const { SEED_PREFIX } = require('./memory-v2/user-seeds');
        const hits = q ? g.query(q, { k: 3, flat: true, semantic: false, minTier: 'low', kind: 'dedupe', superseded: true })
          .filter((h) => !String(h.slug || '').startsWith(SEED_PREFIX)) : [];
        const top = hits.length ? hits[0].score : 0;
        const gate = T().pre_query_threshold;
        if (top > gate && hits[0].status === 'superseded') {
          return txt(cfg.render('main/memory_dedupe_superseded', {
            top, gate, slug: hits[0].slug, id: hits[0].id, claim: hits[0].claim,
            by: (hits[0].overturned_by || []).map((o) => `#${o.id} ${o.slug}: ${o.claim}`).join('\n') || '(retired, no successor)',
            winner: ((hits[0].overturned_by || [])[0] || {}).id || '<winner>',
          }));
        }
        if (top > gate) {
          repeatNote(g, [hits[0].id], a);
          return txt(cfg.render('main/memory_dedupe_gate', {
            top, gate, slug: hits[0].slug,
            candidates: hits.map((h, i) => `${i + 1}. [${h.score}] ${h.slug}${h.status === 'superseded' ? ` ⛔superseded by ${(h.overturned_by || []).map((o) => o.slug).join(', ') || '(retired)'}` : ''}\n   ${h.claim}`).join('\n\n'),
          }));
        }
      }
      // 更新那条路也问: 主人重说时模型多半去改自己的 project, 把老要求抄进去(11-29 ab15 4 次里 2 次)。候选 = 这条已连着的 + 这次填的 links
      if (exists && a.claim) {
        let near = []; try { near = g.neighbors(g.resolve(a.id), { hops: 1 }).map((n) => n.id); } catch (_) {}
        const same = sameThingCheck(g, a, [...near, ...(splitIds(a.links) || []).map((l) => g.resolve(l))]);
        if (same) return txt(same);
        const fix = require('./memory-v2/correct-check').beforeUpdate({ g, a, agent, cfg });   // 改了主人教的要求没带 corrected → 问一次
        if (fix) return txt(fix);
      }
      // 🔴 force_overwrite 刻意不暴露成工具参数: 给了口子, 被闸拦下时就会直接绕过去, 闸即废。
      // AI 永远有正路(memory_section 读一遍); 那开关只留给程序调用方(factory-sync/知识包下发)。
      // 新记法(12-28): 只有 project 留历史; 别的类型只记现在成立的, 时间线一律不收
      const prevId = g.resolve(a.id); const prev = prevId ? g.store.node(prevId) : null;
      const effType = a.type || (prev && prev.type) || ((String(a.id).match(/^(user|feedback|reference|project)_/) || [])[1]) || '';
      let tlNote = '';
      if (a.timeline && effType !== 'project') {
        tlNote = `\n\n⚠️ timeline not saved: only a project has steps. What happened to someone is a fact about them — store it as its own node: what is true now, with the date it happened if it happened once. If this is the user's own effort moving forward step by step, memory_admin(op='promote', id='${a.id}', claim='<where it stands now>', exit_criteria='<what counts as done>') first.`;
        a.timeline = undefined;
      }
      // 往老事实后面续写另一件事 = 打包(12-28 exp3: 「打广告」那条被续上「批发商答应」)。程序判得出「旧的几乎原样留着 + 明显变长」, 就当场退回
      if (prev && prev.claim && a.claim && (effType === 'user' || effType === 'reference') && appendedOnto(String(prev.claim), String(a.claim))) {
        return txt(`⚠️ not saved: the new claim keeps the old one and adds more after it — that packs a second thing into this memory.\n`
          + `   old: ${head(String(prev.claim), 200)}\n   new: ${head(String(a.claim), 240)}\n`
          + `Leave ${a.id} as it is (or change only its own value), and store the added part as a node of its own with memory_upsert. `
          + `If the whole of it really is one statement, say it as one sentence in new words.`);
      }
      const r = g.upsert({ slug: a.id, title: a.title, type: a.type, importance: a.importance,
        claim: a.claim, keywords: a.keywords, anchors: a.anchors, projects: a.projects, body: a.body,
        base_hash: a.base_hash, links: noLinks ? undefined : splitIds(a.links),
        exit_criteria: a.exit_criteria, scope: a.scope, review_due: a.review_due,
        provisional: a.provisional, status: a.status, timeline: a.timeline });
      // 改一个老节点就是用上了它 —— 复核作业里我反复"查出来 → 改它的 claim", 全程不 touch,
      // 于是成绩单把一整轮有效检索记成了失败。只对更新记功, 新建没有前置召回可归。
      if (!r.is_new) { try { g.store.markRecallUsed(r.id); } catch (e) { /* 记账坏了不该挡沉淀 */ } }
      // 主人回合里改了一条主人教的老要求 = 他又交代了一遍(或改了口), 速查卡入口二记一笔(只认主人教的, record 里筛)
      if (!r.is_new) repeatNote(g, [r.id], a);
      { const b = turnBag(); if (b) { if (r.is_new) b.created.add(r.id); if (a.corrected) b.fixed.add(r.id);
        if (a.corrected) for (const [k, v] of [...b.corrected]) if (v === a.corrected) b.corrected.delete(k); } }   // 记上账了, 同回合再存这条不再补
      let shapeNote = '';
      if (!r.is_new && prev && prev.claim && String(prev.claim).trim() !== String(a.claim || '').trim() && (effType === 'user' || effType === 'reference')) {
        shapeNote = `\n\n↔ claim rewritten\n   before: ${head(String(prev.claim), 220)}\n   now:    ${head(String(a.claim || ''), 220)}\n`
          + `Check two things: ① did you add something that can change on its own (another fact — not a new value of the same one, nor the answer to a question it held)? Take that part back out and store it as its own node. `
          + `② was the old claim wrong or no longer true (then you are done), or an earlier step of something the user is pushing forward themselves (looking for a place → found one → signed)? `
          + `Then memory_admin(op='promote', id='${r.slug}', claim='<where it stands now>', exit_criteria='<what counts as done>') — the old versions become its history.`;
      } else if (r.is_new && effType === 'project') {
        shapeNote = `\n\nCheck: do the user or you take part in this as it unfolds? If not, it is not a project — retire this with status='superseded' and store it again under the type whose description fits it.`;
      }
      const st = g.stats();
      // 新しい作法(feedback)を書いた直後に「来月これを見て使えるか・推測で埋めた所は無いか」を自問させる。
      // 常駐に書くだけでは haiku は一度も問わず、自分で補った規則を保存した(10-14 dev: 雨の日 →「割引か一品」)。
      // 判定はしない(曖昧さは機械に測れない) —— 道具の返事は読んで従うので、ここに置く。
      // 宿主が足す自問(行業版: 店規の回に既存エントリを書き換えた時の「名指しした物は在るか」)。既定は無し。
      const extra = agent && typeof agent._extraUpsertReceipt === 'function'
        ? agent._extraUpsertReceipt({ isNew: !!r.is_new, slug: r.slug, said }) : '';
      const check = r.is_new && a.type === 'feedback' && said.trim()
        ? `\n\n${cfg.render('main/memory_check_claim_usable', { slug: r.slug })}` : (extra ? `\n\n${extra}` : '');
      // 查重挡门只比词面, 换个说法写同一件事照样放行(10-27 我的库: 人工判过的 12 对重复全过了门)。
      // 新建后再拿向量跟全库比一次, 像就点名 —— 只提示不拦, 这一带兄弟条目与真重复混在一起, 判断归人格。
      let dup = ''; const dupIds = new Set();
      if (r.is_new) {
        try {
          const sims = await g.similarTo(`${a.title || ''} ${a.claim || ''} ${a.keywords || ''}`.trim(),
            { min: T().dup_hint_cos, exclude: r.id });
          if (sims.length) repeatNote(g, sims.map((h) => h.id), a);
          for (const h of sims) dupIds.add(h.id);
          if (sims.length) dup = `\n\n${cfg.render('main/memory_dup_hint', {
            candidates: sims.map((h) => `- [${h.cos}] ${h.slug}: ${head(h.claim, 160)}`).join('\n') })}`;
        } catch (_) { /* 提示坏了不该挡沉淀 */ }
      }
      return txt(`✅ saved to memory: #${r.id} ${r.slug}${r.is_new ? ' (new)' : ' (updated)'}\n` +
        `   ${a.claim}${r.timeline ? `\n   🕒 timeline +${r.timeline.added.length}${r.timeline.bad.length ? ` · ⚠️ not saved, need "YYYY-MM-DD | what happened" with an absolute date: ${r.timeline.bad.join(' / ')}` : ''}` : ''}\ngraph: ${st.nodes} nodes/${st.edges} edges/${st.pinned} rules/${st.redlines} redlines` +
        (coachingOn() && (r.notes || []).length
          ? `\n\n${msg('notes_head')}` + r.notes.map((n) => `\n\n${n}`).join('') : '') + tlNote + shapeNote + check + dup + deletedNote(g, a, r) + supersedeNote(g, a, r, dupIds) + ledgerNote(g, a, r, (agent && agent.model) || '') + afterReply());
    }),
    { alwaysLoad: true, searchHint: 'save to memory graph' });

  // 🔴 段的概念已整个撤掉, 读写正文各剩一个口子。
  // 撤的理由不是"段没用", 而是段正是让一条记忆装得下多个命题的凭借 —— 有 ## 在, 正文就能
  // 合法地长出第 2、第 3 个子命题。需要小标题就说明该拆成原子节点了, 不是该加个标题。
  // memory_section: session 级判重 —— agent 通过闭包传入(this 在 SDK async handler 里不绑 agent, 赌不来)。
  const sectionRun = async ({ node, id, ids, force }) => sectionWithGuard(agent, (n) => G().wholeBody(n), [node, id, ids].filter(Boolean).join(' '), force);
  const memSection = tool('memory_section', D.memory_section,
    // node 可选 + ids/id 别名: upsert 收 id、touch 收 ids, 模型照哪个形状调都得读得到(10-14 dev: 27 次 id/ids 整轮校验失败)
    { node: z.string().optional().describe(P_('memory_section.node')),
      id: z.string().optional().describe(P_('memory_section.id')), ids: z.string().optional().describe(P_('memory_section.ids')),
      force: z.boolean().optional().describe(P_('memory_section.force')) },
    async (a) => sectionRun(a),
    // 常驻: 正式版 12-03 统计它是三个大人格被 ToolSearch 现搜最多的工具, 读正文本就是记忆主线的一环
    { alwaysLoad: true, searchHint: 'read memory node body' });

  const memWrite = tool('memory_write', D.memory_write,
    // node/content 收 id/body 别名并在处理里判缺: 必填交给 zod 时只回一句类型错, 当文件写的(path/file_path)也看不出走错了门(10-14 dev 14 次)
    { node: z.string().optional().describe(P_('memory_write.node')), id: z.string().optional().describe(P_('memory_write.id')),
      content: z.string().optional().describe(P_('memory_write.content')),
      body: z.string().optional().describe(P_('memory_write.body')),
      base_hash: z.string().optional().describe(P_('memory_write.base_hash')),
      claim: z.string().optional().describe(P_('memory_write.claim')),
      reason: z.string().optional().describe(P_('memory_write.reason')),
      force: z.boolean().optional().describe(P_('memory_write.force')),
      path: z.string().optional(), file_path: z.string().optional() },
    async ({ node: n0, id, content: c0, body, base_hash, claim, reason, force, path: p, file_path: fp }) => {
      const node = n0 || id, content = c0 !== undefined ? c0 : body;
      if (!node && (p || fp)) return txt('⚠️ Not written: memory_write rewrites the body of a memory node (node=<slug>, content). It does not write files — '
        + 'MEMORY.md and other files go through Write / Edit.');
      if (!node || content === undefined) return txt(`⚠️ Not written: missing ${!node ? 'node (the memory\'s slug)' : 'content (the complete new body)'}. `
        + 'Shape: memory_write(node, content, base_hash) — get base_hash from memory_query(open=…) first.');
      const g = G();
      if (g.resolve(node) && isFactory(g, node)) return txt(cfg.render('main/memory_factory_readonly', { slug: node }));
      const r = g.write({ node, content, base_hash, claim, force, actor: g.actor || '', reason: reason || 'no reason given' });
      // 把"缩了多少"印出来: write 的职责就是让正文变短或持平, 数字摆在眼前才知道这次改动是哪一种。
      const delta = r.shrank > 0 ? `${r.shrank} chars shorter than before` : 'same length as before';
      return txt(`✅ body rewritten: ${r.slug} (${r.chars} chars, ${delta})\n` +
        `new base_hash: ${r.hash}  ← use this directly for a follow-up edit, no need to re-read` +
        (r.notes || []).map((n) => `\n\n${n}`).join(''));
    });

  const memTouch = tool('memory_touch', D.memory_touch,
    // 字符串而非数组: 带 z.array 的参数会让模型的 tool 入参整个丢成 {}(记忆 #1305, 88k 次普查)
    { ids: z.string().optional().describe(P_('memory_touch.ids')), id: z.string().optional().describe(P_('memory_touch.id')) },
    async (a) => touchRun(a),
    { alwaysLoad: true, searchHint: 'reinforce used memory' });
  async function touchRun({ ids, id }) {
      const done = G().touch(splitIds([ids, id].filter(Boolean).join(' ')) || []);
      if (!done.length) return txt('(no nodes matched)');
      // 只有脏的那几条才追一句 —— 干净的照旧一行, 不然 touch 每次都吐一堆字, 两天就没人看了。
      const nudge = done.filter((d) => (d.dirty || []).length).map((d) =>
        `\n\n📌 ${d.slug}: ${d.dirty.join(' · ')}\n   "${d.claim}"\n`
        + '   You just relied on this — the context is right here. Fixing it now is cheaper than coming back later:\n'
        + `   memory_upsert(id="${d.slug}", claim="claim: …")  passing only claim leaves the body untouched.`).join('');
      return txt(done.map((d) => `✔ ${d.slug} used=${d.use_count}`).join('\n') + nudge);
  }

  const memHot = tool('memory_hot', D.memory_hot, { k: z.number().optional() }, async (a) => hotRun(a),
    { alwaysLoad: true, searchHint: 'what has been active lately' });
  async function hotRun({ k }) {
      const rows = G().hot(k || 20);
      if (!rows.length) return txt('(memory graph is empty)');
      return txt(rows.map((m) =>
        `[${m.hot} ${m.importance}${m.pinned ? ' [rule]' : ''} used=${m.use_count}] ${m.slug}\n    ${m.claim}`).join('\n'));
  }

  // —— memory_admin: 冷门那十七件的合流口 ————————————————————————
  //
  // 为什么合: 每多注册一件工具就是一份说明 + 一份参数 schema 常驻, 每一轮都在付钱。
  // 实测 6109 份 transcript / 20350 次记忆工具调用, 这十七件加起来只占 7.5%,
  // 而独立的六件占 84.9% —— 冷的那批凭什么和热的那批一样每轮全额计费。
  //
  // 代价说清楚: 合并后参数没有 schema 级校验(args 是自由对象), 传错只能靠下面
  // 自己报"这个 op 收哪几个参数"。所以每个 op 都必须写全 req/opt, 那就是它的参数表。
  const OPS = {
    doctor: { run: () => {
      const d = G().doctor();
      const ps = d.problems || [];
      return txt([
        `nodes ${d.nodes} · edges ${d.edges} · rules ${d.pinned}/${d.quota} · isolated ${d.isolated}${d.lone_surrogates_fixed ? ` · removed ${d.lone_surrogates_fixed} broken half-emoji character(s) that would make some model APIs reject requests` : ''}`,
        d.review_due.length ? `overdue review ${d.review_due.length}: ${d.review_due.slice(0, 8).join(', ')}` : 'overdue review: none',
        ...ps.map((p) => `⚠️ ${p.kind} ×${p.count}${p.hint ? ` — ${p.hint}` : ''}${p.sample ? ` — e.g.: ${p.sample.join(', ')}` : ''}`),
        // 🔴 每条告警都要有「知道了, 这次不修」的出口, 否则只剩"永远被念叨"和"去乱改"两条路
        ps.length ? `\n不打算现在修的, 用 op='ack_problem' 确认掉(数量涨了会自动重新报): memory_admin(op="ack_problem", kind="${ps[0].kind}")` : '',
      ].filter(Boolean).join('\n'));
    } },

    ack_problem: { req: ['kind'], opt: ['note'],
      hint: 'kind 照抄 doctor 里 ⚠️ 后面那个名字。确认的是【当前这个数量】, 以后涨了会重新报 —— 它是"这批存量我认了", 不是永久免死。',
      run: (a) => {
        const r = G().ackProblem(a.kind, a.note || '');
        return txt(`✅ 已确认「${r.kind}」当前 ${r.acked_at_count} 条不修, 体检不再报它; 超过这个数会重新出现。`);
      } },

    timeline: { opt: ['k', 'by', 'from', 'to'], run: (a) => {   // by=happened: 按事情发生的先后, from/to 限日期段
      const by = ['created', 'happened'].includes(a.by) ? a.by : 'last_used';
      return txt(G().timeline(a.k || 30, by, { from: a.from || '', to: a.to || '' }).map((m) => `${m[by]} · ${m.slug}\n    ${m.claim}`).join('\n'));
    } },

    neighbors: { req: ['id'], opt: ['hops'], run: (a) => {
      const g = G();
      const nid = g.resolve(a.id);
      if (!nid) return txt(`❌ node not found: ${a.id}`);
      const rows = g.neighbors(nid, { hops: a.hops || 1 });
      if (!rows.length) return txt(`(${a.id} has no neighbors yet — isolated nodes are not reachable by search; consider adding some edges)`);
      return txt(rows.map((n) => `${n.hops} hop(s) · ${n.slug}\n    ${n.claim}`).join('\n'));
    } },

    revisions: { req: ['id'], opt: ['limit'], run: (a) => {
      const g = G();
      const nid = g.resolve(a.id);
      if (!nid) return txt(`❌ node not found: ${a.id}`);
      const rows = g.store.historyOf(nid, a.limit || 20);
      if (!rows.length) return txt('(no revision history)');
      return txt(rows.map((r) =>
        `${r.at.slice(0, 16).replace('T', ' ')} · ${r.op}/${r.field}${r.actor ? ` · ${r.actor}` : ''}\n` +
        `    before: ${head(String(r.before || ''), 90)}\n    after: ${head(String(r.after || ''), 90)}`).join('\n'));
    } },

    link: { req: ['from_id', 'to_id'], opt: ['rel'],
      hint: 'rel: relates (default)/refines/supports/contradicts/part_of. For supersedes use op=arbitrate.',
      run: (a) => {
        const r = G().linkBidirectional({ from_id: a.from_id, to_id: a.to_id, rel: a.rel || 'relates' });
        return txt(`✅ edge linked: #${r.from} ←${r.rel}→ #${r.to}`);
      } },

    rules: { run: () => {
      const g = G();
      const rows = g.pinnedAll();
      const audit = g.pinnedAudit();
      const head = `rules ${audit.used}/${audit.quota}${audit.over ? ` ⚠️ over by ${audit.over}` : ''}`;
      const cand = audit.candidates.length ? `\n\nCandidates to take out (mechanical filter, your call): ${audit.candidates.join(', ')}` : '';
      return txt(`${head}\n${rows.map((m) => `- ${m.slug}\n    ${m.claim}`).join('\n')}${cand}`);
    } },

    // 规矩 = 常驻(取消 pinned 这个叫法, 作者 12-23 22:08); 库里的表和函数名不动, 模型看不到
    set_rule: { req: ['id'], opt: ['on', 'reason', 'demote'],
      hint: 'A rule is resident: its claim rides along at the top of every session — for what applies to every reply. on=false removes it. demote=<slug> takes one out in the same call when the set is full.',
      run: (a) => {
        const g = G();
        // 平铺参数不过 zod, on 可能是 "false" / 0 —— 只认 === false 会把「取消」反做成置顶
        if ([false, 0, 'false', '0', 'off', 'no'].includes(a.on)) { const r = g.unpin(a.id); return txt(`✔ no longer a rule: #${r.id}`); }
        const r = g.setPinned(a.id, a.reason || '', { demote: a.demote });
        return txt(`✅ rule set: #${r.id} · rules ${r.used}/${r.quota}${a.demote ? ` (${a.demote} displaced)` : ''}`);
      } },

    set_importance: { req: ['id', 'importance'], hint: 'importance: high/med/low. Rules are a separate axis: op=set_rule.',
      run: (a) => {
        const r = G().setImportance(a.id, a.importance);
        return txt(`✔ #${r.id} importance → ${r.importance}`);
      } },

    set_redline: { req: ['id'], opt: ['trigger_pattern', 'correct_action', 'level', 'off'],
      hint: 'trigger_pattern is a regex, not prose: `toolName[,toolName…]:regex` matched against toolName + params JSON. '
        + 'correct_action must say what to do instead — "do not do X" alone leaves nothing to act on. level: block (default)/warn. off=true removes the mark. '
        + 'Cannot be written as a regex → it is not a redline: op=set_rule if it applies to every reply, otherwise keep it as a normal memory.',
      run: (a) => {
        const g = G();
        const nid = g.resolve(a.id);
        if (!nid) return txt(`❌ node not found: ${a.id}`);
        if (a.off) { g.store.unsetRedline(nid); return txt(`✔ redline removed: #${nid}`); }
        // 拦不住的不叫红线(作者 12-23 22:07): 不给触发条件直接打回, 指去规矩
        if (a.level && !['block', 'warn'].includes(a.level)) return txt(`❌ not set: level is block (refuse the call, default) or warn (let it through with a reminder), not "${a.level}".`);
        if (!String(a.trigger_pattern || '').trim()) return txt(`❌ not set: a redline needs trigger_pattern \`toolName[,toolName…]:regex\` so the system can intercept it. If this cannot be written as a regex, it is not a redline — make it a rule with memory_admin(op='set_rule', id='${a.id}') if it applies to every reply, otherwise leave it as a normal memory.`);
        const r = g.setRedline(nid, { trigger_pattern: a.trigger_pattern, correct_action: a.correct_action, level: a.level || 'block' });
        return txt([
          `🔴 redline set: #${nid}`,
          `   trigger: ${a.trigger_pattern || '(not set)'}`,
          `   correct action: ${a.correct_action || '(not set)'}`,
          r.enforced ? '   ✅ the system will intercept at the moment you act' : `   ⚠️ ${r.note}`,
        ].join('\n'));
      } },

    redlines: { run: () => {
      const rows = G().redlines();
      if (!rows.length) return txt('(no redlines)');
      return txt(rows.map((r) =>
        // warn 档命中是放行了的提醒, 不是违规 —— 写成 violated, 助手会据此编造自己犯了什么错(10-14 行业版 dev 实撞)。
        `${r.level === 'block' ? '🔴' : '⚠️'} ${r.slug}${r.violations ? (r.level === 'block'
          ? ` (violated ${r.violations} times)` : ` (warning shown ${r.violations} times · the action went through)`) : ''}`
        + `\n    ${r.claim}\n    trigger: ${r.trigger_pattern || '(none — not intercepted)'}\n    correct action: ${r.correct_action || '(not set)'}`).join('\n'));
    } },

    semantic: { opt: ['on'], hint: 'omit on to just check status',
      run: (a) => {
        const g = G();
        if (a.on !== undefined) g.setSemanticFusion(a.on);
        const s = g.embedStats();
        return txt(`semantic fusion: ${g.semanticFusionOn() ? 'on' : 'off'} · model ${s.model || '(not installed)'} · done ${s.done} pending ${s.pending}`);
      } },

    // 老结论不删只挂牌: 直接删会让它悄悄消失, 下次把同一句旧说法写回来时没有任何拦路杆(查重靠它点名)。
    // 1.3 起挂牌的同时退出普通召回, 它的边转给胜者(store-v2/edge-journal.js); 查历史走 op=superseded。
    arbitrate: { req: ['winner', 'loser'], opt: ['undo', 'reason'],
      hint: 'winner = the new conclusion that prevails, loser = the old one being superseded.',
      run: (a) => {
        const g = G();
        if ([true, 1, 'true', '1', 'yes', 'on'].includes(a.undo)) {
          const r = g.unsupersede({ winner: a.winner, loser: a.loser });
          return txt(r.still_superseded ? `✔ #${r.winner} no longer supersedes #${r.loser}; it is still superseded by another memory, its links follow that one`
            : `✔ supersede undone: #${r.loser} restored to active, ${r.edges_restored} of its links handed back`);
        }
        const why = a.reason || (typeof a.undo === 'string' && !['false', '0', 'no', 'off', ''].includes(a.undo) ? a.undo : '');  // undo 填了说明文字 = 理由
        const r = g.supersede({ winner: a.winner, loser: a.loser, actor: g.actor || '', reason: why });
        let fix = ''; try { const b = turnBag(); fix = require('./memory-v2/correct-check').afterArbitrate({ g, winner: a.winner, loser: a.loser, agent, cfg, fixed: b && b.fixed }); } catch (e) { console.error('[correct-check]', e && e.message); }
        return txt(`⚖️ #${r.winner} supersedes #${r.loser}${why ? `\n   reason: ${why}` : ''}\n` +
          `   From now on normal recall returns #${r.winner} in place of #${r.loser}; #${r.loser}'s links moved to #${r.winner} (${r.moved} moved, ${r.merged} already there).\n` +
          `   #${r.loser} is kept as history only: memory_admin(op='superseded', q=…) finds it. Wrong call? arbitrate again with undo=true and everything comes back.` + fix);
      } },

    // 查历史: 「你以前怎么说的、为什么改」。查到的只是旧说法, 不能当现行结论用 —— 回执头一行就这么写。
    superseded: { opt: ['q', 'k'],
      hint: 'History only: lists superseded (replaced or retired) memories matching q, each with what replaced it, when and why. Never answer from these as current fact — use the "now" line.',
      run: (a) => txt(require('./memory-v2/supersede-recall').renderSuperseded(
        G().supersededList(a.q || '', { k: Math.min(30, Number(a.k) || 10) }), a.q)) },

    // 分片版: 全库两两配对要几秒, 同步跑会把主进程占死(界面一个字都打不进)。
    conflict_scan: { opt: ['max'], run: async (a) => {
      const rows = await G().conflictCandidatesChunked({ max: a.max || 8 });
      if (!rows.length) return txt('(no conflict candidates found)');
      return txt(rows.map((s) =>
        `score ${s.score} — ${s.why || '主题重叠'}\n  A ${s.a.slug}: ${s.a.claim}\n  B ${s.b.slug}: ${s.b.claim}`).join('\n\n'));
    } },

    conflict_settle: { req: ['a', 'b', 'verdict'], opt: ['note'],
      hint: 'verdict: no_conflict / scoped (both kept, different contexts) / merged (ONLY if you already merged them — this call changes neither memory) / asked_user. A real supersede goes through op=arbitrate.',
      run: (a) => {
        const r = G().conflictSettle({ a: a.a, b: a.b, verdict: a.verdict, note: a.note });
        return txt(`✔ verdict recorded: #${r.a} vs #${r.b} → ${a.verdict}`);
      } },

    // 拆节点。老库那批肥大记忆靠 upsert 拆不动: 要手拼四步(建节点·搬正文·逐条连边·标失效),
    // 中途任何一步失败都留下半拆的图, 所以给一个原子动作。
    promote: { req: ['id', 'claim', 'exit_criteria'], opt: ['new_id'],
      hint: "turn a user_/reference_ fact into a project: claim = where it stands now, exit_criteria = what counts as done; its earlier claims become the project's timeline",
      run: (a) => {
        const g = G();
        const nid = g.resolve(a.id);
        if (!nid) return txt(`❌ node not found: ${a.id}`);
        const old = g.store.node(nid);
        if (old.type === 'project') return txt(`${old.slug} is already a project — rewrite its claim and add the step with timeline="YYYY-MM-DD | …"`);
        const hist = g.store.historyOf(nid, 200).filter((h) => h.field === 'claim').reverse();   // 旧 → 新
        const day = (at) => String(at || '').slice(0, 10);
        const one = (t) => String(t || '').replace(/\s*\n\s*/g, ' ').trim();
        const lines = hist.filter((h) => h.before).map((h, i, arr) => `${day((arr[i - 1] || hist[0]).at)} | ${one(h.before)}`);
        lines.push(`${day((hist[hist.length - 1] || {}).at || new Date().toISOString())} | ${one(old.claim)}`);
        const to = a.new_id || ('project_' + old.slug.replace(/^(user|reference|feedback)_/, ''));
        if (to !== old.slug) {
          const rn = g.renameSlug(old.slug, to);
          if (!rn.renamed && rn.reason === 'target_exists') return txt(`❌ ${to} already exists — pass new_id=…`);
        }
        const r = g.upsert({ slug: to, type: 'project', claim: a.claim, exit_criteria: a.exit_criteria, timeline: lines.join('\n'), actor: g.actor || '' });
        return txt(`✅ promoted ${old.slug} → project ${to}\n   ${a.claim}\n   🕒 history +${r.timeline ? r.timeline.added.length : 0} (its earlier claims, oldest first). From now on rewrite the claim to where it stands and add each step with timeline="YYYY-MM-DD | …".`);
      } },

    split: { req: ['id', 'parts'], opt: ['note'],
      hint: 'parts: at least 2 objects, each {slug, claim, body?, title?, type?, importance?, keywords?, exit_criteria?}',
      run: (a) => {
        const g = G();
        const nid = g.resolve(a.id);
        if (!nid) return txt(`❌ node not found: ${a.id}`);
        const parts = a.parts;
        if (!Array.isArray(parts) || parts.length < 2) return txt('❌ at least 2 parts required — 1 part is not a split; use memory_upsert to change a claim.');
        const old = g.store.node(nid);
        // 老节点的边不知道该跟哪一片走, 所以每一片都接一份。宁多勿少: 边多了顺藤摸瓜时一眼扫掉,
        // 边丢了是"我以为连着其实早断了", 而且永远不会有人发现。1.3 起由作废转边统一做(拆分 = 一条被几条同时取代,
        // store-v2/edge-journal.js), 逐笔记账, 撤掉某一片的取代时能原样还回。
        const created = [];
        let t;
        try {
          g.store.transaction(() => {
            for (const p of parts) {
              const r = g.upsert({ slug: p.slug, title: p.title || p.slug, claim: p.claim,
                body: p.body, type: p.type, importance: p.importance, keywords: p.keywords,
                exit_criteria: p.exit_criteria, actor: g.actor || '' });
              created.push(r);
              g.store.addEdge(r.id, nid, 'supersedes', 'human');
            }
            // 同源的几片互连: 拆开之后它们各自成立, 但"本来是一件事"这个事实只能靠边留住。
            for (const x of created) for (const y of created) if (x.id !== y.id) g.store.addEdge(x.id, y.id, 'relates', 'human');
            // 老节点留着不删: 拆错了要能回头看原文。status=superseded 让它退出普通召回(命中它时换成这几片)。
            g.store.upsertNode({ id: nid, status: 'superseded' }, { actor: g.actor || '', op: 'split', note: a.note || '', noReconcile: true });
            t = g.store.reconcileEdges(nid, { actor: g.actor || '' });
          });
        } catch (e) { return txt(`❌ split failed (rolled back entirely, graph has no half-split state): ${e && e.message}`); }
        return txt(`✂️ #${nid} ${(old && old.slug) || ''} split into ${created.length} nodes, original marked superseded (body preserved):\n`
          + created.map((c) => `  → #${c.id} ${c.slug}`).join('\n')
          + `\nits links handed to every piece: ${t.moved} added, ${t.merged} already there`);
      } },

    // 唤醒正文已经把待办全文端上来了, 所以"看"是补位用的; 真正必需的是标完成 ——
    // 没有它队列永远不空, 那段会一直挂在每次苏醒里。
    chores: { run: () => {
      const rows = G().store.choresPending();
      if (!rows.length) return txt('✅ no pending upgrade self-check tasks');
      return txt(rows.map((c) => `[${c.key}]${c.version ? ` (v${c.version})` : ''} ${c.title}\n  ${c.detail}`).join('\n\n'));
    } },

    chore_done: { req: ['key'], hint: 'key is shown at the end of each item in the wake body',
      run: (a) => {
        const g = G();
        if (!g.store.choresPending().some((c) => c.key === a.key)) return txt(`❌ task not found (or already marked done): ${a.key}`);
        g.store.choreDone(a.key);
        const left = g.store.choresPending().length;
        return txt(left ? `✔ marked done: ${a.key} · ${left} remaining` : `✔ marked done: ${a.key} · all done, this section will not appear again`);
      } },
  };

  // 🔴 光列字段名不够用: 拿到 `args: id, parts` 仍不知道该拼成什么形状, 每次都要先试错一轮
  // 再看报错(外部用户 2026-09-12 反馈原话「别只给字段名」)。所以连**可照抄的整句调用**一起给,
  // 必填在前可选带 `?`。这段只在缺参数/出错那刻才出现, 不是每轮 describe, 写详细不花常驻的钱。
  const opSpec = (name) => {
    const s = OPS[name];
    const req = (s.req || []).join(', ') || '(none)';
    const opt = (s.opt || []).length ? ` · optional: ${s.opt.join(', ')}` : '';
    const shape = [...(s.req || []).map((k) => `${k}=…`), ...(s.opt || []).map((k) => `${k}?=…`)].join(', ');
    return `op="${name}" params: ${req}${opt}${s.hint ? `\n   ${s.hint}` : ''}`
      + `\n   照这个形状调: memory_admin(op="${name}"${shape ? `, ${shape}` : ''})`;
  };

  const memAdmin = tool('memory_admin', D.memory_admin,
    // 参数平铺在 op 后面, 各 op 的参数名并集声明成可选(agent/flat-args.js opsShape)。
    // 校验由上面的 req 表在运行时做, 报错里带回该 op 的参数表。
    opsShape(z, OPS),
    async (input) => {
      const { op } = input;
      const args = gather(input, ['op']);
      const spec = OPS[op];
      if (!spec) return txt(`❌ unknown op "${op}" — legal ops: ${Object.keys(OPS).join(' ')}`);
      const a = args || {};
      const missing = (spec.req || []).filter((k) => a[k] === undefined || a[k] === '');
      if (missing.length) return txt(`❌ missing: ${missing.join(', ')}\n   ${opSpec(op)}`);
      try { return await spec.run(a); }
      catch (e) { return txt(`❌ ${op} failed: ${(e && e.message) || e}\n   ${opSpec(op)}`); }
    });

  // 读正文 / 标用过 / 看最近活跃 已并进 memory_query(12-23 定 5 并 3, 各版一起); 那三件的 tool() 只留给外部记忆 MCP 与测试解析参数表, 不注册
  void memSection; void memTouch; void memHot;
  return [memQuery, memUpsert, memWrite, memAdmin];
}

module.exports = { registerMemoryToolsV2, renderHit, sourceOf, PRE_QUERY_THRESHOLD };
Object.defineProperty(module.exports, 'DEFAULT_DESC', { get: defaultDesc, enumerable: true });
