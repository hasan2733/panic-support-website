/**
 * Local daily check-in storage, encrypted at rest.
 *
 * Check-ins hold health data (anxiety/panic fields, free-text notes), so the
 * local copy is AES-GCM encrypted with a non-extractable WebCrypto key held
 * in IndexedDB — the same pattern as trustedContacts.ts/supportMessages.ts.
 * The storage keys are unchanged (`psw_daily_checkins_<uid|guest>`); only
 * the stored value changes from a clear-text JSON array to an encrypted
 * envelope. Pre-encryption clear-text entries are read once on load and
 * re-saved encrypted, so existing users lose nothing. Firestore sync is
 * untouched: encryption is local-at-rest only.
 *
 * If WebCrypto/IndexedDB is unavailable, check-ins are kept in memory for
 * the session only — never written back in clear text. A corrupt or
 * undecryptable cache does not crash the app and is left in place (not
 * silently wiped); the in-memory copy is used instead.
 */
import { checkinStorageKey, type DailyCheckIn } from './checkin';
import { registerEncryptionKeyReset } from './encryptionKeys';

const KEY_DB_NAME = 'psw-secure-storage';
const KEY_STORE_NAME = 'keys';
const KEY_ID = 'daily-checkins-aes-gcm';

// `persisted` distinguishes entries that reached encrypted storage from
// memory-only ones (encryption unavailable): after the stored value is
// cleared (e.g. Settings delete-data), persisted entries must not
// resurrect from memory, while memory-only entries are all the user has.
const memoryCache = new Map<
  string,
  { entries: DailyCheckIn[]; persisted: boolean }
>();

const memoryEntries = (cacheKey: string): DailyCheckIn[] =>
  memoryCache.get(cacheKey)?.entries ?? [];

/**
 * Per-scope write generation, bumped by clearCheckInCache (wipe /
 * logout). Async writes capture it before encrypting and drop their
 * setItem if it changed meanwhile, so a write started before a wipe
 * cannot land after it and resurrect deleted data. A queue flush
 * likewise aborts instead of writing to Firestore post-wipe.
 */
const writeGenerations = new Map<string, number>();
const generationOf = (cacheKey: string): number =>
  writeGenerations.get(cacheKey) ?? 0;

function isCheckInArray(value: unknown): value is DailyCheckIn[] {
  return (
    Array.isArray(value) &&
    value.every((c) =>
      Boolean(
        c &&
        typeof c === 'object' &&
        typeof (c as DailyCheckIn).date === 'string',
      ),
    )
  );
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function openKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(KEY_DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(KEY_STORE_NAME)) {
        request.result.createObjectStore(KEY_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

let keyPromise: Promise<CryptoKey> | null = null;
registerEncryptionKeyReset(KEY_ID, () => {
  keyPromise = null;
});

function getEncryptionKey(): Promise<CryptoKey> {
  if (!keyPromise) {
    keyPromise = (async () => {
      const db = await openKeyDb();
      try {
        const existing = await idbRequest<CryptoKey | undefined>(
          db
            .transaction(KEY_STORE_NAME, 'readonly')
            .objectStore(KEY_STORE_NAME)
            .get(KEY_ID),
        );
        if (existing) return existing;
        const key = await crypto.subtle.generateKey(
          { name: 'AES-GCM', length: 256 },
          false,
          ['encrypt', 'decrypt'],
        );
        await idbRequest(
          db
            .transaction(KEY_STORE_NAME, 'readwrite')
            .objectStore(KEY_STORE_NAME)
            .put(key, KEY_ID),
        );
        return key;
      } finally {
        db.close();
      }
    })();
    // Allow a later retry if IndexedDB/WebCrypto was temporarily unavailable.
    keyPromise.catch(() => {
      keyPromise = null;
    });
  }
  return keyPromise;
}

async function encryptCheckIns(entries: DailyCheckIn[]): Promise<string> {
  const key = await getEncryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(entries));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plaintext,
  );
  return JSON.stringify({
    v: 1,
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(ciphertext)),
  });
}

export async function decryptCheckIns(raw: string): Promise<DailyCheckIn[]> {
  const parsed = JSON.parse(raw) as { v?: number; iv?: string; data?: string };
  if (parsed.v !== 1 || !parsed.iv || !parsed.data) {
    throw new Error('unrecognised check-in cache format');
  }
  const key = await getEncryptionKey();
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(parsed.iv) },
    key,
    base64ToBytes(parsed.data),
  );
  const entries = JSON.parse(new TextDecoder().decode(plaintext)) as unknown;
  if (!isCheckInArray(entries))
    throw new Error('decrypted check-in cache is not an entry list');
  return entries;
}

