/**
 * OpenRouter API key at rest on this device, encrypted.
 *
 * The key lives in the historical active slot (`psw_openrouter_key`,
 * stashed/restored per account by dataStores.activateDataScope), but
 * the stored value is now an AES-GCM envelope encrypted with a
 * non-extractable WebCrypto key held in IndexedDB — the same pattern
 * as checkinStorage/emergencyContacts. The slot swap copies the raw
 * envelope between scopes, so account isolation is unchanged, and the
 * registry entry stays `secret-never-export`.
 *
 * Honest limits: this protects the key against someone reading a copy
 * of localStorage (backup, sync folder, casual inspection). It does
 * NOT protect against code running in this origin, an unlocked
 * browser profile, or a compromised device — anything that can run
 * the app can ask the device key to decrypt. The opt-in Firestore
 * sync copy is a separate, unencrypted store (see useSyncedSettings).
 *
 * Reads stay synchronous for existing call sites: the decrypted key
 * is cached in memory, hydration (decrypt / legacy-plaintext
 * migration) starts eagerly on module load, on account-scope change
 * and on cross-tab writes, and completion broadcasts
 * SETTINGS_CHANGED_EVENT so Settings/AI chat re-read. A legacy
 * plaintext value is returned immediately and re-stored encrypted;
 * if encryption is unavailable the plaintext slot is removed and the
 * key is kept in memory for the session only — never re-written in
 * clear text. A corrupt/undecryptable envelope is left in place (not
 * silently wiped) and reads as "no key" until the user re-enters one.
 */
import { registerEncryptionKeyReset } from './encryptionKeys';
import {
  DATA_SCOPE_CHANGED_EVENT,
  alwaysScopedKey,
  getActiveDataScope,
  type DataScope,
} from './dataStores';

export const OPENROUTER_KEY_STORAGE = 'psw_openrouter_key';

/** Broadcast after any key/model/sync-pref write in this tab. */
export const SETTINGS_CHANGED_EVENT = 'psw-settings-changed';

const KEY_DB_NAME = 'psw-secure-storage';
const KEY_STORE_NAME = 'keys';
const KEY_ID = 'openrouter-key-aes-gcm';

interface KeyEnvelope {
  v: 1;
  enc: 'aes-gcm';
  iv: string;
  data: string;
}

function broadcastSettingsChanged(): void {
  try {
    window.dispatchEvent(new Event(SETTINGS_CHANGED_EVENT));
  } catch {
    /* non-DOM environment */
  }
}

function readSlot(): string | null {
  try {
    return localStorage.getItem(OPENROUTER_KEY_STORAGE);
  } catch {
    return null;
  }
}

function parseEnvelope(raw: string): KeyEnvelope | null {
  try {
    const parsed = JSON.parse(raw) as Partial<KeyEnvelope>;
    if (
      parsed.v === 1 &&
      parsed.enc === 'aes-gcm' &&
      typeof parsed.iv === 'string' &&
      typeof parsed.data === 'string'
    ) {
      return parsed as KeyEnvelope;
    }
  } catch {
    /* not JSON: legacy plaintext */
  }
  return null;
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

async function encryptKey(key: string): Promise<string> {
  const deviceKey = await getEncryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    deviceKey,
    new TextEncoder().encode(key),
  );
  const envelope: KeyEnvelope = {
    v: 1,
    enc: 'aes-gcm',
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(ciphertext)),
  };
  return JSON.stringify(envelope);
}

async function decryptEnvelope(envelope: KeyEnvelope): Promise<string> {
  const deviceKey = await getEncryptionKey();
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(envelope.iv) },
    deviceKey,
    base64ToBytes(envelope.data),
  );
  return new TextDecoder().decode(plaintext);
}

/* ------------------------------------------------------------------ */
/* In-memory cache + write generations                                 */
/* ------------------------------------------------------------------ */

/** Decrypted key for the active scope; null = not hydrated yet. */
let cachedKey: string | null = null;
let hydratePromise: Promise<string> | null = null;

/**
 * Per-scope write generation. Every set/clear bumps it, so an async
 * encrypt/decrypt that started before a newer write, a wipe or a
 * logout can never resurrect a stale key into storage or the cache.
 */
const writeGenerations = new Map<string, number>();
const generationKey = (scope: DataScope): string => scope ?? 'guest';
const generationOf = (scope: DataScope): number =>
  writeGenerations.get(generationKey(scope)) ?? 0;
function bumpGeneration(scope: DataScope): number {
  const next = generationOf(scope) + 1;
  writeGenerations.set(generationKey(scope), next);
  return next;
}

/**
 * Encrypt and persist `key` for `scope`. Writes the active slot while
 * the scope is active, otherwise that scope's stash (the user may
 * have switched accounts while encryption was in flight). On failure
 * the key stays memory-only for the session; plaintext is never
 * written as a fallback.
 */
