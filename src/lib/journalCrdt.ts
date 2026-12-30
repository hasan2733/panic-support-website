/**
 * Isolated CRDT merge prototype for multi-device journal editing (#454).
 *
 * DESIGN PROTOTYPE ONLY — deliberately not imported by journal storage,
 * sync, or UI yet. Maintainer agreement on docs/CRDT_JOURNAL_DESIGN.md
 * is required before wiring this into `thoughtRecords`/`reflections`
 * sync. Keeping it unreferenced also keeps it out of the entry bundle.
 *
 * Model (block-level hybrid, state-based CvRDT):
 * - Body text is a sequence of paragraph blocks in an RGA-style tree:
 *   each block names the block it was inserted after (`after`), and
 *   siblings order deterministically by insert stamp, newest first.
 *   Concurrent paragraph inserts on two devices both survive.
 * - Each block's text is a last-writer-wins register carrying a
 *   version-vector snapshot. Concurrent edits to the SAME paragraph
 *   keep both texts: the deterministic winner stays in place and the
 *   loser is preserved as a `conflictOf` sibling block the user can
 *   keep, merge by hand, or delete. Nothing is silently lost.
 * - Title is an LWW register (short field; concurrent titles resolve
 *   deterministically by stamp).
 * - Deletes are tombstones and DELETE WINS over concurrent edits, at
 *   both block and entry level. Deleted content is never rendered and
 *   can never resurrect from a stale device; restoring is an explicit
 *   new entry/block, never an un-delete.
 * - Ordering uses Lamport stamps + actor id, never wall-clock time,
 *   so device clock skew cannot change the merged result.
 *
 * Merge is commutative, associative, and idempotent by construction:
 * every component merges by union / element-wise max / deterministic
 * register resolution, and conflict copies have deterministic ids.
 */

export type ActorId = string;
export type VersionVector = Record<ActorId, number>;

export interface Stamp {
  /** Lamport clock value (total operations observed when written). */
  lamport: number;
  actor: ActorId;
  /** Per-actor operation counter; makes every stamp unique. */
  counter: number;
}

export interface Register<T> {
  value: T;
  stamp: Stamp;
  /** Version vector observed by the writer; detects concurrency. */
  vv: VersionVector;
}

export interface JournalBlock {
  id: string;
  /** Block this was inserted after; null = start of entry. */
  after: string | null;
  insertStamp: Stamp;
  text: Register<string>;
  /** Tombstone; delete wins over concurrent edits. */
  deleted: Stamp | null;
  /** Set on preserved loser copies of concurrent same-block edits. */
  conflictOf?: string;
}

export interface JournalCrdtDoc {
  entryId: string;
  vv: VersionVector;
  title: Register<string>;
  blocks: Record<string, JournalBlock>;
  /** Entry tombstone; delete wins over concurrent edits. */
  deleted: Stamp | null;
  createdAt: number;
}

/** EN/BN status copy for the future sync UI (আপনি register). */
export const JOURNAL_SYNC_COPY = {
  en: {
    merged: 'Your edits from both devices were combined.',
    conflictCopy:
      'This paragraph was edited on two devices, so both versions were kept. Delete the one you do not need.',
    deletedElsewhere: 'This entry was deleted on another device.',
    offlineQueued:
      'Saved on this device. It will combine with your other devices when you are back online.',
  },
  bn: {
    merged: 'আপনার দুটি ডিভাইসের লেখা একসঙ্গে মিলিয়ে দেওয়া হয়েছে।',
    conflictCopy:
      'এই অনুচ্ছেদটি দুটি ডিভাইসে বদলানো হয়েছিল, তাই দুটি সংস্করণই রাখা হয়েছে। যেটি দরকার নেই, সেটি মুছে ফেলুন।',
    deletedElsewhere: 'এই লেখাটি অন্য একটি ডিভাইস থেকে মুছে ফেলা হয়েছে।',
    offlineQueued:
      'এই ডিভাইসে সংরক্ষিত হয়েছে। অনলাইনে ফিরলে আপনার অন্য ডিভাইসের লেখার সঙ্গে মিলিয়ে দেওয়া হবে।',
  },
} as const;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function compareStamp(a: Stamp, b: Stamp): number {
  if (a.lamport !== b.lamport) return a.lamport - b.lamport;
  if (a.actor !== b.actor) return a.actor < b.actor ? -1 : 1;
  return a.counter - b.counter;
}

/** True when every counter in `a` is <= the matching counter in `b`. */
export function vvDominates(a: VersionVector, b: VersionVector): boolean {
  return Object.entries(a).every(([actor, n]) => (b[actor] ?? 0) >= n);
}

function mergeVv(a: VersionVector, b: VersionVector): VersionVector {
  const out: VersionVector = { ...a };
  for (const [actor, n] of Object.entries(b)) {
    out[actor] = Math.max(out[actor] ?? 0, n);
  }
  return out;
}

