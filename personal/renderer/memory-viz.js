// memory-viz.js — the memory visualization window. Browsing is read-only: all data comes from memviz-* IPC (personal/memory-viz-ipc.js); edit mode lives in memory-viz-edit.js,
// 这里不直接碰记忆库文件。结构照抄原型(prototypes/memory-viz), 把"读 data.js 里的死数据"
// 换成了"问主进程要活数据"。
'use strict';

let S = {};   // 界面语言字典快照
const t = (k, vars) => {
  const v = S[k];
  if (v == null) return '';
  return vars ? String(v).replace(/\{(\w+)\}/g, (m, n) => (vars[n] != null ? String(vars[n]) : m)) : v;
};
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const day = (s) => (s || '').slice(0, 10);

const TYPE_KEY = { feedback: 'mv_type_feedback', reference: 'mv_type_reference', project: 'mv_type_project', user: 'mv_type_user' };
const REL_KEY = { relates: 'mv_rel_relates', supersedes: 'mv_rel_supersedes', refines: 'mv_rel_refines',
  supports: 'mv_rel_supports', part_of: 'mv_rel_part_of', contradicts: 'mv_rel_contradicts', co_used: 'mv_rel_co_used' };
const typeLabel = (ty) => t(TYPE_KEY[ty] || 'mv_type_other');
const relLabel = (rel) => t(REL_KEY[rel] || rel);
const typeColor = (ty) => `var(--mv-${TYPE_KEY[ty] ? ty : 'other'})`;

// ── 顶层状态 ──────────────────────────────────────────────────
let personas = [];
let homeDir = null;
let graphLive = false;   // 读图那一刻这个人格开着没有(空查询时徽标照它)
let graph = { nodes: [], edges: [] };
let byId = new Map();
let adj = new Map();      // id → [{o,rel,by}]
let live = false;
let view = 'search', hops = 1, showEngine = false, focus = null, trail = [];
let searchResults = null;   // 非空查询时, memviz-search 回来的那一批(未命中=null → 走 graph 本地兜底)

const elPersona = document.getElementById('mvPersona');
const elStat = document.getElementById('mvStat');
const elLiveBadge = document.getElementById('mvLiveBadge');
const elLegend = document.getElementById('mvLegend');
const elQ = document.getElementById('mvQ');
const elHint = document.getElementById('mvSearchHint');
const elTabs = document.getElementById('mvTabs');
const elList = document.getElementById('mvList');
const elHops = document.getElementById('mvHops');
const elCrumbs = document.getElementById('mvCrumbs');
const elDetail = document.getElementById('mvDetail');
const elTip = document.getElementById('mvTip');
const svg = document.getElementById('mvGraph');

// ── 语言 ──────────────────────────────────────────────────────
function applyStrings(strings) {
  S = strings || S;
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  elLegend.innerHTML = Object.keys(TYPE_KEY)
    .map((k) => `<span><i class="mv-dot" style="background:${typeColor(k)}"></i>${esc(typeLabel(k))}</span>`).join('');
  renderList(); renderDetail();
}
window.butler.getLocale().then((r) => applyStrings(r && r.strings));
window.butler.onLocaleChanged((d) => applyStrings(d && d.strings));

// ── 人格选择 ──────────────────────────────────────────────────
let selection = 0;
async function loadPersonas(preferred, sop) {
  const start = selection;
  const r = await window.butler.memvizPersonas();
  personas = (r && r.personas) || [];
  elPersona.innerHTML = personas.length
    ? personas.map((p) => `<option value="${esc(p.homeDir)}">${esc(p.name)}</option>`).join('')
    : `<option value="">${esc(t('mv_persona_ph'))}</option>`;
  const pick = (preferred && personas.some((p) => p.homeDir === preferred)) ? preferred
    : (personas[0] && personas[0].homeDir);
  if (start !== selection) { elPersona.value = homeDir; return; }
  if (pick) { elPersona.value = pick; await selectPersona(pick, pick === preferred ? sop : null); }
}
elPersona.addEventListener('change', () => selectPersona(elPersona.value));
window.butler.onMemvizPersona((d) => { if (d && d.homeDir) { elPersona.value = d.homeDir; selectPersona(d.homeDir, d.sop); } });

