/**
 * Trusted relatives & friends contacts (phone, WhatsApp, SMS, email).
 * Synced privately under `users/{uid}/settings/trustedContacts` so phone and
 * desktop stay aligned. The local cache is AES-GCM encrypted with a
 * non-extractable WebCrypto key held in IndexedDB; contact details are never
 * written to localStorage in clear text. If WebCrypto/IndexedDB is
 * unavailable, contacts are kept in memory for the session only.
 */
import type { TrustedContact } from '../types';
import { getUserDoc, setUserDoc } from './db';

const CONTACTS_STORAGE_PREFIX = 'psw_trusted_contacts_enc_';
const LEGACY_CONTACTS_STORAGE_PREFIX = 'psw_trusted_contacts_';
const LEGACY_EMAIL_STORAGE_PREFIX = 'psw_emergency_contacts_';
const KEY_DB_NAME = 'psw-secure-storage';
const KEY_STORE_NAME = 'keys';
const KEY_ID = 'trusted-contacts-aes-gcm';

const memoryCache = new Map<string, TrustedContact[]>();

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
    .filter((c) => Boolean(c.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)));
}

function isTrustedContactArray(value: unknown): value is TrustedContact[] {
  return (
    Array.isArray(value) &&
    value.every(
      (c) => Boolean(c && typeof c === 'object' && typeof (c as TrustedContact).name === 'string'),
    )
  );
}

/**
 * Strip `undefined` and blank optional fields before storing locally or writing
 * to Firestore (Firestore `setDoc` throws on `undefined` properties inside arrays).
 */
export function sanitizeTrustedContact(contact: TrustedContact): TrustedContact {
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

export function sanitizeTrustedContacts(contacts: TrustedContact[]): TrustedContact[] {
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
    // Allow a later retry if IndexedDB/WebCrypto was temporarily unavailable.
    keyPromise.catch(() => {
      keyPromise = null;
    });
  }
  return keyPromise;
}

async function encryptContacts(contacts: TrustedContact[]): Promise<string> {
  const key = await getEncryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(contacts));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  return JSON.stringify({
    v: 1,
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(ciphertext)),
  });
}

async function decryptContacts(raw: string): Promise<TrustedContact[]> {
  const parsed = JSON.parse(raw) as { v?: number; iv?: string; data?: string };
  if (parsed.v !== 1 || !parsed.iv || !parsed.data) return [];
  const key = await getEncryptionKey();
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(parsed.iv) },
    key,
    base64ToBytes(parsed.data),
  );
  const contacts = JSON.parse(new TextDecoder().decode(plaintext)) as unknown;
  return isTrustedContactArray(contacts) ? contacts : [];
}

function removeLegacyPlaintext(uid: string | null) {
  try {
    localStorage.removeItem(`${LEGACY_CONTACTS_STORAGE_PREFIX}${uid ?? 'guest'}`);
    localStorage.removeItem(`${LEGACY_EMAIL_STORAGE_PREFIX}${uid ?? 'guest'}`);
  } catch {
    /* ignore storage errors */
  }
}

export async function readLocalTrustedContacts(
  uid: string | null,
): Promise<TrustedContact[]> {
  const cacheKey = uid ?? 'guest';
  try {
    const raw = localStorage.getItem(`${CONTACTS_STORAGE_PREFIX}${cacheKey}`);
    if (raw) {
      const contacts = await decryptContacts(raw);
      memoryCache.set(cacheKey, contacts);
      removeLegacyPlaintext(uid);
      return contacts;
    }
    // One-time migration: read any pre-encryption clear-text cache, re-store
    // it encrypted, and delete the clear-text copies.
    const legacyRaw = localStorage.getItem(`${LEGACY_CONTACTS_STORAGE_PREFIX}${cacheKey}`);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw) as unknown;
      if (isTrustedContactArray(parsed)) {
        await writeLocalTrustedContacts(uid, parsed);
        return parsed;
      }
    }
    const legacy = localStorage.getItem(`${LEGACY_EMAIL_STORAGE_PREFIX}${cacheKey}`);
    if (legacy) {
      const contacts = parseLegacyContactsText(legacy);
      await writeLocalTrustedContacts(uid, contacts);
      return contacts;
    }
  } catch {
    /* fall through to the in-memory cache */
  }
  return memoryCache.get(cacheKey) ?? [];
}

export async function writeLocalTrustedContacts(
  uid: string | null,
  contacts: TrustedContact[],
): Promise<void> {
  const cleanContacts = sanitizeTrustedContacts(contacts);
  const cacheKey = uid ?? 'guest';
  memoryCache.set(cacheKey, cleanContacts);
  try {
    const encrypted = await encryptContacts(cleanContacts);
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

export async function loadTrustedContacts(uid: string | null): Promise<TrustedContact[]> {
  const local = sanitizeTrustedContacts(await readLocalTrustedContacts(uid));
  if (!uid) return local;
  try {
    const remote = await getUserDoc<{ contacts?: TrustedContact[] }>(
      uid,
      'settings',
      'trustedContacts',
    );
    if (remote && Array.isArray(remote.contacts)) {
      const cleanRemote = sanitizeTrustedContacts(remote.contacts);
      await writeLocalTrustedContacts(uid, cleanRemote);
      return cleanRemote;
    }
    // Migrate local-only legacy contacts into account sync once found.
    if (local.length > 0) {
      await setUserDoc(uid, 'settings', 'trustedContacts', {
        contacts: local,
        updatedAt: Date.now(),
      });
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
  await setUserDoc(uid, 'settings', 'trustedContacts', {
    contacts: cleanContacts,
    updatedAt: Date.now(),
  });
}

export function cleanTelNumber(phone?: string): string {
  if (!phone) return '';
  const cleaned = phone.trim().replace(/[^\d+]/g, '');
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
}: {
  senderName: string;
  templateLabel: string;
  symptoms: string[];
  note: string;
  location?: { latitude: number; longitude: number; accuracy: number } | null;
}): string {
  const lines = [
    `${senderName} reached out (${templateLabel}).`,
    `Time: ${new Date().toLocaleString()}`,
  ];
  if (symptoms.length > 0) {
    lines.push(`What I'm feeling: ${symptoms.join(', ')}`);
  }
  if (note.trim()) {
    lines.push(`Message: ${note.trim()}`);
  }
  if (location) {
    lines.push(
      `Location (~${Math.round(location.accuracy)}m): https://www.google.com/maps/search/?api=1&query=${location.latitude},${location.longitude}`,
    );
  }
  lines.push('', 'Please call or message me when you see this.');
  return lines.join('\n');
}