/** Advance a doc copy for a new local operation by `actor`. */
function nextOp(doc: JournalCrdtDoc, actor: ActorId): { doc: JournalCrdtDoc; stamp: Stamp } {
  const next = clone(doc);
  const counter = (next.vv[actor] ?? 0) + 1;
  next.vv[actor] = counter;
  const lamport = Object.values(next.vv).reduce((sum, n) => sum + n, 0);
  return { doc: next, stamp: { lamport, actor, counter } };
}

export function createJournalDoc(
  entryId: string,
  actor: ActorId,
  title: string,
  createdAt: number,
): JournalCrdtDoc {
  const base: JournalCrdtDoc = {
    entryId,
    vv: {},
    title: { value: '', stamp: { lamport: 0, actor, counter: 0 }, vv: {} },
    blocks: {},
    deleted: null,
    createdAt,
  };
  const { doc, stamp } = nextOp(base, actor);
  doc.title = { value: title, stamp, vv: { ...doc.vv } };
  return doc;
}

export function setJournalTitle(
  doc: JournalCrdtDoc,
  actor: ActorId,
  title: string,
): JournalCrdtDoc {
  const { doc: next, stamp } = nextOp(doc, actor);
  next.title = { value: title, stamp, vv: { ...next.vv } };
  return next;
}

export function insertParagraph(
  doc: JournalCrdtDoc,
  actor: ActorId,
  after: string | null,
  text: string,
): { doc: JournalCrdtDoc; blockId: string } {
  const { doc: next, stamp } = nextOp(doc, actor);
  const blockId = `${actor}:${stamp.counter}`;
  next.blocks[blockId] = {
    id: blockId,
    after,
    insertStamp: stamp,
    text: { value: text, stamp, vv: { ...next.vv } },
    deleted: null,
  };
  return { doc: next, blockId };
}

export function editParagraph(
  doc: JournalCrdtDoc,
  actor: ActorId,
  blockId: string,
  text: string,
): JournalCrdtDoc {
  if (!doc.blocks[blockId] || doc.blocks[blockId].deleted || doc.deleted) return doc;
  const { doc: next, stamp } = nextOp(doc, actor);
  next.blocks[blockId].text = { value: text, stamp, vv: { ...next.vv } };
  return next;
}

export function deleteParagraph(
  doc: JournalCrdtDoc,
  actor: ActorId,
  blockId: string,
): JournalCrdtDoc {
  if (!doc.blocks[blockId]) return doc;
  const { doc: next, stamp } = nextOp(doc, actor);
  next.blocks[blockId].deleted = stamp;
  return next;
}

export function deleteJournalEntry(doc: JournalCrdtDoc, actor: ActorId): JournalCrdtDoc {
  const { doc: next, stamp } = nextOp(doc, actor);
  next.deleted = stamp;
  return next;
}

function mergeRegister<T>(a: Register<T>, b: Register<T>): Register<T> {
  return clone(compareStamp(a.stamp, b.stamp) >= 0 ? a : b);
}

function mergeBlock(
  a: JournalBlock,
  b: JournalBlock,
  out: Record<string, JournalBlock>,
): JournalBlock {
  const merged = clone(compareStamp(a.insertStamp, b.insertStamp) >= 0 ? a : b);
  // Delete wins: a tombstone on either side tombstones the merge.
  merged.deleted =
    a.deleted && b.deleted
      ? clone(compareStamp(a.deleted, b.deleted) >= 0 ? a.deleted : b.deleted)
      : clone(a.deleted ?? b.deleted);

  const aText = a.text;
  const bText = b.text;
  if (aText.value === bText.value) {
    merged.text = mergeRegister(aText, bText);
    return merged;
  }
  const aSeenByB = vvDominates(aText.vv, bText.vv);
  const bSeenByA = vvDominates(bText.vv, aText.vv);
  if (aSeenByB && !bSeenByA) {
    merged.text = clone(bText); // b causally follows a
    return merged;
  }
  if (bSeenByA && !aSeenByB) {
    merged.text = clone(aText); // a causally follows b
    return merged;
  }
  // Concurrent same-paragraph edits: deterministic winner in place,
  // loser preserved as a conflict-copy sibling. The synthetic id is
  // derived from the loser stamp, so re-merging regenerates the same
  // block and merge stays idempotent.
  const winner = compareStamp(aText.stamp, bText.stamp) >= 0 ? aText : bText;
  const loser = winner === aText ? bText : aText;
  merged.text = clone(winner);
  // Always materialise the copy, even when the block is tombstoned
  // (copy inherits the tombstone): generating it only on some merge
  // orders would break convergence. Delete still wins — a tombstoned
  // copy is never rendered.
  const copyId = `conflict:${merged.id}:${loser.stamp.actor}:${loser.stamp.counter}`;
  out[copyId] = {
    id: copyId,
    after: merged.id,
    insertStamp: clone(loser.stamp),
    text: clone(loser),
    deleted: clone(merged.deleted),
    conflictOf: merged.id,
  };
  return merged;
}

