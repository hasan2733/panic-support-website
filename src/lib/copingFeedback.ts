/**
 * Coping feedback entries, AES-GCM encrypted at rest, local-first
 * with signed-in cloud sync.
 *
 * Before/after distress ratings + "was it helpful?" per technique
 * or meditation (lib/copingEffectiveness.ts), including Panic Mode
 * helped taps (source 'panic-adaptive') and post-exercise ratings
 * (source 'panic'). Guests keep entries encrypted on this device
 * only; signed-in entries also sync to
 * users/{uid}/copingFeedback/{entry.id} through the shared
 * pending-sync queue (the routine-lite pattern from lib/routine.ts,
 * reduced to one collection), so they follow the account across
 * devices and are covered by export/delete-all. Guest entries are
 * never adopted into an account automatically — export/import is
 * the explicit transfer path. No free-text note is stored.
 *
 * The encrypted store value is the v2 state
 * ({version, entries, legacyCounts}); v1 bare-array values parse
 * forward. legacyCounts (pre-unification adaptive counts) are
 * local-only and are preserved across every entries write/merge,
 * never synced as fabricated entries.
 *
 * Sync code reaches Firestore only through a dynamic import('./db')
 * so it never enters the panic/entry chunks: Panic Mode capture
 * calls addCopingEntry, and the queue/flush happens off that path.
 *
 * Pre-unification adaptive counts migrate in from the old
 * plain-JSON key on read (see migrateLegacyAdaptiveFeedback);
 * callers that must not use personal data (PIN-locked /
 * verify-email) simply never call these functions.
 */
import { alwaysScopedKey, scopedKey, type DataScope } from './dataStores';
import { createEncryptedObjectStore } from './encryptedObjectStore';
import type { PendingSyncOp } from './checkinStorage';
import {
  detectCopingConflicts,
  dropPreWipeCopingEntries,
  emptyCopingFeedbackState,
  mergeCopingEntries,
  mergeLegacyCounts,
  parseCopingConflicts,
  parseCopingEntries,
  parseCopingFeedbackState,
  sanitizeCopingEntry,
  sanitizeLegacyCounts,
  type CopingConflict,
  type CopingEntry,
  type CopingFeedbackState,
  type CopingKind,
  type CopingSource,
  type HelpfulAnswer,
  type LegacyCounts,
} from './copingEffectiveness';

export type { CopingConflict, CopingEntry, CopingFeedbackState, LegacyCounts };

export const copingFeedbackStorageKey = (scope: DataScope): string =>
  alwaysScopedKey('psw_coping_feedback', scope);

/**
 * Pre-unification adaptive feedback key (plain JSON counts,
 * guest copy unscoped, account copies suffixed). Read only by the
 * migration below; nothing writes it any more, and clearLocalData
 * removes it on wipe/logout like the old store did.
 */
export const legacyAdaptiveFeedbackStorageKey = (scope: DataScope): string =>
  scopedKey('psw_adaptive_feedback', scope);

const store = createEncryptedObjectStore<CopingFeedbackState>({
  keyId: 'coping-feedback-aes-gcm',
  storageKey: copingFeedbackStorageKey,
  storageKeyPrefix: 'psw_coping_feedback_',
  parse: parseCopingFeedbackState,
  empty: emptyCopingFeedbackState,
  changedEvent: 'psw-coping-feedback-changed',
});

/* ------------------------------------------------------------------ */
/* Tombstone conflicts (#448)                                          */
/* ------------------------------------------------------------------ */

/**
 * Unresolved delete-vs-edit clashes, encrypted at rest in their own
 * account-scoped store (registry: copingConflicts, never exported —
 * a backup must not resurrect a clash prompt or the deleted rating
 * inside it; cleared on wipe, retained on logout like the ratings
 * themselves so signing back in can still ask). Guests never sync,
 * so guest scope never gains conflicts. Dismissing the prompt in
 * the UI changes nothing here: the record stays until the user
 * explicitly restores or keeps the deletion.
 */
export const copingConflictsStorageKey = (scope: DataScope): string =>
  alwaysScopedKey('psw_coping_conflicts', scope);

const conflictStore = createEncryptedObjectStore<CopingConflict[]>({
  keyId: 'coping-conflicts-aes-gcm',
  storageKey: copingConflictsStorageKey,
  storageKeyPrefix: 'psw_coping_conflicts_',
  parse: parseCopingConflicts,
  empty: () => [],
  changedEvent: 'psw-coping-conflicts-changed',
});

