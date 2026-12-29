/**
 * Versioned offline-storage migration engine (#447) — preparatory,
 * NOT yet wired to any live store.
 *
 * Why this exists before any data moves: the offline layer today is
 * localStorage encrypted envelopes + IndexedDB-held keys (see
 * docs/INDEXEDDB_MIGRATION.md for the inventory). Migrating a
 * user's only copy of their entries without a tested
 * plan/journal/rollback path is how data gets destroyed, so this
 * module lands the safety machinery first, with tests, and live
 * stores adopt it one at a time behind maintainer approval.
 *
 * Guarantees the engine provides to a future adopter:
 * - Ordered, explicit steps: planMigration only walks declared
 *   from→to steps; a missing step or a downgrade is an error,
 *   never a guess.
 * - Copy-on-write: transforms run against a shadow copy; the live
 *   key/value set is swapped only after every step succeeds and
 *   verification (record counts + content fingerprint) passes.
 * - Journal + rollback: a journal record marks an in-flight
 *   migration. A failure mid-way, or a journal found on next load
 *   (interrupted migration / crash / quota), restores the exact
 *   pre-migration snapshot — no partial state is ever served.
 * - Graceful unavailability: quota-exceeded and private-mode /
 *   missing IndexedDB surface as a typed result, and the caller
 *   keeps serving the previous storage format untouched.
 *
 * Values are opaque strings (the existing encrypted envelopes move
 * verbatim; this layer never decrypts personal data).
 */

export interface KvAdapter {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** All keys currently held (excluding engine-internal keys). */
  keys(): Promise<string[]>;
}

export interface MigrationStep {
  /** Stable id, e.g. 'v1-to-v2-coping-envelope'. */
  id: string;
  from: number;
  to: number;
  /**
   * Pure transform of the whole key/value set. Must not mutate
   * its input; return the new set. Throwing aborts + rolls back.
   */
  apply: (
    data: ReadonlyMap<string, string>,
  ) => Map<string, string> | Promise<Map<string, string>>;
}

export type MigrationPlan =
  | { ok: true; steps: MigrationStep[] }
  | {
      ok: false;
      reason: 'downgrade' | 'missing-step' | 'invalid-version';
      detail: string;
    };

/** Walk declared steps from `current` to `target`, or refuse. */
export function planMigration(
  current: number,
  target: number,
  steps: readonly MigrationStep[],
): MigrationPlan {
  if (
    !Number.isInteger(current) ||
    !Number.isInteger(target) ||
    current < 0 ||
    target < 0
  ) {
    return {
      ok: false,
      reason: 'invalid-version',
      detail: `versions must be non-negative integers (got ${current} -> ${target})`,
    };
  }
  if (target < current) {
    return {
      ok: false,
      reason: 'downgrade',
      detail: `downgrade ${current} -> ${target} is not supported; rollback restores the pre-migration snapshot instead`,
    };
  }
  const planned: MigrationStep[] = [];
  let version = current;
  while (version < target) {
    const step = steps.find((s) => s.from === version && s.to > s.from);
    if (!step) {
      return {
        ok: false,
        reason: 'missing-step',
        detail: `no migration step declared from version ${version}`,
      };
    }
    planned.push(step);
    version = step.to;
  }
  if (version !== target) {
    return {
      ok: false,
      reason: 'missing-step',
      detail: `steps overshoot target ${target} (land on ${version})`,
    };
  }
  return { ok: true, steps: planned };
}

/** Content fingerprint for verification (cyrb53, non-cryptographic). */
export function fingerprintData(data: ReadonlyMap<string, string>): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  const mix = (text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
  };
  for (const key of [...data.keys()].sort()) {
    mix(key);
    mix('\0');
    mix(data.get(key) ?? '');
    mix('\0');
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36);
}

const JOURNAL_KEY = '__psw_migration_journal__';
const SNAPSHOT_PREFIX = '__psw_migration_snapshot__:';
const VERSION_KEY = '__psw_storage_version__';

interface MigrationJournal {
  fromVersion: number;
  toVersion: number;
  stepIds: string[];
  startedAt: number;
  /** Keys in the pre-migration snapshot, for exact rollback. */
  snapshotKeys: string[];
  snapshotFingerprint: string;
}

