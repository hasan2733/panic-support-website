/**
 * Generic AES-GCM-encrypted local object store with a synchronous
 * cache API — the emergencyContacts.ts pattern, shared by the
 * journal draft and the guest safety plan.
 *
 * The stored value is an encrypted envelope {v, iv, data} under the
 * store's existing localStorage key; the non-extractable 256-bit key
 * lives in IndexedDB. Pre-encryption plain-JSON values are served
 * immediately on first read and re-saved encrypted in place, so
 * existing users lose nothing. If WebCrypto/IndexedDB is
 * unavailable the value stays in memory for the session only —
 * never written back in clear text. A corrupt/undecryptable value
 * behaves as empty and is left in place, not silently wiped.
 *
 * Reads are synchronous: while an envelope is still decrypting,
 * `pending` is true and the last known (or empty) value is served;
 * the changed event fires when the real value lands, so mounted
 * screens re-render. Callers must not autosave over a pending read.
 */
import type { DataScope } from './dataStores';
import { registerEncryptionKeyReset } from './encryptionKeys';

const KEY_DB_NAME = 'psw-secure-storage';
const KEY_STORE_NAME = 'keys';

export interface EncryptedObjectStore<T> {
  read: (scope: DataScope) => { value: T; pending: boolean };
  readAsync: (scope: DataScope) => Promise<T>;
  write: (value: T, scope: DataScope) => void;
  remove: (scope: DataScope) => void;
  flush: (scope: DataScope) => Promise<void>;
  clearCache: (scope: DataScope) => void;
  /** Decrypt a stored envelope (export readability check). */
  decryptRaw: (raw: string) => Promise<T>;
  subscribe: (onChange: () => void) => () => void;
}

interface CacheEntry<T> {
  value: T;
  rawSnapshot: string | null;
  persisted: boolean;
  pending?: boolean;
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

function isEncryptedEnvelope(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    record.v === 1 &&
    typeof record.iv === 'string' &&
    typeof record.data === 'string'
  );
}

