/**
 * Saved outreach messages for contacting trusted relatives or friends.
 * Includes built-in defaults plus user-customized messages synced under
 * `users/{uid}/settings/supportMessages` and AES-GCM encrypted locally.
 */
import { registerEncryptionKeyReset } from './encryptionKeys';
import type { SupportMessageTemplate } from '../types';
// ./db (Firestore) is imported dynamically in the sync functions below
// so the entry chunk does not pull the Firestore SDK into the
// sign-in/guest first screen (#123). Local encrypted messages work
// without it.

/**
 * A support-message template with optional Bangla display fields.
 * `label`/`text` are the stored English values and never change;
 * `labelBn`/`textBn` are display-only (built-in defaults; custom
 * messages are user data and shown as written unless they carry them).
 */
export interface SupportMessageTemplateBn extends SupportMessageTemplate {
  labelBn?: string;
  textBn?: string;
}

export const DEFAULT_SUPPORT_MESSAGES: SupportMessageTemplateBn[] = [
  {
    id: 'panic',
    label: 'Panic wave',
    labelBn: 'প্যানিকের ঢেউ',
    text: "I'm having a panic wave right now and I don't feel able to judge how I am. Could you call or stay on text with me for a few minutes? If I stop replying or say I have chest pain, trouble breathing, or feel faint, please call 999.",
    textBn:
      'আমার এখন প্যানিকের ঢেউ চলছে, আর নিজের অবস্থা বিচার করার মতো অবস্থায় আমি নেই। আপনি কি কল করতে বা কয়েক মিনিট মেসেজে আমার সঙ্গে থাকতে পারবেন? আমি উত্তর দেওয়া বন্ধ করলে, বা বুকে ব্যথা, শ্বাসকষ্ট বা অজ্ঞান লাগার কথা বললে, দয়া করে 999-এ কল করুন।',
  },
  {
    id: 'anxiety',
    label: 'Heavy anxiety',
    labelBn: 'ভারী উদ্বেগ',
    text: 'My anxiety is really loud right now and I could use a calm voice. Are you free to talk briefly?',
    textBn:
      'আমার উদ্বেগ এখন খুব জোরে অনুভূত হচ্ছে, একটি শান্ত কণ্ঠ পেলে ভালো হতো। অল্প সময় কথা বলতে পারবেন?',
  },
  {
    id: 'low',
    label: 'Low / depressed day',
    labelBn: 'মন খারাপ / বিষণ্ণ দিন',
    text: "I'm having a really heavy, low-energy day and don't want to isolate. Just wanted to check in with you.",
    textBn:
      'আজ আমার দিনটা খুব ভারী ও শক্তিহীন লাগছে, একা হয়ে যেতে চাই না। শুধু আপনার সঙ্গে যোগাযোগ করতে চেয়েছিলাম।',
  },
];

/**
 * Display label for a template. A stored auto-fallback label
 * ("Message N") shows as "বার্তা N" in Bangla; stored values are
 * never rewritten.
 */
export function supportMessageLabel(
  tpl: SupportMessageTemplateBn,
  lang: 'en' | 'bn',
  index?: number,
): string {
  if (lang !== 'bn') return tpl.label;
  if (tpl.labelBn?.trim()) return tpl.labelBn;
  const auto = tpl.label.match(/^Message (\d+)$/);
  if (auto) return `বার্তা ${auto[1]}`;
  if (!tpl.label.trim() && index != null) return `বার্তা ${index + 1}`;
  return tpl.label;
}

/**
 * Subject line for email outreach (mailto and auto-email share it, so
 * the recipient sees the same subject whichever route actually sends).
 * `label` must already be localized via supportMessageLabel.
 */
export function supportMessageSubject(
  label: string,
  lang: 'en' | 'bn',
): string {
  return lang === 'bn'
    ? `দয়া করে এখনই আমার খোঁজ নিন: ${label}`
    : `Please check on me now: ${label}`;
}

/** Display text for a template (Bangla only when a textBn exists). */
export function supportMessageText(
  tpl: SupportMessageTemplateBn,
  lang: 'en' | 'bn',
): string {
  return lang === 'bn' && tpl.textBn?.trim() ? tpl.textBn : tpl.text;
}

const MESSAGES_STORAGE_PREFIX = 'psw_support_messages_enc_';
const KEY_DB_NAME = 'psw-secure-storage';
const KEY_STORE_NAME = 'keys';
const KEY_ID = 'support-messages-aes-gcm';

interface MessagesMeta {
  messages: SupportMessageTemplate[];
  updatedAt: number;
  /** See trustedContacts: a previously-synced copy whose cloud doc
   *  disappeared was deleted elsewhere and must not re-upload. */
  syncedOnce: boolean;
}

const memoryCache = new Map<string, MessagesMeta>();
const clearedScopes = new Set<string>();

/** Forget the in-memory copy so wiped messages cannot resurrect. */
export function clearSupportMessagesCache(uid: string | null): void {
  const cacheKey = uid ?? 'guest';
  memoryCache.delete(cacheKey);
  clearedScopes.add(cacheKey);
}

