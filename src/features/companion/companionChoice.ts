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
import {
  getActiveDataScope,
  scopedKey,
  type DataScope,
} from '../../lib/dataStores';
import { isCompanionId, type CompanionId } from './companionTypes';

export const COMPANION_CHOICE_STORAGE_KEY = 'psw_companion_choice';
export const COMPANION_PREFS_STORAGE_KEY = 'psw_companion_prefs';
export const COMPANION_CHOICE_CHANGED_EVENT = 'psw-companion-choice-changed';

/**
 * Current prefs schema version. Version 1 was the unversioned
 * shape shipped before the voice reconsent migration: a stored
 * object with no (or a lower) prefsVersion predates the explicit
 * voice choice, so muted + online-voice-off there must NOT be
 * silently flipped — it raises needsVoiceReconsent instead and
 * the panel asks once. Every new write is stamped with this
 * version; a versioned choice (including "keep captions only")
 * is honoured as-is and never re-asked.
 */
export const COMPANION_PREFS_VERSION = 2;

export interface CompanionPrefs {
  /** Schema version of the stored prefs (see above). Legacy
   *  stored prefs read back with their old version (0 when the
   *  field was absent) until a new write stamps the current one. */
  prefsVersion: number;
  /** True only for pre-migration stored prefs that were muted
   *  with online voice off: the panel shows a one-time voice
   *  reconsent banner. Cleared by any explicit voice choice;
   *  unrelated pref writes preserve it so the ask is not lost. */
  needsVoiceReconsent: boolean;
  /** Companion on/off (#209). Default ON (entry points predate the
   *  toggle); only explicit false hides entry points/deep link.
   *  Main chat/voice are never affected. */
  enabled: boolean;
  muted: boolean;
  captionsOn: boolean;
  /** Subtitle text size (normal / large; both clamped to 2 lines on phone). */
  captionSize: 'normal' | 'large';
  /** Phrase-level highlight synchronized to the shared speech clock. */
  captionHighlight: boolean;
  reducedMotion: boolean;
  lowData: boolean;
  /** Opt-in: reply text may go to Google Translate TTS. Default off
   *  until the chooser voice consent (auto-on) records a choice. */
  onlineVoice: boolean;
  /**
   * True only after an explicit voice choice (chooser start-with-
   * voice / device-only, reconsent answer, online-voice toggle,
   * mute toggle). Stored prefs without it predate the auto-on
   * consent or only ever toggled an unrelated pref, so
   * onlineVoice:false there is a default, not a decision: if the
   * device also has no voice for the language, the panel asks
   * once instead of leaving replies silently caption-only.
   */
  voiceChoiceRecorded: boolean;
  /** Opt-in 3D beta avatar. Default OFF: 2.5D stays default until
   *  Abid approves the 3D gate; never auto-enabled. */
  avatar3d: boolean;
  /** Reply language: 'auto' mirrors the user's own language. */
  replyLanguage: 'auto' | 'en' | 'bn' | 'rb';
  /** Live-mic opt-in remembered on device; a session still only
   *  starts on an explicit tap, never on load. Default off. */
  liveMic: boolean;
  /** AI replies: may the current message/history go to the free
   *  keyless AI services? OFF = on-device replies only. */
  aiSending: boolean;
  /** True once the calm first-use AI consent was answered (either
   *  way). Missing on legacy prefs, so those users are asked once. */
  aiConsentSeen: boolean;
}

