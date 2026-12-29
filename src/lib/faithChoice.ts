/**
 * Self-selected faith / reflection path (issue #350).
 *
 * Neutral chooser rules:
 * - Nothing is pre-selected and nothing is pushed. A new user (guest or
 *   signed in) has NO choice until they pick one themselves.
 * - Religion is never inferred from name, language, location, or use.
 * - The choice is changeable and clearable at any time (Faith Corner
 *   and Settings both render the same chooser).
 *
 * Privacy: the choice is stored ONLY on this device, scoped per
 * account (guest scope keeps the historical unscoped key shape), and
 * AES-GCM encrypted at rest (issue #512) via encryptedObjectStore —
 * religious-belief data must not sit in clear text in localStorage.
 * It is never synced to Firestore — unlike faithNotes, which a
 * signed-in user explicitly writes and saves to their account. It is
 * registered in lib/dataStores.ts so import validation, delete-all
 * and logout cleanup cover it; new exports deliberately omit it (a
 * readable backup file must not carry a plain faith choice), while
 * old plain backups still import.
 *
 * Migration: a pre-#512 plain choice string, or a pre-#350 Islamic
 * opt-in boolean (#125 — itself plain religious-belief data), is
 * served once and re-saved encrypted in place; the legacy boolean
 * key is removed and never written again. A corrupt/undecryptable
 * envelope reads as no choice, never a clear-text fallback.
 *
 * Sync reads: while an envelope decrypts, `pending` is true and the
 * choice reads as null — nothing is ever pre-selected or guessed,
 * so the worst case is a brief "nothing chosen" until the real
 * choice lands and subscribers re-render. The chooser disables its
 * radios while pending so a tap cannot overwrite the saved choice
 * before it has been read.
 */
import { getActiveDataScope, scopedKey, type DataScope } from './dataStores';
import { createEncryptedObjectStore } from './encryptedObjectStore';

export type FaithChoice = 'islam' | 'hinduism' | 'christianity' | 'secular';

export const FAITH_CHOICES: readonly FaithChoice[] = [
  'islam',
  'hinduism',
  'christianity',
  'secular',
];

export const FAITH_CHOICE_STORAGE_KEY = 'psw_faith_choice';
export const LEGACY_ISLAMIC_COMFORT_KEY = 'psw_islamic_comfort_opt_in';
export const FAITH_CHOICE_CHANGED_EVENT = 'psw-faith-choice-changed';

export const isFaithChoice = (value: unknown): value is FaithChoice =>
  typeof value === 'string' &&
  (FAITH_CHOICES as readonly string[]).includes(value);

export const faithChoiceStorageKey = (
  scope: DataScope = getActiveDataScope(),
) => scopedKey(FAITH_CHOICE_STORAGE_KEY, scope);

export const legacyIslamicComfortStorageKey = (
  scope: DataScope = getActiveDataScope(),
) => scopedKey(LEGACY_ISLAMIC_COMFORT_KEY, scope);

interface FaithChoiceRecord {
  choice: FaithChoice | null;
}

const parseFaithChoiceRecord = (value: unknown): FaithChoiceRecord => {
  if (value && typeof value === 'object') {
    const choice = (value as Record<string, unknown>).choice;
    if (isFaithChoice(choice)) return { choice };
  }
  return { choice: null };
};

const store = createEncryptedObjectStore<FaithChoiceRecord>({
  keyId: 'faith-choice-aes-gcm',
  storageKey: faithChoiceStorageKey,
  storageKeyPrefix: FAITH_CHOICE_STORAGE_KEY,
  parse: parseFaithChoiceRecord,
  empty: () => ({ choice: null }),
  changedEvent: FAITH_CHOICE_CHANGED_EVENT,
});

/** Plain values already handed to the encrypted store this session,
 *  so a re-read (changed event -> refresh -> read) cannot re-enter
 *  the migration write while the encrypt is still in flight. */
const migratingPlain = new Set<string>();

function migratePlainChoice(choice: FaithChoice, scope: DataScope): void {
  const guard = `${scope ?? 'guest'}:${choice}`;
  if (!migratingPlain.has(guard)) {
    migratingPlain.add(guard);
    store.write({ choice }, scope);
  }
  removeLegacyOptIn(scope);
}

function removeLegacyOptIn(scope: DataScope): void {
  try {
    localStorage.removeItem(legacyIslamicComfortStorageKey(scope));
  } catch {
    /* storage unavailable */
  }
}

/**
 * The user's explicit choice, or null when they have not chosen.
 * `pending` is true while an encrypted choice is still decrypting:
 * the choice then reads as null (nothing pre-selected or guessed)
 * and the changed event fires when the real value lands. Callers
 * must not write while pending.
 */
