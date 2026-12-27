/**
 * Coping feedback — the single canonical "did this help?" store,
 * AES-GCM encrypted at rest, local-only.
 *
 * Holds before/after distress ratings + "was it helpful?" per
 * technique or meditation (lib/copingEffectiveness.ts), including
 * Panic Mode's adaptive helped/didn't-help taps (source
 * 'panic-adaptive', distress null) and any migrated legacy counts
 * from the pre-unification adaptive store. Deliberately NOT synced
 * to Firestore: guests and offline use need local-first storage,
 * and the export/import backup is the portability path. Registered
 * in dataStores (exportable, cleared on wipe, retained on logout
 * like check-ins so signing back in does not lose ratings). No
 * free-text note is stored — only ids, 0–10 ratings and the
 * helpful answer. Guest entries stay in the guest scope; they are
 * never adopted into an account automatically.
 *
 * Callers pass the scope explicitly. A rendering that must not use
 * personal data (PIN-locked / verify-email) simply never calls
 * these functions — no read, no write, no migration.
 */
import { alwaysScopedKey, scopedKey, type DataScope } from './dataStores';
import { createEncryptedObjectStore } from './encryptedObjectStore';
import {
  emptyCopingFeedbackState,
  mergeLegacyCounts,
  parseCopingEntries,
  parseCopingFeedbackState,
  sanitizeCopingEntry,
  sanitizeLegacyCounts,
  type CopingEntry,
  type CopingFeedbackState,
  type CopingKind,
  type CopingSource,
  type HelpfulAnswer,
  type LegacyCounts,
} from './copingEffectiveness';

export type { CopingEntry, CopingFeedbackState, LegacyCounts };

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
      if (envelope.v === 1) await store.decryptRaw(rawBefore);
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
 * async read (import) pass the merged counts explicitly so a
 * not-yet-hydrated cache cannot drop them.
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
};

export const flushCopingFeedbackWrites = (scope: DataScope): Promise<void> =>
  store.flush(scope);

export const decryptCopingFeedback = (
  raw: string,
): Promise<CopingFeedbackState> => store.decryptRaw(raw);

export const clearCopingFeedbackCache = (scope: DataScope): void => {
  migrationAttempted.delete(scopeCacheKey(scope));
  store.clearCache(scope);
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
 * Append one entry. Awaits hydration (and legacy migration)
 * first: appending to the empty placeholder served while
 * decryption is pending would overwrite the stored entries.
 * Returns the saved entry, or null if invalid.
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
  return entry;
}

/** Delete one entry by id (after hydration, like add). */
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
}
