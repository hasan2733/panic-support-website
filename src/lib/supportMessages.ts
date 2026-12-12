/**
 * Saved outreach messages for contacting trusted relatives or friends.
 * Includes built-in defaults plus user-customized messages synced under
 * `users/{uid}/settings/supportMessages` and AES-GCM encrypted locally.
 */
import type { SupportMessageTemplate } from '../types';
import { getUserDoc, setUserDoc } from './db';

export const DEFAULT_SUPPORT_MESSAGES: SupportMessageTemplate[] = [
  {
    id: 'panic',
    label: 'Panic wave',
    text: "I'm having a panic wave right now. I'm physically safe, but could you call or stay on text with me for a few minutes?",
  },
  {
    id: 'anxiety',
    label: 'Heavy anxiety',
    text: 'My anxiety is really loud right now and I could use a calm voice. Are you free to talk briefly?',
  },
  {
    id: 'low',
    label: 'Low / depressed day',
    text: "I'm having a really heavy, low-energy day and don't want to isolate. Just wanted to check in with you.",
  },
];

const MESSAGES_STORAGE_PREFIX = 'psw_support_messages_enc_';
const KEY_DB_NAME = 'psw-secure-storage';
const KEY_STORE_NAME = 'keys';
const KEY_ID = 'support-messages-aes-gcm';

const memoryCache = new Map<string, SupportMessageTemplate[]>();

export function sanitizeSupportMessages(
  items: SupportMessageTemplate[],
): SupportMessageTemplate[] {
  return items
    .filter((item) => Boolean(item && item.text?.trim()))
    .map((item, idx) => ({
      id: item.id || `msg-${Date.now()}-${idx}`,
      label: item.label?.trim() || `Message ${idx + 1}`,
      text: item.text.trim(),
    }));
}

function isMessageArray(value: unknown): value is SupportMessageTemplate[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as SupportMessageTemplate).text === 'string',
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

function base64ToBytes(value: string): Uint8Array {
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
          db.transaction(KEY_STORE_NAME, 'readonly').objectStore(KEY_STORE_NAME).get(KEY_ID),
        );
        if (existing) return existing;
        const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
          'encrypt',
          'decrypt',
        ]);
        await idbRequest(
          db.transaction(KEY_STORE_NAME, 'readwrite').objectStore(KEY_STORE_NAME).put(key, KEY_ID),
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

async function encryptMessages(messages: SupportMessageTemplate[]): Promise<string> {
  const key = await getEncryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(messages));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  return JSON.stringify({
    v: 1,
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(ciphertext)),
  });
}

async function decryptMessages(raw: string): Promise<SupportMessageTemplate[]> {
  const parsed = JSON.parse(raw) as { v?: number; iv?: string; data?: string };
  if (parsed.v !== 1 || !parsed.iv || !parsed.data) return [];
  const key = await getEncryptionKey();
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(parsed.iv) },
    key,
    base64ToBytes(parsed.data),
  );
  const items = JSON.parse(new TextDecoder().decode(plaintext)) as unknown;
  return isMessageArray(items) ? sanitizeSupportMessages(items) : [];
}

async function writeLocalCustomSupportMessages(
  uid: string | null,
  messages: SupportMessageTemplate[],
): Promise<void> {
  const clean = sanitizeSupportMessages(messages);
  const cacheKey = uid ?? 'guest';
  memoryCache.set(cacheKey, clean);
  try {
    const encrypted = await encryptMessages(clean);
    localStorage.setItem(`${MESSAGES_STORAGE_PREFIX}${cacheKey}`, encrypted);
  } catch {
    try {
      localStorage.removeItem(`${MESSAGES_STORAGE_PREFIX}${cacheKey}`);
    } catch {
      /* ignore storage errors */
    }
  }
  window.dispatchEvent(new Event('psw-support-messages-changed'));
}

async function readLocalCustomSupportMessages(
  uid: string | null,
): Promise<SupportMessageTemplate[]> {
  const cacheKey = uid ?? 'guest';
  try {
    const raw = localStorage.getItem(`${MESSAGES_STORAGE_PREFIX}${cacheKey}`);
    if (raw) {
      const decoded = await decryptMessages(raw);
      memoryCache.set(cacheKey, decoded);
      return decoded;
    }
  } catch {
    /* fall back to in-memory cache */
  }
  return memoryCache.get(cacheKey) ?? [];
}

export async function loadCustomSupportMessages(
  uid: string | null,
): Promise<SupportMessageTemplate[]> {
  const local = await readLocalCustomSupportMessages(uid);
  if (!uid) return local;
  try {
    const remote = await getUserDoc<{ messages?: SupportMessageTemplate[] }>(
      uid,
      'settings',
      'supportMessages',
    );
    if (remote && Array.isArray(remote.messages)) {
      const cleanRemote = sanitizeSupportMessages(remote.messages);
      await writeLocalCustomSupportMessages(uid, cleanRemote);
      return cleanRemote;
    }
    if (local.length > 0) {
      await setUserDoc(uid, 'settings', 'supportMessages', {
        messages: local,
        updatedAt: Date.now(),
      });
    }
  } catch {
    /* keep local cache when offline */
  }
  return local;
}

export async function saveCustomSupportMessages(
  uid: string | null,
  messages: SupportMessageTemplate[],
): Promise<void> {
  const clean = sanitizeSupportMessages(messages);
  await writeLocalCustomSupportMessages(uid, clean);
  if (!uid) return;
  await setUserDoc(uid, 'settings', 'supportMessages', {
    messages: clean,
    updatedAt: Date.now(),
  });
}