export function createEncryptedObjectStore<T>(options: {
  /** IndexedDB key id (one per store). */
  keyId: string;
  storageKey: (scope: DataScope) => string;
  /** Prefix matched for cross-tab `storage` events. */
  storageKeyPrefix: string;
  parse: (value: unknown) => T;
  empty: () => T;
  changedEvent: string;
}): EncryptedObjectStore<T> {
  const { keyId, storageKey, storageKeyPrefix, parse, empty, changedEvent } =
    options;
  const memoryCache = new Map<string, CacheEntry<T>>();
  const hydrationInFlight = new Map<
    string,
    { raw: string; job: Promise<void> }
  >();
  const persistChains = new Map<string, Promise<void>>();
  /** Bumped on cache clear/remove so an encrypt/decrypt already in
   *  flight when a wipe/logout happens cannot resurrect the value. */
  const generations = new Map<string, number>();

  const cacheKeyOf = (scope: DataScope): string => scope ?? 'guest';
  const generationOf = (cacheKey: string): number =>
    generations.get(cacheKey) ?? 0;

  let keyPromise: Promise<CryptoKey> | null = null;
  registerEncryptionKeyReset(keyId, () => {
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
              .get(keyId),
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
              .put(key, keyId),
          );
          return key;
        } finally {
          db.close();
        }
      })();
      keyPromise.catch(() => {
        keyPromise = null;
      });
    }
    return keyPromise;
  }

  async function encryptValue(value: T): Promise<string> {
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

  async function decryptValue(raw: string): Promise<T> {
    const parsed = JSON.parse(raw) as {
      v?: number;
      iv?: string;
      data?: string;
    };
    if (parsed.v !== 1 || !parsed.iv || !parsed.data) {
      throw new Error('unrecognised encrypted cache format');
    }
    const key = await getEncryptionKey();
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(parsed.iv) },
      key,
      base64ToBytes(parsed.data),
    );
    return parse(JSON.parse(new TextDecoder().decode(plaintext)) as unknown);
  }

  function dispatchChanged(scope: DataScope): void {
    try {
      window.dispatchEvent(
        new CustomEvent(changedEvent, { detail: { scope } }),
      );
    } catch {
      /* non-DOM environment */
    }
  }

  function readRaw(scope: DataScope): string | null {
    try {
      return localStorage.getItem(storageKey(scope));
    } catch {
      return null;
    }
  }

  function schedulePersist(scope: DataScope, value: T): Promise<void> {
    const cacheKey = cacheKeyOf(scope);
    const generation = generationOf(cacheKey);
    const queued = memoryCache.get(cacheKey);
    if (queued && queued.value === value) queued.pending = true;
    const job = async (): Promise<void> => {
      try {
        const encrypted = await encryptValue(value);
        if (generationOf(cacheKey) !== generation) return;
        localStorage.setItem(storageKey(scope), encrypted);
        const entry = memoryCache.get(cacheKey);
        if (entry && entry.value === value) {
          entry.rawSnapshot = encrypted;
          entry.persisted = true;
        }
      } catch {
        /* memory-only for this session; stored bytes left untouched */
      } finally {
        const entry = memoryCache.get(cacheKey);
        if (entry && entry.value === value) entry.pending = false;
      }
    };
    const chain = (persistChains.get(cacheKey) ?? Promise.resolve()).then(job);
    persistChains.set(cacheKey, chain);
    return chain;
  }

  function scheduleHydration(scope: DataScope, raw: string): Promise<void> {
    const cacheKey = cacheKeyOf(scope);
    const existing = hydrationInFlight.get(cacheKey);
    if (existing && existing.raw === raw) return existing.job;
    if (existing) return existing.job.then(() => scheduleHydration(scope, raw));
    const generation = generationOf(cacheKey);
    const job = (async (): Promise<void> => {
      let value = empty();
      try {
        value = await decryptValue(raw);
      } catch {
        /* corrupt/undecryptable: empty, stored bytes left untouched */
      }
      if (generationOf(cacheKey) !== generation) return;
      if (readRaw(scope) !== raw) return;
      const entry = memoryCache.get(cacheKey);
      if (entry && entry.rawSnapshot === raw && entry.persisted) return;
      if (entry?.pending) return;
      memoryCache.set(cacheKey, { value, rawSnapshot: raw, persisted: true });
      dispatchChanged(scope);
    })();
    hydrationInFlight.set(cacheKey, { raw, job });
    void job.finally(() => {
      if (hydrationInFlight.get(cacheKey)?.job === job) {
        hydrationInFlight.delete(cacheKey);
      }
    });
    return job;
  }

  function read(scope: DataScope): { value: T; pending: boolean } {
    const cacheKey = cacheKeyOf(scope);
    const raw = readRaw(scope);
    const entry = memoryCache.get(cacheKey);
    if (entry && entry.rawSnapshot === raw) {
      return { value: entry.value, pending: false };
    }
    if (raw === null) {
      memoryCache.delete(cacheKey);
      return { value: empty(), pending: false };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      const value = empty();
      memoryCache.set(cacheKey, { value, rawSnapshot: raw, persisted: true });
      return { value, pending: false };
    }
    if (isEncryptedEnvelope(parsed)) {
      void scheduleHydration(scope, raw);
      return { value: entry?.value ?? empty(), pending: true };
    }
    // Pre-encryption plain-JSON value: serve it immediately, then
    // re-save it encrypted in place (legacy migration on read).
    const value = parse(parsed);
    memoryCache.set(cacheKey, { value, rawSnapshot: raw, persisted: false });
    void schedulePersist(scope, value);
    return { value, pending: false };
  }

  async function readAsync(scope: DataScope): Promise<T> {
    const first = read(scope);
    if (first.pending) {
      const raw = readRaw(scope);
      if (raw !== null) await scheduleHydration(scope, raw);
    }
    await persistChains.get(cacheKeyOf(scope));
    return read(scope).value;
  }

  function write(value: T, scope: DataScope): void {
    const clean = parse(value);
    memoryCache.set(cacheKeyOf(scope), {
      value: clean,
      rawSnapshot: readRaw(scope),
      persisted: false,
    });
    void schedulePersist(scope, clean);
    dispatchChanged(scope);
  }

  function remove(scope: DataScope): void {
    const cacheKey = cacheKeyOf(scope);
    generations.set(cacheKey, generationOf(cacheKey) + 1);
    memoryCache.delete(cacheKey);
    hydrationInFlight.delete(cacheKey);
    try {
      localStorage.removeItem(storageKey(scope));
    } catch {
      /* storage unavailable */
    }
    dispatchChanged(scope);
  }

  function clearCache(scope: DataScope): void {
    const cacheKey = cacheKeyOf(scope);
    memoryCache.delete(cacheKey);
    hydrationInFlight.delete(cacheKey);
    generations.set(cacheKey, generationOf(cacheKey) + 1);
  }

  function subscribe(onChange: () => void): () => void {
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(storageKeyPrefix)) {
        onChange();
      }
    };
    window.addEventListener(changedEvent, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(changedEvent, onChange);
      window.removeEventListener('storage', onStorage);
    };
  }

  return {
    read,
    readAsync,
    write,
    remove,
    flush: async (scope) => {
      await persistChains.get(cacheKeyOf(scope));
    },
    clearCache,
    decryptRaw: decryptValue,
    subscribe,
  };
}
