// persona-freeze.js — the "freeze" of memory-edit mode (1.3, decided by the author 12-09): while the user is changing/deleting memory in the memory window, this persona goes offline,
// and no other path is allowed to wake it; messages sent to it during the freeze are queued, and once editing ends and it comes back online, a repair notice is delivered first, then the queued messages.
//
// All state lives in the persona's own memory directory (travels with the persona, survives a restart):
//   memory-editing.json  freeze marker {since, name, deleted:[...], updated:[...], isolated:[...]} — present = currently frozen
//   frozen-inbox.jsonl   messages queued during the freeze {at, kind:'peer'|'poke'|'self', from, text}
//   deletions.jsonl      memories the user deleted by hand {at, slug, title, claim_hash, neighbors, backlinks}, kept long-term (used for Q10 comparisons)
//                        does not record the claim's original text or body — the record itself must not store the deleted thing all over again.
//
// Who checks for a freeze (one line each in main.js): openPersona calls assertOpen first · peerTalk / askPersona / pokePersona / a reminder waking itself → queue ·
// dormant-wake treats a frozen one as already open · startup recovery skips tabs that are frozen.
'use strict';

const fs = require('fs');
const path = require('path');
const persona = require('../core/persona');

const MARK = 'memory-editing.json';
const INBOX = 'frozen-inbox.jsonl';
const DELETIONS = 'deletions.jsonl';

const dirOf = (homeDir) => persona.resolveMemoryDir(path.resolve(homeDir));
const fileOf = (homeDir, f) => path.join(dirOf(homeDir), f);
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; } };
const readLines = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(Boolean); } catch (_) { return []; } };
const append = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.appendFileSync(f, JSON.stringify(o) + '\n'); };
const now = () => new Date().toISOString();

class FrozenError extends Error {
  constructor(name) { super(`「${name || '这个人格'}」正在编辑记忆, 编辑结束后才能打开`); this.code = 'persona_frozen'; this.frozen = true; }
}

function isFrozen(homeDir) { try { return !!homeDir && fs.existsSync(fileOf(homeDir, MARK)); } catch (_) { return false; } }
function info(homeDir) { return isFrozen(homeDir) ? readJson(fileOf(homeDir, MARK)) : null; }
function assertOpen(homeDir) { if (isFrozen(homeDir)) throw new FrozenError((info(homeDir) || {}).name); }

function mark(homeDir, { name } = {}) {
  if (isFrozen(homeDir)) return info(homeDir);
  const m = { since: now(), name: name || path.basename(homeDir), deleted: [], updated: [], isolated: [] };
  fs.mkdirSync(dirOf(homeDir), { recursive: true });
  fs.writeFileSync(fileOf(homeDir, MARK), JSON.stringify(m, null, 2));
  return m;
}

// The result of one "execute" gets merged into the freeze marker (one editing session can execute several batches); deletions are also recorded into the long-term deletion log
function recordApply(homeDir, r) {
  const m = info(homeDir);
  if (!m || !r) return m;
  const at = now();
  for (const d of r.deleted || []) {
    append(fileOf(homeDir, DELETIONS), { at, ...d });
    m.deleted.push({ slug: d.slug, title: d.title, neighbors: d.neighbors, backlinks: d.backlinks, clean: !!d.clean });
  }
  m.updated = [...new Set([...m.updated, ...(r.updated || [])])];
  m.isolated = [...new Set([...m.isolated, ...(r.isolated || [])])];
  fs.writeFileSync(fileOf(homeDir, MARK), JSON.stringify(m, null, 2));
  return m;
}

// Messages arriving during the freeze: persisted to disk and queued, sender is told it'll be delivered later. kind: peer (between personas) · poke (external program) · self (a timed reminder to itself)
function queue(homeDir, { kind, from, text }) {
  append(fileOf(homeDir, INBOX), { at: now(), kind, from: from || '', text: String(text || '') });
  const name = (info(homeDir) || {}).name || '';
  return { ok: true, delivered: false, queued: true, note: `「${name}」正在维护记忆, 稍后送达` };
}

// Unfreeze: removes the marker, hands back this editing session's summary and the queued messages (caller sends the repair notice first, then the messages)
// 🔴 The queued messages stay on disk until the caller has handed them over (clearQueued): deleting them
// here, before the persona was even reopened, lost them whenever the reopen failed (12-15 review M3).
// If the reopen fails the caller puts the marker back with refreeze(), so the persona stays frozen with
// its queue intact and "leave edit mode" can simply be tried again.
function finish(homeDir) {
  const m = info(homeDir);
  if (!m) return null;
  const queued = readLines(fileOf(homeDir, INBOX));
  fs.unlinkSync(fileOf(homeDir, MARK));
  return { ...m, queued };
}
function refreeze(homeDir, m) {
  const { queued, ...mark } = m || {};
  fs.writeFileSync(fileOf(homeDir, MARK), JSON.stringify(mark, null, 2));
}
function clearQueued(homeDir) { try { fs.unlinkSync(fileOf(homeDir, INBOX)); } catch (_) {} }

// Repair notice (addressed to the persona): what was deleted · what was changed (must not be changed back) · which neighbors became isolated · whose body text links to something deleted.
// Nothing deleted or changed → null, don't bother it. Verified in dev on 12-11: without explicitly calling out "don't touch what was just changed," the persona came back online and, following its own resident-memory rules, undid a resident flag the user had just set.
// Deleting a cleanable superseded memory (clean: only supersedes links, nothing in a body points at it) leaves no broken link, so it alone needs no repair notice (1.3).
function repairText(cfg, m) {
  const deleted = ((m && m.deleted) || []).filter((d) => !d.clean);
  if (!m || !(deleted.length || (m.updated || []).length)) return null;
  const list = (xs) => (xs.length ? xs.map((x) => `- ${x}`).join('\n') : '- (none)');
  const backlinks = deleted.flatMap((d) => (d.backlinks || []).map((b) => `${b} → [[${d.slug}]]`));
  return cfg.render('main/memory_edit_repair', {
    deleted: list(deleted.map((d) => `${d.slug}${d.title ? ` (${d.title})` : ''}`)),
    updated: list(m.updated || []),
    isolated: list(m.isolated || []),
    backlinks: list(backlinks),
  });
}

// The Q10 comparison lives in core/store-v2/purge.js's deletedMatch (the write path is in core, and it's needed there)
const { deletedMatch } = require('../core/store-v2/purge');

module.exports = { isFrozen, info, assertOpen, mark, recordApply, queue, finish, refreeze, clearQueued, repairText, deletedMatch, FrozenError, MARK, INBOX, DELETIONS };
