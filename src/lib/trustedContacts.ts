/**
 * Trusted relatives & friends contacts (phone, WhatsApp, SMS, email).
 * Synced privately under `users/{uid}/settings/trustedContacts` so phone and
 * desktop stay aligned. The local cache is AES-GCM encrypted with a
 * non-extractable WebCrypto key held in IndexedDB; contact details are never
 * written to localStorage in clear text. If WebCrypto/IndexedDB is
 * unavailable, contacts are kept in memory for the session only.
 */
import { registerEncryptionKeyReset } from './encryptionKeys';
import { fromBengaliDigits } from '../i18n/format';
import type { TrustedContact } from '../types';
// ./db (Firestore) is imported dynamically in the sync functions below
// so the emergency-contact UI in the entry chunk does not pull the
// Firestore SDK into the sign-in/guest first screen (#123). Local
// encrypted contacts work without it.

const CONTACTS_STORAGE_PREFIX = 'psw_trusted_contacts_enc_';
const LEGACY_CONTACTS_STORAGE_PREFIX = 'psw_trusted_contacts_';
const LEGACY_EMAIL_STORAGE_PREFIX = 'psw_emergency_contacts_';
const KEY_DB_NAME = 'psw-secure-storage';
const KEY_STORE_NAME = 'keys';
const KEY_ID = 'trusted-contacts-aes-gcm';

interface ContactsMeta {
  contacts: TrustedContact[];
  updatedAt: number;
  /** True once this local copy has been seen in / written to the cloud.
   *  If the cloud doc later disappears (wipe on another device), a
   *  synced local copy must be cleared, not re-uploaded. */
  syncedOnce: boolean;
}

const memoryCache = new Map<string, ContactsMeta>();
const clearedScopes = new Set<string>();

/** Forget the in-memory copy so wiped contacts cannot resurrect. */
export function clearTrustedContactsCache(uid: string | null): void {
  const cacheKey = uid ?? 'guest';
  memoryCache.delete(cacheKey);
  clearedScopes.add(cacheKey);
}

/**
 * Practical email validation for outreach (not full RFC 5322): one `@`,
 * no spaces, a dotted domain with a real-looking TLD, sane lengths.
 * Used before any mailto / auto-email attempt so a typo'd address is
 * flagged to the user instead of silently "sent" nowhere.
 */
export function isValidEmail(value?: string | null): boolean {
  if (!value) return false;
  const email = value.trim();
  if (!email || email.length > 254 || /\s/.test(email)) return false;
  const at = email.lastIndexOf('@');
  if (at <= 0 || at !== email.indexOf('@')) return false;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (
    !local ||
    local.length > 64 ||
    local.startsWith('.') ||
    local.endsWith('.')
  ) {
    return false;
  }
  if (!/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)) return false;
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  if (
    labels.some(
      (label) =>
        !label ||
        label.length > 63 ||
        label.startsWith('-') ||
        label.endsWith('-') ||
        !/^[A-Za-z0-9-]+$/.test(label),
    )
  ) {
    return false;
  }
  return /^[A-Za-z]{2,}$/.test(labels[labels.length - 1]);
}

export function parseLegacyContactsText(value: string): TrustedContact[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const named = line.match(/^(.*?)\s*<([^<>]+)>$/);
      const email = named ? named[2].trim() : line;
      const name = named ? named[1].trim() || email : email;
      return {
        id: `legacy-${index}-${email}`,
        name,
        email,
      };
    })
    .filter((c) => isValidEmail(c.email));
}

function isTrustedContactArray(value: unknown): value is TrustedContact[] {
  return (
    Array.isArray(value) &&
    value.every((c) =>
      Boolean(
        c &&
        typeof c === 'object' &&
        typeof (c as TrustedContact).name === 'string',
      ),
    )
  );
}

/**
 * Strip `undefined` and blank optional fields before storing locally or writing
 * to Firestore (Firestore `setDoc` throws on `undefined` properties inside arrays).
 */
export function sanitizeTrustedContact(
  contact: TrustedContact,
): TrustedContact {
  const clean: TrustedContact = {
    id: contact.id || `c-${Date.now()}`,
    name: contact.name.trim(),
  };
  const relation = contact.relation?.trim();
  const phone = contact.phone?.trim();
  const email = contact.email?.trim();
  const message = contact.message?.trim();
  if (relation) clean.relation = relation;
  if (phone) clean.phone = phone;
  if (email) clean.email = email;
  if (message) clean.message = message;
  return clean;
}