export function sanitizeSupportMessages(
  items: SupportMessageTemplate[],
): SupportMessageTemplate[] {
  return items
    .filter((item) => Boolean(item && item.text?.trim()))
    .map((item, idx) => {
      const clean: SupportMessageTemplateBn = {
        id: item.id || `msg-${Date.now()}-${idx}`,
        label: item.label?.trim() || `Message ${idx + 1}`,
        text: item.text.trim(),
      };
      const labelBn = (item as SupportMessageTemplateBn).labelBn?.trim();
      const textBn = (item as SupportMessageTemplateBn).textBn?.trim();
      if (labelBn) clean.labelBn = labelBn;
      if (textBn) clean.textBn = textBn;
      return clean;
    });
}

function isMessageArray(value: unknown): value is SupportMessageTemplate[] {
  return (
    Array.isArray(value) &&
    value.every((item) =>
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
    keyPromise.catch(() => {
      keyPromise = null;
    });
  }
  return keyPromise;
}

async function encryptMessages(meta: MessagesMeta): Promise<string> {
  const key = await getEncryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(meta));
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

export async function decryptMessages(raw: string): Promise<MessagesMeta> {
  const empty: MessagesMeta = { messages: [], updatedAt: 0, syncedOnce: false };
  const parsed = JSON.parse(raw) as { v?: number; iv?: string; data?: string };
  if (parsed.v !== 1 || !parsed.iv || !parsed.data) return empty;
  const key = await getEncryptionKey();
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(parsed.iv) },
    key,
    base64ToBytes(parsed.data),
  );
  const decoded = JSON.parse(new TextDecoder().decode(plaintext)) as unknown;
  if (isMessageArray(decoded)) {
    return {
      messages: sanitizeSupportMessages(decoded),
      updatedAt: 0,
      syncedOnce: false,
    };
  }
  if (decoded && typeof decoded === 'object') {
    const meta = decoded as Partial<MessagesMeta>;
    if (isMessageArray(meta.messages)) {
      return {
        messages: sanitizeSupportMessages(meta.messages),
        updatedAt: typeof meta.updatedAt === 'number' ? meta.updatedAt : 0,
        syncedOnce: meta.syncedOnce === true,
      };
    }
  }
  return empty;
}

async function writeLocalCustomSupportMessages(
  uid: string | null,
  messages: SupportMessageTemplate[],
  opts: { syncedOnce?: boolean; updatedAt?: number } = {},
): Promise<void> {
  const clean = sanitizeSupportMessages(messages);
  const cacheKey = uid ?? 'guest';
  clearedScopes.delete(cacheKey);
  const previous = memoryCache.get(cacheKey);
  const meta: MessagesMeta = {
    messages: clean,
    updatedAt: opts.updatedAt ?? Date.now(),
    syncedOnce: opts.syncedOnce ?? previous?.syncedOnce ?? false,
  };
  memoryCache.set(cacheKey, meta);
  try {
    const encrypted = await encryptMessages(meta);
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

async function readLocalMessagesMeta(
  uid: string | null,
): Promise<MessagesMeta> {
  const cacheKey = uid ?? 'guest';
  try {
    const raw = localStorage.getItem(`${MESSAGES_STORAGE_PREFIX}${cacheKey}`);
    if (raw) {
      const decoded = await decryptMessages(raw);
      memoryCache.set(cacheKey, decoded);
      return decoded;
    }
    if (clearedScopes.has(cacheKey)) {
      return { messages: [], updatedAt: 0, syncedOnce: true };
    }
  } catch {
    /* fall back to in-memory cache */
  }
  return (
    memoryCache.get(cacheKey) ?? {
      messages: [],
      updatedAt: 0,
      syncedOnce: false,
    }
  );
}

/** Local custom messages only (for export; no cloud round-trip). */
export async function readLocalCustomSupportMessages(
  uid: string | null,
): Promise<SupportMessageTemplate[]> {
  return (await readLocalMessagesMeta(uid)).messages;
}

export async function loadCustomSupportMessages(
  uid: string | null,
): Promise<SupportMessageTemplate[]> {
  const meta = await readLocalMessagesMeta(uid);
  const local = meta.messages;
  if (!uid) return local;
  try {
    const { getUserDoc, setUserDoc } = await import('./db');
    const remote = await getUserDoc<{
      messages?: SupportMessageTemplate[];
      updatedAt?: number;
    }>(uid, 'settings', 'supportMessages');
    if (remote && Array.isArray(remote.messages)) {
      const cleanRemote = sanitizeSupportMessages(remote.messages);
      await writeLocalCustomSupportMessages(uid, cleanRemote, {
        syncedOnce: true,
        updatedAt: remote.updatedAt ?? Date.now(),
      });
      return cleanRemote;
    }
    if (meta.syncedOnce) {
      // Deleted elsewhere (or wiped): clear locally, never re-upload.
      await writeLocalCustomSupportMessages(uid, [], { syncedOnce: true });
      return [];
    }
    if (local.length > 0) {
      await setUserDoc(uid, 'settings', 'supportMessages', {
        messages: local,
        updatedAt: Date.now(),
      });
      await writeLocalCustomSupportMessages(uid, local, { syncedOnce: true });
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
  const { setUserDoc } = await import('./db');
  await setUserDoc(uid, 'settings', 'supportMessages', {
    messages: clean,
    updatedAt: Date.now(),
  });
  await writeLocalCustomSupportMessages(uid, clean, { syncedOnce: true });
}