/** Deterministic convergent merge; sync order does not matter. */
export function mergeJournalDocs(a: JournalCrdtDoc, b: JournalCrdtDoc): JournalCrdtDoc {
  if (a.entryId !== b.entryId) {
    throw new Error(`cannot merge different journal entries: ${a.entryId} vs ${b.entryId}`);
  }
  const blocks: Record<string, JournalBlock> = {};
  const ids = new Set([...Object.keys(a.blocks), ...Object.keys(b.blocks)]);
  for (const id of ids) {
    const ba = a.blocks[id];
    const bb = b.blocks[id];
    if (ba && bb) blocks[id] = mergeBlock(ba, bb, blocks);
    else blocks[id] = clone((ba ?? bb) as JournalBlock);
  }
  // A conflict copy generated before a delete arrived must inherit
  // the parent tombstone, or merge order would decide whether the
  // preserved loser text resurrects.
  for (const block of Object.values(blocks)) {
    const parentDeleted = block.conflictOf ? blocks[block.conflictOf]?.deleted : null;
    if (parentDeleted) {
      block.deleted =
        block.deleted && compareStamp(block.deleted, parentDeleted) >= 0
          ? block.deleted
          : clone(parentDeleted);
    }
  }
  return {
    entryId: a.entryId,
    vv: mergeVv(a.vv, b.vv),
    title: mergeRegister(a.title, b.title),
    blocks,
    deleted:
      a.deleted && b.deleted
        ? clone(compareStamp(a.deleted, b.deleted) >= 0 ? a.deleted : b.deleted)
        : clone(a.deleted ?? b.deleted),
    createdAt: Math.min(a.createdAt, b.createdAt),
  };
}

/** Visible blocks in RGA order (tombstones skipped, children kept). */
export function orderedBlocks(doc: JournalCrdtDoc): JournalBlock[] {
  if (doc.deleted) return [];
  const children = new Map<string | null, JournalBlock[]>();
  for (const block of Object.values(doc.blocks)) {
    const parent =
      block.after !== null && doc.blocks[block.after] ? block.after : null;
    const list = children.get(parent) ?? [];
    list.push(block);
    children.set(parent, list);
  }
  for (const list of children.values()) {
    // RGA sibling rule: newest insert first, fully deterministic.
    list.sort((x, y) => compareStamp(y.insertStamp, x.insertStamp) || (x.id < y.id ? -1 : 1));
  }
  const out: JournalBlock[] = [];
  const visited = new Set<string>();
  const walk = (parent: string | null) => {
    for (const block of children.get(parent) ?? []) {
      if (visited.has(block.id)) continue;
      visited.add(block.id);
      if (!block.deleted) out.push(block);
      walk(block.id);
    }
  };
  walk(null);
  return out;
}

export function renderJournalText(doc: JournalCrdtDoc): string {
  return orderedBlocks(doc)
    .map((block) => block.text.value)
    .join('\n\n');
}

/**
 * Migration for pre-CRDT entries (and entries written by older app
 * versions): split the legacy body into paragraphs with deterministic
 * ids, so two devices migrating the same legacy entry produce the
 * identical doc and merge is a no-op instead of a duplication.
 */
export function journalDocFromLegacy(legacy: {
  id: string;
  title?: string;
  body: string;
  createdAt: number;
}): JournalCrdtDoc {
  const actor = 'legacy';
  let doc = createJournalDoc(legacy.id, actor, legacy.title ?? '', legacy.createdAt);
  const paragraphs = legacy.body.split(/\n{2,}/).filter((p) => p.trim().length > 0);
  let after: string | null = null;
  paragraphs.forEach((text, index) => {
    const { doc: next, stamp } = nextOp(doc, actor);
    const blockId = `legacy:${legacy.id}:${index}`;
    next.blocks[blockId] = {
      id: blockId,
      after,
      insertStamp: stamp,
      text: { value: text, stamp, vv: { ...next.vv } },
      deleted: null,
    };
    after = blockId;
    doc = next;
  });
  return doc;
}

/** Serialized size split, for the metadata-overhead budget in the design. */
export function journalDocSizes(doc: JournalCrdtDoc): {
  totalBytes: number;
  textBytes: number;
  metadataBytes: number;
} {
  const encoder = new TextEncoder();
  const totalBytes = encoder.encode(JSON.stringify(doc)).length;
  const textBytes = encoder.encode(renderJournalText(doc)).length;
  return { totalBytes, textBytes, metadataBytes: totalBytes - textBytes };
}
