/**
 * Emergency contacts store: predefined verified helplines (see
 * ../data/helplines) plus the user's own contacts.
 *
 * Single source of truth: one account-scoped localStorage record
 * holding ONLY the user's own contacts and which predefined lines
 * they hid. Predefined lines themselves live in code, so a corrected
 * number ships with the app instead of rotting in storage.
 *
 * Every write dispatches EMERGENCY_CONTACTS_CHANGED_EVENT and
 * subscribeEmergencyContacts() also listens for cross-tab `storage`
 * events and account-scope switches, so Settings, Panic Mode and
 * Reach can all render from this one store and stay in sync.
 *
 * The record holds names + phone numbers the user typed, so it is
 * AES-GCM encrypted at rest with a non-extractable WebCrypto key in
 * IndexedDB — the same pattern as trustedContacts.ts/checkinStorage.ts
 * (CodeQL #9). The storage key is unchanged; only the value becomes
 * an encrypted envelope. Pre-encryption plain-JSON records are read
 * once and re-saved encrypted, so existing users lose nothing. The
 * key is registered in dataStores.ts (export / import / delete-all /
 * logout). If WebCrypto/IndexedDB is unavailable, contacts are kept
 * in memory for the session only — never written in clear text.
 *
 * Reads/writes stay synchronous for crisis screens: they serve an
 * in-memory cache while decryption/encryption happens behind it,
 * dispatching EMERGENCY_CONTACTS_CHANGED_EVENT when the decrypted
 * state lands so mounted screens re-render with the real contacts.
 */
import {
  PREDEFINED_HELPLINES,
  type Helpline,
  type HelplineCategory,
} from '../data/helplines';
import { fromBengaliDigits } from '../i18n/digits';
import { registerEncryptionKeyReset } from './encryptionKeys';

/** Companion helpline chunks expire after 90 days (see #565). */
export const HELPLINE_STALE_AFTER_DAYS = 90;

export function isHelplineStale(
  verifiedOn: string,
  now: number = Date.now(),
): boolean {
  const checked = Date.parse(verifiedOn);
  if (!Number.isFinite(checked)) return true;
  return now - checked > HELPLINE_STALE_AFTER_DAYS * 86_400_000;
}

/** ISO date by which a helpline must be re-verified, or null if invalid. */
export function nextHelplineReverificationDue(
  verifiedOn: string,
  days: number = HELPLINE_STALE_AFTER_DAYS,
): string | null {
  const checked = Date.parse(verifiedOn);
  if (!Number.isFinite(checked)) return null;
  const due = new Date(checked + days * 86_400_000);
  return Number.isFinite(due.getTime()) ? due.toISOString().slice(0, 10) : null;
}
import {
  DATA_SCOPE_CHANGED_EVENT,
  alwaysScopedKey,
  getActiveDataScope,
  type DataScope,
} from './dataStores';

export const EMERGENCY_CONTACTS_STORAGE_BASE = 'psw_emergency_contacts_v1';
export const EMERGENCY_CONTACTS_CHANGED_EVENT =
  'psw-emergency-contacts-changed';

export const emergencyContactsStorageKey = (scope: DataScope): string =>
  alwaysScopedKey(EMERGENCY_CONTACTS_STORAGE_BASE, scope);

export interface EmergencyContact {
  id: string;
  name: string;
  /** As typed by the user (display form); use telHref() to dial. */
  phone: string;
  note?: string;
}

export interface EmergencyContactsState {
  version: 1;
  contacts: EmergencyContact[];
  hiddenPredefinedIds: string[];
  updatedAt: number;
}

export const emptyEmergencyContactsState = (): EmergencyContactsState => ({
  version: 1,
  contacts: [],
  hiddenPredefinedIds: [],
  updatedAt: 0,
});

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export const MAX_CONTACT_NAME_LENGTH = 80;
export const MAX_CONTACT_NOTE_LENGTH = 200;
/** Short codes (999, 109, 16263) are legitimate emergency numbers. */
export const MIN_PHONE_DIGITS = 3;
export const MAX_PHONE_DIGITS = 15;

export type EmergencyContactError =
  | 'name-required'
  | 'name-too-long'
  | 'phone-required'
  | 'phone-invalid'
  | 'note-too-long'
  | 'duplicate-phone'
  | 'not-found';