async function selectPersona(dir, sop) {
  const seq = ++selection;
  homeDir = dir;
  focus = null; trail = []; searchResults = null;
  if (elQ) elQ.value = '';
  if (!homeDir) { graph = { nodes: [], edges: [] }; byId = new Map(); adj = new Map(); live = graphLive = false; }
  else {
    const r = await window.butler.memvizGraph(homeDir);
    if (seq !== selection) return;
    graph = { nodes: (r && r.nodes) || [], edges: (r && r.edges) || [] };
    live = graphLive = !!(r && r.live);
    byId = new Map(graph.nodes.map((n) => [n.id, n]));
    adj = new Map(graph.nodes.map((n) => [n.id, []]));
    for (const e of graph.edges) {
      adj.get(e.src) && adj.get(e.src).push({ o: e.dst, rel: e.rel, by: e.by, out: true });
      adj.get(e.dst) && adj.get(e.dst).push({ o: e.src, rel: e.rel, by: e.by, out: false });
    }
  }
  elStat.textContent = homeDir ? t('mv_stat', { n: graph.nodes.length, e: graph.edges.length }) : '';
  updateLiveBadge();
  setView('search');
  draw();
  renderDetail();
  if (window.MVEdit) window.MVEdit.onPersona();   // whether this persona is currently editing memory
  if (window.MVSop) await window.MVSop.onPersona(sop, () => seq === selection);
}
function updateLiveBadge() {
  elLiveBadge.hidden = !homeDir;
  elLiveBadge.textContent = live ? t('mv_live_badge') : t('mv_offline_badge');
  elHint.textContent = live ? t('mv_search_hint_live') : t('mv_search_hint_offline');
}

// ── 左栏: 列表 ────────────────────────────────────────────────
const nbrsOf = (id) => (adj.get(id) || []).filter((a) => showEngine || a.by !== 'engine');

function rowsFor() {
  if (!homeDir) return [];
  if (view === 'hot') return graph.nodes.slice().sort((a, b) => (b.hits || 0) - (a.hits || 0)).slice(0, 40);
  if (view === 'recent') return graph.nodes.slice().sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || ''))).slice(0, 40);
  // 作废的: 浏览时全列; 编辑模式里只列可清理的(只连着取代边或什么都不连), 删了不留断边
  if (view === 'superseded') {
    const editing = window.MVEdit && window.MVEdit.isEditing();
    return graph.nodes.filter((n) => n.status === 'superseded' && (!editing || cleanable(n.id)))
      .sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')));
  }
  // search
  const q = (elQ && elQ.value.trim()) || '';
  if (!q) return graph.nodes.slice().sort((a, b) => (b.hits || 0) - (a.hits || 0)).slice(0, 30);
  return (searchResults || []).map((r) => ({
    id: r.id, slug: r.slug, title: r.title || r.slug, claim: r.claim, type: r.type,
    hits: r.use_count != null ? r.use_count : (byId.get(r.id) || {}).hits,
  }));
}
const cleanable = (id) => (adj.get(id) || []).every((a) => a.rel === 'supersedes');
// 谁取代了它(指向它的取代边), 显示用标题
const supersededBy = (id) => (adj.get(id) || []).filter((a) => a.rel === 'supersedes' && !a.out)
  .map((a) => { const w = byId.get(a.o); return (w && (w.title || w.slug)) || a.o; });
