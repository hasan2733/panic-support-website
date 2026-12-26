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

async function decryptCheckIns(raw: string): Promise<DailyCheckIn[]> {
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
      await writeLocalCheckIns(uid, parsed);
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
): Promise<void> {
  const cacheKey = uid ?? 'guest';
  memoryCache.set(cacheKey, { entries, persisted: false });
  try {
    const encrypted = await encryptCheckIns(entries);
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
  memoryCache.delete(uid ?? 'guest');
  syncMemoryCache.delete(uid ?? 'guest');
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

export async function readPendingSync(
  uid: string | null,
): Promise<PendingSyncState> {
  const cacheKey = uid ?? 'guest';
  try {
    const raw = localStorage.getItem(syncStorageKey(uid));
    if (!raw) return syncMemoryCache.get(cacheKey) ?? emptySyncState();
    const parsed = await decryptJson(raw);
    if (isSyncState(parsed)) {
      syncMemoryCache.set(cacheKey, parsed);
      return parsed;
    }
  } catch {
    /* fall through to memory copy */
  }
  return syncMemoryCache.get(cacheKey) ?? emptySyncState();
}

export async function writePendingSync(
  uid: string | null,
  state: PendingSyncState,
): Promise<void> {
  const cacheKey = uid ?? 'guest';
  syncMemoryCache.set(cacheKey, state);
  try {
    if (
      state.queue.length === 0 &&
      Object.keys(state.deletedCheckinDates).length === 0 &&
      Object.keys(state.deletedRoutineIds ?? {}).length === 0
    ) {
      localStorage.removeItem(syncStorageKey(uid));
      return;
    }
    localStorage.setItem(syncStorageKey(uid), await encryptJson(state));
  } catch {
    /* memory-only queue for this session */
  }
}

/** Enqueue ops, coalescing writes to the same document. */
export async function enqueuePendingSync(
  uid: string | null,
  ops: Omit<PendingSyncOp, 'id' | 'queuedAt' | 'attempts'>[],
): Promise<PendingSyncState> {
  const state = await readPendingSync(uid);
  const now = Date.now();
  for (const op of ops) {
    const id = `${op.collection}/${op.docId}`;
    state.queue = state.queue.filter((q) => q.id !== id);
    state.queue.push({ ...op, id, queuedAt: now, attempts: 0 });
  }
  await writePendingSync(uid, state);
  return state;
}

export async function recordDeletedCheckinDate(
  uid: string | null,
  date: string,
  deletedAt = Date.now(),
): Promise<void> {
  const state = await readPendingSync(uid);
  state.deletedCheckinDates[date] = deletedAt;
  await writePendingSync(uid, state);
}

export async function clearDeletedCheckinDate(
  uid: string | null,
  date: string,
): Promise<void> {
  const state = await readPendingSync(uid);
  if (date in state.deletedCheckinDates) {
    delete state.deletedCheckinDates[date];
    await writePendingSync(uid, state);
  }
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

async function processPendingSyncInner(
  uid: string,
  write: (op: PendingSyncOp) => Promise<void>,
): Promise<number> {
  // Loop: ops enqueued while a flush was running (routine writes do
  // this) must not be overwritten by the flush's final queue write.
  for (;;) {
    const state = await readPendingSync(uid);
    if (state.queue.length === 0) return 0;
    const snapshotIds = new Set(state.queue.map((op) => op.id));
    const remaining: PendingSyncOp[] = [];
    let failed = false;
    for (const op of state.queue) {
      if (failed) {
        remaining.push(op);
        continue;
      }
      try {
        await write(op);
        if (op.collection === 'dailyCheckins' && op.kind === 'delete') {
          // Cloud confirmed the delete; the tombstone has done its job
          // locally. (The cloud tombstone doc still guards other devices.)
          delete state.deletedCheckinDates[op.docId];
        }
      } catch {
        failed = true;
        remaining.push({ ...op, attempts: op.attempts + 1 });
      }
    }
    const latest = await readPendingSync(uid);
    const arrivedDuringFlush = latest.queue.filter(
      (op) => !snapshotIds.has(op.id),
    );
    // Tombstones recorded during the flush win over our snapshot.
    state.deletedCheckinDates = {
      ...state.deletedCheckinDates,
      ...latest.deletedCheckinDates,
    };
    state.deletedRoutineIds = {
      ...(state.deletedRoutineIds ?? {}),
      ...(latest.deletedRoutineIds ?? {}),
    };
    state.queue = [...remaining, ...arrivedDuringFlush];
    await writePendingSync(uid, state);
    if (failed || arrivedDuringFlush.length === 0) return state.queue.length;
  }
}