export interface EmergencyContactInput {
  name: string;
  phone: string;
  note?: string;
}

export type ValidationResult =
  | { ok: true; value: { name: string; phone: string; note?: string } }
  | { ok: false; error: EmergencyContactError };

/** Digits only (leading + dropped) — for duplicate comparison. */
export function phoneDigits(phone: string): string {
  return fromBengaliDigits(phone).replace(/\D/g, '');
}

/** Dialable form: keep a leading +, drop spaces/dashes/parentheses. */
export function normalizePhoneForTel(phone: string): string {
  const trimmed = phone.trim();
  const digits = phoneDigits(trimmed);
  return trimmed.startsWith('+') ? `+${digits}` : digits;
}

export function telHref(phone: string): string {
  return `tel:${normalizePhoneForTel(phone)}`;
}

export function validateEmergencyContactInput(
  input: EmergencyContactInput,
): ValidationResult {
  const name = input.name.replace(/\s+/g, ' ').trim();
  if (!name) return { ok: false, error: 'name-required' };
  if (name.length > MAX_CONTACT_NAME_LENGTH) {
    return { ok: false, error: 'name-too-long' };
  }
  const phone = fromBengaliDigits(input.phone).replace(/\s+/g, ' ').trim();
  if (!phone) return { ok: false, error: 'phone-required' };
  // Digits, spaces, dashes, parentheses, and one leading + only.
  if (!/^\+?[\d\s()-]+$/.test(phone)) {
    return { ok: false, error: 'phone-invalid' };
  }
  const digits = phoneDigits(phone);
  if (digits.length < MIN_PHONE_DIGITS || digits.length > MAX_PHONE_DIGITS) {
    return { ok: false, error: 'phone-invalid' };
  }
  const note = input.note?.replace(/\s+/g, ' ').trim();
  if (note && note.length > MAX_CONTACT_NOTE_LENGTH) {
    return { ok: false, error: 'note-too-long' };
  }
  return {
    ok: true,
    value: { name, phone, ...(note ? { note } : {}) },
  };
}

function hasDuplicatePhone(
  contacts: EmergencyContact[],
  phone: string,
  exceptId?: string,
): boolean {
  const digits = phoneDigits(phone);
  return contacts.some(
    (c) => c.id !== exceptId && phoneDigits(c.phone) === digits,
  );
}

/* ------------------------------------------------------------------ */
/* Parsing (corrupt-data safe, export/import friendly)                  */
/* ------------------------------------------------------------------ */

const PREDEFINED_IDS = new Set(PREDEFINED_HELPLINES.map((h) => h.id));

function sanitizeContact(raw: unknown): EmergencyContact | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.name !== 'string' || typeof record.phone !== 'string') {
    return null;
  }
  const validated = validateEmergencyContactInput({
    name: record.name,
    phone: record.phone,
    note: typeof record.note === 'string' ? record.note : undefined,
  });
  if (!validated.ok) return null;
  const id =
    typeof record.id === 'string' && record.id.trim()
      ? record.id.trim()
      : `ec-imported-${phoneDigits(validated.value.phone)}`;
  return { id, ...validated.value };
}

/**
 * Parse an unknown value (stored JSON, an import file's section, …)
 * into a clean state. Anything unusable yields the empty state —
 * never a throw — and invalid entries are dropped individually so
 * one bad row cannot wipe the rest. Duplicate ids/phones keep the
 * first occurrence; unknown hidden-predefined ids are dropped.
 */
