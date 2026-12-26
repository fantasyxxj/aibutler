// purge.js — the pending edit list from memory-edit mode (1.3, the author decided this on 12-09): the user's own edits / deletes, committed in one transaction.
// The caller (personal/memory-edit-ipc.js) is responsible for: taking the persona offline and freezing it first · a full-DB backup before running · writing deletion records to deletions.jsonl.
//
// One operation per list entry:
//   { op:'delete', slug }
//   { op:'update', slug, set:{ title, claim, body, keywords, status }, pinned:true|false,
//     addEdges:[{ to:slug, rel }], removeEdges:[{ other:slug, rel, out:true|false }] }
// 🔴 A factory node (is_factory=1) may only have its status changed (disabled = archived) or be pinned/unpinned — it may not be deleted or have its content changed; a delete or edit would just come back unchanged on the next factory sync,
//    leaving the user thinking it was deleted when it wasn't. The whole list is validated up front; if any one entry is invalid, none of them run.
// An actual delete goes through store.deleteNodes: edges · vectors · revision history · pinning · redlines are all cleared together via the foreign-key cascade; recall_log only stores a list of ids and is left untouched.
// Edits are recorded field by field in the revision history (op='user_edit', actor='user'). Changing the title / claim / keywords means the vector fingerprint no longer matches, and the engine recomputes it.
'use strict';

const crypto = require('crypto');

const EDITABLE = ['title', 'claim', 'body', 'keywords', 'status'];
const STATUSES = ['active', 'superseded', 'archived'];
const FACTORY_OK = ['status'];

// The deletion record doesn't store the original claim text, only its fingerprint: this lets the persona recognize it if it writes the same claim again later (Q10), without the record itself leaking the deleted content
const claimHash = (s) => crypto.createHash('sha1').update(String(s || '').trim().replace(/\s+/g, ' ').toLowerCase()).digest('hex').slice(0, 16);

// Bodies that use [[slug]] to point at these slugs' nodes (excluding the deleted nodes themselves)
function backlinksTo(store, slugs) {
  const out = new Map();
  for (const slug of slugs) {
    const rows = store.db.all("SELECT slug FROM nodes WHERE body LIKE ? AND slug != ?", [`%[[${slug}]]%`, slug]);
    out.set(slug, rows.map((r) => r.slug));
  }
  return out;
}

function validate(store, ops) {
  const errs = [];
  const seen = new Set();
  for (const [i, o] of (ops || []).entries()) {
    const n = o && o.slug ? store.nodeBySlug(o.slug) : null;
    if (!n) { errs.push(`#${i + 1} 找不到 ${o && o.slug}`); continue; }
    if (seen.has(`${o.op}:${o.slug}`)) { errs.push(`#${i + 1} ${o.slug} 重复`); continue; }
    seen.add(`${o.op}:${o.slug}`);
    if (o.op === 'delete') {
      if (n.is_factory) errs.push(`#${i + 1} ${o.slug} 是出厂节点, 只能停用不能删`);
    } else if (o.op === 'update') {
      const keys = Object.keys(o.set || {});
      const bad = keys.filter((k) => !EDITABLE.includes(k));
      if (bad.length) errs.push(`#${i + 1} ${o.slug} 不能改 ${bad.join(',')}`);
      if (n.is_factory && (keys.some((k) => !FACTORY_OK.includes(k)) || (o.addEdges || []).length || (o.removeEdges || []).length)) {
        errs.push(`#${i + 1} ${o.slug} 是出厂节点, 只能改状态和置顶`);
      }
      if ('claim' in (o.set || {}) && !String(o.set.claim || '').trim()) errs.push(`#${i + 1} ${o.slug} 命题不能为空`);
      if ('status' in (o.set || {}) && !STATUSES.includes(o.set.status)) errs.push(`#${i + 1} ${o.slug} 状态不认识: ${o.set.status}`);
      for (const e of o.addEdges || []) if (!store.idOf(e.to)) errs.push(`#${i + 1} 要连的 ${e.to} 不存在`);
    } else errs.push(`#${i + 1} 不认识的操作 ${o && o.op}`);
  }
  const deleting = new Set(ops.filter((o) => o.op === 'delete').map((o) => o.slug));
  for (const o of ops) if (o.op === 'update' && deleting.has(o.slug)) errs.push(`${o.slug} 同时在改和删`);
  return errs;
}

