/**
 * Companion choice + panel preferences — device-local only.
 *
 * Mirrors faithChoice.ts: nothing is pre-selected (a new user has NO
 * companion until they pick Joya or Joy themselves), the choice is
 * changeable/clearable at any time, and it is stored ONLY in this
 * device's localStorage, scoped per account via dataStores helpers.
 * It is never synced to Firestore and never sent to any provider —
 * the panel only reads it to render the chosen companion.
 *
 * Registered in lib/dataStores.ts as local-only, non-exportable
 * stores; delete-all/logout clear them and purge the offline pack.
 */
import { getActiveDataScope, scopedKey, type DataScope } from '../../lib/dataStores';
import { isCompanionId, type CompanionId } from './companionTypes';

export const COMPANION_CHOICE_STORAGE_KEY = 'psw_companion_choice';
export const COMPANION_PREFS_STORAGE_KEY = 'psw_companion_prefs';
export const COMPANION_CHOICE_CHANGED_EVENT = 'psw-companion-choice-changed';

export interface CompanionPrefs {
  muted: boolean;
  captionsOn: boolean;
  reducedMotion: boolean;
  lowData: boolean;
  /** Opt-in: reply text may go to Google Translate TTS. Default off. */
  onlineVoice: boolean;
}

export const DEFAULT_COMPANION_PREFS: CompanionPrefs = {
  muted: false,
  captionsOn: true,
  reducedMotion: false,
  lowData: false,
  onlineVoice: false,
};

export const companionChoiceStorageKey = (
  scope: DataScope = getActiveDataScope(),
): string => scopedKey(COMPANION_CHOICE_STORAGE_KEY, scope);

export const companionPrefsStorageKey = (
  scope: DataScope = getActiveDataScope(),
): string => scopedKey(COMPANION_PREFS_STORAGE_KEY, scope);

/** The user's explicit choice, or null when they have not chosen. */
export function readCompanionChoice(
  scope: DataScope = getActiveDataScope(),
): CompanionId | null {
  try {
    const stored = localStorage.getItem(companionChoiceStorageKey(scope));
    return isCompanionId(stored) ? stored : null;
  } catch {
    return null;
  }
}

/** Store a choice, or clear it entirely with null. Device-local only. */
export function writeCompanionChoice(
  choice: CompanionId | null,
  scope: DataScope = getActiveDataScope(),
): void {
  try {
    if (choice === null) {
      localStorage.removeItem(companionChoiceStorageKey(scope));
    } else {
      localStorage.setItem(companionChoiceStorageKey(scope), choice);
    }
    window.dispatchEvent(
      new CustomEvent(COMPANION_CHOICE_CHANGED_EVENT, { detail: choice }),
    );
  } catch {
    // Storage unavailable (private mode): choice lasts this session.
  }
}

export function readCompanionPrefs(
  scope: DataScope = getActiveDataScope(),
): CompanionPrefs {
  try {
    const raw = localStorage.getItem(companionPrefsStorageKey(scope));
    if (!raw) return { ...DEFAULT_COMPANION_PREFS };
    const parsed = JSON.parse(raw) as Partial<CompanionPrefs>;
    return {
      muted: parsed.muted === true,
      // Captions default on; only an explicit false turns them off.
      captionsOn: parsed.captionsOn !== false,
      reducedMotion: parsed.reducedMotion === true,
      lowData: parsed.lowData === true,
      onlineVoice: parsed.onlineVoice === true,
    };
  } catch {
    return { ...DEFAULT_COMPANION_PREFS };
  }
}

export function writeCompanionPrefs(
  prefs: CompanionPrefs,
  scope: DataScope = getActiveDataScope(),
): void {
  try {
    localStorage.setItem(companionPrefsStorageKey(scope), JSON.stringify(prefs));
  } catch {
    // Storage unavailable: prefs last this session only.
  }
}

/** Mic consent: per-scope like choice/prefs (never shared guest↔account). */
export const COMPANION_MIC_CONSENT_STORAGE_KEY =
  'psw_companion_mic_consent_v1';

export const companionMicConsentStorageKey = (
  scope: DataScope = getActiveDataScope(),
): string => scopedKey(COMPANION_MIC_CONSENT_STORAGE_KEY, scope);

export function readCompanionMicConsent(
  scope: DataScope = getActiveDataScope(),
): boolean {
  try {
    return localStorage.getItem(companionMicConsentStorageKey(scope)) === '1';
  } catch {
    return false;
  }
}

export function writeCompanionMicConsent(
  consented: boolean,
  scope: DataScope = getActiveDataScope(),
): void {
  try {
    if (consented) {
      localStorage.setItem(companionMicConsentStorageKey(scope), '1');
    } else {
      localStorage.removeItem(companionMicConsentStorageKey(scope));
    }
  } catch {
    // Storage unavailable: consent lasts this session only.
  }
}

/** Beta notice acknowledgement: per-scope like choice/prefs. */
export const COMPANION_BETA_ACK_STORAGE_KEY = 'psw_companion_beta_ack';

export const companionBetaAckStorageKey = (
  scope: DataScope = getActiveDataScope(),
): string => scopedKey(COMPANION_BETA_ACK_STORAGE_KEY, scope);

export function readCompanionBetaAck(
  scope: DataScope = getActiveDataScope(),
): boolean {
  try {
    return localStorage.getItem(companionBetaAckStorageKey(scope)) === '1';
  } catch {
    return false;
  }
}

export function writeCompanionBetaAck(
  scope: DataScope = getActiveDataScope(),
): void {
  try {
    localStorage.setItem(companionBetaAckStorageKey(scope), '1');
  } catch {
    // Storage unavailable: acknowledgement lasts this session only.
  }
}

/** Offline runtime cache (chosen companion+language pack). */
export const COMPANION_OFFLINE_CACHE = 'psw-companion-v1';

/**
 * Purge the offline pack. Called on delete-all, logout, rollback
 * flag-off and choice-clear: cached URLs reveal companion+language,
 * so they must not survive a wipe. Device-global cache — purging on
 * logout also removes a guest pack (re-download is opt-in).
 */
export async function purgeCompanionOfflineCache(): Promise<void> {
  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith('psw-companion-'))
          .map((k) => caches.delete(k)),
      );
    }
  } catch {
    /* Cache Storage unavailable: nothing stored */
  }
}