export function parseEmergencyContactsState(
  raw: unknown,
): EmergencyContactsState {
  if (!raw || typeof raw !== 'object') return emptyEmergencyContactsState();
  const record = raw as Record<string, unknown>;
  const contacts: EmergencyContact[] = [];
  const seenIds = new Set<string>();
  const seenPhones = new Set<string>();
  if (Array.isArray(record.contacts)) {
    for (const entry of record.contacts) {
      const contact = sanitizeContact(entry);
      if (!contact) continue;
      const digits = phoneDigits(contact.phone);
      if (seenIds.has(contact.id) || seenPhones.has(digits)) continue;
      seenIds.add(contact.id);
      seenPhones.add(digits);
      contacts.push(contact);
    }
  }
  const hiddenPredefinedIds: string[] = [];
  if (Array.isArray(record.hiddenPredefinedIds)) {
    for (const id of record.hiddenPredefinedIds) {
      if (
        typeof id === 'string' &&
        PREDEFINED_IDS.has(id) &&
        !hiddenPredefinedIds.includes(id)
      ) {
        hiddenPredefinedIds.push(id);
      }
    }
  }
  return {
    version: 1,
    contacts,
    hiddenPredefinedIds,
    updatedAt:
      typeof record.updatedAt === 'number' && record.updatedAt >= 0
        ? record.updatedAt
        : 0,
  };
}

/** Export shape: the state itself, versioned and self-describing. */
export function exportEmergencyContacts(
  state: EmergencyContactsState,
): EmergencyContactsState {
  return parseEmergencyContactsState(state);
}

/**
 * Validate an import payload. Returns the state to apply, or null
 * when the payload is not recognisably an emergency-contacts export
 * (so an unrelated backup section can never silently clear contacts).
 */
export function parseEmergencyContactsImport(
  raw: unknown,
): EmergencyContactsState | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  if (record.version !== 1) return null;
  if (!Array.isArray(record.contacts)) return null;
  if (
    record.hiddenPredefinedIds !== undefined &&
    !Array.isArray(record.hiddenPredefinedIds)
  ) {
    return null;
  }
  return parseEmergencyContactsState(record);
}

/* ------------------------------------------------------------------ */
/* Storage (AES-GCM encrypted at rest, synchronous cache API)          */
/* ------------------------------------------------------------------ */

const KEY_DB_NAME = 'psw-secure-storage';
const KEY_STORE_NAME = 'keys';
const KEY_ID = 'emergency-contacts-aes-gcm';

interface CacheEntry {
  state: EmergencyContactsState;
  /** The exact stored value this entry was derived from / last saw.
   *  A different stored value means another tab (or a wipe) changed
   *  it and the cache must re-derive instead of serving stale data. */
  rawSnapshot: string | null;
  /** True once `state` reached encrypted storage. Memory-only entries
   *  (encryption unavailable) must survive reads while storage still
   *  holds the snapshot they were written over. */
  persisted: boolean;
  /** An encrypted write of this state is queued/in flight. */
  pending?: boolean;
}

const memoryCache = new Map<string, CacheEntry>();
const hydrationInFlight = new Map<
  string,
  { raw: string; job: Promise<void> }
>();
const persistChains = new Map<string, Promise<void>>();
/** Bumped on cache clear so an encrypt/decrypt already in flight when
 *  a wipe/logout happens cannot resurrect deleted contacts. */
const generations = new Map<string, number>();

const cacheKeyOf = (scope: DataScope): string => scope ?? 'guest';
const generationOf = (cacheKey: string): number =>
  generations.get(cacheKey) ?? 0;

/** Forget the in-memory copy so wiped contacts cannot resurrect. */
export function clearEmergencyContactsCache(scope: DataScope): void {
  const cacheKey = cacheKeyOf(scope);
  memoryCache.delete(cacheKey);
  hydrationInFlight.delete(cacheKey);
  generations.set(cacheKey, generationOf(cacheKey) + 1);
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

async function encryptState(state: EmergencyContactsState): Promise<string> {
  const key = await getEncryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(JSON.stringify(state)),
  );
  return JSON.stringify({
    v: 1,
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(ciphertext)),
  });
}

export async function decryptState(
  raw: string,
): Promise<EmergencyContactsState> {
  const parsed = JSON.parse(raw) as { v?: number; iv?: string; data?: string };
  if (parsed.v !== 1 || !parsed.iv || !parsed.data) {
    throw new Error('unrecognised emergency-contacts cache format');
  }
  const key = await getEncryptionKey();
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(parsed.iv) },
    key,
    base64ToBytes(parsed.data),
  );
  return parseEmergencyContactsState(
    JSON.parse(new TextDecoder().decode(plaintext)) as unknown,
  );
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

function dispatchChanged(scope: DataScope): void {
  try {
    window.dispatchEvent(
      new CustomEvent(EMERGENCY_CONTACTS_CHANGED_EVENT, {
        detail: { scope },
      }),
    );
  } catch {
    /* non-DOM environment */
  }
}