/**
 * Read this scope's local check-ins. Clear-text entries from before
 * encryption are migrated in place (re-saved encrypted under the same key);
 * the legacy unscoped key is removed, never merged into an account.
 */
export async function readLocalCheckIns(
  uid: string | null,
): Promise<DailyCheckIn[]> {
  const cacheKey = uid ?? 'guest';
  const generation = generationOf(cacheKey);
  try {
    localStorage.removeItem('psw_daily_checkins');
    localStorage.removeItem('psw_checkin_learned');
    const raw = localStorage.getItem(checkinStorageKey(uid));
    if (!raw) {
      const memory = memoryCache.get(cacheKey);
      return memory && !memory.persisted ? memory.entries : [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (isCheckInArray(parsed)) {
      // One-time migration: pre-encryption clear-text cache. Keep the
      // entries, re-store them encrypted under the same key.
      memoryCache.set(cacheKey, { entries: parsed, persisted: false });
      await writeLocalCheckIns(uid, parsed, generation);
      return parsed;
    }
    const entries = await decryptCheckIns(raw);
    memoryCache.set(cacheKey, { entries, persisted: true });
    return entries;
  } catch {
    // Corrupt/undecryptable cache or storage blocked: do not crash and do
    // not wipe the stored bytes; fall back to the in-memory copy.
    return memoryEntries(cacheKey);
  }
}

export async function writeLocalCheckIns(
  uid: string | null,
  entries: DailyCheckIn[],
  expectedGeneration?: number,
): Promise<void> {
  const cacheKey = uid ?? 'guest';
  const generation = expectedGeneration ?? generationOf(cacheKey);
  if (generationOf(cacheKey) !== generation) return; // wiped meanwhile
  memoryCache.set(cacheKey, { entries, persisted: false });
  try {
    const encrypted = await encryptCheckIns(entries);
    if (generationOf(cacheKey) !== generation) return; // wiped meanwhile
    localStorage.setItem(checkinStorageKey(uid), encrypted);
    memoryCache.set(cacheKey, { entries, persisted: true });
  } catch {
    // No secure storage available (or quota/blocked): keep check-ins in
    // memory only rather than falling back to clear-text persistence. Any
    // previously stored value is left untouched, not silently wiped.
  }
}

/* ------------------------------------------------------------------ */
/* Cache clearing, pending-sync queue, delete tombstones               */
/* ------------------------------------------------------------------ */

/**
 * Forget the in-memory copy for a scope (wipe / delete-account /
 * logout). Without this, entries removed from storage resurrect from
 * RAM on the next read.
 */
export function clearCheckInCache(uid: string | null): void {
  const cacheKey = uid ?? 'guest';
  writeGenerations.set(cacheKey, generationOf(cacheKey) + 1);
  memoryCache.delete(cacheKey);
  syncMemoryCache.delete(cacheKey);
  // Next flush refetches the wipe generation from the cloud; a
  // stale cached generation must not outlive the scope clear.
  if (uid) tombstoneCache.delete(uid);
}

/**
 * One queued cloud write. Check-in saves/deletes and their linked
 * episode/sleep/mood writes are queued (encrypted, account-scoped)
 * whenever the cloud write fails, and retried on mount, on reconnect
 * and with backoff — "cloud sync will retry later" is now true.
 * Order is preserved; a later write to the same document replaces an
 * earlier queued one, and a delete cancels a queued upsert.
 */
export interface PendingSyncOp {
  id: string;
  collection: string;
  docId: string;
  kind: 'upsert' | 'replace' | 'delete';
  data?: Record<string, unknown>;
  queuedAt: number;
  attempts: number;
  /** Per-enqueue identity: a coalesced newer write to the same doc
   *  keeps the id but gets a fresh nonce, so a flush can tell it
   *  apart from the snapshot entry it replaced (P0-1). */
  nonce?: string;
}

export interface PendingSyncState {
  queue: PendingSyncOp[];
  /** date → deletedAt: check-ins deleted locally, not yet confirmed
   *  gone from the cloud. Prevents resurrection from a stale cloud
   *  or local copy while the delete is still retrying. */
  deletedCheckinDates: Record<string, number>;
  /** routineItemId → deletedAt: medicine/routine tombstones, same
   *  purpose as deletedCheckinDates (lib/routine.ts). */
  deletedRoutineIds?: Record<string, number>;
  /** copingEntryId → deletedAt: coping-feedback tombstones
   *  (lib/copingFeedback.ts), same purpose as deletedRoutineIds. */
  deletedCopingIds?: Record<string, number>;
  /** Ops the server permanently rejected (rules/shape), moved aside
   *  so one poisoned op cannot block the whole queue forever. The
   *  payload is kept (same encrypted file, wiped with it) and the UI
   *  surfaces the count honestly. Capped, oldest dropped. */
  deadLetter?: DeadLetterOp[];
}

export interface DeadLetterOp {
  id: string;
  collection: string;
  docId: string;
  kind: PendingSyncOp['kind'];
  data?: Record<string, unknown>;
  code: string;
  droppedAt: number;
}

const emptySyncState = (): PendingSyncState => ({
  queue: [],
  deletedCheckinDates: {},
});

const syncStorageKey = (uid: string | null) =>
  `psw_pending_sync_${uid ?? 'guest'}`;

const syncMemoryCache = new Map<string, PendingSyncState>();

async function encryptJson(value: unknown): Promise<string> {
  const key = await getEncryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(JSON.stringify(value)),
  );
  return JSON.stringify({
    v: 1,
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(ciphertext)),
  });
}