/** Sync read; `pending` while the encrypted records decrypt. */
export const readCopingConflicts = (
  scope: DataScope,
): { conflicts: CopingConflict[]; pending: boolean } => {
  const { value, pending } = conflictStore.read(scope);
  return { conflicts: value, pending };
};

export const readCopingConflictsAsync = (
  scope: DataScope,
): Promise<CopingConflict[]> => conflictStore.readAsync(scope);

export const subscribeCopingConflicts = (onChange: () => void): (() => void) =>
  conflictStore.subscribe(onChange);

/**
 * Record newly detected clashes, merging with unresolved ones.
 * An already-recorded clash keeps its original detectedAt; a newer
 * edited copy replaces the snapshot. Returns the full list.
 */
export async function recordCopingConflicts(
  scope: DataScope,
  detected: readonly CopingConflict[],
): Promise<CopingConflict[]> {
  const existing = await conflictStore.readAsync(scope);
  const byId = new Map(existing.map((c) => [c.entry.id, c]));
  for (const conflict of detected) {
    const cur = byId.get(conflict.entry.id);
    byId.set(conflict.entry.id, {
      entry:
        cur && cur.entry.updatedAt > conflict.entry.updatedAt
          ? cur.entry
          : conflict.entry,
      deletedAt: Math.max(cur?.deletedAt ?? 0, conflict.deletedAt),
      detectedAt: cur?.detectedAt ?? conflict.detectedAt,
    });
  }
  const next = parseCopingConflicts([...byId.values()]);
  conflictStore.write(next, scope);
  await conflictStore.flush(scope);
  return next;
}

/** Drop conflict records (resolved elsewhere / no longer clashing). */
export async function pruneCopingConflicts(
  scope: DataScope,
  keepIds: ReadonlySet<string>,
): Promise<void> {
  const existing = await conflictStore.readAsync(scope);
  const next = existing.filter((c) => keepIds.has(c.entry.id));
  if (next.length === existing.length) return;
  conflictStore.write(next, scope);
  await conflictStore.flush(scope);
}

export type CopingConflictChoice = 'restore' | 'keep-deletion';

/**
 * Apply the user's explicit choice for one clash, exactly once:
 * - restore: the entry returns with a fresh updatedAt (after the
 *   tombstone, so sync clears the tombstone on every device) and
 *   a cloud replace is queued for signed-in scopes.
 * - keep-deletion: the snapshot is discarded and a cloud delete is
 *   queued, refreshing the tombstone so stale copies stay deleted.
 * Either way the conflict record is removed. Returns false when no
 * such conflict exists (already resolved), changing nothing.
 */
export async function resolveCopingConflict(
  scope: DataScope,
  entryId: string,
  choice: CopingConflictChoice,
): Promise<boolean> {
  const conflicts = await conflictStore.readAsync(scope);
  const conflict = conflicts.find((c) => c.entry.id === entryId);
  if (!conflict) return false;
  if (choice === 'restore') {
    const restored: CopingEntry = {
      ...conflict.entry,
      updatedAt: Math.max(Date.now(), conflict.deletedAt + 1),
    };
    const state = await readCopingFeedbackStateAsync(scope);
    store.write(
      {
        version: 2,
        entries: parseCopingEntries([
          restored,
          ...state.entries.filter((e) => e.id !== entryId),
        ]),
        legacyCounts: state.legacyCounts,
      },
      scope,
    );
    await store.flush(scope);
    if (scope) {
      // Awaited (failures caught): an explicit user choice should
      // be queued before we report it done; the local write above
      // is already the save if the cloud is unreachable.
      await queueCopingOps(scope, [
        {
          collection: COPING_FEEDBACK_COLLECTION,
          docId: entryId,
          kind: 'replace',
          data: restored as unknown as Record<string, unknown>,
        },
      ]).catch(() => undefined);
    }
  } else if (scope) {
    await queueCopingOps(scope, [
      {
        collection: COPING_FEEDBACK_COLLECTION,
        docId: entryId,
        kind: 'delete',
      },
    ]).catch(() => undefined);
  }
  conflictStore.write(
    conflicts.filter((c) => c.entry.id !== entryId),
    scope,
  );
  await conflictStore.flush(scope);
  return true;
}