function readRaw(scope: DataScope): string | null {
  try {
    return localStorage.getItem(emergencyContactsStorageKey(scope));
  } catch {
    return null;
  }
}

/**
 * Encrypt `state` into storage, serialized per scope so a slow write
 * can never overwrite a newer one. Aborts if the cache was cleared
 * (wipe/logout) while encryption was in flight. On failure the state
 * stays memory-only — never a clear-text fallback.
 */
function schedulePersist(
  scope: DataScope,
  state: EmergencyContactsState,
): Promise<void> {
  const cacheKey = cacheKeyOf(scope);
  const generation = generationOf(cacheKey);
  const queued = memoryCache.get(cacheKey);
  if (queued && queued.state === state) queued.pending = true;
  const job = async (): Promise<void> => {
    try {
      const encrypted = await encryptState(state);
      if (generationOf(cacheKey) !== generation) return;
      localStorage.setItem(emergencyContactsStorageKey(scope), encrypted);
      const entry = memoryCache.get(cacheKey);
      if (entry && entry.state === state) {
        entry.rawSnapshot = encrypted;
        entry.persisted = true;
      }
    } catch {
      /* memory-only for this session; stored bytes left untouched */
    } finally {
      const entry = memoryCache.get(cacheKey);
      if (entry && entry.state === state) entry.pending = false;
    }
  };
  const chain = (persistChains.get(cacheKey) ?? Promise.resolve()).then(job);
  persistChains.set(cacheKey, chain);
  return chain;
}

/** Wait until queued encrypted writes for a scope have landed. */
export async function flushEmergencyContactsWrites(
  scope: DataScope = getActiveDataScope(),
): Promise<void> {
  await persistChains.get(cacheKeyOf(scope));
}

/**
 * Decrypt the stored envelope into the cache, then notify so mounted
 * screens re-render. A corrupt/undecryptable value behaves as empty
 * (never a crash mid-crisis) and is left in place, not wiped.
 */
