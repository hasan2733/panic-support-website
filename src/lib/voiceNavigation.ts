/**
 * Offline Bangla/English voice navigation — fixed grammar and
 * on-device support probe (#455, feasibility spike).
 *
 * This module deliberately contains NO microphone access and NO
 * navigation side effects. It is the safe, testable core a future
 * UI can wire to an on-device recognizer:
 *
 * - A small, fixed command grammar for core screens only (home/calm
 *   space, breathing, grounding, helpline, journal, emergency/999),
 *   in English, Bangla (Bengali script) and Roman Bangla.
 * - A matcher that fails safe: negated, ambiguous or unknown speech
 *   never navigates anywhere.
 * - A decision function encoding the safety rules: voice can never
 *   dismiss or bypass emergency guidance (there is no close/back/
 *   stop command at all), leaving a crisis screen always needs an
 *   on-screen confirmation, and "call 999" only ever SHOWS the
 *   emergency screen — voice never auto-dials.
 * - A probe for on-device recognition (`processLocally`) that
 *   reports honestly when offline recognition is unavailable. It
 *   never falls back to a cloud recognizer: where on-device
 *   recognition cannot be guaranteed, the feature must say so in
 *   EN/BN and offer the text/tap alternative instead.
 *
 * See docs/OFFLINE_VOICE_NAVIGATION.md for the support matrix and
 * the open engine/model decision. Do not claim offline voice
 * navigation works until that decision is made and device-tested.
 */

export type VoiceNavTarget =
  | 'home'
  | 'breathing'
  | 'grounding'
  | 'helpline'
  | 'journal'
  | 'emergency';

export interface VoiceNavCommand {
  target: VoiceNavTarget;
  phrases: {
    en: readonly string[];
    bn: readonly string[];
    roman: readonly string[];
  };
}

/**
 * The fixed grammar. Keep it small: every phrase here is a promise
 * the recognizer must distinguish reliably in a panic moment.
 * There is intentionally no close/back/stop/dismiss command.
 */
export const VOICE_NAV_COMMANDS: readonly VoiceNavCommand[] = [
  {
    target: 'home',
    phrases: {
      en: ['go home', 'open home', 'calm space', 'open calm space'],
      bn: ['হোমে যাও', 'শান্ত জায়গা খোলো', 'শান্ত জায়গা'],
      roman: ['home e jao', 'shanto jayga kholo', 'shanto jayga'],
    },
  },
  {
    target: 'breathing',
    phrases: {
      en: ['open breathing', 'breathing exercise', 'start breathing'],
      bn: [
        'শ্বাসের ব্যায়াম খোলো',
        'শ্বাস নেওয়ার ব্যায়াম খোলো',
        'শ্বাসের ব্যায়াম',
      ],
      roman: ['shasher bayam kholo', 'breathing kholo', 'shash kholo'],
    },
  },
  {
    target: 'grounding',
    phrases: {
      en: ['open grounding', 'grounding exercise', 'start grounding'],
      bn: ['গ্রাউন্ডিং খোলো', 'গ্রাউন্ডিং ব্যায়াম খোলো'],
      roman: ['grounding kholo', 'grounding bayam kholo'],
    },
  },
  {
    target: 'helpline',
    phrases: {
      en: ['open helpline', 'helpline', 'show helplines'],
      bn: ['হেল্পলাইন খোলো', 'হেল্পলাইন দেখাও', 'হেল্পলাইন'],
      roman: ['helpline kholo', 'helpline dekhao', 'helpline'],
    },
  },
  {
    target: 'journal',
    phrases: {
      en: ['open journal', 'open my journal', 'journal'],
      bn: ['জার্নাল খোলো', 'ডায়েরি খোলো', 'আমার জার্নাল খোলো'],
      roman: ['journal kholo', 'diary kholo', 'amar journal kholo'],
    },
  },
  {
    target: 'emergency',
    phrases: {
      en: ['emergency', 'emergency help', 'call 999', '999'],
      bn: ['জরুরি সাহায্য', 'জরুরি', '৯৯৯', '999 এ কল করো'],
      roman: ['joruri sahajjo', 'joruri', '999 e call koro'],
    },
  },
] as const;