async function decryptJson(raw: string): Promise<unknown> {
  const parsed = JSON.parse(raw) as { v?: number; iv?: string; data?: string };
  if (parsed.v !== 1 || !parsed.iv || !parsed.data) {
    throw new Error('unrecognised encrypted cache format');
  }
  const key = await getEncryptionKey();
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(parsed.iv) },
    key,
    base64ToBytes(parsed.data),
  );
  return JSON.parse(new TextDecoder().decode(plaintext)) as unknown;
}

function isSyncState(value: unknown): value is PendingSyncState {
  return Boolean(
    value &&
    typeof value === 'object' &&
    Array.isArray((value as PendingSyncState).queue) &&
    typeof (value as PendingSyncState).deletedCheckinDates === 'object',
  );
}

const cloneSyncState = (state: PendingSyncState): PendingSyncState =>
  JSON.parse(JSON.stringify(state)) as PendingSyncState;

async function readPendingSyncRaw(
  uid: string | null,
): Promise<PendingSyncState> {
  const cacheKey = uid ?? 'guest';
  try {
    const raw = localStorage.getItem(syncStorageKey(uid));
    if (!raw)
      return cloneSyncState(syncMemoryCache.get(cacheKey) ?? emptySyncState());
    const parsed = await decryptJson(raw);
    if (isSyncState(parsed)) {
      syncMemoryCache.set(cacheKey, cloneSyncState(parsed));
      return cloneSyncState(parsed);
    }
  } catch {
    /* fall through to memory copy */
  }
  return cloneSyncState(syncMemoryCache.get(cacheKey) ?? emptySyncState());
}

export async function readPendingSync(
  uid: string | null,
): Promise<PendingSyncState> {
  return readPendingSyncRaw(uid);
}

async function writePendingSyncRaw(
  uid: string | null,
  state: PendingSyncState,
  expectedGeneration?: number,
): Promise<void> {
  const cacheKey = uid ?? 'guest';
  const generation = expectedGeneration ?? generationOf(cacheKey);
  if (generationOf(cacheKey) !== generation) return; // wiped meanwhile
  // Cap coping tombstones to the newest ~2000 so a long-lived
  // account's queue file cannot grow without bound; dropping the
  // oldest only weakens the no-resurrection guard for those ids.
  if (state.deletedCopingIds) {
    const ids = Object.entries(state.deletedCopingIds);
    if (ids.length > 2000) {
      state = {
        ...state,
        deletedCopingIds: Object.fromEntries(
          ids.sort((a, b) => b[1] - a[1]).slice(0, 2000),
        ),
      };
    }
  }
  syncMemoryCache.set(cacheKey, cloneSyncState(state));
  try {
    if (
      state.queue.length === 0 &&
      Object.keys(state.deletedCheckinDates).length === 0 &&
      Object.keys(state.deletedRoutineIds ?? {}).length === 0 &&
      Object.keys(state.deletedCopingIds ?? {}).length === 0 &&
      (state.deadLetter?.length ?? 0) === 0
    ) {
      localStorage.removeItem(syncStorageKey(uid));
      return;
    }
    const encrypted = await encryptJson(state);
    if (generationOf(cacheKey) !== generation) return; // wiped meanwhile
    localStorage.setItem(syncStorageKey(uid), encrypted);
  } catch {
    /* memory-only queue for this session */
  }
}