export function sanitizeTrustedContacts(
  contacts: TrustedContact[],
): TrustedContact[] {
  return contacts
    .filter((c) => Boolean(c && c.name?.trim()))
    .map(sanitizeTrustedContact);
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
      request.result.createObjectStore(KEY_STORE_NAME);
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

async function encryptContacts(meta: ContactsMeta): Promise<string> {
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

export async function decryptContacts(raw: string): Promise<ContactsMeta> {
  const empty: ContactsMeta = { contacts: [], updatedAt: 0, syncedOnce: false };
  const parsed = JSON.parse(raw) as { v?: number; iv?: string; data?: string };
  if (parsed.v !== 1 || !parsed.iv || !parsed.data) return empty;
  const key = await getEncryptionKey();
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(parsed.iv) },
    key,
    base64ToBytes(parsed.data),
  );
  const decoded = JSON.parse(new TextDecoder().decode(plaintext)) as unknown;
  // Legacy payloads were a bare array (never synced-flagged).
  if (isTrustedContactArray(decoded)) {
    return { contacts: decoded, updatedAt: 0, syncedOnce: false };
  }
  if (decoded && typeof decoded === 'object') {
    const meta = decoded as Partial<ContactsMeta>;
    if (isTrustedContactArray(meta.contacts)) {
      return {
        contacts: meta.contacts,
        updatedAt: typeof meta.updatedAt === 'number' ? meta.updatedAt : 0,
        syncedOnce: meta.syncedOnce === true,
      };
    }
  }
  return empty;
}

function removeLegacyPlaintext(uid: string | null) {
  try {
    localStorage.removeItem(
      `${LEGACY_CONTACTS_STORAGE_PREFIX}${uid ?? 'guest'}`,
    );
    localStorage.removeItem(`${LEGACY_EMAIL_STORAGE_PREFIX}${uid ?? 'guest'}`);
  } catch {
    /* ignore storage errors */
  }
}

async function readLocalContactsMeta(
  uid: string | null,
): Promise<ContactsMeta> {
  const cacheKey = uid ?? 'guest';
  try {
    const raw = localStorage.getItem(`${CONTACTS_STORAGE_PREFIX}${cacheKey}`);
    if (raw) {
      const meta = await decryptContacts(raw);
      memoryCache.set(cacheKey, meta);
      removeLegacyPlaintext(uid);
      return meta;
    }
    if (clearedScopes.has(cacheKey)) {
      return { contacts: [], updatedAt: 0, syncedOnce: true };
    }
    // One-time migration: read any pre-encryption clear-text cache, re-store
    // it encrypted, and delete the clear-text copies.
    const legacyRaw = localStorage.getItem(
      `${LEGACY_CONTACTS_STORAGE_PREFIX}${cacheKey}`,
    );
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw) as unknown;
      if (isTrustedContactArray(parsed)) {
        await writeLocalTrustedContacts(uid, parsed);
        return (
          memoryCache.get(cacheKey) ?? {
            contacts: parsed,
            updatedAt: 0,
            syncedOnce: false,
          }
        );
      }
    }
    const legacy = localStorage.getItem(
      `${LEGACY_EMAIL_STORAGE_PREFIX}${cacheKey}`,
    );
    if (legacy) {
      const contacts = parseLegacyContactsText(legacy);
      await writeLocalTrustedContacts(uid, contacts);
      return (
        memoryCache.get(cacheKey) ?? {
          contacts,
          updatedAt: 0,
          syncedOnce: false,
        }
      );
    }
  } catch {
    /* fall through to the in-memory cache */
  }
  return (
    memoryCache.get(cacheKey) ?? {
      contacts: [],
      updatedAt: 0,
      syncedOnce: false,
    }
  );
}

export async function readLocalTrustedContacts(
  uid: string | null,
): Promise<TrustedContact[]> {
  return (await readLocalContactsMeta(uid)).contacts;
}

export async function writeLocalTrustedContacts(
  uid: string | null,
  contacts: TrustedContact[],
  opts: { syncedOnce?: boolean; updatedAt?: number } = {},
): Promise<void> {
  const cleanContacts = sanitizeTrustedContacts(contacts);
  const cacheKey = uid ?? 'guest';
  clearedScopes.delete(cacheKey);
  const previous = memoryCache.get(cacheKey);
  const meta: ContactsMeta = {
    contacts: cleanContacts,
    updatedAt: opts.updatedAt ?? Date.now(),
    syncedOnce: opts.syncedOnce ?? previous?.syncedOnce ?? false,
  };
  memoryCache.set(cacheKey, meta);
  try {
    const encrypted = await encryptContacts(meta);
    localStorage.setItem(`${CONTACTS_STORAGE_PREFIX}${cacheKey}`, encrypted);
  } catch {
    // No secure storage available: keep contacts in memory only rather than
    // falling back to clear-text persistence.
    try {
      localStorage.removeItem(`${CONTACTS_STORAGE_PREFIX}${cacheKey}`);
    } catch {
      /* ignore storage errors */
    }
  }
  removeLegacyPlaintext(uid);
  window.dispatchEvent(new Event('psw-contacts-changed'));
}