export const DEFAULT_COMPANION_PREFS: CompanionPrefs = {
  prefsVersion: COMPANION_PREFS_VERSION,
  needsVoiceReconsent: false,
  enabled: true,
  muted: false,
  captionsOn: true,
  captionSize: 'normal',
  captionHighlight: true,
  reducedMotion: false,
  lowData: false,
  onlineVoice: false,
  voiceChoiceRecorded: false,
  avatar3d: false,
  replyLanguage: 'auto',
  liveMic: false,
  // Defaults are used only until the first-send consent is answered
  // or the Settings toggle is changed. `aiConsentSeen:false` is what
  // triggers the one-time calm ask, not `aiSending` itself.
  aiSending: true,
  aiConsentSeen: false,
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
    const storedVersion =
      typeof parsed.prefsVersion === 'number' &&
      Number.isFinite(parsed.prefsVersion)
        ? parsed.prefsVersion
        : 0;
    const muted = parsed.muted === true;
    const onlineVoice = parsed.onlineVoice === true;
    return {
      // Legacy prefs keep their old version on read: migration is
      // only recorded by an explicit new write, never by reading.
      prefsVersion: storedVersion,
      // Pre-migration muted + online-off was never an informed
      // voice choice under the auto-on policy, so ask once —
      // without flipping either value. A stored explicit flag
      // (preserved across unrelated versioned writes) also asks.
      // Versioned prefs with the flag cleared are honoured.
      needsVoiceReconsent:
        parsed.needsVoiceReconsent === true ||
        (storedVersion < COMPANION_PREFS_VERSION && muted && !onlineVoice),
      enabled: parsed.enabled !== false,
      muted,
      // Captions default on; only an explicit false turns them off.
      captionsOn: parsed.captionsOn !== false,
      captionSize: parsed.captionSize === 'large' ? 'large' : 'normal',
      captionHighlight: parsed.captionHighlight !== false,
      reducedMotion: parsed.reducedMotion === true,
      lowData: parsed.lowData === true,
      onlineVoice,
      voiceChoiceRecorded: parsed.voiceChoiceRecorded === true,
      avatar3d: parsed.avatar3d === true,
      replyLanguage:
        parsed.replyLanguage === 'en' ||
        parsed.replyLanguage === 'bn' ||
        parsed.replyLanguage === 'rb'
          ? parsed.replyLanguage
          : 'auto',
      liveMic: parsed.liveMic === true,
      // Additive fields: legacy stored prefs keep the safe default
      // (AI sending on, consent not yet seen -> asked once).
      aiSending: parsed.aiSending !== false,
      aiConsentSeen: parsed.aiConsentSeen === true,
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
    // Every new write is versioned. needsVoiceReconsent is kept
    // as passed: only an explicit voice choice clears it, so an
    // unrelated toggle cannot silently drop the one-time ask.
    localStorage.setItem(
      companionPrefsStorageKey(scope),
      JSON.stringify({ ...prefs, prefsVersion: COMPANION_PREFS_VERSION }),
    );
  } catch {
    // Storage unavailable: prefs last this session only.
  }
}

/** Mic consent: per-scope like choice/prefs (never shared guest↔account). */
export const COMPANION_MIC_CONSENT_STORAGE_KEY = 'psw_companion_mic_consent_v1';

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

/** Live-talk consent is separate: push-to-talk consent never
 *  silently upgrades to continuous listening + auto-send. */
export const COMPANION_LIVE_CONSENT_STORAGE_KEY =
  'psw_companion_live_consent_v1';

export const companionLiveConsentStorageKey = (
  scope: DataScope = getActiveDataScope(),
): string => scopedKey(COMPANION_LIVE_CONSENT_STORAGE_KEY, scope);

export function readCompanionLiveConsent(
  scope: DataScope = getActiveDataScope(),
): boolean {
  try {
    return localStorage.getItem(companionLiveConsentStorageKey(scope)) === '1';
  } catch {
    return false;
  }
}

export function writeCompanionLiveConsent(
  consented: boolean,
  scope: DataScope = getActiveDataScope(),
): void {
  try {
    if (consented) {
      localStorage.setItem(companionLiveConsentStorageKey(scope), '1');
    } else {
      localStorage.removeItem(companionLiveConsentStorageKey(scope));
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

/** Dismissed no-voice notice languages: per-scope like prefs. */
export const COMPANION_VOICE_NOTICE_STORAGE_KEY =
  'psw_companion_voice_notice_dismissed_v1';

export const companionVoiceNoticeStorageKey = (
  scope: DataScope = getActiveDataScope(),
): string => scopedKey(COMPANION_VOICE_NOTICE_STORAGE_KEY, scope);

export function readCompanionVoiceNoticeDismissed(
  scope: DataScope = getActiveDataScope(),
): string[] {
  try {
    const parsed = JSON.parse(
      localStorage.getItem(companionVoiceNoticeStorageKey(scope)) ?? '[]',
    ) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === 'string')
      : [];
  } catch {
    return [];
  }
}

export function writeCompanionVoiceNoticeDismissed(
  langs: string[],
  scope: DataScope = getActiveDataScope(),
): void {
  try {
    localStorage.setItem(
      companionVoiceNoticeStorageKey(scope),
      JSON.stringify(langs),
    );
  } catch {
    // Storage unavailable: dismissal lasts this session only.
  }
}
