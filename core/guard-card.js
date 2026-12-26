'use strict';
// guard-card.js — 授权卡片: 拦下一次调用时由程序(不是模型)把卡片放进对话, 用户点一下就算数(作者 12-25 定)。
//
// 12-25 狂小弟: 模型自己写 {{picks:…}}+按钮, 范围靠它列, 列错了用户点两次都是空的; 卡片上只有一串点不动的路径。所以改成:
//   拦下 → 这里按 core/guard-rules.js 算出的需要(需要什么类别 · 什么对象)建一张卡, 发 events 'card' 给宿主画(个人版
//   personal/guard-card-ipc.js, 行业版 industry/app/guard-card-host.js), 打回给模型的话很短: 被拦了、卡片已经给用户看了、
//   一句话说为什么、停下等。
//   用户点 「这一次允许」→ 这几个需要各记一把一次性钥匙 · 「以后这条都允许」→ 存规则(core/guard-grants.js) · 「不允许」;
//   点完宿主调 resolve, 这里递一句话叫人格原样再调一次 —— 钥匙认的是程序算出的对象, 重发时多了几段只读命令照样过。
// 没有宿主在听(纯 node 门禁、旧窗口)就退回老办法: 让人格回复末尾写那三个按钮, 用户点了送回来的字由 onUser 认。

const fs = require('fs');
const EventEmitter = require('events');
const GR = require('./guard-rules');
const GG = require('./guard-grants');
const GL = require('./guard-labels');

const events = new EventEmitter();
const KEEP = 30;             // 一个人格最多记这么多张卡(旧的点了也只会显示已过期)
const SHOW_MAX = 4000;       // 卡片上脚本内容 / 新文件内容最多给这么多字
const CLICK_WINDOW = 10 * 60 * 1000;   // 点完按钮后这么久里的自动回合仍当「有人在」

function state(agent) {
  if (!agent._gd) agent._gd = { cards: new Map(), once: new Set(), clickedAt: 0, seq: 0 };
  return agent._gd;
}
const humanNear = (agent) => Date.now() - state(agent).clickedAt < CLICK_WINDOW;
const cut = (s, n = SHOW_MAX) => { const t = String(s == null ? '' : s); return t.length > n ? `${t.slice(0, n)}\n…` : t; };

// 规则写成给人看的一行
function ruleText(rule, b) {
  if (!rule) return '';
  const v = rule.kind === 'inline' ? `sha256 ${rule.value.slice(0, 12)}` : rule.kind === 'script' ? `${rule.value} (sha256 ${rule.sha.slice(0, 12)})` : rule.value;
  return `${b['rule_' + rule.kind] || rule.kind} ${v}${rule.kind === 'dir' ? ` · ${b['cat_' + rule.cat] || rule.cat}` : ''}`;
}

// 一个需要 → 卡片上的一行: 类别 · 对象(文件可点开) · 脚本内容或改动 · 以后都允许会记成什么
function view(agent, n, tool, input, b) {
  const o = n.obj;
  const v = { cat: n.cat, catLabel: b['cat_' + n.cat] || n.cat, kind: o.kind, value: o.kind === 'inline' ? '' : o.value, sure: !!o.sure };
  if (o.kind === 'file') {
    v.path = o.value; v.exists = fs.existsSync(o.value); v.note = v.exists ? b.file_exists : b.new_file;
    if (o.tool === 'Write' && input && input.content != null) {
      const old = v.exists ? (() => { try { return fs.readFileSync(o.value, 'utf8'); } catch (_) { return ''; } })() : null;
      if (old == null) v.content = cut(input.content); else v.diff = GG.diff(old, input.content);
    } else if (/^(Edit|MultiEdit)$/.test(o.tool || '') && input) {
      const edits = Array.isArray(input.edits) ? input.edits : [{ old_string: input.old_string, new_string: input.new_string }];
      v.diff = edits.map((e) => GG.diff(e.old_string, e.new_string)).join('\n…\n');
    }
  } else if (o.kind === 'script') {
    v.path = o.value; v.exists = !!o.exists;
    if (!o.exists) v.note = b.script_unreadable;
    else {
      let now = ''; try { now = fs.readFileSync(o.value, 'utf8'); } catch (_) {}
      const prev = GG.approvedContent(agent.memoryDir, o.value);
      if (prev && prev.sha !== o.sha && prev.content != null) { v.note = b.script_changed; v.diff = GG.diff(prev.content, now); }
      else v.content = cut(now);
    }
  } else if (o.kind === 'inline') { v.note = b.inline_code; v.content = cut(o.code); }
  const rule = GR.proposal(n);
  v.remember = rule ? ruleText(rule, b) : b.once_only;
  return v;
}