/* ------------------------------------------------------------------ */
/* Legacy adaptive-counts migration                                    */
/* ------------------------------------------------------------------ */

/**
 * Legacy raw value already attempted per scope this session, so a
 * corrupt value or a failed encrypted write is not retried on
 * every read (the merged counts are in memory either way). A
 * changed legacy value is attempted again; a fresh page load
 * retries from scratch. Cleared with the cache (wipe/tests).
 */
const migrationAttempted = new Map<string, string>();
const migrationInFlight = new Map<string, Promise<void>>();
const scopeCacheKey = (scope: DataScope): string => scope ?? 'guest';

function readLegacyRaw(scope: DataScope): string | null {
  try {
    return localStorage.getItem(legacyAdaptiveFeedbackStorageKey(scope));
  } catch {
    return null;
  }
}

async function runLegacyMigration(
  scope: DataScope,
  raw: string,
): Promise<void> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return; // Corrupt legacy JSON: ignored, entries untouched.
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
  const counts = sanitizeLegacyCounts(parsed);
  const removeLegacy = () => {
    try {
      localStorage.removeItem(legacyAdaptiveFeedbackStorageKey(scope));
    } catch {
      /* storage unavailable */
    }
  };
  if (Object.keys(counts).length === 0) {
    removeLegacy(); // Nothing to migrate; drop the plain-JSON key.
    return;
  }
  // Never overwrite a stored value we cannot decrypt: if the
  // encrypted envelope is unreadable, leave both stores untouched
  // and let a later read retry.
  let rawBefore: string | null;
  try {
    rawBefore = localStorage.getItem(copingFeedbackStorageKey(scope));
  } catch {
    rawBefore = null;
  }
  if (rawBefore) {
    try {
      const envelope = JSON.parse(rawBefore) as { v?: number };
      if (envelope.v === 1 || envelope.v === 2) await store.decryptRaw(rawBefore);
    } catch {
      return;
    }
  }
  const state = await store.readAsync(scope);
  // A wipe/logout during the async steps removes the legacy key;
  // do not resurrect the counts it just cleared.
  if (readLegacyRaw(scope) !== raw) return;
  // Max-merge (not sum): re-running after a crash between the
  // encrypted write and the legacy delete cannot double-count.
  // Counts become a legacyCounts block, never fabricated entries.
  store.write(
    {
      version: 2,
      entries: state.entries,
      legacyCounts: mergeLegacyCounts(state.legacyCounts, counts),
    },
    scope,
  );
  await store.flush(scope);
  // Delete the plain-JSON key only once the encrypted write has
  // actually landed (a fresh envelope on disk). If persistence
  // failed the counts live in memory for this session and the
  // legacy key stays for a retry next load.
  let rawAfter: string | null;
  try {
    rawAfter = localStorage.getItem(copingFeedbackStorageKey(scope));
  } catch {
    rawAfter = null;
  }
  if (rawAfter && rawAfter !== rawBefore) removeLegacy();
}

/**
 * Migrate legacy adaptive counts for a scope into the encrypted
 * store, at most once per distinct legacy value per session.
 * Fire-and-forget safe: failures leave both stores as they were.
 */
export function migrateLegacyAdaptiveFeedback(scope: DataScope): Promise<void> {
  const raw = readLegacyRaw(scope);
  if (raw === null) return Promise.resolve();
  const cacheKey = scopeCacheKey(scope);
  const inFlight = migrationInFlight.get(cacheKey);
  if (inFlight) return inFlight;
  if (migrationAttempted.get(cacheKey) === raw) return Promise.resolve();
  migrationAttempted.set(cacheKey, raw);
  const job = runLegacyMigration(scope, raw).catch(() => {
    /* leave both stores untouched; retried next session */
  });
  migrationInFlight.set(cacheKey, job);
  void job.finally(() => {
    if (migrationInFlight.get(cacheKey) === job) {
      migrationInFlight.delete(cacheKey);
    }
  });
  return job;
}

/* ------------------------------------------------------------------ */
/* Reads / writes                                                      */
/* ------------------------------------------------------------------ */

/**
 * Sync read; `pending` while encrypted entries are decrypting.
 * Kicks off the legacy-counts migration for this scope if the old
 * plain-JSON key is still around (the changed event fires when it
 * lands, so subscribers re-read).
 */