export function readFaithChoiceState(
  scope: DataScope = getActiveDataScope(),
): { choice: FaithChoice | null; pending: boolean } {
  let raw: string | null;
  let legacy: string | null;
  try {
    raw = localStorage.getItem(faithChoiceStorageKey(scope));
    legacy = localStorage.getItem(legacyIslamicComfortStorageKey(scope));
  } catch {
    return { choice: null, pending: false };
  }
  if (raw !== null && isFaithChoice(raw)) {
    // Pre-#512 plain choice: serve it now, re-save encrypted in
    // place, and drop the plain legacy boolean for good.
    migratePlainChoice(raw, scope);
    return { choice: raw, pending: false };
  }
  if (raw !== null) {
    // Encrypted envelope (or corrupt value = no choice). The legacy
    // boolean must not resurrect or contradict it, and must not
    // stay behind as plain religious-belief data.
    if (legacy !== null) removeLegacyOptIn(scope);
    const { value, pending } = store.read(scope);
    return { choice: value.choice, pending };
  }
  if (legacy === 'true') {
    // Pre-#350 explicit Islamic opt-in counts as that user's choice:
    // migrate it into the encrypted store, remove the plain boolean.
    migratePlainChoice('islam', scope);
    return { choice: 'islam', pending: false };
  }
  if (legacy !== null) removeLegacyOptIn(scope);
  // No stored bytes yet: a choice written this session may still be
  // encrypting — the store cache holds it, so ask the store rather
  // than reporting "nothing chosen" over a just-made choice.
  const { value, pending } = store.read(scope);
  return { choice: value.choice, pending };
}

/**
 * The user's explicit choice, or null when they have not chosen
 * (or while it is still decrypting — see readFaithChoiceState).
 */
export function readFaithChoice(
  scope: DataScope = getActiveDataScope(),
): FaithChoice | null {
  return readFaithChoiceState(scope).choice;
}

/** Async read that waits for decryption/migration (export/import). */
export async function readFaithChoiceAsync(
  scope: DataScope = getActiveDataScope(),
): Promise<FaithChoice | null> {
  const state = readFaithChoiceState(scope);
  if (!state.pending) return state.choice;
  return (await store.readAsync(scope)).choice;
}

/** Store a choice, or clear it entirely with null. Device-local only. */
export function writeFaithChoice(
  choice: FaithChoice | null,
  scope: DataScope = getActiveDataScope(),
): void {
  for (const guard of [...migratingPlain]) {
    if (guard.startsWith(`${scope ?? 'guest'}:`)) migratingPlain.delete(guard);
  }
  // The legacy plain boolean is never written again (#512).
  removeLegacyOptIn(scope);
  if (choice === null) {
    store.remove(scope);
  } else {
    store.write({ choice }, scope);
  }
  try {
    window.dispatchEvent(new Event(FAITH_CHOICE_CHANGED_EVENT));
  } catch {
    /* non-DOM environment */
  }
}

export const flushFaithChoiceWrites = (
  scope: DataScope = getActiveDataScope(),
): Promise<void> => store.flush(scope);
export const decryptFaithChoice = (raw: string): Promise<FaithChoiceRecord> =>
  store.decryptRaw(raw);
export const clearFaithChoiceCache = (scope: DataScope): void => {
  for (const guard of [...migratingPlain]) {
    if (guard.startsWith(`${scope ?? 'guest'}:`)) migratingPlain.delete(guard);
  }
  store.clearCache(scope);
};
export const subscribeFaithChoice = (onChange: () => void): (() => void) =>
  store.subscribe(onChange);

/**
 * Extra instruction for the cloud-chat system prompt, appended only
 * when the user's own message raises faith/scripture (see AIChat), so
 * the stored choice is not sent to an AI provider on ordinary turns.
 * The specific faith is never named to the provider: for the three
 * faith paths the model is only told a path was self-selected and
 * must not substitute another tradition. With no choice, the prompt
 * stays neutral and must not assume or redirect to any tradition.
 */
export function faithPromptSuffix(choice: FaithChoice | null): string {
  const base =
    '\n- Faith: NEVER generate, quote, paraphrase, complete, or attribute scripture or religious texts from any tradition (Qur’an, Bible, Gita, hadith, duas, hymns, mantras). Never assume or infer the user’s religion.';
  if (choice === 'secular') {
    return `${base} The user prefers secular/agnostic reflection: do not introduce religious content or redirect them to scripture unless they explicitly ask for it. Offer reflection, breathing, nature, or values-based support instead, and point to the Faith Corner’s secular reflection cards if they want more.`;
  }
  if (choice !== null) {
    return `${base} The user has self-selected a faith reflection path in the app’s Faith Corner (which one is not shared with you). Respect the tradition the user themselves names, never redirect them to a different tradition’s texts or practices, and suggest the Faith Corner’s curated content for their chosen path instead of quoting anything yourself.`;
  }
  return `${base} The user has not chosen a faith or reflection path, so stay neutral: do not redirect them to any particular tradition’s texts or practices. If they ask for faith content, explain they can self-select Islam, Hinduism, Christianity, or secular/agnostic reflection in the Faith Corner, or skip it entirely.`;
}