// 发给屏幕的那份(不带内部对象)
function publicCard(c) { return { id: c.id, ts: c.ts, status: c.status, reason: c.reason, items: c.items, labels: c.labels }; }

// 拦: needs 里存下的规则没管到、也没有一次性钥匙的 → 建卡(或复用同样一张还没点的), 返回打回给模型的话; 全管到 → null
function gate(agent, needs, { human, tool, input } = {}) {
  const st = state(agent);
  const rules = GG.rules(agent.memoryDir);
  const left = needs.filter((n) => !rules.some((r) => GR.covers(r, n)));
  if (!left.length) return null;
  const keys = [...new Set(left.map(GR.needKey))];
  if (keys.every((k) => st.once.has(k))) {
    keys.forEach((k) => st.once.delete(k));
    console.log(`[guard] ${agent.name} 按「这一次允许」放行: ${keys.join(' · ').slice(0, 200)}`);
    return null;
  }
  const sig = keys.slice().sort().join('\n');
  let card = [...st.cards.values()].find((c) => c.status === 'pending' && c.sig === sig);
  const b = GL.labels(agent);
  if (card) { st.cards.delete(card.id); st.cards.set(card.id, card); }   // 又被拦了一次: 它就是最新那张
  else {
    const bySeg = new Map();
    for (const n of left) { if (!bySeg.has(n.seg)) bySeg.set(n.seg, []); bySeg.get(n.seg).push(n); }
    card = {
      id: `g${Date.now().toString(36)}${(++st.seq).toString(36)}`, ts: Date.now(), status: 'pending', sig, needs: left,
      reason: String((input && input.description) || '').trim().slice(0, 300),
      items: [...bySeg.entries()].map(([seg, ns]) => ({ text: seg || tool, needs: ns.map((n) => view(agent, n, tool, input, b)) })),
      labels: { title: b.title, reason: b.reason, no_reason: b.no_reason, remember: b.remember, once: b.once, always_rule: b.always_rule, deny: b.deny,
        st_once: b.st_once, st_always: b.st_always, st_deny: b.st_deny, st_gone: b.st_gone },
    };
    st.cards.set(card.id, card);
    while (st.cards.size > KEEP) st.cards.delete(st.cards.keys().next().value);
  }
  // 同一张还没点的再来一次: 宿主把它挪到最下面。宿主真画出来了就把 shown 置 true(不是它的人格、比如一次性问答, 就没人画)
  const ev = { agent, card: publicCard(card), shown: false };
  events.emit('card', ev);
  const shown = ev.shown;
  console.log(`[guard] ${agent.name} 要授权 ${[...new Set(left.map((n) => n.cat))].join('/')}: ${keys.join(' · ').slice(0, 240)}`);
  const what = [...new Set(left.map((n) => n.cat))].join(', ');
  if (!human && !humanNear(agent)) return `Stopped: this needs the user's OK (${what}) and nobody is here right now, so it was NOT executed.${shown ? ' An approval card is waiting for them.' : ''} Record it with the task tool (blocked="waiting for the user to approve: <what>") and stop.`;
  if (!shown) return `Stopped: this needs the user's OK (${what}). It was NOT executed. Do not retry it another way. Show the user the exact command and in one line why it is needed, end the reply with {{btn:${b.once}}} {{btn:${b.always_rule}}} {{btn:${b.deny}}} and stop. After they allow it, make exactly the same call again.`;
  return `Stopped: this needs the user's OK (${what}). It was NOT executed. The program has already shown the user an approval card with the exact command and the buttons — do not repeat the command and do not add buttons. In one line tell the user why it is needed${card.reason ? '' : ' (next time put that one line in the Bash `description` field — it goes on the card)'}, then stop and wait. When they allow it you will be told; then make exactly the same call again.`;
}