function renderList() {
  if (view === 'sop' && window.MVSop) return window.MVSop.renderList(elList);   // SOP tab (memory-viz-sop.js)
  const rows = rowsFor();
  if (!homeDir) { elList.innerHTML = `<div class="mv-empty">${esc(t('mv_no_persona_graph'))}</div>`; return; }
  const sup = view === 'superseded';
  const head = sup ? `<div class="mv-empty" style="text-align:left">${esc(window.MVEdit && window.MVEdit.isEditing() ? t('me_sup_clean_head', { n: rows.length }) : t('mv_sup_head', { n: rows.length }))}</div>` : '';
  if (!rows.length) { elList.innerHTML = head || `<div class="mv-empty">${esc(t('mv_empty_list'))}</div>`; return; }
  elList.innerHTML = head + rows.map((n) => `
    <div class="mv-item ${focus === n.id ? 'on' : ''}" data-id="${n.id}">
      <div class="t"><i class="mv-dot" style="background:${typeColor(n.type)}"></i>
        <span class="tt">${esc(n.title || n.slug)}</span>
        <span class="n">${esc(t('mv_used_n', { n: n.hits || 0 }))}</span></div>
      <div class="c">${esc(n.claim || '')}</div>
      ${sup ? `<div class="c">${esc(supersededBy(n.id).length ? t('mv_sup_by', { by: supersededBy(n.id).join(' · ') }) : t('mv_sup_retired'))}</div>` : ''}
    </div>`).join('');
}
elList.addEventListener('click', (e) => { const it = e.target.closest('.mv-item'); if (it) go(+it.dataset.id); });
let searchTimer = null;
elQ.addEventListener('input', () => {
  setView('search', { skipRender: true });
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 180);
});
elTabs.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setView(b.dataset.v); });
function setView(v, opts = {}) {
  view = v;
  if (window.MVSop) window.MVSop.onView(v);
  document.querySelectorAll('#mvTabs button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  if (v === 'search') runSearch(); else if (!opts.skipRender) renderList();
}
async function runSearch() {
  const q = (elQ.value || '').trim();
  if (!homeDir) { renderList(); return; }
  if (!q) { searchResults = null; live = graphLive; updateLiveBadge(); renderList(); return; }   // 空查询不是字面匹配: 开没开照读图时的实况, 不能写死成「没打开」
  const r = await window.butler.memvizSearch(homeDir, q);
  searchResults = (r && r.results) || [];
  live = !!(r && r.live);
  updateLiveBadge();
  if (view === 'search') renderList();
}

// ── 中间: 局部图(径向布局, 无物理模拟) ────────────────────────────
elHops.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.h === 'e') { showEngine = !showEngine; b.classList.toggle('on', showEngine); }
  else { hops = +b.dataset.h; document.querySelectorAll('#mvHops [data-h="1"],#mvHops [data-h="2"]').forEach((x) => x.classList.toggle('on', x === b)); }
  draw();
});
function draw() {
  const W = svg.clientWidth, H = svg.clientHeight, cx = W / 2, cy = H / 2 - 8;
  if (!homeDir) { svg.innerHTML = `<text x="${cx}" y="${cy}" text-anchor="middle" class="mv-lbl">${esc(t('mv_no_persona_graph'))}</text>`; return; }
  if (!focus || !byId.has(focus)) { svg.innerHTML = `<text x="${cx}" y="${cy}" text-anchor="middle" class="mv-lbl">${esc(t('mv_empty_graph'))}</text>`; return; }
  const pos = new Map([[focus, { x: cx, y: cy, ring: 0 }]]);
  const R = Math.max(110, Math.min(W - 200, H - 110) / 2), r1 = R * (hops === 2 ? 0.55 : 0.9), r2 = R;   // 左右各留约 100 给外圈标签
  const ring1 = [...new Set(nbrsOf(focus).map((a) => a.o))].slice(0, 18);
  // 起点错开半格: 正下方不落邻居, 圆心的名字写在那里不会和邻居的名字叠在一起
  ring1.forEach((id, i) => { const a = -Math.PI / 2 + (i + 0.5) * 2 * Math.PI / ring1.length; pos.set(id, { x: cx + r1 * Math.cos(a), y: cy + r1 * Math.sin(a), ring: 1, t: a }); });
  if (hops === 2) {
    const per = new Map();
    for (const p of ring1) for (const a of nbrsOf(p)) if (!pos.has(a.o) && !per.has(a.o)) per.set(a.o, p);
    const groups = new Map();
    for (const [id, p] of per) { if (!groups.has(p)) groups.set(p, []); if (groups.get(p).length < 4) groups.get(p).push(id); }
    const span = 2 * Math.PI / Math.max(ring1.length, 1);
    for (const [p, ids] of groups) { const pt = pos.get(p).t; ids.forEach((id, j) => { const a = pt + (j - (ids.length - 1) / 2) * span / (ids.length + 0.6); pos.set(id, { x: cx + r2 * Math.cos(a), y: cy + r2 * Math.sin(a), ring: 2 }); }); }
  }
  let out = '<defs><marker id="mvArr" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="var(--danger)"/></marker></defs>';
  const drawn = new Set();
  for (const e of graph.edges) {
    if (!pos.has(e.src) || !pos.has(e.dst) || (!showEngine && e.by === 'engine')) continue;
    const k = `${e.src}-${e.dst}`; if (drawn.has(k)) continue; drawn.add(k);
    const a = pos.get(e.src), b = pos.get(e.dst), touches = e.src === focus || e.dst === focus;
    const col = e.rel === 'supersedes' ? 'var(--danger)' : e.by === 'engine' ? 'var(--muted)' : touches ? 'var(--text-2)' : 'var(--line)';
    out += `<line class="mv-edge" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${col}" stroke-width="${touches ? 1.4 : 1}" ${e.by === 'engine' ? 'stroke-dasharray="4 4"' : ''} ${e.rel === 'supersedes' ? 'marker-end="url(#mvArr)"' : ''} opacity="${touches ? 0.9 : 0.55}"/>`;
  }
  for (const [id, p] of pos) {
    const n = byId.get(id); if (!n) continue;
    const f = id === focus, r = f ? 14 : Math.max(5, Math.min(11, 4 + Math.log2(1 + (n.hits || 0))));
    const title = n.title || n.slug;
    const short = title.replace(/^(project|reference|feedback|user|decision|idea|feature|sop|cheatsheet)_/, '');   // 类型已由颜色表示, 前缀只占地方
    const lab = short.length > 16 ? `${short.slice(0, 15)}…` : short;
    const anchor = p.ring === 0 ? 'middle' : p.x < cx - 5 ? 'end' : p.x > cx + 5 ? 'start' : 'middle';
    const dx = anchor === 'end' ? -r - 5 : anchor === 'start' ? r + 5 : 0;
    const dy = anchor === 'middle' ? (p.y < cy ? -r - 6 : r + 15) : 4;
    out += `<g class="mv-nd" data-id="${id}"><circle cx="${p.x}" cy="${p.y}" r="${r}" fill="${typeColor(n.type)}" stroke="${f ? 'var(--text)' : 'var(--bg)'}" stroke-width="${f ? 3 : 1.5}"/>
      ${p.ring < 2 || hops === 1 ? `<text class="mv-lbl ${f ? 'f' : ''}" x="${p.x + dx}" y="${p.y + (f ? r + 20 : dy)}" text-anchor="${anchor}">${esc(f ? title : lab)}</text>` : ''}</g>`;
  }
  svg.innerHTML = out;
}
svg.addEventListener('mousemove', (e) => {
  const g = e.target.closest('.mv-nd'); if (!g) { elTip.style.display = 'none'; return; }
  const n = byId.get(+g.dataset.id); if (!n) return;
  const box = svg.getBoundingClientRect();
  elTip.innerHTML = `<b>${esc(n.title || n.slug)}</b>${esc((n.claim || '').slice(0, 150))}${(n.claim || '').length > 150 ? '…' : ''}`;
  elTip.style.display = 'block';
  elTip.style.left = `${Math.min(e.clientX - box.left + 14, box.width - 330)}px`;
  elTip.style.top = `${e.clientY - box.top + 14}px`;
});
svg.addEventListener('mouseleave', () => { elTip.style.display = 'none'; });
svg.addEventListener('click', (e) => { const g = e.target.closest('.mv-nd'); if (g) go(+g.dataset.id); });
window.addEventListener('resize', draw);

