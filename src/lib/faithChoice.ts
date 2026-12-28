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
 * Privacy: like the Islamic-comfort opt-in it replaces (#125), the
 * choice is stored ONLY in this device's localStorage, scoped per
 * account (guest scope keeps the historical unscoped key shape). It
 * is never synced to Firestore — unlike faithNotes, which a signed-in
 * user explicitly writes and saves to their account. The choice is
 * registered in lib/dataStores.ts, so export, import validation,
 * delete-all and logout cleanup all cover it.
 *
 * Migration: a user who previously turned Islamic comfort content on
 * (#125) made an explicit choice, so that opt-in reads as 'islam'
 * until they change or clear it. Writing any choice also keeps the
 * legacy boolean in step (true only for 'islam') so older backups
 * and the dashboard quote tab stay consistent.
 */
import { getActiveDataScope, scopedKey, type DataScope } from './dataStores';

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

/**
 * The user's explicit choice, or null when they have not chosen.
 * An explicit stored choice always wins over the legacy opt-in.
 */
export function readFaithChoice(
  scope: DataScope = getActiveDataScope(),
): FaithChoice | null {
  try {
    const stored = localStorage.getItem(faithChoiceStorageKey(scope));
    if (isFaithChoice(stored)) return stored;
    if (stored !== null) return null; // corrupt/unknown: choose nothing
    // Pre-#350 explicit Islamic opt-in counts as that user's choice.
    return localStorage.getItem(legacyIslamicComfortStorageKey(scope)) ===
      'true'
      ? 'islam'
      : null;
  } catch {
    return null;
  }
}

/** Store a choice, or clear it entirely with null. Device-local only. */
export function writeFaithChoice(
  choice: FaithChoice | null,
  scope: DataScope = getActiveDataScope(),
): void {
  try {
    if (choice === null) {
      localStorage.removeItem(faithChoiceStorageKey(scope));
      // Remove the legacy opt-in too, or migration would resurrect it.
      localStorage.removeItem(legacyIslamicComfortStorageKey(scope));
    } else {
      localStorage.setItem(faithChoiceStorageKey(scope), choice);
      localStorage.setItem(
        legacyIslamicComfortStorageKey(scope),
        String(choice === 'islam'),
      );
    }
  } catch {
    // Storage unavailable (private mode): the in-memory choice still
    // applies for this session, and nothing is chosen on next visit.
  }
  try {
    window.dispatchEvent(new Event(FAITH_CHOICE_CHANGED_EVENT));
  } catch {
    /* non-DOM environment */
  }
}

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