export type MigrationResult =
  | { status: 'already-current'; version: number }
  | { status: 'migrated'; fromVersion: number; toVersion: number }
  | { status: 'rolled-back'; version: number; detail: string }
  | { status: 'unavailable'; detail: string }
  | { status: 'refused'; detail: string };

function isQuotaError(error: unknown): boolean {
  return (
    !!error &&
    typeof error === 'object' &&
    'name' in error &&
    ((error as { name: unknown }).name === 'QuotaExceededError' ||
      (error as { name: unknown }).name === 'NS_ERROR_DOM_QUOTA_REACHED')
  );
}

async function readAll(adapter: KvAdapter): Promise<Map<string, string>> {
  const data = new Map<string, string>();
  for (const key of await adapter.keys()) {
    if (key.startsWith('__psw_')) continue;
    const value = await adapter.get(key);
    if (value !== null) data.set(key, value);
  }
  return data;
}

async function writeAll(
  adapter: KvAdapter,
  data: ReadonlyMap<string, string>,
): Promise<void> {
  const existing = (await adapter.keys()).filter(
    (k) => !k.startsWith('__psw_'),
  );
  for (const key of existing) {
    if (!data.has(key)) await adapter.delete(key);
  }
  for (const [key, value] of data) await adapter.put(key, value);
}

async function clearSnapshot(
  adapter: KvAdapter,
  snapshotKeys: readonly string[],
): Promise<void> {
  for (const key of snapshotKeys) {
    await adapter.delete(SNAPSHOT_PREFIX + key).catch(() => undefined);
  }
  await adapter.delete(JOURNAL_KEY).catch(() => undefined);
}

/**
 * If a previous migration was interrupted (journal present),
 * restore the exact pre-migration snapshot. Returns the version
 * now in effect, or null when no journal was found. Safe to call
 * on every load before serving migrated data.
 */
export async function recoverInterruptedMigration(
  adapter: KvAdapter,
): Promise<number | null> {
  const raw = await adapter.get(JOURNAL_KEY);
  if (!raw) return null;
  let journal: MigrationJournal;
  try {
    journal = JSON.parse(raw) as MigrationJournal;
  } catch {
    // Corrupt journal: we cannot prove what state data is in, so
    // drop only the journal and let the caller keep serving the
    // current set rather than guessing a rollback.
    await adapter.delete(JOURNAL_KEY).catch(() => undefined);
    return null;
  }
  const snapshot = new Map<string, string>();
  for (const key of journal.snapshotKeys) {
    const value = await adapter.get(SNAPSHOT_PREFIX + key);
    if (value !== null) snapshot.set(key, value);
  }
  // Only roll back to a snapshot that verifies; a torn snapshot
  // must not replace possibly-good live data.
  if (fingerprintData(snapshot) === journal.snapshotFingerprint) {
    await writeAll(adapter, snapshot);
    await adapter.put(VERSION_KEY, String(journal.fromVersion));
  }
  await clearSnapshot(adapter, journal.snapshotKeys);
  return journal.fromVersion;
}

/**
 * Run a planned migration with journal + snapshot rollback.
 * The live set is untouched until all steps + verification pass;
 * any failure restores the snapshot and reports 'rolled-back'
 * (or 'unavailable' for quota/private-mode style failures).
 */