/** Words that negate a command; a negated command never navigates. */
const NEGATIONS: readonly string[] = [
  // English
  'dont',
  'do not',
  'never',
  'not',
  'no',
  // Bangla
  'না',
  'নয়',
  'করো না',
  'খুলো না',
  // Roman Bangla
  'na',
  'khulo na',
  'koro na',
];

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[।.!?,;:"()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export type VoiceNavMatch =
  | {
      target: VoiceNavTarget;
      matchedPhrase: string;
      lang: 'en' | 'bn' | 'roman';
    }
  | {
      target: null;
      reason: 'empty' | 'no-match' | 'ambiguous' | 'negated';
      candidates: VoiceNavTarget[];
    };

/**
 * Match a final transcript against the fixed grammar. Exact phrase
 * or whole-phrase containment only — no fuzzy guessing, because a
 * wrong navigation in a panic moment is worse than no navigation.
 * The text/tap alternative stays available either way.
 */
export function matchVoiceCommand(transcript: string): VoiceNavMatch {
  const text = normalize(transcript);
  if (!text) return { target: null, reason: 'empty', candidates: [] };

  const padded = ` ${text} `;
  const negated = NEGATIONS.some((n) => padded.includes(` ${n} `));

  const hits: { target: VoiceNavTarget; phrase: string; lang: 'en' | 'bn' | 'roman' }[] =
    [];
  for (const command of VOICE_NAV_COMMANDS) {
    for (const lang of ['en', 'bn', 'roman'] as const) {
      for (const phrase of command.phrases[lang]) {
        const normalizedPhrase = normalize(phrase);
        if (
          text === normalizedPhrase ||
          padded.includes(` ${normalizedPhrase} `)
        ) {
          hits.push({ target: command.target, phrase, lang });
        }
      }
    }
  }

  const targets = [...new Set(hits.map((h) => h.target))];
  if (targets.length === 0) {
    return { target: null, reason: 'no-match', candidates: [] };
  }
  if (negated) {
    return { target: null, reason: 'negated', candidates: targets };
  }
  if (targets.length > 1) {
    // Fail safe: ask on screen (text choices), never guess. The
    // one exception is in decideVoiceNavigation: an emergency
    // phrase among the candidates shows the emergency screen.
    return { target: null, reason: 'ambiguous', candidates: targets };
  }
  const best = hits.sort((a, b) => b.phrase.length - a.phrase.length)[0];
  return { target: best.target, matchedPhrase: best.phrase, lang: best.lang };
}

export interface VoiceNavDecision {
  action:
    | 'navigate'
    | 'show-emergency'
    | 'confirm-leaving-crisis'
    | 'none';
  target: VoiceNavTarget | null;
  /** Voice never places a call. The user taps tel:999 themselves. */
  autoDial: false;
}

/**
 * Safety decision for a match, given where the user currently is.
 * - Emergency always shows the emergency screen (999 first); it
 *   never dials and never needs confirmation to reach help.
 * - Leaving a crisis/emergency screen for anywhere else always
 *   needs an explicit on-screen confirmation first.
 * - No match means nothing happens; emergency guidance stays put.
 */
export function decideVoiceNavigation(
  match: VoiceNavMatch,
  currentScreen: 'crisis' | 'other',
): VoiceNavDecision {
  if (match.target === null) {
    // Ambiguous speech that included an emergency phrase still
    // surfaces help first (showing 999 never harms, never dials);
    // every other non-match leaves the current screen untouched.
    if (
      match.reason === 'ambiguous' &&
      match.candidates.includes('emergency')
    ) {
      return { action: 'show-emergency', target: 'emergency', autoDial: false };
    }
    return { action: 'none', target: null, autoDial: false };
  }
  if (match.target === 'emergency') {
    return { action: 'show-emergency', target: 'emergency', autoDial: false };
  }
  if (currentScreen === 'crisis') {
    return {
      action: 'confirm-leaving-crisis',
      target: match.target,
      autoDial: false,
    };
  }
  return { action: 'navigate', target: match.target, autoDial: false };
}

/* ------------------------------------------------------------------ */
/* On-device recognition probe (no mic, no cloud fallback)             */
/* ------------------------------------------------------------------ */

export type OnDeviceRecognitionStatus =
  /** On-device pack present: offline recognition can be required. */
  | 'available'
  /** Pack can be downloaded (only on explicit user action). */
  | 'downloadable'
  | 'downloading'
  /** Browser cannot do this language on-device. Say so; no cloud. */
  | 'unavailable'
  /** No on-device API at all: offline cannot be guaranteed. */
  | 'unsupported-browser';

interface SpeechRecognitionCtorLike {
  available?: (options: {
    langs: string[];
    processLocally: boolean;
  }) => Promise<string>;
  install?: (options: {
    langs: string[];
    processLocally: boolean;
  }) => Promise<boolean>;
}

function defaultRecognitionCtor(): SpeechRecognitionCtorLike | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === 'function'
    ? (ctor as SpeechRecognitionCtorLike)
    : null;
}

/**
 * Ask the browser whether recognition for `lang` can run entirely
 * on-device. This never starts the microphone and never falls back
 * to a server recognizer: anything other than 'available' means
 * the UI must explain (EN/BN) that offline voice navigation is not
 * available here and keep the text/tap path in front of the user.
 */
export async function probeOnDeviceRecognition(
  lang = 'bn-BD',
  ctor: SpeechRecognitionCtorLike | null = defaultRecognitionCtor(),
): Promise<OnDeviceRecognitionStatus> {
  if (!ctor || typeof ctor.available !== 'function') {
    return 'unsupported-browser';
  }
  try {
    const status = await ctor.available({
      langs: [lang],
      processLocally: true,
    });
    if (
      status === 'available' ||
      status === 'downloadable' ||
      status === 'downloading' ||
      status === 'unavailable'
    ) {
      return status;
    }
    return 'unavailable';
  } catch {
    return 'unavailable';
  }
}

/**
 * Download the on-device language pack. MUST be called only from
 * an explicit user action (the browser requires transient
 * activation, and so does our consent rule): never on page load,
 * never silently. Returns false when installation is impossible —
 * the caller then shows the honest EN/BN unavailable note.
 */
export async function installOnDeviceRecognition(
  lang = 'bn-BD',
  ctor: SpeechRecognitionCtorLike | null = defaultRecognitionCtor(),
): Promise<boolean> {
  if (!ctor || typeof ctor.install !== 'function') return false;
  try {
    return await ctor.install({ langs: [lang], processLocally: true });
  } catch {
    return false;
  }
}