// Runs the whole list. Returns { deleted:[{slug, title, claim_hash, neighbors, backlinks}], updated:[slug], isolated:[slug] }
function applyEdits(store, ops, { actor = 'user' } = {}) {
  ops = ops || [];
  const errs = validate(store, ops);
  if (errs.length) { const e = new Error(errs.join('; ')); e.code = 'invalid_ops'; throw e; }

  const delSlugs = ops.filter((o) => o.op === 'delete').map((o) => o.slug);
  // Before deleting, record "who it was connected to" and "whose body links to it" — the edges disappear once it's deleted
  const links = backlinksTo(store, delSlugs);
  const deleted = delSlugs.map((slug) => {
    const n = store.nodeBySlug(slug);
    const edges = store.edgesOf(n.id);
    const neighbors = [...new Set(edges.map((e) => store.slugOf(e.src === n.id ? e.dst : e.src)).filter(Boolean))];
    const backlinks = (links.get(slug) || []).filter((s) => !delSlugs.includes(s));
    // clean = 可清理的作废记忆(1.3): 只连着「取代」边或什么都不连, 也没有正文引用它 —— 删了不留断边, 人格回来不用修
    const clean = n.status === 'superseded' && edges.every((e) => e.rel === 'supersedes') && !backlinks.length;
    return { slug, id: n.id, title: n.title, claim_hash: claimHash(n.claim), neighbors, backlinks, clean };
  });
  const updated = [];

  store.transaction(() => {
    for (const o of ops.filter((x) => x.op === 'update')) {
      const n = store.nodeBySlug(o.slug);
      const changed = {};
      for (const k of Object.keys(o.set || {})) {
        const v = k === 'claim' || k === 'title' ? String(o.set[k]).trim() : String(o.set[k] == null ? '' : o.set[k]);
        if (v !== String(n[k] == null ? '' : n[k])) changed[k] = v;
      }
      if (Object.keys(changed).length) {
        store.upsertNode({ id: n.id, ...changed }, { op: 'user_edit', actor });   // it records its own revision history for claim · body · status
        for (const k of ['title', 'keywords']) if (k in changed) store.addHistory({ node_id: n.id, op: 'user_edit', field: k, before: String(n[k] || ''), after: changed[k], actor });
      }
      if (o.pinned === true && !store.isPinned(n.id)) { store.setPinned(n.id, 'user_edit'); store.addHistory({ node_id: n.id, op: 'user_edit', field: 'pinned', after: '1', actor }); }
      if (o.pinned === false && store.isPinned(n.id)) { store.unpin(n.id); store.addHistory({ node_id: n.id, op: 'user_edit', field: 'pinned', after: '0', actor }); }
      const supLosers = [];   // 改了「取代」边 = 被取代的那条换了接替者, 它的边要重新摆(edge-journal.js)
      for (const e of o.removeEdges || []) {
        const other = store.idOf(e.other);
        if (!other) continue;
        store.removeEdge(e.out ? n.id : other, e.out ? other : n.id, e.rel);
        store.addHistory({ node_id: n.id, op: 'user_edit', field: 'edge', before: `${e.out ? '→' : '←'} ${e.rel} ${e.other}`, after: '', actor });
        if (e.rel === 'supersedes') supLosers.push(e.out ? other : n.id);
      }
      for (const e of o.addEdges || []) {
        store.addEdge(n.id, store.idOf(e.to), e.rel || 'relates', 'human');
        store.addHistory({ node_id: n.id, op: 'user_edit', field: 'edge', before: '', after: `→ ${e.rel || 'relates'} ${e.to}`, actor });
        if (e.rel === 'supersedes') supLosers.push(store.idOf(e.to));
      }
      for (const id of supLosers) store.reconcileEdges(id, { actor });
      updated.push(o.slug);
    }
    store.deleteNodes(deleted.map((d) => d.id));
  });

  // Neighbors left with zero edges after the delete = isolated nodes, handed to the persona to reconnect when it comes back online
  const gone = new Set(delSlugs);
  const isolated = [...new Set(deleted.flatMap((d) => d.neighbors))].filter((s) => {
    if (gone.has(s)) return false;
    const id = store.idOf(s);
    return id && store.edgesOf(id).length === 0;
  });
  return { deleted: deleted.map(({ id, ...d }) => d), updated, isolated };
}

// Q10 (the author decided this on 12-10: warn, don't hard-block): whether a newly written claim from the persona collides with one the user deleted by hand in memory editing — same slug or same claim fingerprint.
// The deletion record <memoryDir>/deletions.jsonl is written by personal/persona-freeze.js.
function deletedMatch(memoryDir, { slug, claim } = {}) {
  let rows = [];
  try { rows = require('fs').readFileSync(require('path').join(memoryDir, 'deletions.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(Boolean); } catch (_) { return null; }
  const h = claim ? claimHash(claim) : null;
  return rows.reverse().find((r) => (slug && r.slug === slug) || (h && r.claim_hash === h)) || null;
}

module.exports = { applyEdits, validate, backlinksTo, claimHash, deletedMatch, EDITABLE, STATUSES };