export const readCopingFeedbackState = (
  scope: DataScope,
): { state: CopingFeedbackState; pending: boolean } => {
  void migrateLegacyAdaptiveFeedback(scope);
  const { value, pending } = store.read(scope);
  return { state: value, pending };
};

/** Sync entries read (dashboard); see readCopingFeedbackState. */
export const readCopingFeedback = (
  scope: DataScope,
): { entries: CopingEntry[]; legacyCounts: LegacyCounts; pending: boolean } => {
  const { state, pending } = readCopingFeedbackState(scope);
  return { entries: state.entries, legacyCounts: state.legacyCounts, pending };
};

/** Async read that waits for decryption + legacy migration. */
export const readCopingFeedbackStateAsync = async (
  scope: DataScope,
): Promise<CopingFeedbackState> => {
  await migrateLegacyAdaptiveFeedback(scope);
  return store.readAsync(scope);
};

/** Async entries read (export/import/append). */
export const readCopingFeedbackAsync = async (
  scope: DataScope,
): Promise<CopingEntry[]> =>
  (await readCopingFeedbackStateAsync(scope)).entries;

export const writeCopingFeedbackState = (
  state: CopingFeedbackState,
  scope: DataScope,
): void => store.write(parseCopingFeedbackState(state), scope);

/**
 * Replace the entries, keeping the legacy counts already in the
 * store unless replacements are passed. Callers replacing from an
 * async read (import, sync merge) pass the merged counts
 * explicitly so a not-yet-hydrated cache cannot drop them.
 */
export const writeCopingFeedback = (
  entries: CopingEntry[],
  scope: DataScope,
  legacyCounts?: LegacyCounts,
): void => {
  const current = store.read(scope).value;
  store.write(
    {
      version: 2,
      entries: parseCopingEntries(entries),
      legacyCounts: legacyCounts ?? current.legacyCounts,
    },
    scope,
  );
};

export const removeCopingFeedback = (scope: DataScope): void => {
  migrationAttempted.delete(scopeCacheKey(scope));
  store.remove(scope);
  conflictStore.remove(scope);
};

export const flushCopingFeedbackWrites = (scope: DataScope): Promise<void> =>
  store.flush(scope);

export const decryptCopingFeedback = (
  raw: string,
): Promise<CopingFeedbackState> => store.decryptRaw(raw);

export const clearCopingFeedbackCache = (scope: DataScope): void => {
  migrationAttempted.delete(scopeCacheKey(scope));
  store.clearCache(scope);
  conflictStore.clearCache(scope);
};

export const subscribeCopingFeedback = (onChange: () => void): (() => void) =>
  store.subscribe(onChange);

export interface NewCopingEntry {
  techniqueId: string;
  kind: CopingKind;
  distressBefore: number | null;
  distressAfter: number | null;
  helpful: HelpfulAnswer | null;
  /** Defaults to 'practice'. */
  source?: CopingSource;
}

