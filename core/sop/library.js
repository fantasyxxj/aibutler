'use strict';
// SOP node side (1.3): list / find / write memory nodes with type='sop', and the persona drafting a new SOP goes through "show the owner first".
//   · Factory SOPs are read-only; the owner edits them in the memory window, saved as the owner's own `<factory-slug>_mine` copy — the factory one stays untouched, and list/start thereafter use the owner's copy.
//   · The persona writing a **new** SOP (memory_upsert type='sop'): not saved to the store, saved as a draft at <memoryDir>/sop-drafts/<slug>.json; the host draws a confirmation card in chat,
//     and only writes to memory once the owner clicks "Save". The persona can still edit SOPs the owner already approved (non-factory ones already in the store) as usual — the step table in the body must stay parseable.
const fs = require('fs');
const path = require('path');
const { parseSteps, replaceSteps } = require('./steps');
const { events } = require('./runs');

const MINE = '_mine';
const DRAFTS = 'sop-drafts';
const cfg = () => require('../host').cfg;

function sopNodes(g) {
  const idx = g._activeIdx().nodes;
  return Object.values(idx).filter((m) => m && m.type === 'sop' && m.status !== 'superseded');
}
const bodyOf = (g, id) => (g.store.bodiesOf([id]).get(id) || '');

// [{ id, slug, title, claim, factory, override_of, overridden_by, steps, errors, found }]
function listSops(g) {
  const nodes = sopNodes(g);
  const bySlug = new Map(nodes.map((m) => [m.slug, m]));
  const bodies = g.store.bodiesOf(nodes.map((m) => m.id));
  return nodes.map((m) => {
    const p = parseSteps(bodies.get(m.id) || '');
    const base = m.slug.endsWith(MINE) ? bySlug.get(m.slug.slice(0, -MINE.length)) : null;
    const mine = bySlug.get(m.slug + MINE);
    return { id: m.id, slug: m.slug, title: m.title || m.slug, claim: m.claim || '', factory: !!m.is_factory,
      override_of: base ? base.slug : '', overridden_by: mine ? mine.slug : '', steps: p.steps, errors: p.errors, found: p.found };
  }).sort((a, b) => String(a.title).localeCompare(String(b.title)));
}

// ref = slug · numeric id · title (case-insensitive). When the factory one has an owner copy, return that copy instead.
function findSop(g, ref) {
  const r = String(ref || '').trim();
  if (!r) return null;
  const nodes = sopNodes(g);
  let m = nodes.find((x) => x.slug === r || String(x.id) === r) || nodes.find((x) => String(x.title || '').toLowerCase() === r.toLowerCase());
  if (!m) return null;
  const mine = nodes.find((x) => x.slug === m.slug + MINE);
  if (mine) m = mine;
  return { id: m.id, slug: m.slug, title: m.title || m.slug, claim: m.claim || '', factory: !!m.is_factory, body: bodyOf(g, m.id) };
}

const errorLines = (errors) => errors.map((e) => `- line ${e.line}: ${e.msg}`).join('\n');

// ── Drafts: a new SOP the persona wrote, waiting for the owner's review ─────────────────────────────
const draftsDir = (memDir) => path.join(memDir, DRAFTS);
const draftFile = (memDir, slug) => path.join(draftsDir(memDir), `${slug}.json`);
function saveDraft(memDir, d) {
  fs.mkdirSync(draftsDir(memDir), { recursive: true });
  fs.writeFileSync(draftFile(memDir, d.slug), JSON.stringify(d, null, 1));
  events.emit('draft', { memoryDir: memDir, draft: d });
}
function readDraft(memDir, slug) {
  if (!/^[\w.-]+$/.test(String(slug || ''))) return null;
  try { return JSON.parse(fs.readFileSync(draftFile(memDir, slug), 'utf8')); } catch (_) { return null; }
}
function dropDraft(memDir, slug) { try { fs.unlinkSync(draftFile(memDir, slug)); } catch (_) {} }