/**
 * One serialised chain per scope for every pending-sync
 * read-modify-write (enqueue, tombstone record/clear, routine
 * tombstones, flush snapshot/final merge). Decryption is async, so
 * unserialised writers each read the same base and the later write
 * silently dropped the other's ops (P0-1). The lock is never held
 * across a cloud write, so enqueue-during-flush still works.
 */
const pendingSyncChains = new Map<string, Promise<unknown>>();

export function withPendingSyncLock<T>(
  uid: string | null,
  fn: () => Promise<T>,
): Promise<T> {
  const cacheKey = uid ?? 'guest';
  const run = (pendingSyncChains.get(cacheKey) ?? Promise.resolve()).then(
    fn,
    fn,
  );
  pendingSyncChains.set(
    cacheKey,
    run.catch(() => undefined),
  );
  return run;
}

/** Serialised read-modify-write of the pending-sync state. */
export function mutatePendingSync(
  uid: string | null,
  mutator: (state: PendingSyncState) => void,
): Promise<PendingSyncState> {
  return withPendingSyncLock(uid, async () => {
    const generation = generationOf(uid ?? 'guest');
    const state = await readPendingSyncRaw(uid);
    mutator(state);
    await writePendingSyncRaw(uid, state, generation);
    return cloneSyncState(state);
  });
}

export async function writePendingSync(
  uid: string | null,
  state: PendingSyncState,
  expectedGeneration?: number,
): Promise<void> {
  await withPendingSyncLock(uid, () =>
    writePendingSyncRaw(uid, state, expectedGeneration),
  );
}