function scheduleHydration(scope: DataScope, raw: string): Promise<void> {
  const cacheKey = cacheKeyOf(scope);
  const existing = hydrationInFlight.get(cacheKey);
  if (existing && existing.raw === raw) return existing.job;
  if (existing) {
    // A different stored value arrived mid-decrypt: decrypt that next.
    return existing.job.then(() => scheduleHydration(scope, raw));
  }
  const generation = generationOf(cacheKey);
  const job = (async (): Promise<void> => {
    let state = emptyEmergencyContactsState();
    try {
      state = await decryptState(raw);
    } catch {
      /* corrupt/undecryptable: empty, stored bytes left untouched */
    }
    if (generationOf(cacheKey) !== generation) return;
    // Only adopt if storage still holds the value we decrypted; a
    // newer write (this tab or another) wins and re-derives on read.
    if (readRaw(scope) !== raw) return;
    const entry = memoryCache.get(cacheKey);
    if (entry && entry.rawSnapshot === raw && entry.persisted) return;
    // A newer local write is still encrypting; its state wins over
    // the envelope we just decrypted.
    if (entry?.pending) return;
    memoryCache.set(cacheKey, { state, rawSnapshot: raw, persisted: true });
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

export function readEmergencyContactsState(
  scope: DataScope = getActiveDataScope(),
): EmergencyContactsState {
  const cacheKey = cacheKeyOf(scope);
  const raw = readRaw(scope);
  const entry = memoryCache.get(cacheKey);
  if (entry && entry.rawSnapshot === raw) return entry.state;
  if (raw === null) {
    // Deleted (wipe/logout/another tab) or never written. A
    // memory-only entry written over this same empty slot was
    // already returned above via the snapshot match.
    memoryCache.delete(cacheKey);
    return emptyEmergencyContactsState();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    // Corrupt JSON: behave as empty rather than crashing a screen
    // someone may open mid-crisis. Stored bytes are left in place.
    const empty = emptyEmergencyContactsState();
    memoryCache.set(cacheKey, {
      state: empty,
      rawSnapshot: raw,
      persisted: true,
    });
    return empty;
  }
  if (isEncryptedEnvelope(parsed)) {
    // Serve the last known state (or empty on first load) while
    // decryption runs; the changed event re-renders with the real
    // contacts a moment later.
    void scheduleHydration(scope, raw);
    return entry?.state ?? emptyEmergencyContactsState();
  }
  // Pre-encryption plain-JSON record: serve it immediately (crisis
  // screens must not wait), then re-save it encrypted in place.
  const state = parseEmergencyContactsState(parsed);
  memoryCache.set(cacheKey, { state, rawSnapshot: raw, persisted: false });
  void schedulePersist(scope, state);
  return state;
}

/**
 * Async read that waits for decryption/migration — for export/import
 * and other non-crisis paths that must see the real contacts.
 */
export async function readEmergencyContactsStateAsync(
  scope: DataScope = getActiveDataScope(),
): Promise<EmergencyContactsState> {
  const state = readEmergencyContactsState(scope);
  const raw = readRaw(scope);
  if (raw !== null) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      /* corrupt: sync read already returned empty */
    }
    if (isEncryptedEnvelope(parsed)) {
      await scheduleHydration(scope, raw);
      return readEmergencyContactsState(scope);
    }
  }
  await flushEmergencyContactsWrites(scope);
  return state;
}

export function writeEmergencyContactsState(
  state: EmergencyContactsState,
  scope: DataScope = getActiveDataScope(),
): EmergencyContactsState {
  const clean: EmergencyContactsState = {
    ...parseEmergencyContactsState(state),
    updatedAt: Date.now(),
  };
  memoryCache.set(cacheKeyOf(scope), {
    state: clean,
    rawSnapshot: readRaw(scope),
    persisted: false,
  });
  void schedulePersist(scope, clean);
  dispatchChanged(scope);
  return clean;
}

/**
 * Subscribe to any change: writes in this tab, writes in another
 * tab (storage event), and account-scope switches. Returns an
 * unsubscribe function.
 */
export function subscribeEmergencyContacts(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (
      event.key === null ||
      event.key.startsWith(EMERGENCY_CONTACTS_STORAGE_BASE)
    ) {
      onChange();
    }
  };
  window.addEventListener(EMERGENCY_CONTACTS_CHANGED_EVENT, onChange);
  window.addEventListener(DATA_SCOPE_CHANGED_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EMERGENCY_CONTACTS_CHANGED_EVENT, onChange);
    window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/* ------------------------------------------------------------------ */
/* Mutations (read → change → write; each returns the new state)       */
/* ------------------------------------------------------------------ */

export type MutationResult =
  | { ok: true; state: EmergencyContactsState; contact?: EmergencyContact }
  | { ok: false; error: EmergencyContactError };

function newContactId(): string {
  try {
    return `ec-${crypto.randomUUID()}`;
  } catch {
    return `ec-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function addEmergencyContact(
  input: EmergencyContactInput,
  scope: DataScope = getActiveDataScope(),
): MutationResult {
  const validated = validateEmergencyContactInput(input);
  if (!validated.ok) return validated;
  const state = readEmergencyContactsState(scope);
  if (hasDuplicatePhone(state.contacts, validated.value.phone)) {
    return { ok: false, error: 'duplicate-phone' };
  }
  const contact: EmergencyContact = { id: newContactId(), ...validated.value };
  const next = writeEmergencyContactsState(
    { ...state, contacts: [...state.contacts, contact] },
    scope,
  );
  return { ok: true, state: next, contact };
}

export function updateEmergencyContact(
  id: string,
  input: EmergencyContactInput,
  scope: DataScope = getActiveDataScope(),
): MutationResult {
  const validated = validateEmergencyContactInput(input);
  if (!validated.ok) return validated;
  const state = readEmergencyContactsState(scope);
  if (!state.contacts.some((c) => c.id === id)) {
    return { ok: false, error: 'not-found' };
  }
  if (hasDuplicatePhone(state.contacts, validated.value.phone, id)) {
    return { ok: false, error: 'duplicate-phone' };
  }
  const contact: EmergencyContact = { id, ...validated.value };
  const next = writeEmergencyContactsState(
    {
      ...state,
      contacts: state.contacts.map((c) => (c.id === id ? contact : c)),
    },
    scope,
  );
  return { ok: true, state: next, contact };
}

export function deleteEmergencyContact(
  id: string,
  scope: DataScope = getActiveDataScope(),
): MutationResult {
  const state = readEmergencyContactsState(scope);
  if (!state.contacts.some((c) => c.id === id)) {
    return { ok: false, error: 'not-found' };
  }
  const next = writeEmergencyContactsState(
    { ...state, contacts: state.contacts.filter((c) => c.id !== id) },
    scope,
  );
  return { ok: true, state: next };
}

export function hidePredefinedHelpline(
  id: string,
  scope: DataScope = getActiveDataScope(),
): EmergencyContactsState {
  const state = readEmergencyContactsState(scope);
  if (!PREDEFINED_IDS.has(id) || state.hiddenPredefinedIds.includes(id)) {
    return state;
  }
  return writeEmergencyContactsState(
    { ...state, hiddenPredefinedIds: [...state.hiddenPredefinedIds, id] },
    scope,
  );
}

export function restorePredefinedHelpline(
  id: string,
  scope: DataScope = getActiveDataScope(),
): EmergencyContactsState {
  const state = readEmergencyContactsState(scope);
  if (!state.hiddenPredefinedIds.includes(id)) return state;
  return writeEmergencyContactsState(
    {
      ...state,
      hiddenPredefinedIds: state.hiddenPredefinedIds.filter((h) => h !== id),
    },
    scope,
  );
}

export function restoreAllPredefinedHelplines(
  scope: DataScope = getActiveDataScope(),
): EmergencyContactsState {
  const state = readEmergencyContactsState(scope);
  if (state.hiddenPredefinedIds.length === 0) return state;
  return writeEmergencyContactsState(
    { ...state, hiddenPredefinedIds: [] },
    scope,
  );
}

/** Replace the whole record from an import payload; null if invalid. */
export function importEmergencyContacts(
  raw: unknown,
  scope: DataScope = getActiveDataScope(),
): EmergencyContactsState | null {
  const parsed = parseEmergencyContactsImport(raw);
  if (!parsed) return null;
  return writeEmergencyContactsState(parsed, scope);
}

/* ------------------------------------------------------------------ */
/* Derived views                                                       */
/* ------------------------------------------------------------------ */

export function visiblePredefinedHelplines(
  state: EmergencyContactsState,
): Helpline[] {
  const hidden = new Set(state.hiddenPredefinedIds);
  return PREDEFINED_HELPLINES.filter((h) => !hidden.has(h.id));
}

export function hiddenPredefinedHelplines(
  state: EmergencyContactsState,
): Helpline[] {
  const hidden = new Set(state.hiddenPredefinedIds);
  return PREDEFINED_HELPLINES.filter((h) => hidden.has(h.id));
}

export type HelplineFilter = 'all' | HelplineCategory;

export const HELPLINE_FILTERS: readonly {
  value: HelplineFilter;
  en: string;
  bn: string;
}[] = [
  { value: 'all', en: 'All', bn: 'সব' },
  { value: 'emergency', en: 'Emergency', bn: 'জরুরি' },
  { value: 'emotional-support', en: 'Emotional support', bn: 'মানসিক সাপোর্ট' },
  { value: 'mental-health', en: 'Mental health', bn: 'মানসিক স্বাস্থ্য' },
  { value: 'health-advice', en: 'Health advice', bn: 'স্বাস্থ্য পরামর্শ' },
  { value: 'women-children', en: 'Women & children', bn: 'নারী ও শিশু' },
  { value: 'children', en: 'Children', bn: 'শিশু' },
  { value: 'hospital', en: 'Hospital', bn: 'হাসপাতাল' },
];

/**
 * View-only category filter (#471). 999 stays visible and first under
 * every filter; hidden/restore state is untouched (this only narrows
 * the already-visible list, it never resurrects a hidden line).
 */
export function filterHelplinesByCategory(
  helplines: readonly Helpline[],
  filter: HelplineFilter,
): Helpline[] {
  const pinned = helplines.filter((h) => h.id === 'bd-999');
  const rest = helplines.filter(
    (h) => h.id !== 'bd-999' && (filter === 'all' || h.category === filter),
  );
  return [...pinned, ...rest];
}

