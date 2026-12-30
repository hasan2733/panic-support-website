/**
 * Encryption-key lifecycle for the AES-GCM local stores.
 *
 * Each store module caches its non-extractable CryptoKey in memory and
 * persists it in IndexedDB (`psw-secure-storage` / `keys`). Keys are
 * shared across scopes (guest + every account on the device use the
 * same per-store key), so a wipe must only delete a key when no
 * ciphertext for that store family remains in localStorage —
 * otherwise another scope's data becomes undecryptable. When the
 * last ciphertext is gone (delete-all), the key is deleted and the
 * owning module's in-memory cache is reset, so a surviving copy of
 * the ciphertext (browser-profile backup, sync folder) can no longer
 * be decrypted by this origin and future data gets a fresh key.
 */

const KEY_DB_NAME = 'psw-secure-storage';
const KEY_STORE_NAME = 'keys';

export interface EncryptionKeyFamily {
  keyId: string;
  /** localStorage key prefixes holding ciphertext under this key. */
  storagePrefixes: readonly string[];
}

export const ENCRYPTION_KEY_FAMILIES: readonly EncryptionKeyFamily[] = [
  {
    keyId: 'daily-checkins-aes-gcm',
    storagePrefixes: ['psw_daily_checkins_', 'psw_pending_sync_'],
  },
  {
    keyId: 'trusted-contacts-aes-gcm',
    storagePrefixes: ['psw_trusted_contacts_enc_'],
  },
  {
    keyId: 'support-messages-aes-gcm',
    storagePrefixes: ['psw_support_messages_enc_'],
  },
  {
    keyId: 'emergency-contacts-aes-gcm',
    storagePrefixes: ['psw_emergency_contacts_v1_'],
  },
  {
    keyId: 'routine-aes-gcm',
    storagePrefixes: ['psw_routine_items_', 'psw_routine_log_'],
  },
  {
    keyId: 'openrouter-key-aes-gcm',
    storagePrefixes: ['psw_openrouter_key'],
  },
  {
    keyId: 'journal-draft-aes-gcm',
    storagePrefixes: ['psw_journal_draft_'],
  },
  {
    keyId: 'coping-feedback-aes-gcm',
    storagePrefixes: ['psw_coping_feedback_'],
  },
  {
    keyId: 'calm-setup-aes-gcm',
    // Guest keeps the base key, accounts `<base>_<uid>`; the bare
    // prefix covers both.
    storagePrefixes: ['psw_calm_setup'],
  },
  {
    keyId: 'faith-choice-aes-gcm',
    storagePrefixes: ['psw_faith_choice'],
  },
  {
    keyId: 'toolbox-aes-gcm',
    storagePrefixes: ['psw_toolbox'],
  },
  {
    keyId: 'learning-progress-aes-gcm',
    storagePrefixes: ['psw_learning_progress_v1'],
  },
  {
    keyId: 'guest-safety-plan-aes-gcm',
    storagePrefixes: ['psw_guest_safety_plan'],
  },
];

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

/**
 * AAD binding a v2 envelope to its store key id, so ciphertext
 * copied into another store's slot fails authentication instead
 * of decrypting there. (Scope is deliberately not bound: the
 * export readability check decrypts raw envelopes without one.)
 */
export function encryptionAad(keyId: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(`psw-enc-v2:${keyId}`);
}

/**
 * Get-or-create a store key atomically across tabs (#380).
 * The old per-module pattern read in one transaction, generated
 * a key, then put it in a second transaction: two tabs on first
 * run both saw "no key", generated different keys, and the
 * second put overwrote the first — data the losing tab had
 * already encrypted became undecryptable. Here the candidate
 * key is generated first, then get-or-put happens inside ONE
 * readwrite transaction, which IndexedDB serializes across
 * tabs, so every tab ends up with the single stored key.
 */
export async function getOrCreateEncryptionKey(
  keyId: string,
): Promise<CryptoKey> {
  let candidate: CryptoKey | null = null;
  try {
    candidate = await crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  } catch {
    candidate = null; // fall through: an existing key may still serve
  }
  const db = await openKeyDb();
  try {
    return await new Promise<CryptoKey>((resolve, reject) => {
      const tx = db.transaction(KEY_STORE_NAME, 'readwrite');
      const store = tx.objectStore(KEY_STORE_NAME);
      const get = store.get(keyId);
      let settled: CryptoKey | null = null;
      get.onsuccess = () => {
        const existing = get.result as CryptoKey | undefined;
        if (existing) {
          settled = existing;
        } else if (candidate) {
          settled = candidate;
          store.put(candidate, keyId);
        }
      };
      get.onerror = () => reject(get.error);
      tx.oncomplete = () => {
        if (settled) resolve(settled);
        else reject(new Error('encryption key unavailable'));
      };
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('key transaction aborted'));
    });
  } finally {
    db.close();
  }
}

const keyCacheResets = new Map<string, Set<() => void>>();

/** Store modules register how to drop their cached CryptoKey. */
export function registerEncryptionKeyReset(
  keyId: string,
  reset: () => void,
): void {
  const set = keyCacheResets.get(keyId) ?? new Set();
  set.add(reset);
  keyCacheResets.set(keyId, set);
}

function hasCiphertext(family: EncryptionKeyFamily): boolean {
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && family.storagePrefixes.some((prefix) => k.startsWith(prefix))) {
        return true;
      }
    }
  } catch {
    // Storage unreadable: assume ciphertext may exist, keep the key.
    return true;
  }
  return false;
}

function deleteKeys(keyIds: string[]): Promise<void> {
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(KEY_DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(KEY_STORE_NAME)) {
          request.result.createObjectStore(KEY_STORE_NAME);
        }
      };
      request.onerror = () => resolve();
      request.onsuccess = () => {
        const db = request.result;
        try {
          const tx = db.transaction(KEY_STORE_NAME, 'readwrite');
          const store = tx.objectStore(KEY_STORE_NAME);
          for (const id of keyIds) store.delete(id);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            resolve();
          };
        } catch {
          db.close();
          resolve();
        }
      };
    } catch {
      resolve();
    }
  });
}

/**
 * Delete every store key whose ciphertext is fully gone (called
 * after a wipe removed the local stores). Returns the deleted key
 * ids. Best-effort: failures leave the key in place, never throw.
 */
export async function deleteUnusedEncryptionKeys(): Promise<string[]> {
  const unused = ENCRYPTION_KEY_FAMILIES.filter(
    (family) => !hasCiphertext(family),
  ).map((family) => family.keyId);
  if (unused.length === 0) return [];
  await deleteKeys(unused);
  for (const keyId of unused) {
    keyCacheResets.get(keyId)?.forEach((reset) => {
      try {
        reset();
      } catch {
        /* module cache reset is best-effort */
      }
    });
  }
  return unused;
}