// The SOP gate inside memory_upsert. Returns the message to show the AI (blocked / draft saved), or null = write as normal (editing an SOP the owner already approved).
function upsertGate(g, a, memDir) {
  const id = g.resolve(a.id);
  const node = id ? g.store.node(id) : null;
  if (a.type !== 'sop' && !(node && node.type === 'sop')) return null;
  const C = cfg();
  if (node && node.is_factory) return C.render('main/sop_factory_readonly', { slug: node.slug });
  if (node && node.type !== 'sop') return `⚠️ Not saved: ${node.slug} is a ${node.type} entry, not an SOP — pick a new id starting with sop_.`;
  if (!node || a.body !== undefined) {
    const p = parseSteps(a.body || '');
    if (!p.found || p.errors.length || !p.steps.length) {
      return C.render('main/sop_table_errors', { slug: a.id, errors: p.found ? errorLines(p.errors) : '- the body has no "## 步骤" section' });
    }
  }
  if (node) return null;
  if (!(a.keywords || '').trim()) return C.render('main/memory_keywords_required', { slug: a.id });
  const d = { slug: a.id, title: a.title || a.id, claim: a.claim, keywords: a.keywords, body: a.body, links: a.links || '', at: new Date().toISOString() };
  saveDraft(memDir, d);
  return C.render('main/sop_draft_pending', { slug: a.id });
}

// ── Host writes (owner clicked "Save" / edited the step table in the SOP tab) ────────────────
function put(g, n) {
  const exists = g.resolve(n.slug);
  const r = g.upsert({ slug: n.slug, type: 'sop', title: n.title, claim: n.claim, keywords: n.keywords, body: n.body,
    links: n.links, actor: 'owner', force: true, ...(exists ? { force_overwrite: true } : {}) });
  return { ok: true, slug: r.slug || n.slug, id: r.id, is_new: !!r.is_new };
}

function approveDraft(g, memDir, slug) {
  const d = readDraft(memDir, slug);
  if (!d) return { ok: false, error: 'draft_gone' };
  const p = parseSteps(d.body);
  if (p.errors.length) return { ok: false, error: errorLines(p.errors) };
  const links = String(d.links || '').split(/[\s,]+/).filter((x) => x && x !== 'none' && g.resolve(x));
  const r = put(g, { ...d, links: links.length ? links : undefined });
  dropDraft(memDir, slug);
  events.emit('draft', { memoryDir: memDir, draft: d, approved: true });
  return r;
}
function rejectDraft(memDir, slug) {
  const d = readDraft(memDir, slug);
  dropDraft(memDir, slug);
  if (d) events.emit('draft', { memoryDir: memDir, draft: d, rejected: true });
  return { ok: !!d };
}

// Memory window SOP tab save: { slug?, title, steps } — factory ones save as <slug>_mine; no slug = owner creates a new one
function saveFromEditor(g, { slug, title, steps }) {
  const bad = (steps || []).length ? parseSteps(replaceSteps('', steps)).errors : [{ line: 1, msg: 'no steps' }];
  if (bad.length) return { ok: false, errors: bad };
  const summary = (st) => st.map((s) => `${s.n || ''}${s.n ? '. ' : ''}${s.name}`).join(' · ');
  if (!slug) {
    const p = parseSteps(replaceSteps('', steps));
    const t = String(title || '').trim() || 'SOP';
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    return put(g, { slug: `sop_owner_${stamp}`, title: t, claim: `${t}: ${summary(p.steps)}`, keywords: `${t} SOP 流程 步骤 procedure steps`, body: replaceSteps('', steps) });
  }
  const id = g.resolve(slug);
  const node = id ? g.store.node(id) : null;
  if (!node || node.type !== 'sop') return { ok: false, errors: [{ line: 0, msg: `no SOP ${slug}` }] };
  const target = node.is_factory ? node.slug + MINE : node.slug;
  const tid = g.resolve(target);
  const cur = tid ? g.store.node(tid) : node;
  const body = replaceSteps(bodyOf(g, tid || node.id), steps);
  return put(g, { slug: target, title: String(title || '').trim() || cur.title || node.title, claim: cur.claim || node.claim, keywords: cur.keywords || node.keywords, body });
}

module.exports = { listSops, findSop, upsertGate, approveDraft, rejectDraft, readDraft, saveFromEditor, errorLines, MINE };