// ── 右栏: 详情 ────────────────────────────────────────────────
async function renderDetail() {
  if (!homeDir || focus == null) { elDetail.innerHTML = `<div class="mv-empty">${esc(t('mv_empty_detail'))}</div>`; return; }
  const slim = byId.get(focus);
  if (!slim) return;
  const r = await window.butler.memvizNode(homeDir, slim.slug);
  if (!r || !r.ok) { elDetail.innerHTML = `<div class="mv-empty">${esc(t('mv_node_not_found'))}</div>`; return; }
  const n = r.node;
  const groups = {};
  for (const l of n.links) {
    const k = relLabel(l.rel) + (l.rel === 'supersedes' ? (l.out ? ' →' : ' ←') : '');
    (groups[k] ||= []).push(l);
  }
  const kw = (n.keywords || '').split(/\s+/).filter(Boolean).slice(0, 30);
  elDetail.innerHTML = `
    <h2>${esc(n.title || n.slug)}</h2><div class="mv-slug">${esc(n.slug)} · #${n.id}</div>
    <div class="mv-chips">
      <span class="mv-chip" style="color:${typeColor(n.type)}">● ${esc(typeLabel(n.type))}</span>
      ${n.is_factory ? `<span class="mv-chip">${esc(t('mv_factory_badge'))}</span>` : ''}
      <span class="mv-chip">${esc(t('mv_importance_label'))} ${esc(t(`mv_importance_${n.importance}`) || n.importance)}</span>
      ${n.status === 'superseded' ? `<span class="mv-chip">${esc(t('mv_status_superseded'))}</span>` : ''}
      ${n.status === 'archived' ? `<span class="mv-chip">${esc(t('mv_status_archived'))}</span>` : ''}
    </div>
    <div class="mv-sec"><h3>${esc(t('mv_claim_heading'))}</h3>
      <div class="mv-claim ${n.claim_provisional ? 'prov' : ''}">${esc(n.claim)}</div>
      ${n.claim_provisional ? `<div class="mv-warnbox">${esc(t('mv_prov_warn'))}</div>` : ''}</div>
    <div class="mv-sec"><h3>${esc(t('mv_usage_heading'))}</h3>
      <dl class="mv-kv">
        <dt>${esc(t('mv_used_times', { n: n.use_count }))}</dt><dd></dd>
        <dt>${esc(t('mv_last_used'))}</dt><dd>${esc(day(n.last_used) || '—')}</dd>
        <dt>${esc(t('mv_created'))}</dt><dd>${esc(day(n.created) || '—')}</dd>
      </dl></div>
    ${kw.length ? `<div class="mv-sec"><h3>${esc(t('mv_keywords_heading'))}</h3>
      <div class="mv-chips">${kw.map((k) => `<span class="mv-chip k">${esc(k)}</span>`).join('')}</div></div>` : ''}
    ${n.body ? `<div class="mv-sec"><h3>${esc(t('mv_body_heading'))}${n.body.length >= 1200 ? ` ${esc(t('mv_body_truncated', { n: 1200 }))}` : ''}</h3>
      <div class="mv-body">${esc(n.body.slice(0, 1200))}</div></div>` : ''}
    <div class="mv-sec"><h3>${esc(t('mv_links_heading'))}</h3>
      ${Object.keys(groups).length ? Object.entries(groups).map(([k, as]) => `
        <div style="margin-bottom:7px"><div style="font-size:11px;color:var(--muted);margin-bottom:2px">${esc(k)} · ${as.length}</div>
          ${as.slice(0, 12).map((l) => `<div class="mv-nb" data-id="${l.id}"><i class="mv-dot" style="background:${typeColor(l.type)}"></i>
            <span class="x">${esc(l.title || l.slug)}</span>${l.by === 'engine' ? `<span class="r">${esc(t('mv_edge_engine'))}</span>` : ''}</div>`).join('')}
        </div>`).join('') : `<div class="mv-empty">${esc(t('mv_links_empty'))}</div>`}
    </div>
    <div class="mv-sec"><h3>${esc(t('mv_history_heading'))}${n.history.length ? '' : ` (${esc(t('mv_history_empty'))})`}</h3>
      ${n.history.slice(0, 8).map((h) => `<div class="mv-hist"><div class="a">${esc((h.at || '').slice(0, 16).replace('T', ' '))} · ${esc(h.op)}${h.field ? ` · ${esc(h.field)}` : ''}</div>
        ${h.after ? `<div class="d">${esc(h.after)}</div>` : ''}</div>`).join('')}
    </div>`;
  if (window.MVEdit) window.MVEdit.decorate(n);   // edit mode: attach the edit form below the details (memory-viz-edit.js)
}
elDetail.addEventListener('click', (e) => { const it = e.target.closest('.mv-nb'); if (it) go(+it.dataset.id); });

function go(id) {
  if (!byId.has(id)) return;
  focus = id;
  trail = trail.filter((x) => x !== id); trail.push(id); if (trail.length > 6) trail.shift();
  elCrumbs.innerHTML = trail.map((x) => { const n = byId.get(x); return `<span data-id="${x}">${esc((n && (n.title || n.slug)) || x)}</span>`; }).join('');
  renderList(); draw(); renderDetail();
}
elCrumbs.addEventListener('click', (e) => { const s = e.target.closest('span'); if (s) go(+s.dataset.id); });

// ── 起步: 窗口打开时主进程可能带了 homeDir(query 参数) ──────────────
(function boot() {
  const q = new URLSearchParams(location.search);
  document.addEventListener('DOMContentLoaded', () => loadPersonas(q.get('homeDir'), q.get('sop')), { once: true });
})();