// 用户点了卡片上的按钮(宿主经 IPC 调, 或 onUser 认出了按钮的字)。tell: 怎么递话给人格(函数 = 宿主自己递, 默认 agent.submit);
// false = 用户那句话本身就会开新回合, 不用再递
function resolve(agent, id, action, { tell = true } = {}) {
  const st = state(agent);
  const card = id ? st.cards.get(id) : [...st.cards.values()].pop();   // 认按钮字时只认最新那张, 更早没点的不顺带批掉
  if (!card) return { ok: false, error: 'gone' };
  if (card.status !== 'pending') return { ok: false, error: 'done', card: publicCard(card) };
  if (!['once', 'always', 'deny'].includes(action)) return { ok: false, error: 'bad_action' };
  let saved = [];
  if (action === 'once') card.needs.forEach((n) => st.once.add(GR.needKey(n)));
  if (action === 'always') {
    const props = card.needs.map((n) => ({ n, r: GR.proposal(n) }));
    saved = GG.addRules(agent.memoryDir, props.filter((x) => x.r).map((x) => x.r));
    props.filter((x) => !x.r).forEach((x) => st.once.add(GR.needKey(x.n)));   // 认不准对象的那几个只能算这一次
    const ops = agent.personaOps;
    if (ops && typeof ops.grantsChanged === 'function') { try { ops.grantsChanged(); } catch (_) {} }
  }
  if (action !== 'deny') {   // 允许过的脚本留一份底: 下次内容变了, 卡片拿它比出改了哪几行
    for (const n of card.needs) if (n.obj.kind === 'script' && n.obj.exists) { try { GG.remember(agent.memoryDir, n.obj.value, fs.readFileSync(n.obj.value)); } catch (_) {} }
  }
  card.status = action; st.clickedAt = Date.now();
  console.log(`[guard] ${agent.name} 卡片 ${card.id} → ${action}${saved.length ? ` · 记下 ${saved.map((r) => `${r.kind}:${r.value}`).join(' · ')}` : ''}`);
  events.emit('update', { agent, card: publicCard(card) });
  const say = typeof tell === 'function' ? tell : (tell && typeof agent.submit === 'function' ? (m) => agent.submit(m, undefined, { sourceKind: 'auto' }) : null);
  if (say) {
    const msg = action === 'deny'
      ? 'The user clicked "Don\'t allow" on the approval card. Do not run it and do not try another way; ask them in one line what they would like instead.'
      : `The user clicked "${action === 'once' ? 'Allow this once' : 'Always allow this'}" on the approval card${saved.length ? ` (saved: ${saved.map((r) => `${r.kind} ${r.value}`).join('; ')})` : ''}. Make exactly the same call again now — it will go through.`;
    try { Promise.resolve(say(msg)).catch(() => {}); } catch (_) {}
  }
  return { ok: true, card: publicCard(card), saved };
}

// 用户说了一句新话: 一次性钥匙作废(「这一次」只管紧跟着的那一次)。认出是按钮的字(没有卡片屏幕时)就按点了算
function onUser(agent, head) {
  const st = state(agent);
  const act = GL.is(head, 'once') ? 'once' : GL.is(head, 'always_rule') ? 'always' : GL.is(head, 'deny') ? 'deny' : null;
  st.once.clear();
  if (act) return resolve(agent, null, act, { tell: false });
  return null;
}

const getCard = (agent, id) => { const c = state(agent).cards.get(id); return c ? publicCard(c) : null; };

module.exports = { events, gate, resolve, onUser, getCard, state, ruleText, humanNear };