export async function loadTrustedContacts(
  uid: string | null,
): Promise<TrustedContact[]> {
  const meta = await readLocalContactsMeta(uid);
  const local = sanitizeTrustedContacts(meta.contacts);
  if (!uid) return local;
  try {
    const { getUserDoc, setUserDoc } = await import('./db');
    const remote = await getUserDoc<{
      contacts?: TrustedContact[];
      updatedAt?: number;
    }>(uid, 'settings', 'trustedContacts');
    if (remote && Array.isArray(remote.contacts)) {
      const cleanRemote = sanitizeTrustedContacts(remote.contacts);
      await writeLocalTrustedContacts(uid, cleanRemote, {
        syncedOnce: true,
        updatedAt: remote.updatedAt ?? Date.now(),
      });
      return cleanRemote;
    }
    if (meta.syncedOnce) {
      // This copy was synced before and the cloud doc is gone: the
      // contacts were deleted (wipe / another device). Clear the
      // local copy instead of resurrecting it by re-uploading.
      await writeLocalTrustedContacts(uid, [], { syncedOnce: true });
      return [];
    }
    // Migrate local-only legacy contacts into account sync once found.
    if (local.length > 0) {
      await setUserDoc(uid, 'settings', 'trustedContacts', {
        contacts: local,
        updatedAt: Date.now(),
      });
      await writeLocalTrustedContacts(uid, local, { syncedOnce: true });
    }
  } catch {
    /* fall back to local cache offline */
  }
  return local;
}

export async function saveTrustedContacts(
  uid: string | null,
  contacts: TrustedContact[],
): Promise<void> {
  const cleanContacts = sanitizeTrustedContacts(contacts);
  await writeLocalTrustedContacts(uid, cleanContacts);
  if (!uid) return;
  const { setUserDoc } = await import('./db');
  await setUserDoc(uid, 'settings', 'trustedContacts', {
    contacts: cleanContacts,
    updatedAt: Date.now(),
  });
  await writeLocalTrustedContacts(uid, cleanContacts, { syncedOnce: true });
}

export function cleanTelNumber(phone?: string): string {
  if (!phone) return '';
  const cleaned = fromBengaliDigits(phone).trim().replace(/[^\d+]/g, '');
  return cleaned.replace(/\D/g, '').length >= 5 ? cleaned : '';
}

export function cleanWhatsAppDigits(phone?: string): string {
  const tel = cleanTelNumber(phone);
  return tel.replace(/\D/g, '');
}

export function buildSupportMessage({
  senderName,
  templateLabel,
  symptoms,
  note,
  location,
  lang = 'en',
}: {
  senderName: string;
  templateLabel: string;
  symptoms: string[];
  note: string;
  location?: { latitude: number; longitude: number; accuracy: number } | null;
  /** Scaffolding language; symptom/note text arrives already localized. */
  lang?: 'en' | 'bn';
}): string {
  const bn = lang === 'bn';
  const lines = bn
    ? [
        `${senderName} যোগাযোগ করেছেন (${templateLabel})।`,
        `সময়: ${new Date().toLocaleString('bn-BD')}`,
      ]
    : [
        `${senderName} reached out (${templateLabel}).`,
        `Time: ${new Date().toLocaleString()}`,
      ];
  if (symptoms.length > 0) {
    lines.push(
      bn
        ? `আমি যা অনুভব করছি: ${symptoms.join(', ')}`
        : `What I'm feeling: ${symptoms.join(', ')}`,
    );
  }
  if (note.trim()) {
    lines.push(bn ? `বার্তা: ${note.trim()}` : `Message: ${note.trim()}`);
  }
  if (location) {
    lines.push(
      bn
        ? `অবস্থান (~${Math.round(location.accuracy)} মিটার): https://www.google.com/maps/search/?api=1&query=${location.latitude},${location.longitude}`
        : `Location (~${Math.round(location.accuracy)}m): https://www.google.com/maps/search/?api=1&query=${location.latitude},${location.longitude}`,
    );
  }
  lines.push(
    '',
    bn
      ? 'দেখলেই দয়া করে কল বা মেসেজ করুন। আমি উত্তর না দিলে, বুকে ব্যথা, শ্বাসকষ্ট বা অজ্ঞান লাগার কথা বললে, অথবা মনে হলে আমি সরাসরি বিপদে আছি, দয়া করে প্রথমে 999-এ কল করুন। কাছাকাছি থাকলে দয়া করে এসে আমার পাশে থাকুন।'
      : "Please call or message me when you see this. If I don't reply, say I have chest pain, trouble breathing, or feel faint, or you think I may be in immediate danger, please call 999 first. If you are nearby, please come and stay with me.", 
  );
  return lines.join('\n');
}