async function persistKey(
  scope: DataScope,
  key: string,
  generation: number,
): Promise<void> {
  try {
    const envelope = await encryptKey(key);
    if (generationOf(scope) !== generation) return;
    const target =
      scope === getActiveDataScope()
        ? OPENROUTER_KEY_STORAGE
        : alwaysScopedKey(OPENROUTER_KEY_STORAGE, scope);
    localStorage.setItem(target, envelope);
  } catch {
    /* memory-only for this session (see module doc) */
  }
}

/**
 * Re-store a legacy plaintext slot value as an envelope. If
 * encryption is unavailable the plaintext slot is removed instead;
 * the key survives in memory for this session only.
 */
function migrateLegacyPlaintext(scope: DataScope, raw: string): void {
  const generation = bumpGeneration(scope);
  void persistKey(scope, raw, generation).then(() => {
    if (
      generationOf(scope) === generation &&
      scope === getActiveDataScope() &&
      readSlot() === raw
    ) {
      try {
        localStorage.removeItem(OPENROUTER_KEY_STORAGE);
      } catch {
        /* storage unavailable */
      }
    }
  });
}

/**
 * Decrypt/migrate the active slot into the memory cache. Safe to call
 * repeatedly; concurrent calls share one job. Broadcasts
 * SETTINGS_CHANGED_EVENT when the cache is filled so synchronous
 * readers that initially saw '' re-read the real key.
 */
export function hydrateStoredKey(): Promise<string> {
  if (cachedKey !== null) return Promise.resolve(cachedKey);
  if (hydratePromise) return hydratePromise;
  const scope = getActiveDataScope();
  const generation = generationOf(scope);
  const job = (async (): Promise<string> => {
    const raw = readSlot();
    let key = '';
    if (raw) {
      const envelope = parseEnvelope(raw);
      if (!envelope) {
        // Legacy plaintext (written by another tab, or the sync peek
        // in getStoredKey has not run yet): adopt and migrate.
        key = raw;
        if (scope === getActiveDataScope() && cachedKey === null) {
          cachedKey = key;
          broadcastSettingsChanged();
        }
        migrateLegacyPlaintext(scope, raw);
      } else {
        try {
          key = await decryptEnvelope(envelope);
        } catch {
          // Corrupt envelope or lost device key: leave the stored
          // bytes in place, read as "no key" until re-entered.
          key = '';
        }
      }
    }
    if (
      scope === getActiveDataScope() &&
      generationOf(scope) === generation &&
      cachedKey === null
    ) {
      cachedKey = key;
      broadcastSettingsChanged();
    }
    return cachedKey ?? key;
  })();
  hydratePromise = job;
  void job.finally(() => {
    if (hydratePromise === job) hydratePromise = null;
  });
  return job;
}

/**
 * Synchronous read for existing call sites. Returns '' only while an
 * encrypted envelope is still decrypting (hydration broadcasts when
 * done); a legacy plaintext value is returned immediately and
 * migrated in the background.
 */
export function getStoredKey(): string {
  if (cachedKey !== null) return cachedKey;
  const raw = readSlot();
  if (raw && !parseEnvelope(raw)) {
    cachedKey = raw;
    migrateLegacyPlaintext(getActiveDataScope(), raw);
    return raw;
  }
  void hydrateStoredKey();
  return '';
}

/**
 * Set (or clear, with '') the active scope's key. The cache and the
 * broadcast update synchronously; the returned promise resolves when
 * the encrypted write has landed (or failed into memory-only mode).
 * The previous slot value is removed up front so neither plaintext
 * nor a stale envelope survives a crash mid-write.
 */
export function setStoredKey(key: string): Promise<void> {
  const scope = getActiveDataScope();
  const generation = bumpGeneration(scope);
  cachedKey = key;
  try {
    localStorage.removeItem(OPENROUTER_KEY_STORAGE);
  } catch {
    /* storage unavailable: memory-only */
  }
  broadcastSettingsChanged();
  if (!key) return Promise.resolve();
  return persistKey(scope, key, generation);
}

/**
 * Forget the in-memory copy (wipe / logout / account deletion) and
 * invalidate any in-flight encrypt/decrypt for the scope, so a key
 * removed from storage cannot resurrect from RAM or from a late
 * async write. Called by dataStores.clearLocalData BEFORE the slot
 * is removed, and again via clearMemoryCaches.
 */
export function clearApiKeyCache(scope?: DataScope): void {
  const target = scope === undefined ? getActiveDataScope() : scope;
  bumpGeneration(target);
  if (target === getActiveDataScope()) {
    cachedKey = null;
    hydratePromise = null;
  }
}

if (typeof window !== 'undefined') {
  // Account switch: the slot now holds the new scope's envelope.
  window.addEventListener(DATA_SCOPE_CHANGED_EVENT, () => {
    cachedKey = null;
    hydratePromise = null;
    void hydrateStoredKey();
  });
  // Cross-tab set/clear/migration of the active slot.
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key === OPENROUTER_KEY_STORAGE) {
      cachedKey = null;
      hydratePromise = null;
      void hydrateStoredKey();
    }
  });
  // Eager hydration so the synchronous getter is warm before the
  // user reaches Settings or sends a chat message.
  void hydrateStoredKey();
}