let nonceCounter = 0;
const nextNonce = (): string =>
  `${Date.now().toString(36)}-${(nonceCounter += 1).toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;

/** Enqueue ops, coalescing writes to the same document. */
export async function enqueuePendingSync(
  uid: string | null,
  ops: Omit<PendingSyncOp, 'id' | 'queuedAt' | 'attempts' | 'nonce'>[],
): Promise<PendingSyncState> {
  return mutatePendingSync(uid, (state) => {
    const now = Date.now();
    for (const op of ops) {
      const id = `${op.collection}/${op.docId}`;
      state.queue = state.queue.filter((q) => q.id !== id);
      // A fresh write to the same doc supersedes its dead-letter entry.
      if (state.deadLetter)
        state.deadLetter = state.deadLetter.filter((d) => d.id !== id);
      state.queue.push({
        ...op,
        id,
        queuedAt: now,
        attempts: 0,
        nonce: nextNonce(),
      });
    }
  });
}

export interface CheckinTombstones {
  deletedDates: Record<string, number>;
  /** settings/dataTombstones.wipedAt (delete-all generation), 0 if none. */
  wipedAt: number;
}

const tombstoneCache = new Map<
  string,
  { at: number; value: CheckinTombstones }
>();

/** Record a known wipe generation so queue flushes can prune. */
export function rememberWipedAt(uid: string, wipedAt: number): void {
  if (!wipedAt || wipedAt <= 0) return;
  const cached = tombstoneCache.get(uid);
  tombstoneCache.set(uid, {
    at: Date.now(),
    value: {
      deletedDates: cached?.value.deletedDates ?? {},
      wipedAt: Math.max(cached?.value.wipedAt ?? 0, wipedAt),
    },
  });
}

const TOMBSTONE_TTL_MS = 15000;

/**
 * Delete tombstones for merge surfaces: local pending deletes plus
 * the cloud deletedCheckins / dataTombstones docs. Best-effort —
 * offline surfaces still get the local tombstones.
 */
export async function readCheckinTombstones(
  uid: string | null,
  opts: { force?: boolean } = {},
): Promise<CheckinTombstones> {
  // Cached briefly: the queue flush calls this on every attempt and
  // a cloud read per flush widens races / costs reads. Mount
  // surfaces pass force for a fresh generation check.
  if (uid && !opts.force) {
    const cached = tombstoneCache.get(uid);
    if (cached && Date.now() - cached.at < TOMBSTONE_TTL_MS) {
      const pending = await readPendingSync(uid);
      return {
        deletedDates: {
          ...cached.value.deletedDates,
          ...pending.deletedCheckinDates,
        },
        wipedAt: cached.value.wipedAt,
      };
    }
  }
  const pending = await readPendingSync(uid);
  const deletedDates = { ...pending.deletedCheckinDates };
  // A failed/offline cloud read must not erase a known wipe
  // generation; only a successful read replaces it.
  let wipedAt = uid ? (tombstoneCache.get(uid)?.value.wipedAt ?? 0) : 0;
  if (uid) {
    try {
      const { getUserDoc } = await import('./db');
      // Firestore getDoc can hang while offline; tombstones are a
      // guard, never a blocker — cap the wait and fall back to local.
      const cloud = Promise.all([
        getUserDoc<{ dates?: Record<string, number> }>(
          uid,
          'settings',
          'deletedCheckins',
        ),
        getUserDoc<{ wipedAt?: number }>(uid, 'settings', 'dataTombstones'),
      ]);
      const [remote, tombstones] = await Promise.race([
        cloud,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('tombstone read timeout')), 4000),
        ),
      ]);
      for (const [d, at] of Object.entries(remote?.dates ?? {})) {
        if (typeof at === 'number')
          deletedDates[d] = Math.max(deletedDates[d] ?? 0, at);
      }
      wipedAt =
        typeof tombstones?.wipedAt === 'number' ? tombstones.wipedAt : 0;
    } catch {
      /* local tombstones still apply */
    }
  }
  const value = { deletedDates, wipedAt };
  if (uid) tombstoneCache.set(uid, { at: Date.now(), value });
  return value;
}

/** Firestore codes that will never succeed on retry as-is. */

export async function recordDeletedCheckinDate(
  uid: string | null,
  date: string,
  deletedAt = Date.now(),
): Promise<void> {
  await mutatePendingSync(uid, (state) => {
    state.deletedCheckinDates[date] = deletedAt;
  });
}

export async function clearDeletedCheckinDate(
  uid: string | null,
  date: string,
): Promise<void> {
  await mutatePendingSync(uid, (state) => {
    delete state.deletedCheckinDates[date];
  });
}

/**
 * Retry queued cloud writes in order. Stops at the first failure
 * (preserving order for same-document sequences) and keeps the rest
 * queued with an incremented attempt count. Returns how many ops
 * remain. The writer is injected so this stays testable and free of
 * a static Firestore import.
 */
const processInFlight = new Map<string, Promise<number>>();

export function processPendingSync(
  uid: string | null,
  write: (op: PendingSyncOp) => Promise<void>,
): Promise<number> {
  if (!uid) return Promise.resolve(0);
  // DailyCheckIn and routine sync can both trigger a flush; one
  // processor per account keeps queue state from racing.
  const existing = processInFlight.get(uid);
  if (existing) return existing;
  const job = processPendingSyncInner(uid, write);
  processInFlight.set(uid, job);
  void job.finally(() => {
    if (processInFlight.get(uid) === job) processInFlight.delete(uid);
  });
  return job;
}

const PERMANENT_CODES = new Set(['invalid-argument']);
/** permission-denied can be transient (verification/rules lag), so it
 *  only dead-letters after a few attempts; a shape error never will
 *  succeed and dead-letters at once. Network/offline errors never
 *  dead-letter, however long the device stays offline. */
const PERMISSION_DENIED_MAX_ATTEMPTS = 5;

function errorCode(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';
  return code.replace(/^firestore\//, '');
}

/** Tombstone/settings docs that must survive a wipe-generation prune. */
const WIPE_EXEMPT_DOCS = new Set([
  'settings/deletedCheckins',
  'settings/deletedEpisodes',
  'settings/deletedRoutine',
  'settings/deletedCopingFeedback',
  'settings/dataTombstones',
]);

/**
 * A queued write from before a delete-all wipe (on any device) must
 * never be flushed back into the wiped account (P0-2). Deletes and
 * the tombstone docs themselves are exempt — they only remove or
 * guard data. Only queuedAt decides: an explicit post-wipe restore
 * of an old backup legitimately re-queues old payloads, and the
 * import/migration paths gate pre-wipe data themselves.
 */
export function isPreWipeOp(op: PendingSyncOp, wipedAt: number): boolean {
  if (!wipedAt || wipedAt <= 0) return false;
  if (op.kind === 'delete') return false;
  if (WIPE_EXEMPT_DOCS.has(op.id)) return false;
  return op.queuedAt <= wipedAt;
}

async function processPendingSyncInner(
  uid: string,
  write: (op: PendingSyncOp) => Promise<void>,
): Promise<number> {
  const generation = generationOf(uid);
  // Wipe generation first, before any queued write reaches the
  // cloud: mount surfaces flush before their own tombstone load
  // resolves, so the flush itself must know the generation (P0-2).
  // readCheckinTombstones is cached (15s) and time-capped offline.
  let wipedAt = tombstoneCache.get(uid)?.value.wipedAt ?? 0;
  try {
    const tombstones = await readCheckinTombstones(uid);
    wipedAt = tombstones.wipedAt;
  } catch {
    /* cached generation still applies */
  }
  // Loop: ops enqueued while a flush was running (routine writes do
  // this) must not be overwritten by the flush's final queue write.
  for (let iteration = 0; iteration < 20; iteration += 1) {
    if (generationOf(uid) !== generation) return 0; // wiped mid-flush
    // Snapshot + prune under the lock; cloud writes happen outside
    // it so a concurrent enqueue is never blocked behind the network.
    const snapshot = await withPendingSyncLock(uid, async () => {
      const state = await readPendingSyncRaw(uid);
      const kept = state.queue.filter((op) => !isPreWipeOp(op, wipedAt));
      if (kept.length !== state.queue.length) {
        state.queue = kept;
        await writePendingSyncRaw(uid, state, generation);
      }
      return kept.map((op) => ({ ...op }));
    });
    if (snapshot.length === 0) return 0;
    const snapshotById = new Map(snapshot.map((op) => [op.id, op]));
    const remaining: PendingSyncOp[] = [];
    const newDeadLetter: DeadLetterOp[] = [];
    const confirmedCheckinDeletes: string[] = [];
    let failed = false;
    for (const op of snapshot) {
      if (failed) {
        remaining.push(op);
        continue;
      }
      if (generationOf(uid) !== generation) return 0; // wiped mid-flush
      try {
        await write(op);
        if (op.collection === 'dailyCheckins' && op.kind === 'delete') {
          confirmedCheckinDeletes.push(op.docId);
        }
      } catch (err) {
        const code = errorCode(err);
        const permanent =
          PERMANENT_CODES.has(code) ||
          (code === 'permission-denied' &&
            op.attempts + 1 >= PERMISSION_DENIED_MAX_ATTEMPTS);
        if (permanent) {
          newDeadLetter.push({
            id: op.id,
            collection: op.collection,
            docId: op.docId,
            kind: op.kind,
            data: op.data,
            code,
            droppedAt: Date.now(),
          });
          continue;
        }
        failed = true;
        remaining.push({ ...op, attempts: op.attempts + 1 });
      }
    }
    if (generationOf(uid) !== generation) return 0; // wiped mid-flush
    // Final merge under the lock. Anything in the latest queue that
    // is not the exact snapshot entry (different nonce, or a new id)
    // arrived during the flush — including a coalesced newer write
    // to a document already in the snapshot, which the old id-only
    // filter silently dropped (P0-1). Newer arrivals supersede the
    // snapshot's remaining/dead-letter outcome for the same doc.
    const result = await withPendingSyncLock(uid, async () => {
      const latest = await readPendingSyncRaw(uid);
      const arrived = latest.queue.filter((op) => {
        const snap = snapshotById.get(op.id);
        return (
          !snap || snap.nonce !== op.nonce || snap.queuedAt !== op.queuedAt
        );
      });
      const arrivedIds = new Set(arrived.map((op) => op.id));
      const keptRemaining = remaining.filter((op) => !arrivedIds.has(op.id));
      for (const date of confirmedCheckinDeletes) {
        // Only clear the tombstone if no newer write for that date
        // arrived during the flush (a recreation keeps its guard
        // until its own write confirms).
        if (!arrivedIds.has(`dailyCheckins/${date}`)) {
          delete latest.deletedCheckinDates[date];
        }
      }
      latest.deadLetter = [
        ...(latest.deadLetter ?? []).filter((d) => !arrivedIds.has(d.id)),
        ...newDeadLetter.filter((d) => !arrivedIds.has(d.id)),
      ].slice(-20);
      latest.queue = [...keptRemaining, ...arrived];
      await writePendingSyncRaw(uid, latest, generation);
      return { length: latest.queue.length, arrived: arrived.length };
    });
    if (failed || result.arrived === 0) return result.length;
  }
  // Continuous edits during flush: leave the rest queued for the
  // next retry instead of looping forever.
  return (await readPendingSyncRaw(uid)).queue.length;
}