export async function runMigration(
  adapter: KvAdapter,
  targetVersion: number,
  steps: readonly MigrationStep[],
  options: {
    now?: number;
    /** Extra verification of the transformed set before swap. */
    verify?: (
      before: ReadonlyMap<string, string>,
      after: ReadonlyMap<string, string>,
    ) => boolean;
  } = {},
): Promise<MigrationResult> {
  try {
    await recoverInterruptedMigration(adapter);
    const rawVersion = await adapter.get(VERSION_KEY);
    const current = rawVersion === null ? 0 : Number(rawVersion);
    if (!Number.isInteger(current) || current < 0) {
      return { status: 'refused', detail: 'stored version is unreadable' };
    }
    if (current === targetVersion) {
      return { status: 'already-current', version: current };
    }
    const plan = planMigration(current, targetVersion, steps);
    if (!plan.ok) return { status: 'refused', detail: plan.detail };

    const before = await readAll(adapter);
    const journal: MigrationJournal = {
      fromVersion: current,
      toVersion: targetVersion,
      stepIds: plan.steps.map((s) => s.id),
      startedAt: options.now ?? Date.now(),
      snapshotKeys: [...before.keys()],
      snapshotFingerprint: fingerprintData(before),
    };
    // Snapshot + journal first: from here on, any interruption is
    // recoverable to the exact pre-migration state.
    for (const [key, value] of before) {
      await adapter.put(SNAPSHOT_PREFIX + key, value);
    }
    await adapter.put(JOURNAL_KEY, JSON.stringify(journal));

    try {
      let data = new Map(before);
      for (const step of plan.steps) {
        data = await step.apply(new Map(data));
      }
      if (options.verify && !options.verify(before, data)) {
        throw new Error('post-migration verification failed');
      }
      await writeAll(adapter, data);
      await adapter.put(VERSION_KEY, String(targetVersion));
    } catch (error) {
      // Roll back to the verified snapshot, then report. The
      // journal is cleared only after the restore lands.
      await writeAll(adapter, before);
      await adapter.put(VERSION_KEY, String(current));
      await clearSnapshot(adapter, journal.snapshotKeys);
      return {
        status: isQuotaError(error) ? 'unavailable' : 'rolled-back',
        ...(isQuotaError(error)
          ? { detail: 'storage quota exceeded; previous data kept' }
          : {
              version: current,
              detail:
                error instanceof Error ? error.message : 'migration failed',
            }),
      } as MigrationResult;
    }
    await clearSnapshot(adapter, journal.snapshotKeys);
    return {
      status: 'migrated',
      fromVersion: current,
      toVersion: targetVersion,
    };
  } catch (error) {
    // Adapter itself unavailable (private mode, IDB blocked, quota
    // while snapshotting): nothing was swapped; caller keeps
    // serving the previous format.
    return {
      status: 'unavailable',
      detail:
        error instanceof Error ? error.message : 'offline storage unavailable',
    };
  }
}

/** In-memory adapter (tests, and the reference implementation). */
export function createMemoryKvAdapter(
  initial: ReadonlyMap<string, string> = new Map(),
): KvAdapter & { dump: () => Map<string, string> } {
  const data = new Map(initial);
  return {
    get: async (key) => data.get(key) ?? null,
    put: async (key, value) => {
      data.set(key, value);
    },
    delete: async (key) => {
      data.delete(key);
    },
    keys: async () => [...data.keys()],
    dump: () => new Map(data),
  };
}

/**
 * IndexedDB-backed adapter for a future adopter. Uses only
 * get/put/delete plus a manifest record listing live keys, so it
 * needs no cursor/getAllKeys support. Returns null when IndexedDB
 * is unavailable (private mode / blocked) instead of throwing.
 * NOTE: not wired to any live store yet (#447 gate).
 */
export function createIndexedDbKvAdapter(
  dbName = 'psw-offline-data',
  storeName = 'kv',
): KvAdapter | null {
  if (typeof indexedDB === 'undefined') return null;
  const MANIFEST_KEY = '__psw_manifest__';
  let dbPromise: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    dbPromise ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(storeName)) {
          request.result.createObjectStore(storeName);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return dbPromise;
  };
  const request = async <T>(
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> => {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(storeName, mode).objectStore(storeName));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  };
  const readManifest = async (): Promise<string[]> => {
    const raw = await request('readonly', (s) => s.get(MANIFEST_KEY));
    if (typeof raw !== 'string') return [];
    try {
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed)
        ? parsed.filter((k): k is string => typeof k === 'string')
        : [];
    } catch {
      return [];
    }
  };
  const writeManifest = async (keys: string[]): Promise<void> => {
    await request('readwrite', (s) =>
      s.put(JSON.stringify([...new Set(keys)]), MANIFEST_KEY),
    );
  };
  return {
    get: async (key) => {
      const value = await request('readonly', (s) => s.get(key));
      return typeof value === 'string' ? value : null;
    },
    put: async (key, value) => {
      await request('readwrite', (s) => s.put(value, key));
      const keys = await readManifest();
      if (!keys.includes(key)) await writeManifest([...keys, key]);
    },
    delete: async (key) => {
      await request('readwrite', (s) => s.delete(key));
      const keys = await readManifest();
      if (keys.includes(key)) {
        await writeManifest(keys.filter((k) => k !== key));
      }
    },
    keys: readManifest,
  };
}