function newEntryId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `coping-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

/**
 * Append one entry. Awaits hydration (and legacy
 * migration) first: appending to the empty
 * placeholder served while decryption is pending would overwrite
 * the stored entries. Signed-in scopes queue a cloud replace
 * (fire-and-forget; the local encrypted write is the save, sync
 * retries from the queue). Guests never queue. Returns the saved
 * entry, or null if invalid.
 */
export async function addCopingEntry(
  scope: DataScope,
  input: NewCopingEntry,
): Promise<CopingEntry | null> {
  const now = Date.now();
  const entry = sanitizeCopingEntry({
    ...input,
    id: newEntryId(),
    createdAt: now,
    updatedAt: now,
  });
  if (!entry) return null;
  const state = await readCopingFeedbackStateAsync(scope);
  store.write(
    {
      version: 2,
      entries: parseCopingEntries([entry, ...state.entries]),
      legacyCounts: state.legacyCounts,
    },
    scope,
  );
  await store.flush(scope);
  if (scope) {
    void queueCopingOps(scope, [
      {
        collection: COPING_FEEDBACK_COLLECTION,
        docId: entry.id,
        kind: 'replace',
        data: entry as unknown as Record<string, unknown>,
      },
    ]).catch(() => undefined);
  }
  return entry;
}

/**
 * Delete one entry by id (after hydration, like add). Signed-in
 * scopes queue a cloud delete + tombstone so a stale copy on
 * another device cannot resurrect it; guests stay local.
 */
export async function deleteCopingEntry(
  scope: DataScope,
  id: string,
): Promise<void> {
  const state = await readCopingFeedbackStateAsync(scope);
  store.write(
    {
      version: 2,
      entries: state.entries.filter((e) => e.id !== id),
      legacyCounts: state.legacyCounts,
    },
    scope,
  );
  await store.flush(scope);
  if (scope) {
    void queueCopingOps(scope, [
      { collection: COPING_FEEDBACK_COLLECTION, docId: id, kind: 'delete' },
    ]).catch(() => undefined);
  }
}

/* ------------------------------------------------------------------ */
/* Cloud sync (signed-in only; guests never leave the device)          */
/* ------------------------------------------------------------------ */

export const COPING_FEEDBACK_COLLECTION = 'copingFeedback';
const DELETED_COPING_DOC = 'deletedCopingFeedback';

type SyncOp = Omit<PendingSyncOp, 'id' | 'queuedAt' | 'attempts' | 'nonce'>;

async function writeOpToCloud(uid: string, op: PendingSyncOp): Promise<void> {
  const db = await import('./db');
  if (op.kind === 'delete') await db.deleteItem(uid, op.collection, op.docId);
  else if (op.kind === 'replace') {
    await db.replaceUserDoc(uid, op.collection, op.docId, op.data ?? {});
  } else await db.setUserDoc(uid, op.collection, op.docId, op.data ?? {});
}

/**
 * Enqueue ops (coalesced per document by the shared pending-sync
 * queue), maintain delete tombstones, then try to flush
 * immediately. Failures stay queued for mount/reconnect retry —
 * local data is already saved either way.
 */
const queueChains = new Map<string, Promise<number>>();

export function queueCopingOps(uid: string, ops: SyncOp[]): Promise<number> {
  // Serialize: rapid writes (add → delete) each enqueue
  // fire-and-forget; unserialized read-modify-write of the queue
  // would let an earlier replace overwrite a later delete.
  const chain = (queueChains.get(uid) ?? Promise.resolve(0)).then(() =>
    queueCopingOpsInner(uid, ops),
  );
  queueChains.set(uid, chain);
  return chain;
}

async function queueCopingOpsInner(
  uid: string,
  ops: SyncOp[],
): Promise<number> {
  const { enqueuePendingSync, mutatePendingSync, processPendingSync } =
    await import('./checkinStorage');
  let tombstones: Record<string, number> | null = null;
  await mutatePendingSync(uid, (state) => {
    const next = { ...(state.deletedCopingIds ?? {}) };
    let changed = false;
    for (const op of ops) {
      if (op.collection !== COPING_FEEDBACK_COLLECTION) continue;
      if (op.kind === 'delete') {
        next[op.docId] = Date.now();
        changed = true;
      } else {
        const updatedAt =
          typeof op.data?.updatedAt === 'number' ? op.data.updatedAt : 0;
        if (next[op.docId] !== undefined && updatedAt > next[op.docId]) {
          delete next[op.docId];
          changed = true;
        }
      }
    }
    if (changed) {
      state.deletedCopingIds = next;
      tombstones = next;
    }
  });
  if (tombstones) {
    ops = [
      ...ops,
      {
        collection: 'settings',
        docId: DELETED_COPING_DOC,
        // Replace, not merge: pruned tombstone ids must actually
        // leave the cloud doc, not survive in the nested map.
        kind: 'replace',
        data: { ids: tombstones, updatedAt: Date.now() },
      },
    ];
  }
  await enqueuePendingSync(uid, ops);
  return processPendingSync(uid, (op) => writeOpToCloud(uid, op));
}

/** Flush the shared pending-sync queue (coping + check-in ops). */
export async function flushCopingSync(uid: string): Promise<number> {
  const { processPendingSync } = await import('./checkinStorage');
  return processPendingSync(uid, (op) => writeOpToCloud(uid, op));
}

const syncInFlight = new Map<string, Promise<CopingSyncResult>>();

export interface CopingSyncResult {
  /** Cloud fetch succeeded (false = offline / rules not published). */
  ok: boolean;
  /** Ops still queued after the attempt. */
  remaining: number;
  /** Ops parked after permanent cloud rejection (not retrying). */
  quarantined: number;
}

/**
 * Full signed-in sync: flush queued writes, pull the account's
 * copingFeedback, merge by id (newer wins, local wins ties, delete
 * tombstones win over stale copies), push anything the cloud is
 * missing, delete cloud overflow beyond the local cap, and save
 * the merged result (legacyCounts preserved) to the encrypted
 * local cache. Guest-scope rows are NEVER adopted into an account
 * (shared-device privacy); guest export/restore is the explicit
 * transfer path. Any failure (offline, permission-denied because
 * new rules are not published yet) leaves local data fully usable
 * and ops queued.
 */
export function syncCopingFeedbackWithCloud(
  uid: string,
): Promise<CopingSyncResult> {
  const existing = syncInFlight.get(uid);
  if (existing) return existing;
  const job = (async (): Promise<CopingSyncResult> => {
    const snapshot = await readCopingFeedbackStateAsync(uid);
    const { readPendingSync } = await import('./checkinStorage');
    const pending = await readPendingSync(uid);
    let tombstones: Record<string, number> = {
      ...(pending.deletedCopingIds ?? {}),
    };

    let cloudEntries: CopingEntry[] | null = null;
    let wipedAt = 0;
    try {
      const db = await import('./db');
      // Generation first: queued pre-wipe ops must be pruned by the
      // flush below, not pushed back into the wiped account.
      try {
        const pre = await db.getUserDoc<{ wipedAt?: number }>(
          uid,
          'settings',
          'dataTombstones',
        );
        if (typeof pre?.wipedAt === 'number' && pre.wipedAt > 0) {
          wipedAt = pre.wipedAt;
          const { rememberWipedAt } = await import('./checkinStorage');
          rememberWipedAt(uid, wipedAt);
        }
      } catch {
        /* flush + row guard below still apply */
      }
      await flushCopingSync(uid);
      const [rawEntries, remoteTombstones, dataTombstones] = await Promise.all([
        db.listUserDocs(uid, COPING_FEEDBACK_COLLECTION),
        db.getUserDoc<{ ids?: Record<string, number> }>(
          uid,
          'settings',
          DELETED_COPING_DOC,
        ),
        db.getUserDoc<{ wipedAt?: number }>(uid, 'settings', 'dataTombstones'),
      ]);
      cloudEntries = parseCopingEntries(rawEntries);
      if (typeof dataTombstones?.wipedAt === 'number') {
        wipedAt = dataTombstones.wipedAt;
      }
      for (const [id, at] of Object.entries(remoteTombstones?.ids ?? {})) {
        if (typeof at === 'number') {
          tombstones[id] = Math.max(tombstones[id] ?? 0, at);
        }
      }
    } catch {
      /* offline / rules unpublished: local + queue carry on */
    }

    if (cloudEntries === null) {
      // Pull failed: queue NO diff ops and never rewrite the remote
      // tombstone doc from local state alone. Pushing local rows /
      // local-only tombstones now could resurrect ratings deleted
      // (or wiped) on another device, because the next sync flushes
      // the queue before it pulls. Already-queued add/delete ops
      // stay queued; the next successful pull merges and diffs.
      const pendingNow = await readPendingSync(uid);
      return {
        ok: false,
        remaining: pendingNow.queue.length,
        quarantined: pendingNow.deadLetter?.length ?? 0,
      };
    }

    // Race guard: re-read local state + tombstones after the pull.
    // Anything added/deleted while sync was awaiting must win over
    // the snapshot taken at sync start. Entries present in the
    // snapshot but gone from fresh state were deleted during the
    // pull: tombstone them and filter their cloud copies out so
    // they cannot resurrect.
    const [fresh, pendingNow] = await Promise.all([
      readCopingFeedbackStateAsync(uid),
      readPendingSync(uid),
    ]);
    for (const [id, at] of Object.entries(pendingNow.deletedCopingIds ?? {})) {
      tombstones[id] = Math.max(tombstones[id] ?? 0, at);
    }
    const freshIds = new Set(fresh.entries.map((e) => e.id));
    const deletedDuringPull = new Set(
      snapshot.entries.filter((e) => !freshIds.has(e.id)).map((e) => e.id),
    );
    for (const id of deletedDuringPull) {
      tombstones[id] = Math.max(tombstones[id] ?? 0, Date.now());
    }
    const cloudAll = cloudEntries;
    if (cloudEntries) {
      cloudEntries = cloudEntries.filter((e) => !deletedDuringPull.has(e.id));
    }
    // Wipe guard only when the pull succeeded: offline, "not in
    // cloud" proves nothing and local rows must carry on.
    const guarded =
      cloudEntries !== null
        ? dropPreWipeCopingEntries(
            fresh.entries,
            new Set(cloudEntries.map((e) => e.id)),
            wipedAt,
          )
        : fresh.entries;
    // #448: an entry edited after its delete tombstone is a clash,
    // not a silent restore. Hold it out of the merged set (and out
    // of the cloud-delete diff below), keep its tombstone, and
    // record it for the user's explicit choice. Postponing the
    // prompt changes nothing: the record and tombstone persist.
    const conflicts = detectCopingConflicts(
      guarded,
      cloudEntries ?? [],
      tombstones,
    );
    const conflictIds = new Set(conflicts.map((c) => c.entry.id));
    const merged = mergeCopingEntries(
      guarded,
      cloudEntries ?? [],
      tombstones,
    ).filter((e) => !conflictIds.has(e.id));
    // Surviving entries clear their (older) tombstone. Conflict
    // tombstones stay until the user chooses.
    for (const entry of merged) delete tombstones[entry.id];
    if (conflicts.length) {
      await recordCopingConflicts(uid, conflicts);
    }
    // A clash resolved on another device must not keep prompting
    // here: restored there = entry live in the merged set;
    // kept-deleted there = tombstone refreshed past the recorded
    // deletion with no cloud copy left. Anything else stays
    // unresolved (the snapshot may be the only copy left).
    const liveIds = new Set(merged.map((e) => e.id));
    const cloudIds = new Set((cloudEntries ?? []).map((e) => e.id));
    const stillClashing = new Set(conflictIds);
    for (const prior of await readCopingConflictsAsync(uid)) {
      const id = prior.entry.id;
      if (liveIds.has(id)) continue;
      if ((tombstones[id] ?? 0) > prior.deletedAt && !cloudIds.has(id)) {
        continue;
      }
      stillClashing.add(id);
    }
    await pruneCopingConflicts(uid, stillClashing);

    // Preserve legacyCounts and the rest of the v2 state shape.
    writeCopingFeedbackState(
      { version: 2, entries: merged, legacyCounts: fresh.legacyCounts },
      uid,
    );
    await flushCopingFeedbackWrites(uid);

    const ops: SyncOp[] = [];
    const cloudById = new Map((cloudEntries ?? []).map((e) => [e.id, e]));
    for (const entry of merged) {
      const cloud = cloudById.get(entry.id);
      if (!cloud || JSON.stringify(cloud) !== JSON.stringify(entry)) {
        ops.push({
          collection: COPING_FEEDBACK_COLLECTION,
          docId: entry.id,
          kind: 'replace',
          data: entry as unknown as Record<string, unknown>,
        });
      }
    }
    if (cloudAll) {
      const mergedIds = new Set(merged.map((e) => e.id));
      for (const entry of cloudAll) {
        // Never delete the cloud copy of an unresolved clash: the
        // user may still choose to restore it (#448).
        if (!mergedIds.has(entry.id) && !conflictIds.has(entry.id)) {
          ops.push({
            collection: COPING_FEEDBACK_COLLECTION,
            docId: entry.id,
            kind: 'delete',
          });
        }
      }
    }
    const { mutatePendingSync } = await import('./checkinStorage');
    await mutatePendingSync(uid, (state) => {
      // Merge with tombstones recorded during the sync instead of
      // overwriting them with this sync's snapshot.
      const mergedTombstones = { ...tombstones };
      for (const [id, at] of Object.entries(state.deletedCopingIds ?? {})) {
        mergedTombstones[id] = Math.max(mergedTombstones[id] ?? 0, at);
      }
      for (const entry of merged) {
        if ((mergedTombstones[entry.id] ?? 0) < entry.updatedAt) {
          delete mergedTombstones[entry.id];
        }
      }
      state.deletedCopingIds = mergedTombstones;
      tombstones = mergedTombstones;
    });
    ops.push({
      collection: 'settings',
      docId: DELETED_COPING_DOC,
      kind: 'replace',
      data: { ids: tombstones, updatedAt: Date.now() },
    });
    const remaining = await queueCopingOps(uid, ops);
    const quarantined = (await readPendingSync(uid)).deadLetter?.length ?? 0;
    return { ok: cloudEntries !== null, remaining, quarantined };
  })();
  syncInFlight.set(uid, job);
  void job.finally(() => {
    if (syncInFlight.get(uid) === job) syncInFlight.delete(uid);
  });
  return job;
}
