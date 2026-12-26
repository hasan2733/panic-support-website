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
 * PRIVACY NOTE for the coordinator: unlike trustedContacts.ts (which
 * AES-GCM-encrypts its local cache), this record is plain JSON, as
 * specified for this area. It contains names + phone numbers the
 * user typed. Before shipping, decide deliberately: register this
 * key in dataStores.ts (export / import / delete-all / logout), and
 * either accept plain storage, encrypt like trustedContacts, or
 * merge "my contacts" into trustedContacts so personal contacts
 * have exactly one canonical home. Do not ship it unregistered —
 * delete-all would leave it behind.
 */
import { PREDEFINED_HELPLINES, type Helpline } from '../data/helplines';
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
  return phone.replace(/\D/g, '');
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
  const phone = input.phone.replace(/\s+/g, ' ').trim();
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
/* Storage                                                             */
/* ------------------------------------------------------------------ */

export function readEmergencyContactsState(
  scope: DataScope = getActiveDataScope(),
): EmergencyContactsState {
  try {
    const raw = localStorage.getItem(emergencyContactsStorageKey(scope));
    if (!raw) return emptyEmergencyContactsState();
    return parseEmergencyContactsState(JSON.parse(raw) as unknown);
  } catch {
    // Corrupt JSON or storage unavailable: behave as empty rather
    // than crashing a screen someone may open mid-crisis.
    return emptyEmergencyContactsState();
  }
}

export function writeEmergencyContactsState(
  state: EmergencyContactsState,
  scope: DataScope = getActiveDataScope(),
): EmergencyContactsState {
  const clean: EmergencyContactsState = {
    ...parseEmergencyContactsState(state),
    updatedAt: Date.now(),
  };
  try {
    localStorage.setItem(
      emergencyContactsStorageKey(scope),
      JSON.stringify(clean),
    );
  } catch {
    /* storage full/blocked: still notify so UI reflects the attempt */
  }
  try {
    window.dispatchEvent(
      new CustomEvent(EMERGENCY_CONTACTS_CHANGED_EVENT, {
        detail: { scope },
      }),
    );
  } catch {
    /* non-DOM environment */
  }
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
