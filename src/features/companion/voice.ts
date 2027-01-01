/**
 * Companion voice: approved fixed-line MP3s + device TTS for dynamic
 * replies (free only).
 *
 * Fixed lines (greeting / panic-guide / crisis) and script-library
 * lines with an `audioId` play the approved recorded voices (Joya:
 * Aria EN + Nabanita BN; Joy: Andrew EN + Pradeep BN). Each MP3 is
 * fetched on demand, one line at a time, for the chosen companion +
 * language only — never precached, never bulk-downloaded. The lazy
 * groups below (core/calm/friend/system) are a classification for
 * reporting/prioritisation only; nothing downloads a whole group.
 * Dynamic replies route through the provider chain in
 * planDynamicRoute(): fixed/script MP3 first (playScriptLine /
 * playFixedLine), then a quality-gated device voice (on Microsoft
 * Edge the device voices ARE the approved neural Aria/Andrew/
 * Nabanita/Pradeep — see detectVoiceCapability; a poor local voice
 * does not block a better consented route), then an opt-in
 * downloaded Piper-local voice when one is actually installed,
 * then a configured cloud neural proxy, then Google Translate TTS
 * as a disclosed last resort. Google has one female voice per
 * language, so it is NEVER used for Joy (either language) and
 * never at crisis pace. A Bangla reply is only
 * ever spoken by a Bangla-capable route — never faked with an
 * English voice; if no route can speak it, the caption + a notice
 * remain the source of truth.
 *
 * Route evidence / licence / privacy (checked 2026-12-28):
 * - Pollinations keyless TTS is dead: legacy text.pollinations.ai
 *   `model=openai-audio` returns 404 (only a text model is on the
 *   Classic/anonymous API) and gen.pollinations.ai/audio returns
 *   401 without an API key. Not used.
 * - Edge read-aloud (exact approved voices, keyless) rejects
 *   web-page origins at the WebSocket handshake (403; verified
 *   against an extension-origin control that returned audio), and
 *   browsers cannot forge the Origin header. It therefore needs a
 *   server proxy, and its consumer endpoint is not licensed for
 *   third-party apps (grey). Azure Speech F0 with the same
 *   Nabanita/Pradeep/Aria/Andrew voices is the production route;
 *   both sit behind configureVoiceProviders({edgeProxyUrl /
 *   azureProxyUrl}) and are OFF until that decision + proxy exist.
 * - Google Translate TTS (translate_tts, client=tw-ob) is the only
 *   keyless route that speaks Bangla from a browser today
 *   (verified: 200 audio/mpeg for bn+en). It is an unofficial
 *   endpoint — no published licence/SLA for app use, can break or
 *   rate-limit without notice — and it has ONE female voice per
 *   language. It used to speak Joy's dynamic Bangla in that
 *   female voice; that identity break is now blocked in
 *   planDynamicRoute/speakDynamic (Joy = MP3, device, Piper-local
 *   or caption, never Google, never pitch-lowered).
 *   Privacy: the reply text is sent to Google. It is
 *   used only with explicit online-voice consent when the device
 *   has no usable voice for the language (or only a poor one for
 *   Joya), never for Joy, never for crisis-pace lines, and can be
 *   disabled with
 *   configureVoiceProviders({allowGoogleTranslate:false}).
 *   CSP wiring (essential): firebase.json media-src must include
 *   https://translate.google.com or production blocks playback.
 *   Referer wiring (essential, 2026-12-29): translate_tts returns
 *   404 when the request carries a Referer header, and <audio>
 *   has no referrerPolicy of its own, so firebase.json sends
 *   Referrer-Policy: no-referrer site-wide. Map tiles set their
 *   own explicit referrerPolicy and are unaffected. A direct
 *   fetch (no Referer) returning 200 does NOT prove in-page
 *   playback — verify audible BN Google audio on the live origin.
 *
 * Both paths report a mouth amplitude (0..1) via onAmplitude so
 * Avatar2D can crossfade the speaking layer in time with speech:
 * MP3 via an AnalyserNode, TTS via word boundaries + a soft rhythm.
 * Device TTS also reports progress: many Android/iOS engines never
 * fire onboundary, so the mouth timer emits a time-based estimate
 * (capped, monotonic, re-anchored by any real boundary) instead of
 * leaving progress — and the caption/viseme driven by it — frozen
 * at 0 until the utterance ends.
 */
import {
  COMPANIONS,
  type CompanionId,
  type CompanionLang,
  type FixedLineKind,
} from './companionTypes';
import { lineText, type ScriptLine } from './scriptLibrary';
import { splitSentences as splitSpeechSentences } from '../../lib/speech';

export interface VoiceLike {
  name: string;
  lang: string;
  voiceURI?: string;
  default?: boolean;
  localService?: boolean;
}

/**
 * Dynamic-TTS voice picking by score (voicepick spec): exact gender
 * tokens (female never matches male), bn-BD > bn-IN at equal gender,
 * persona gender beats accent, approved names word-boundary, and
 * never fake a language — no voice in the reply language = null.
 */
const APPROVED_VOICES: Record<CompanionId, Record<CompanionLang, string[]>> = {
  joya: { en: ['aria', 'jenny', 'emma'], bn: ['nabanita'] },
  joy: { en: ['andrew', 'christopher', 'brian'], bn: ['pradeep'] },
};
const KNOWN_FEMALE = [
  'zira',
  'samantha',
  'karen',
  'moira',
  'tessa',
  'fiona',
  'veena',
  'lekha',
  'aria',
  'jenny',
  'emma',
  'ava',
  'allison',
  'susan',
  'catherine',
  'hazel',
  'heera',
  'kalpana',
  'nabanita',
  'tanishaa',
  'martha',
  'shelley',
  'flo',
  'grandma',
];
const KNOWN_MALE = [
  'david',
  'daniel',
  'alex',
  'fred',
  'rishi',
  'george',
  'ravi',
  'andrew',
  'christopher',
  'brian',
  'guy',
  'eric',
  'arthur',
  'eddy',
  'reed',
  'rocko',
  'grandpa',
  'pradeep',
  'bashkar',
  'hemant',
];
const voiceTokens = (s: string): Set<string> =>
  new Set(
    s
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter(Boolean),
  );

export function voiceGender(voice: VoiceLike): 'female' | 'male' | 'unknown' {
  const t = new Set([
    ...voiceTokens(voice.name),
    ...voiceTokens(voice.voiceURI ?? ''),
  ]);
  const female = t.has('female') || KNOWN_FEMALE.some((n) => t.has(n));
  const male = t.has('male') || KNOWN_MALE.some((n) => t.has(n));
  if (female && !male) return 'female';
  if (male && !female) return 'male';
  return 'unknown';
}

export interface PickVoiceOptions {
  /**
   * Explicit online-voice consent. `false` = device-only pool
   * (localService===true, strictly) and no natural/online bonus.
   * Omitted = caller already filtered the pool (legacy behaviour:
   * score what was passed). speakDynamic always passes this.
   */
  allowOnlineVoice?: boolean;
}

export function pickVoice<T extends VoiceLike>(
  voices: T[],
  companion: CompanionId,
  lang: CompanionLang,
  opts: PickVoiceOptions = {},
): T | null {
  const norm = (l: string) => l.toLowerCase().replace(/_/g, '-');
  const pool =
    opts.allowOnlineVoice === false
      ? voices.filter((v) => v.localService === true)
      : voices;
  const inLang = pool.filter((v) => norm(v.lang).split('-')[0] === lang);
  if (inLang.length === 0) return null; // never fake another language
  const want = companion === 'joya' ? 'female' : 'male';
  const score = (v: T): number => {
    const l = norm(v.lang);
    // Intelligibility over locale purity (2026-12-29 A/B: Abid
    // could not make out the voice): with explicit online-voice
    // consent, a natural/neural online BN voice of the right
    // gender beats a poor local bn-BD voice (quality tier below).
    // Without consent the pool is local-only and no tier applies;
    // at equal quality bn-BD still beats bn-IN.
    let s =
      lang === 'bn'
        ? l.startsWith('bn-bd')
          ? 45
          : l.startsWith('bn-in')
            ? 25
            : 12
        : l.startsWith('en-us')
          ? 30
          : l.startsWith('en-gb')
            ? 22
            : 10;
    const gender = voiceGender(v);
    s += gender === want ? 30 : gender === 'unknown' ? 10 : -50;
    const t = voiceTokens(v.name);
    if (APPROVED_VOICES[companion][lang].some((n) => t.has(n))) s += 25;
    if (
      opts.allowOnlineVoice !== false &&
      /natural|neural|online|premium|enhanced/i.test(v.name)
    )
      s += 8;
    // Quality tier: consent-gated natural online BN voice of the
    // right gender outranks locale+local bonuses (45+6) so a
    // clear bn-IN natural voice is not beaten by an unintelligible
    // local bn-BD one. Wrong/unknown gender never gets the tier.
    if (
      lang === 'bn' &&
      opts.allowOnlineVoice === true &&
      v.localService === false &&
      gender === want &&
      /natural|neural|online|premium|enhanced/i.test(v.name)
    )
      s += 35;
    if (/google|microsoft|apple/i.test(v.name)) s += 5;
    if (v.default) s += 3;
    if (v.localService === true) s += 6;
    return s;
  };
  return inLang
    .map((v, i) => ({ v, i, s: score(v) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)[0].v;
}

export function utteranceLang(lang: CompanionLang): string {
  return lang === 'bn' ? 'bn-BD' : 'en-US';
}

/* ---------------- Provider abstraction ---------------- */

/**
 * Dynamic-voice providers, best first. `edge-proxy` / `azure-proxy`
 * are the exact approved neural voices behind a server proxy the
 * project must deploy (see header: Edge keyless rejects web
 * origins and is licence-grey; Azure F0 is the production route).
 * `google-translate` is the keyless in-browser fallback that
 * speaks today. `scripted-mp3` is the fixed-line pack, not dynamic.
 */
export type VoiceProviderId =
  | 'device'
  | 'piper-local'
  | 'edge-proxy'
  | 'azure-proxy'
  | 'google-translate'
  | 'scripted-mp3'
  | 'none';

/**
 * What onRoute reports. `device-online` = a browser voice with
 * localService===false (Edge natural / Chrome Google voices):
 * the reply text leaves the device to the browser maker, so it
 * is disclosed per reply exactly like the Google/proxy routes.
 * It is a disclosure refinement of 'device', never a plan entry.
 */
export type SpeechRouteId = VoiceProviderId | 'device-online';

/** Exact approved neural voice names for a cloud proxy to request. */
export const CLOUD_NEURAL_VOICES: Record<
  CompanionId,
  Record<CompanionLang, string>
> = {
  joya: { en: 'en-US-AriaNeural', bn: 'bn-BD-NabanitaNeural' },
  joy: { en: 'en-US-AndrewNeural', bn: 'bn-BD-PradeepNeural' },
};

export interface VoiceProviderConfig {
  /** POST {text, voice, lang, rate} -> audio/* blob. Null = off. */
  edgeProxyUrl: string | null;
  azureProxyUrl: string | null;
  /** Keyless Google Translate TTS fallback (text goes to Google). */
  allowGoogleTranslate: boolean;
  /**
   * Opt-in downloaded Piper voice (bn_BD-google-medium speakers /
   * licence-clean EN), synthesised on-device by a worker the host
   * installs ONLY after the user explicitly downloads the model.
   * The BN model alone is ~74 MB plus ONNX-runtime/phonemiser
   * WASM, far too heavy to auto-bundle or auto-download on mobile
   * data, so this stays null in production today: the route is
   * planned only when a real synthesiser is installed, never
   * promised from a flag alone. Text never leaves the device.
   */
  piperSynthesize?:
    | ((
        text: string,
        companion: CompanionId,
        lang: CompanionLang,
      ) => Promise<Blob | string>)
    | null;
}

let providerConfig: VoiceProviderConfig = {
  edgeProxyUrl: null,
  azureProxyUrl: null,
  allowGoogleTranslate: false,
  piperSynthesize: null,
};

export function configureVoiceProviders(
  patch: Partial<VoiceProviderConfig>,
): VoiceProviderConfig {
  providerConfig = { ...providerConfig, ...patch };
  return providerConfig;
}

export function getVoiceProviderConfig(): VoiceProviderConfig {
  return providerConfig;
}

export type DeviceVoiceQuality = 'approved' | 'good' | 'poor';

/**
 * Quality gate for the picked device voice. 'poor' = a voice that
 * exists but is likely unintelligible or the wrong persona: wrong
 * or unknown gender, or (Bangla) a local voice with no approved /
 * natural marker. A poor voice must not block a better consented
 * route — that was the "sound plays but cannot be understood"
 * trap. It stays in the chain as a last fallback.
 */
export function assessDeviceVoiceQuality(
  voice: VoiceLike | null,
  companion: CompanionId,
  lang: CompanionLang,
): DeviceVoiceQuality | null {
  if (!voice) return null;
  if (isApprovedNeuralVoice(voice, companion, lang)) return 'approved';
  const want = companion === 'joya' ? 'female' : 'male';
  const gender = voiceGender(voice);
  if (gender !== want) return 'poor';
  const t = voiceTokens(voice.name);
  const approvedName = APPROVED_VOICES[companion][lang].some((n) => t.has(n));
  const natural = /natural|neural|online|premium|enhanced/i.test(voice.name);
  if (lang === 'bn' && voice.localService === true && !approvedName && !natural)
    return 'poor';
  return 'good';
}

/**
 * Ordered fallback chain for one dynamic reply:
 * quality-gated device voice -> opt-in Piper-local (only when a
 * synthesiser is really installed) -> configured exact-voice
 * proxies -> disclosed Google last resort. A poor device voice is
 * demoted behind Piper/Google instead of blocking them. Google's
 * single female voice is never planned for Joy. Crisis pace never
 * leaves the device: fixed crisis MP3 / device voice / Piper-local
 * / caption only, no cloud text.
 */
export function planDynamicRoute(input: {
  lang: CompanionLang;
  hasDeviceVoice: boolean;
  companion?: CompanionId;
  deviceVoiceQuality?: DeviceVoiceQuality | null;
  online?: boolean;
  pace?: SpeechPace;
  config?: VoiceProviderConfig;
  lowData?: boolean;
}): VoiceProviderId[] {
  const config = input.config ?? providerConfig;
  const plan: VoiceProviderId[] = [];
  const poorDevice =
    input.hasDeviceVoice && input.deviceVoiceQuality === 'poor';
  const onlineRoutes: VoiceProviderId[] = [];
  if (input.pace !== 'crisis' && input.online !== false && !input.lowData) {
    if (config.edgeProxyUrl) onlineRoutes.push('edge-proxy');
    if (config.azureProxyUrl) onlineRoutes.push('azure-proxy');
    // One female Google voice per language: never Joy, either lang.
    if (config.allowGoogleTranslate && input.companion !== 'joy')
      onlineRoutes.push('google-translate');
  }
  const piper: VoiceProviderId[] = config.piperSynthesize
    ? ['piper-local']
    : []; // already-downloaded, on-device
  if (input.hasDeviceVoice && !poorDevice) plan.push('device');
  plan.push(...piper, ...onlineRoutes);
  if (poorDevice) plan.push('device');
  if (plan.length === 0) plan.push('none');
  return plan;
}

/** True when a device voice is the approved neural voice itself. */
export function isApprovedNeuralVoice(
  voice: VoiceLike,
  companion: CompanionId,
  lang: CompanionLang,
): boolean {
  const t = voiceTokens(voice.name);
  return (
    APPROVED_VOICES[companion][lang].some((n) => t.has(n)) &&
    /natural|neural|online/i.test(voice.name)
  );
}

export function isEdgeBrowser(userAgent?: string): boolean {
  const ua =
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  return /\bEdgA?\//.test(ua);
}

export interface VoiceCapability {
  deviceVoice: VoiceLike | null;
  /** Device voice is the approved Aria/Andrew/Nabanita/Pradeep. */
  approvedNeural: boolean;
  edgeBrowser: boolean;
  plan: VoiceProviderId[];
}

/**
 * What this device can actually speak with. On Edge, Windows/
 * Android expose the approved neural voices as device voices —
 * but those are localService===false, so the text goes to
 * Microsoft; `approvedNeural` is "best voice", NOT "nothing
 * leaves the device". Fail-closed like speakDynamic: without
 * explicit allowOnlineVoice===true (and not crisis/low-data)
 * only localService===true voices count and no cloud route is
 * planned, so capability copy can never promise a route the
 * consent gate would refuse.
 */
export function detectVoiceCapability(
  voices: VoiceLike[],
  companion: CompanionId,
  lang: CompanionLang,
  opts: {
    userAgent?: string;
    online?: boolean;
    pace?: SpeechPace;
    allowOnlineVoice?: boolean;
    lowData?: boolean;
  } = {},
): VoiceCapability {
  const onlineOk =
    opts.allowOnlineVoice === true && opts.pace !== 'crisis' && !opts.lowData;
  const deviceVoice = pickVoice(voices, companion, lang, {
    allowOnlineVoice: onlineOk,
  });
  return {
    deviceVoice,
    approvedNeural: deviceVoice
      ? isApprovedNeuralVoice(deviceVoice, companion, lang)
      : false,
    edgeBrowser: isEdgeBrowser(opts.userAgent),
    plan: planDynamicRoute({
      lang,
      companion,
      hasDeviceVoice: deviceVoice !== null,
      deviceVoiceQuality: assessDeviceVoiceQuality(
        deviceVoice,
        companion,
        lang,
      ),
      online: opts.online,
      pace: opts.pace,
      lowData: opts.lowData,
      config: {
        edgeProxyUrl: onlineOk ? providerConfig.edgeProxyUrl : null,
        azureProxyUrl: onlineOk ? providerConfig.azureProxyUrl : null,
        allowGoogleTranslate:
          onlineOk && providerConfig.allowGoogleTranslate === true,
        // On-device: no online consent needed, still low-data gated
        // inside planDynamicRoute (model download already happened
        // by explicit opt-in before this can be non-null).
        piperSynthesize: providerConfig.piperSynthesize,
      },
    }),
  };
}

/** Google Translate TTS URL for one short chunk (<= ~200 chars). */
export function googleTranslateTtsUrl(
  text: string,
  lang: CompanionLang,
): string {
  const tl = lang === 'bn' ? 'bn' : 'en';
  return `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${tl}&q=${encodeURIComponent(text)}`;
}

/* ---------------- Spoken-text normalisation + chunking ---------------- */

const DIGIT_WORDS: Record<CompanionLang, string[]> = {
  bn: ['শূন্য', 'এক', 'দুই', 'তিন', 'চার', 'পাঁচ', 'ছয়', 'সাত', 'আট', 'নয়'],
  en: [
    'zero',
    'one',
    'two',
    'three',
    'four',
    'five',
    'six',
    'seven',
    'eight',
    'nine',
  ],
};
const digitValue = (ch: string): number =>
  ch >= '০' && ch <= '৯' ? ch.charCodeAt(0) - '০'.charCodeAt(0) : Number(ch);
const speakDigits = (digits: string, lang: CompanionLang): string =>
  [...digits].map((ch) => DIGIT_WORDS[lang][digitValue(ch)]).join(' ');

/**
 * Rewrite reply text into the form a TTS engine can actually say
 * clearly (2026-12-29 A/B: raw text was a root cause of the
 * unintelligible Bangla voice). SPOKEN text only — captions keep
 * the exact reply. Strips markdown/emoji/URLs/bullets, expands
 * এআই/AI, speaks 999 and phone numbers digit by digit, turns
 * ellipsis/dash runs into comma breath-groups. Meaning is never
 * changed; crisis/medical scripts still bypass LLM/RAG/online
 * exactly as before, only their spoken form is normalised.
 */
export function normalizeForSpeech(text: string, lang: CompanionLang): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+|www\.\S+/gi, ' ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*(?:[-*+•]|\d+[.)])\s+/gm, '')
    .replace(/(\*\*|__|\*|_|~~|`)/g, '')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ')
    .replace(/এআই/g, 'এ, আই,')
    .replace(/\bA\.?I\.?\b/g, lang === 'bn' ? 'এ, আই,' : 'A, I,')
    .replace(/(?<![0-9০-৯])(?:999|৯৯৯)(?![0-9০-৯])/g, speakDigits('999', lang))
    .replace(/[0-9০-৯]+(?:[- ][0-9০-৯]+)+/g, (m) => {
      const groups = m.split(/[- ]+/);
      const total = groups.join('').length;
      // Phone-like only; ordinary ranges ("3-5", "10-20") stay.
      if (total < 7) return m;
      return groups.map((g) => speakDigits(g, lang)).join(', ');
    })
    .replace(/(?<![0-9০-৯])[0-9০-৯]{7,}(?![0-9০-৯])/g, (m) =>
      speakDigits(m, lang),
    )
    .replace(/\.{3,}|…/g, ', ')
    .replace(/[—–]/g, ', ')
    .replace(/([\u0980-\u09FF])-(?=[\u0980-\u09FF])/g, '$1 ')
    .replace(/[%]/g, lang === 'bn' ? ' শতাংশ' : ' percent')
    .replace(/&/g, lang === 'bn' ? ' এবং ' : ' and ')
    .replace(/[()[\]{}"“”«»]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,।.!?;:])/g, '$1')
    .replace(/,(\s*,)+/g, ',')
    .replace(/,([।.!?])/g, '$1')
    .trim();
}

/**
 * Split a reply into speakable sentence chunks. Chunking keeps
 * device TTS under Chrome's long-utterance cutoff, keeps Google
 * chunks under its ~200-char limit, and lets sentence-streaming
 * start speaking before the full reply exists. Sentence
 * boundaries come from lib/speech (abbreviations/decimals safe:
 * "Dr." / "3.5" do not mis-split); Bangla danda (।) is a
 * sentence end. Long sentences are then cut to maxChars.
 */
export function splitSentences(text: string, maxChars = 180): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const chunks: string[] = [];
  for (const raw of splitSpeechSentences(clean)) {
    let rest = raw.trim();
    while (rest.length > maxChars) {
      const window = rest.slice(0, maxChars + 1);
      const cut = Math.max(
        window.lastIndexOf(','),
        window.lastIndexOf(';'),
        window.lastIndexOf('—'),
        window.lastIndexOf(' '),
      );
      const at = cut > maxChars * 0.4 ? cut + 1 : maxChars;
      chunks.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    if (rest) chunks.push(rest);
  }
  return chunks.filter(Boolean);
}

/* ---------------- Gesture unlock + voice priming ---------------- */

let unlockInstalled = false;

/**
 * Call from a user gesture (send / talk tap): resumes
 * speechSynthesis and primes the voice list so the reply that
 * arrives seconds later can speak without a fresh gesture
 * (iOS Safari and Chrome autoplay policies). Safe to call often.
 */
let sharedAudio: HTMLAudioElement | null = null;
let sharedAudioGeneration = 0;
let sharedAudioUnlocked = false;
let sharedContext: AudioContext | null = null;

/**
 * The one gesture-unlocked element every line plays through.
 * Autoplay policies unlock per element: the old code unlocked a
 * throwaway silent element, then created a NEW Audio() for the
 * reply seconds later outside any gesture, so iOS/strict Chrome
 * rejected play() and the reply was silent. Now unlockVoice()
 * creates + plays this element inside the gesture and
 * playAudioUrl() swaps its src for every MP3/Google/proxy line.
 * Returns null until unlockVoice() has run in a gesture.
 */
export function sharedAudioElement(): HTMLAudioElement | null {
  return sharedAudio;
}

/** True once the shared element has actually played in a gesture. */
export function voiceUnlocked(): boolean {
  return sharedAudioUnlocked;
}

export function unlockVoice(): void {
  try {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.resume?.();
      window.speechSynthesis.getVoices();
    }
    if (typeof Audio !== 'undefined') {
      if (!sharedAudio) {
        sharedAudio = new Audio();
        sharedAudio.preload = 'auto';
      }
      if (!sharedAudioUnlocked) {
        const el = sharedAudio;
        el.src =
          'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
        el.volume = 0;
        void el
        .play()
          ?.then(() => {
            sharedAudioUnlocked = true;
            // Only pause the silent unlock clip; if a real line has
            // already taken over the element, never interrupt it.
            if (el.src.startsWith('data:')) el.pause();
            el.volume = 1;
          })
          .catch(() => {
            el.volume = 1;
          });
    }
    }
    // One shared context, created/resumed in the gesture and kept
    // (the old code closed a throwaway context, unlocking nothing).
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (AC) {
      if (!sharedContext || sharedContext.state === 'closed')
        sharedContext = new AC();
      if (sharedContext.state === 'suspended')
        void sharedContext.resume().catch(() => undefined);
    }
  } catch {
    /* voice is best-effort; captions remain */
  }
}

/**
 * Cancel device TTS only when something is actually speaking or
 * queued, and remember when. Calling cancel() while idle and then
 * speak() in the same tick is a known Chrome race that silently
 * drops the new utterance; speakDynamic delays its first utterance
 * briefly after a real cancel instead of racing it.
 */
export function cancelSpeechSynthesisSafely(force = false): boolean {
  try {
    if (!('speechSynthesis' in window)) return false;
    const synth = window.speechSynthesis;
    // Idle cancel is the race; force is for stopping a known
    // active utterance (its handle), where cancel must happen
    // even if the engine's speaking flag lags.
    if (!force && !synth.speaking && !synth.pending) return false;
    synth.cancel();
    lastSpeechCancelAt = Date.now();
    return true;
  } catch {
    return false;
  }
}

/** Ms to wait before speak() so it cannot race a recent cancel(). */
export function speechCancelCooldownMs(now: number = Date.now()): number {
  return Math.max(0, 90 - (now - lastSpeechCancelAt));
}

/**
 * One-time pointer/key listener so the first real gesture unlocks
 * voice even if the UI forgets to call unlockVoice(). UI wiring
 * should still call unlockVoice() in the send/talk handlers.
 */
export function installVoiceUnlockOnGesture(): void {
  if (unlockInstalled || typeof window === 'undefined') return;
  unlockInstalled = true;
  const once = () => {
    window.removeEventListener('pointerdown', once);
    window.removeEventListener('keydown', once);
    unlockVoice();
  };
  window.addEventListener('pointerdown', once);
  window.addEventListener('keydown', once);
}

/** Voices, waiting once for voiceschanged (empty on first call). */
export function primeVoices(timeoutMs = 900): Promise<VoiceLike[]> {
  if (!('speechSynthesis' in window)) return Promise.resolve([]);
  const synth = window.speechSynthesis;
  const now = synth.getVoices();
  if (now.length > 0) return Promise.resolve(now as VoiceLike[]);
  return new Promise((resolve) => {
    const done = () => {
      globalThis.clearTimeout(timer);
      synth.removeEventListener?.('voiceschanged', done);
      resolve(synth.getVoices() as VoiceLike[]);
    };
    const timer = globalThis.setTimeout(done, timeoutMs);
    synth.addEventListener?.('voiceschanged', done);
    synth.getVoices();
  });
}

/* ---------------- Auto-on after the start gesture ---------------- */

/**
 * Chooser consent copy (EN). The Bangla twin needs native review
 * before it ships — do not machine-translate this into the UI.
 * Shown ON the chooser, so "auto ON" is informed consent at the
 * start gesture, never silent opt-in.
 */
export const VOICE_AUTO_ON_CONSENT_COPY_EN =
  'Voice is on: replies are spoken aloud. If this device has no Bangla or English voice, the reply text is sent to Google or your browser maker to speak it. Crisis and medical replies never leave this device. You can turn this off any time in controls.';

export type VoiceStartChoice = 'start-with-voice' | 'device-only';

export interface VoiceAutoOnResolution {
  onlineVoice: boolean;
  muted: boolean;
  /** Speak the greeting once, inside the pick gesture handler. */
  speakGreeting: boolean;
  /** True when this resolution is a stored/explicit user choice. */
  consentRecorded: boolean;
}

/**
 * Auto-on policy, pure so the chooser wiring is one call:
 * - Stored prefs are honoured as-is — a stored onlineVoice:false
 *   or muted:true is NEVER flipped by auto-on, and a returning
 *   user gets no greeting blast on load/pick (first tap unlocks
 *   silently; the next reply speaks).
 * - First run (no stored prefs) + "Start with voice": online
 *   voice on, unmuted, greeting once in the gesture handler
 *   (call unlockVoice() in the same handler).
 * - First run + "Device voice only": online off, still unmuted,
 *   greeting once (the MP3 is same-origin, no consent needed).
 * - First run, no choice yet: defaults, no greeting.
 * Voice-out auto-on is never mic auto-on: the microphone needs
 * its own consent + tap (live mode below).
 */
export function resolveVoiceAutoOn(input: {
  storedPrefs: { muted: boolean; onlineVoice: boolean } | null;
  choice: VoiceStartChoice | null;
}): VoiceAutoOnResolution {
  if (input.storedPrefs) {
    return {
      onlineVoice: input.storedPrefs.onlineVoice === true,
      muted: input.storedPrefs.muted === true,
      speakGreeting: false,
      consentRecorded: true,
    };
  }
  if (input.choice === 'start-with-voice') {
    return {
      onlineVoice: true,
      muted: false,
      speakGreeting: true,
      consentRecorded: true,
    };
  }
  if (input.choice === 'device-only') {
    return {
      onlineVoice: false,
      muted: false,
      speakGreeting: true,
      consentRecorded: true,
    };
  }
  return {
    onlineVoice: false,
    muted: false,
    speakGreeting: false,
    consentRecorded: false,
  };
}

/* ---------------- VAD (barge-in / endpointing) ---------------- */

export interface VadOptions {
  /** RMS level 0..1 counted as speech. */
  threshold?: number;
  /** Silence after speech that ends the user's turn. */
  silenceMs?: number;
  /** Speech shorter than this is treated as noise, not a turn. */
  minSpeechMs?: number;
  /** Sustained speech before barge-in fires (default 220ms). */
  confirmMs?: number;
  /** First loud frame of a candidate: duck companion audio now. */
  onCandidate?: () => void;
  onSpeechStart?: () => void;
  onSilenceEnd?: () => void;
}

/**
 * Pure voice-activity state machine: feed RMS levels, get
 * speech-start (barge-in: stop TTS instantly) and silence-end
 * (endpoint: send the turn). Testable without a microphone.
 */
export class VadDetector {
  private speaking = false;
  private confirmed = false;
  private speechSince = 0;
  private lastLoud = 0;
  private noiseFloor = 0.005;
  constructor(private opts: VadOptions = {}) {}

  /** Retune live (e.g. stricter gate while the companion speaks). */
  updateOptions(patch: Partial<VadOptions>): void {
    this.opts = { ...this.opts, ...patch };
  }

  feed(
    level: number,
    now: number = Date.now(),
  ): 'speech-start' | 'silence-end' | null {
    const threshold = Math.max(
      this.opts.threshold ?? 0.02,
      this.noiseFloor * 3,
    );
    const silenceMs = this.opts.silenceMs ?? 1500;
    const minSpeechMs = this.opts.minSpeechMs ?? 180;
    const confirmMs = this.opts.confirmMs ?? 220;
    if (level >= threshold) {
      this.lastLoud = now;
      if (!this.speaking) {
        this.speaking = true;
        this.confirmed = false;
        this.speechSince = now;
        this.opts.onCandidate?.();
        return null;
      }
      if (!this.confirmed && now - this.speechSince >= confirmMs) {
        this.confirmed = true;
        this.opts.onSpeechStart?.();
        return 'speech-start';
      }
      return null;
    }
    this.noiseFloor = this.noiseFloor * 0.95 + Math.min(level, 0.05) * 0.05;
    // Unconfirmed candidate: a quiet gap resets it, so two coughs
    // 600ms apart cannot combine into a barge-in confirmation.
    if (this.speaking && !this.confirmed && now - this.lastLoud > 120) {
      this.speaking = false;
      this.speechSince = 0;
      return null;
    }
    if (
      this.speaking &&
      now - this.lastLoud >= silenceMs &&
      this.lastLoud - this.speechSince >= minSpeechMs
    ) {
      this.speaking = false;
      this.opts.onSilenceEnd?.();
      return 'silence-end';
    }
    if (this.speaking && now - this.lastLoud >= silenceMs) {
      this.speaking = false; // blip, not a turn
    }
    return null;
  }

  reset(): void {
    this.speaking = false;
    this.confirmed = false;
    this.speechSince = 0;
    this.lastLoud = 0;
  }
}

/**
 * Run VAD over a live mic stream. UI wiring: onSpeechStart while
 * the companion is speaking = barge-in (speechHandle.stop());
 * onSilenceEnd = endpoint the recognition turn. Returns stop().
 */
export function startVad(
  stream: MediaStream,
  opts: VadOptions & { stopTracksOnStop?: boolean } = {},
): SpeechHandle & { updateOptions: (patch: Partial<VadOptions>) => void } {
  const detector = new VadDetector(opts);
  let ctx: AudioContext | null = null;
  let timer: number | null = null;
  let active = false;
  const stopTracks = () => {
    if (opts.stopTracksOnStop === false) return;
    for (const track of stream.getTracks()) track.stop();
  };
  try {
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AC) {
      // No analyser = no VAD. Release the mic rather than holding
      // it open with a live indicator and no barge-in.
      stopTracks();
      return {
        active: false,
        stop: () => undefined,
        updateOptions: (patch) => detector.updateOptions(patch),
      };
    }
    ctx = new AC();
    void ctx.resume().catch(() => undefined);
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    // Time-domain data is fftSize long (frequencyBinCount is half).
    const data = new Uint8Array(analyser.fftSize);
    timer = globalThis.setInterval(() => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const v of data) {
        const d = (v - 128) / 128;
        sum += d * d;
      }
      detector.feed(Math.sqrt(sum / data.length));
    }, 50);
    active = true;
  } catch {
    /* no VAD; push-to-talk still works */
    stopTracks();
  }
  return {
    active,
    updateOptions: (patch) => detector.updateOptions(patch),
    stop: () => {
      if (timer !== null) globalThis.clearInterval(timer);
      timer = null;
      detector.reset();
      stopTracks();
      if (ctx) void ctx.close().catch(() => undefined);
      ctx = null;
    },
  };
}

/* ---------------- Live mic (realtime interruptible, phase 1) ---------------- */

/**
 * Capture constraints for live mode. Echo cancellation is the
 * whole feature: without it the companion hears its own playout
 * and self-interrupts. autoGainControl off stops gain pumping
 * faint residual echo over the VAD threshold during pauses
 * (flip to ideal:true + raise threshold only on real-device
 * evidence). Constraints are requests — check getSettings().
 */
export const LIVE_MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    echoCancellation: { ideal: true },
    noiseSuppression: { ideal: true },
    autoGainControl: { ideal: false },
    channelCount: 1,
  },
};

export type LiveMicMode = 'listening' | 'speaking' | 'thinking';
export type LiveMicStopReason =
  'user' | 'crisis' | 'hidden' | 'cap' | 'error' | 'switch';

/**
 * VAD gate per mode. While the companion speaks/thinks the gate
 * is stricter (confirm 400ms, higher threshold) so backchannels,
 * coughs and residual echo do not barge in; while listening it
 * endpoints a turn after ~1.3s of silence. Recognition itself
 * cannot consume this stream (SpeechRecognition opens its own
 * capture) — phase 1 runs recognition only in 'listening'.
 */
export function liveMicVadGate(
  mode: LiveMicMode,
): Required<Pick<VadOptions, 'threshold' | 'confirmMs' | 'silenceMs'>> {
  return mode === 'listening'
    ? { threshold: 0.02, confirmMs: 220, silenceMs: 1300 }
    : { threshold: 0.035, confirmMs: 400, silenceMs: 1300 };
}

export interface LiveMicCallbacks {
  /** Candidate speech: duck companion audio (handle.setVolume). */
  onCandidate?: () => void;
  /** Confirmed speech while companion speaking/thinking: stop
   *  speech + abort generation, then start recognition. The
   *  first ~0.4s of words is not transcribed (recognition was
   *  off); empty turn -> "I stopped — say that again?" copy. */
  onBargeIn?: () => void;
  /** Confirmed speech while listening. */
  onSpeechStart?: () => void;
  /** Silence endpoint while listening: stop recognition and
   *  promote interim text to the review box (never auto-send). */
  onSilenceEnd?: () => void;
  /** Mic stream live/off — drive the visible indicator from this. */
  onStateChange?: (live: boolean) => void;
  onStop?: (reason: LiveMicStopReason) => void;
  /** 'not-allowed' | 'audio-capture' | 'vad-unavailable' | ... :
   *  fall back to push-to-talk + typing and say why. */
  onError?: (reason: string) => void;
  /** What the browser actually granted (AEC may be absent). */
  onSettings?: (settings: MediaTrackSettings) => void;
}

export interface LiveMicHandle {
  stop: (reason?: LiveMicStopReason) => void;
  /** Switch the VAD gate as the turn state changes. */
  setMode: (mode: LiveMicMode) => void;
  readonly live: boolean;
  readonly mode: LiveMicMode;
}

export const LIVE_MIC_SESSION_CAP_MS = 10 * 60 * 1000;

/**
 * Start a live-mic session: getUserMedia (AEC) -> VAD only.
 * The caller owns recognition + speech and reacts to callbacks;
 * this owns the stream lifecycle. Stop conditions: explicit
 * stop() (user/crisis/switch), tab hidden / page hide, and the
 * session cap (default 10 min; UI shows countdown/renew).
 * Crisis entry must call stop('crisis') and never auto-resume.
 * Copy must not claim "realtime/hands-free" until the real-
 * device gate passes (zero self-interruptions on speaker).
 */
export async function startLiveMic(
  callbacks: LiveMicCallbacks = {},
  opts: {
    sessionCapMs?: number;
    /** Injectable for tests; defaults to navigator.mediaDevices. */
    getUserMedia?: (
      constraints: MediaStreamConstraints,
    ) => Promise<MediaStream>;
  } = {},
): Promise<LiveMicHandle> {
  let mode: LiveMicMode = 'listening';
  let live = false;
  let stopped = false;
  let stream: MediaStream | null = null;
  let vad: ReturnType<typeof startVad> | null = null;
  let capTimer: number | null = null;

  const handle: LiveMicHandle = {
    stop: (reason = 'user') => {
      if (stopped) return;
      stopped = true;
      const wasLive = live;
      live = false;
      if (capTimer !== null) globalThis.clearTimeout(capTimer);
      capTimer = null;
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      vad?.stop(); // stops tracks too
      vad = null;
      if (stream) {
        for (const track of stream.getTracks()) track.stop();
        stream = null;
      }
      if (wasLive) callbacks.onStateChange?.(false);
      callbacks.onStop?.(reason);
    },
    setMode: (next) => {
      mode = next;
      vad?.updateOptions(liveMicVadGate(next));
    },
    get live() {
      return live;
    },
    get mode() {
      return mode;
    },
  };
  const onPageHide = () => handle.stop('hidden');
  const onVisibility = () => {
    if (document.hidden) handle.stop('hidden');
  };

  const gum =
    opts.getUserMedia ??
    (typeof navigator !== 'undefined' && navigator.mediaDevices
      ? (c: MediaStreamConstraints) => navigator.mediaDevices.getUserMedia(c)
      : null);
  if (!gum) {
    callbacks.onError?.('audio-capture');
    stopped = true;
    return handle;
  }
  try {
    stream = await gum(LIVE_MIC_CONSTRAINTS);
  } catch (err) {
    const name = (err as { name?: string })?.name ?? '';
    callbacks.onError?.(
      name === 'NotAllowedError' || name === 'SecurityError'
        ? 'not-allowed'
        : 'audio-capture',
    );
    stopped = true;
    return handle;
  }
  if (stopped) {
    // stop() raced the permission prompt: release immediately.
    for (const track of stream.getTracks()) track.stop();
    stream = null;
    return handle;
  }
  const track = stream.getAudioTracks?.()[0];
  if (track?.getSettings) {
    try {
      callbacks.onSettings?.(track.getSettings());
    } catch {
      /* settings are diagnostic only */
    }
  }
  vad = startVad(stream, {
    ...liveMicVadGate(mode),
    onCandidate: () => callbacks.onCandidate?.(),
    onSpeechStart: () => {
      if (mode === 'listening') callbacks.onSpeechStart?.();
      else callbacks.onBargeIn?.();
    },
    onSilenceEnd: () => {
      if (mode === 'listening') callbacks.onSilenceEnd?.();
    },
  });
  if (vad.active === false) {
    // No analyser: holding the mic open would be a live indicator
    // with no barge-in. Fail honest -> push-to-talk fallback.
    callbacks.onError?.('vad-unavailable');
    handle.stop('error');
    return handle;
  }
  live = true;
  callbacks.onStateChange?.(true);
  window.addEventListener('pagehide', onPageHide);
  document.addEventListener('visibilitychange', onVisibility);
  capTimer = globalThis.setTimeout(
    () => handle.stop('cap'),
    opts.sessionCapMs ?? LIVE_MIC_SESSION_CAP_MS,
  );
  return handle;
}

/**
 * Exact spoken text of the approved fixed-line MP3s (captions must
 * match the audio word for word). `{name}` = companion name.
 */
export const FIXED_LINE_TEXT: Record<
  FixedLineKind,
  Record<CompanionLang, string>
> = {
  greeting: {
    en: "Hi, I'm {name}, your AI companion. I'm here with you, and we can take this one minute at a time.",
    bn: 'হাই, আমি {name}, আপনার এআই সঙ্গী। আমি আপনার পাশে আছি। আমরা এক মিনিট করে এগিয়ে যাই।',
  },
  'panic-guide': {
    en: "Let's slow down together. Breathe in slowly with me... and let it out slowly. Again... in... and out. There's no hurry.",
    bn: 'চলুন একসঙ্গে ধীর হই। আমার সঙ্গে ধীরে শ্বাস নিন... এবার ধীরে ছেড়ে দিন। আবার... শ্বাস নিন... ছেড়ে দিন। কোনো তাড়া নেই।',
  },
  crisis: {
    en: 'If you feel unsafe, please call 999 now, or ask someone nearby to stay with you. You can also call Kaan Pete Roi on 09612-119911, from 3 in the afternoon to 3 at night.',
    bn: 'নিরাপদ না লাগলে এখনই ৯৯৯-এ কল করুন, অথবা কাছের কাউকে পাশে থাকতে বলুন। কান পেতে রই-তেও কল করতে পারেন: 09612-119911, বিকেল ৩টা থেকে রাত ৩টা পর্যন্ত।',
  },
};

export function fixedLineText(
  kind: FixedLineKind,
  lang: CompanionLang,
  companion: CompanionId,
): string {
  return FIXED_LINE_TEXT[kind][lang].replace(
    '{name}',
    COMPANIONS[companion].name[lang],
  );
}

export interface SpeechHandle {
  stop: () => void;
  /** Pause active playback and freeze mouth/progress (optional; no-op if ended). */
  pause?: () => void;
  /** Resume a paused utterance from the same point. */
  resume?: () => void;
  /**
   * Duck/restore volume for barge-in candidate speech. Audio-
   * element routes (MP3/Google/proxy) honour it; device TTS
   * cannot change volume mid-utterance, so it is a no-op there
   * and confirmed barge-in still stops instantly via cancel().
   */
  setVolume?: (volume: number) => void;
  /** VAD handles: false when no analyser could run. */
  active?: boolean;
}

export type SpeechPace =
  'greeting' | 'panic-guide' | 'crisis' | 'gentle' | 'normal';

export const SPEECH_PACE_RATE: Record<SpeechPace, number> = {
  greeting: 0.98,
  normal: 0.9,
  'panic-guide': 0.82,
  crisis: 0.88,
  // Concerned/gentle-boundary emotion: slower, warmer; still allowed
  // online (only 'crisis' pace is device-only).
  gentle: 0.88,
};

/**
 * Device/proxy TTS rate for a pace + language. Bangla greeting/
 * normal run slower (0.92/0.88, 2026-12-29 A/B approved): device
 * Bangla voices rush conjuncts at English pace. The Google route
 * never uses this — it plays at native speed (playbackRate 1)
 * and paces with chunk pauses instead of time-stretching.
 */
export function speechPaceRate(pace: SpeechPace, lang: CompanionLang): number {
  if (lang === 'bn' && pace === 'greeting') return 0.92;
  if (lang === 'bn' && pace === 'normal') return 0.88;
  return SPEECH_PACE_RATE[pace];
}

/**
 * Device-TTS pitch. Bangla is always 1.0: pitch-shifting weak
 * Android Bangla voices (Joya 1.05 / Joy 0.90) muffled
 * consonants. English keeps the persona hint.
 */
export function companionPitch(
  companion: CompanionId,
  lang: CompanionLang,
): number {
  return lang === 'bn' ? 1 : COMPANIONS[companion].pitch;
}

/**
 * Breath pause between spoken chunks. Raised from 180-420ms to
 * the A/B-approved 450ms (normal/greeting) / 700ms (panic-guide):
 * pauses pace the speech now that Google audio is no longer
 * time-stretched.
 */
export const SPEECH_CHUNK_PAUSE_MS: Record<SpeechPace, number> = {
  'panic-guide': 700,
  crisis: 550,
  gentle: 500,
  greeting: 450,
  normal: 450,
};

/**
 * Device-TTS estimated progress never claims a chunk is finished:
 * it caps at this fraction of the chunk and only onend (or the
 * final finish) reports the chunk end / 1.
 */
export const DEVICE_TTS_PROGRESS_CAP = 0.98;

/**
 * Starting speaking-speed estimate for device TTS, in UTF-16 code
 * units per second at rate 1. Deliberately conservative (a little
 * behind a typical voice) so the estimate keeps moving instead of
 * racing to the cap and freezing there; a real onboundary
 * re-anchors and recalibrates it within bounds. Bangla starts
 * slower: device Bangla voices pace more slowly and its code-unit
 * length per spoken word differs from English. These are starting
 * estimates, not measured device data — real-device QA may tune
 * them, and boundary recalibration absorbs per-voice error.
 */
const DEVICE_TTS_BASE_CHARS_PER_SECOND: Record<CompanionLang, number> = {
  en: 13.5,
  bn: 11.5,
};

export function deviceTtsCharsPerSecond(
  lang: CompanionLang,
  rate: number,
): number {
  const safeRate = Number.isFinite(rate) && rate > 0 ? rate : 1;
  return DEVICE_TTS_BASE_CHARS_PER_SECOND[lang] * safeRate;
}

export interface SpeechCallbacks {
  /** Mouth amplitude 0..1 while speaking; called with 0 at the end. */
  onAmplitude?: (value: number) => void;
  /**
   * 0..1 playback progress. Exact for MP3 (currentTime/duration);
   * for device TTS it is boundary-based when the engine fires
   * onboundary and a capped, monotonic time estimate otherwise.
   */
  onProgress?: (progress: number, durationMs?: number) => void;
  onStart?: () => void;
  onEnd?: () => void;
  /** Playback/TTS failed; caption remains the source of truth. */
  onError?: () => void;
  /** Async voice discovery found no usable voice (online-voice action). */
  onNoVoice?: (outcome: 'no-tts' | 'no-bangla-voice') => void;
  /** A sentence chunk started; caption highlight can follow this. */
  onChunkStart?: (index: number, text: string) => void;
  /**
   * Which route is about to speak. Fired BEFORE any reply text
   * leaves the device (before Google chunk preload, proxy fetch,
   * or an online device voice speaks) so the disclosure notice
   * never renders after the send. 'device-online' = browser
   * voice with localService===false.
   */
  onRoute?: (provider: SpeechRouteId) => void;
}

/* ---------------- Single speech owner (duplicate-intro fix) ---------------- */

/** Idempotency key for one intro utterance (greeting or switch). */
export function introSpeechKey(
  kind: 'greeting' | 'switch-companion' | 'switch-language',
  companion: CompanionId,
  lang: CompanionLang,
  pickSeq: number,
): string {
  return `intro:${kind}:${companion}:${lang}:${pickSeq}`;
}

export interface SpeechOwner {
  /**
   * Speak through the owner: stops the previous utterance,
   * increments the monotonic seq, and drops a call whose key
   * equals the last spoken key (double effect invocation, double
   * tap, pick-then-language-toggle speak exactly once). Switch
   * speaks the switch line INSTEAD of the greeting — the caller
   * picks one key; the owner guarantees only one is audible.
   * `isCurrent(seq)` guards callbacks so a stale onEnd from a
   * superseded utterance cannot clear the new speaking state.
   */
  speak: (
    key: string,
    start: (seq: number, isCurrent: () => boolean) => SpeechHandle,
  ) => { started: boolean; seq: number; handle: SpeechHandle };
  /** Stop current speech and clear the dedupe key (explicit restart). */
  stop: () => void;
  readonly seq: number;
  isCurrent: (seq: number) => boolean;
}

export function createSpeechOwner(): SpeechOwner {
  let seq = 0;
  let lastKey: string | null = null;
  let current: SpeechHandle | null = null;
  return {
    speak: (key, start) => {
      if (key === lastKey && current) {
        return { started: false, seq, handle: current };
      }
      current?.stop();
      seq += 1;
      const mySeq = seq;
      lastKey = key;
      current = start(mySeq, () => mySeq === seq);
      return { started: true, seq: mySeq, handle: current };
    },
    stop: () => {
      seq += 1; // invalidate in-flight callbacks
      current?.stop();
      current = null;
      lastKey = null;
    },
    get seq() {
      return seq;
    },
    isCurrent: (s) => s === seq,
  };
}

/**
 * Engine-level intro dedupe, so duplicate switch/greeting speech
 * is dropped even before the UI adopts createSpeechOwner: the
 * same intro line for the same companion+language started again
 * while playing (or within 1.5s) returns the existing handle
 * instead of a second voice. Crisis/panic-guide lines are NEVER
 * deduped. clearSpeechDedupe() on choice-clear/logout.
 */
const INTRO_DEDUPE_MS = 1500;
let lastSpeechCancelAt = 0;
let lastIntro: { key: string; at: number; result: unknown } | null = null;

export function clearSpeechDedupe(): void {
  lastIntro = null;
  lastSpeechCancelAt = 0;
  // Drop the unlocked element/context too (choice-clear/logout):
  // the next pick gesture re-unlocks a fresh element.
  try {
    sharedAudio?.pause();
  } catch {
    /* already stopped */
  }
  sharedAudio = null;
  sharedAudioUnlocked = false;
  if (sharedContext && sharedContext.state !== 'closed')
    void sharedContext.close().catch(() => undefined);
  sharedContext = null;
}

function dedupeIntro<T>(key: string, start: () => T): T {
  const now = Date.now();
  if (
    lastIntro &&
    lastIntro.key === key &&
    now - lastIntro.at < INTRO_DEDUPE_MS
  ) {
    return lastIntro.result as T;
  }
  const result = start();
  lastIntro = { key, at: now, result };
  return result;
}

function clearIntroDedupeKey(key: string): void {
  if (lastIntro?.key === key) lastIntro = null;
}

/**
 * Play one approved MP3 URL (fetched by the browser on this call —
 * that is the lazy, per-line download). Returns a handle whose
 * stop() halts audio immediately (crisis/mute/stop paths).
 */
export interface PlayAudioOptions {
  /**
   * Route through an AnalyserNode for a real-waveform mouth.
   * MUST be false for cross-origin audio without CORS (Google
   * Translate TTS): a tainted MediaElementSource outputs silence.
   */
  analyse?: boolean;
  playbackRate?: number;
  /** Keep pitch natural when rate changes; pitch-lowering made Joy muffled. */
  preservePitch?: boolean;
  /** Preloaded element for this exact src (Google next-chunk). */
  audioElement?: HTMLAudioElement;
}

export function playAudioUrl(
  src: string,
  callbacks: SpeechCallbacks = {},
  options: PlayAudioOptions = {},
): SpeechHandle {
  // Prefer the gesture-unlocked shared element (autoplay-safe for
  // replies that arrive seconds after the tap). A caller-supplied
  // preloaded element is used only when no shared element exists.
  const shared = sharedAudio;
  const audio = shared ?? options.audioElement ?? new Audio(src);
  const usingShared = audio === shared;
  // A new line on the shared element supersedes the previous
  // handle: its timers/stop must never pause or fail the new line.
  const myGeneration = usingShared ? ++sharedAudioGeneration : 0;
  const superseded = () =>
    usingShared && myGeneration !== sharedAudioGeneration;
  if (usingShared || options.audioElement) {
    try {
      audio.pause();
    } catch {
      /* not playing yet */
    }
    audio.src = src;
  }
  audio.preload = 'auto';
  audio.muted = false;
  audio.volume = 1;
  audio.playbackRate = options.playbackRate ?? 1;
  if (options.preservePitch !== undefined) {
    (audio as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch =
      options.preservePitch;
  }
  let stopped = false;
  let paused = false;
  let started = false;
  let rhythmTimer: number | null = null;
  let startWatchdog: number | null = null;
  let lastCurrentTime = 0;
  let lastAdvanceAt = Date.now();

  const reportAudioProgress = () => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      callbacks.onProgress?.(
        Math.min(1, Math.max(0, audio.currentTime / audio.duration)),
        audio.duration * 1000,
      );
    }
  };
  const cleanup = () => {
    if (rhythmTimer !== null) globalThis.clearInterval(rhythmTimer);
    if (startWatchdog !== null) globalThis.clearTimeout(startWatchdog);
    rhythmTimer = null;
    startWatchdog = null;
    callbacks.onAmplitude?.(0);
    callbacks.onProgress?.(1);
  };
  const finish = () => {
    if (stopped || superseded()) return;
    stopped = true;
    cleanup();
    callbacks.onEnd?.();
  };
  const fail = () => {
    if (stopped || superseded()) return;
    stopped = true;
    try {
      audio.pause();
    } catch {
      /* already stopped */
    }
    cleanup();
    callbacks.onError?.();
    callbacks.onEnd?.();
  };

  audio.onended = finish;
  audio.onerror = fail;

  // Mouth amplitude is rhythm theatre, but it is gated on REAL
  // playback: it starts only after play() resolves, and it closes
  // (then fails over) if currentTime stops advancing. The old code
  // fired onStart + amplitude before play() settled, so the UI
  // showed "speaking" with a moving mouth over silence.
  // No AnalyserNode routing: routing the shared element through a
  // context that later suspends silences it, and a tainted
  // cross-origin source outputs silence. Audible + honest progress
  // (currentTime/duration) beats a real-waveform mouth that can
  // mute the line.
  const startRhythm = () => {
    if (rhythmTimer !== null) return;
    const t0 = Date.now();
    lastCurrentTime = audio.currentTime;
    lastAdvanceAt = Date.now();
    rhythmTimer = globalThis.setInterval(() => {
      if (superseded()) {
        if (rhythmTimer !== null) globalThis.clearInterval(rhythmTimer);
        rhythmTimer = null;
        return;
      }
      if (paused || stopped) return;
      const now = Date.now();
      if (audio.currentTime > lastCurrentTime + 0.01) {
        lastCurrentTime = audio.currentTime;
        lastAdvanceAt = now;
      } else if (
        !audio.paused &&
        // Slow mobile networks buffering audio (readyState < 3) get a
        // longer grace window before failing over.
        now - lastAdvanceAt > (audio.readyState < 3 ? 7000 : 4000) &&
        !(
          Number.isFinite(audio.duration) &&
          audio.currentTime >= audio.duration - 0.05
        )
      ) {
        // Playing but frozen (stalled network / silent route):
        // fail so the caller falls back instead of fake-speaking.
        fail();
        return;
      }
      const advancing = now - lastAdvanceAt < 600;
      const t = (now - t0) / 1000;
      const env = advancing
        ? 0.04 +
          0.84 *
            Math.pow(
              Math.abs(Math.sin(t * 6.4)) *
                (0.35 + 0.65 * Math.abs(Math.sin(t * 2.1))),
              1.1,
            )
        : 0;
      callbacks.onAmplitude?.(Math.min(1, env));
      reportAudioProgress();
    }, 60);
  };

  const begin = () => {
    if (stopped || started) return;
    started = true;
    // Same-gesture unlock: if a real line immediately replaced the
    // silent unlock clip on sharedAudio, its play() success proves
    // the shared element is unlocked.
    if (usingShared) sharedAudioUnlocked = true;
    if (startWatchdog !== null) globalThis.clearTimeout(startWatchdog);
    startWatchdog = null;
    callbacks.onStart?.();
    reportAudioProgress();
    startRhythm();
  };

  // If play() neither resolves nor rejects (autoplay limbo /
  // stalled fetch), fail over instead of showing speaking forever.
  startWatchdog = globalThis.setTimeout(() => {
    if (!started) fail();
  }, 8000);

    try {
    const played = audio.play();
    if (played && typeof played.then === 'function') {
      void played.then(begin).catch(fail);
    } else {
      // Legacy engines with no play() promise: the 'playing' event
      // is the real start signal.
      const prev = audio.onplaying;
      audio.onplaying = (e) => {
        prev?.call(audio, e);
        begin();
      };
    }
    } catch {
    fail();
    }

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      paused = false;
      if (superseded()) {
        cleanup();
        return;
      }
      try {
      audio.pause();
      } catch {
        /* already stopped */
      }
      // Never strip the shared element's src: it must stay the
      // unlocked element for the next line (src is swapped then).
      if (!usingShared) audio.removeAttribute('src');
      cleanup();
    },
    pause: () => {
      if (stopped || paused) return;
      paused = true;
      audio.pause();
      callbacks.onAmplitude?.(0);
    },
    resume: () => {
      if (stopped || !paused) return;
      paused = false;
      lastAdvanceAt = Date.now();
      void audio.play()?.catch(fail);
    },
    setVolume: (volume) => {
      audio.volume = Math.min(1, Math.max(0, volume));
    },
  };
}

export type TtsOutcome = 'speaking' | 'no-tts' | 'no-bangla-voice';

export interface SpeakDynamicResult {
  outcome: TtsOutcome;
  handle: SpeechHandle;
  /** Provider chain that will be tried, best first. */
  plan: VoiceProviderId[];
}

/**
 * Speak a dynamic reply, sentence by sentence, through the
 * provider chain (device -> configured exact-voice proxy ->
 * Google Translate TTS). Bangla is never spoken with an English
 * voice: every provider in the chain is Bangla-capable for a
 * Bangla reply. stop() is instant barge-in: it cancels device
 * TTS, pauses audio, aborts any proxy fetch and clears the queue.
 * Captions stay exact — only the spoken form is normalised
 * (normalizeForSpeech), the displayed reply is untouched.
 */
export function speakDynamic(
  text: string,
  companion: CompanionId,
  lang: CompanionLang,
  callbacks: SpeechCallbacks = {},
  pace: SpeechPace = 'normal',
  opts: { lowData?: boolean; allowOnlineVoice?: boolean } = {},
): SpeakDynamicResult {
  installVoiceUnlockOnGesture();
  const spoken = normalizeForSpeech(text, lang);
  const chunks = splitSentences(spoken, 180).flatMap((c, i) =>
    i === 0 && c.length > 90 ? splitSentences(c, 90) : [c],
  );
  const totalChars = Math.max(1, chunks.join(' ').length);
  let stopped = false;
  let paused = false;
  let started = false;
  let pendingPauseNext: (() => void) | null = null;
  let activeStop: (() => void) | null = null;
  let mouthTimer: number | null = null;
  let resumeTimer: number | null = null;
  let pauseTimer: number | null = null;
  let abort: AbortController | null = null;
  let preloaded: { chunkIdx: number; audio: HTMLAudioElement } | null = null;
  let activeInner: SpeechHandle | null = null;
  let watchdogTimer: number | null = null;
  let endWatchdogTimer: number | null = null;
  const announcedRoutes = new Set<SpeechRouteId>();

  const clearTimers = () => {
    if (mouthTimer !== null) globalThis.clearInterval(mouthTimer);
    if (resumeTimer !== null) globalThis.clearInterval(resumeTimer);
    if (pauseTimer !== null) globalThis.clearTimeout(pauseTimer);
    if (watchdogTimer !== null) globalThis.clearTimeout(watchdogTimer);
    if (endWatchdogTimer !== null) globalThis.clearInterval(endWatchdogTimer);
    mouthTimer = null;
    resumeTimer = null;
    pauseTimer = null;
    watchdogTimer = null;
    endWatchdogTimer = null;
  };
  const finishAll = (error: boolean) => {
    if (stopped) return;
    stopped = true;
    clearTimers();
    callbacks.onAmplitude?.(0);
    callbacks.onProgress?.(1);
    if (error) callbacks.onError?.();
    callbacks.onEnd?.();
  };
  // Disclosure BEFORE text leaves the device, once per route:
  // callers invoke this before Google preload / proxy fetch /
  // online-voice speak, never after playback starts.
  const announceRoute = (route: SpeechRouteId) => {
    if (announcedRoutes.has(route)) return;
    announcedRoutes.add(route);
    callbacks.onRoute?.(route);
  };
  const markStarted = (route: SpeechRouteId) => {
    announceRoute(route);
    if (!started) {
      started = true;
      callbacks.onStart?.();
    }
  };

  const handle: SpeechHandle = {
    stop: () => {
      if (stopped) return;
      stopped = true;
      paused = false;
      pendingPauseNext = null;
      clearTimers();
      abort?.abort();
      if (preloaded) {
        preloaded.audio.removeAttribute('src');
        preloaded = null;
      }
      activeStop?.();
      cancelSpeechSynthesisSafely();
      callbacks.onAmplitude?.(0);
      callbacks.onProgress?.(1);
    },
    pause: () => {
      if (stopped || paused) return;
      paused = true;
      if (pauseTimer !== null) {
        globalThis.clearTimeout(pauseTimer);
        pauseTimer = null;
      }
      if (activeInner?.pause) activeInner.pause();
      else if ('speechSynthesis' in window) window.speechSynthesis.pause?.();
      callbacks.onAmplitude?.(0);
    },
    resume: () => {
      if (stopped || !paused) return;
      paused = false;
      if (activeInner?.resume) activeInner.resume();
      else if ('speechSynthesis' in window) window.speechSynthesis.resume?.();
      if (pendingPauseNext) {
        const next = pendingPauseNext;
        pendingPauseNext = null;
        next();
      }
    },
    // Duck audio-element routes; device TTS is a no-op (volume
    // is fixed at speak()) and confirmed barge-in cancels it.
    setVolume: (volume) => activeInner?.setVolume?.(volume),
  };

  if (chunks.length === 0) {
    return { outcome: 'no-tts', handle, plan: ['none'] };
  }

  const online =
    typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  // Single gate for EVERY off-device route (browser online voices,
  // proxies, Google): explicit opt-in AND not crisis pace AND not
  // low-data. Device-only means localService===true, strictly.
  const onlineOk =
    opts.allowOnlineVoice === true && pace !== 'crisis' && !opts.lowData;
  const deviceVoices = (list: VoiceLike[]) =>
    onlineOk ? list : list.filter((v) => v.localService === true);
  const routeConfig = () => ({
    edgeProxyUrl: onlineOk ? getVoiceProviderConfig().edgeProxyUrl : null,
    azureProxyUrl: onlineOk ? getVoiceProviderConfig().azureProxyUrl : null,
    // Global disable is permanent: user opt-in never overrides a
    // configured-off Google route. Default config is off; the app
    // enables it only via configureVoiceProviders at startup when
    // the online-voice feature itself is enabled.
    allowGoogleTranslate:
      onlineOk && getVoiceProviderConfig().allowGoogleTranslate === true,
    // On-device synthesis: no online consent, no text leaves.
    piperSynthesize: getVoiceProviderConfig().piperSynthesize,
  });

  const runPlan = (plan: VoiceProviderId[], voice: VoiceLike | null) => {
    let providerIdx = 0;
    let chunkIdx = 0;
    let charOffset = 0;

    const nextProviderOrFail = () => {
      providerIdx += 1;
      if (providerIdx >= plan.length || plan[providerIdx] === 'none') {
        finishAll(true);
        return;
      }
      speakChunk();
    };

    const chunkDone = () => {
      if (stopped) return;
      charOffset += chunks[chunkIdx].length + 1;
      chunkIdx += 1;
      if (chunkIdx >= chunks.length) {
        finishAll(false);
        return;
      }
      // Natural breath pause between sentences; mouth closes gently.
      callbacks.onAmplitude?.(0);
      const next = () => {
        if (!stopped && !paused) speakChunk();
      };
      if (paused) {
        pendingPauseNext = next;
        return;
      }
      pauseTimer = globalThis.setTimeout(() => {
        pauseTimer = null;
        if (paused) {
          pendingPauseNext = next;
          return;
        }
        next();
      }, SPEECH_CHUNK_PAUSE_MS[pace]);
    };

    const speakChunk = () => {
      if (stopped) return;
      const provider = plan[providerIdx];
      const chunk = chunks[chunkIdx];
      callbacks.onChunkStart?.(chunkIdx, chunk);
      const progressBase = charOffset / totalChars;
      const progressSpan = chunk.length / totalChars;

      if (provider === 'device' && voice && 'speechSynthesis' in window) {
        const synth = window.speechSynthesis;
        synth.resume?.();
        const utterance = new SpeechSynthesisUtterance(chunk);
        utterance.lang = voice.lang.replace('_', '-');
        utterance.voice = voice as SpeechSynthesisVoice;
        utterance.rate = speechPaceRate(pace, lang);
        utterance.pitch = companionPitch(companion, lang);
        const route: SpeechRouteId =
          voice.localService === false ? 'device-online' : 'device';
        let mouth = 0;
        let settled = false;
        let startFired = false;
        // Estimated progress for engines that never fire
        // onboundary (common on Android/iOS): without it progress
        // stayed 0 for the whole utterance and the caption/viseme
        // froze. The estimate anchors at a char position + time
        // and advances at an estimated chars/sec on the existing
        // 50ms mouth timer. Invariants: capped at
        // DEVICE_TTS_PROGRESS_CAP of the chunk (only onend reports
        // the chunk end), monotonic (never regresses, even when a
        // late boundary lands behind the estimate), and a real
        // boundary re-anchors + recalibrates the speed within
        // bounds so a fast/slow voice pulls the estimate to truth.
        const baseCharsPerSecond = deviceTtsCharsPerSecond(
          lang,
          utterance.rate,
        );
        let charsPerSecond = baseCharsPerSecond;
        let anchorChar = 0;
        let anchorAt: number | null = null;
        let speechStartedAt: number | null = null;
        let emittedFraction = 0;
        const emitFraction = (fraction: number) => {
          const capped = Math.min(
            DEVICE_TTS_PROGRESS_CAP,
            Math.max(0, fraction),
          );
          if (capped <= emittedFraction) return; // monotonic, deduped
          emittedFraction = capped;
          callbacks.onProgress?.(
            Math.min(1, progressBase + progressSpan * capped),
          );
        };
        utterance.onboundary = (e) => {
          if (settled || stopped) return;
          startFired = true; // a boundary proves playback started
          mouth = 0.85;
          if (!Number.isFinite(e?.charIndex) || chunk.length === 0) return;
          const now = Date.now();
          const charIndex = Math.min(chunk.length, Math.max(0, e.charIndex));
          if (speechStartedAt === null) speechStartedAt = now;
          // Recalibrate from the observed pace once there is
          // enough signal; bounded so one odd boundary (word
          // start, digit expansion) cannot swing the estimate.
          const elapsedSeconds = (now - speechStartedAt) / 1000;
          if (elapsedSeconds >= 0.4 && charIndex >= 4) {
            const observed = charIndex / elapsedSeconds;
            charsPerSecond = Math.min(
              baseCharsPerSecond * 1.45,
              Math.max(
                baseCharsPerSecond * 0.55,
                charsPerSecond * 0.5 + observed * 0.5,
              ),
            );
          }
          // Re-anchor whether ahead (jump forward) or behind
          // (hold emitted progress, grow again from the real
          // position — never regress).
          anchorChar = charIndex;
          anchorAt = now;
          emitFraction(charIndex / chunk.length);
        };
        utterance.onstart = () => {
          const now = Date.now();
          if (speechStartedAt === null) {
            speechStartedAt = now;
            anchorAt = now;
          }
          // A boundary that arrived before onstart already
          // anchored the estimate; do not restart it from 0.
          startFired = true;
          markStarted(route);
          const t0 = now;
          clearTimers();
          mouthTimer = globalThis.setInterval(() => {
            if (settled || stopped || paused) return;
            const now = Date.now();
            const t = (now - t0) / 1000;
            const rhythm =
              0.04 +
              0.84 *
                Math.pow(
                  Math.abs(Math.sin(t * 6.2)) *
                    (0.35 + 0.65 * Math.abs(Math.sin(t * 2.3))),
                  1.05,
                );
            mouth = Math.max(mouth * 0.45, rhythm);
            callbacks.onAmplitude?.(mouth);
            if (anchorAt !== null && chunk.length > 0) {
              emitFraction(
                (anchorChar + ((now - anchorAt) / 1000) * charsPerSecond) /
                  chunk.length,
              );
            }
          }, 50);
          // Chrome silently pauses long synthesis; nudge it awake.
          resumeTimer = globalThis.setInterval(() => {
            if (synth.paused) synth.resume?.();
          }, 5000);
        };
        utterance.onend = () => {
          if (settled) return;
          settled = true;
          clearTimers();
          // The chunk really finished: report its exact end
          // (the estimate only ever reached the cap). Guarded so
          // a late onend after stop() cannot regress progress
          // from the 1 that stop() already reported.
          if (!stopped) {
            callbacks.onProgress?.(Math.min(1, progressBase + progressSpan));
          }
          chunkDone();
        };
        utterance.onerror = () => {
          if (settled) return;
          settled = true;
          clearTimers();
          if (stopped) return;
          // 'canceled'/'interrupted' used to return silently: if
          // the NEW utterance was the one Chrome dropped after a
          // cancel(), the queue wedged in "speaking" with no sound
          // and no fallback. Advance to the next route instead.
          // (Our own stop() sets stopped first, so barge-in/mute
          // never resurrects speech through this path.)
          nextProviderOrFail();
        };
        // Force only once this utterance really started (engine
        // speaking flag can lag); an idle cancel is the race itself.
        activeStop = () => cancelSpeechSynthesisSafely(startFired);
        activeInner = null; // device TTS cannot duck
        // Disclosure before the text is handed to an online voice.
        announceRoute(route);
        // Never speak in the same tick as a cancel(): Chrome drops
        // that utterance silently. Wait out the cooldown instead.
        const speakNow = () => {
          if (settled || stopped) return;
          try {
            synth.resume?.();
            synth.speak(utterance);
          } catch {
            if (settled || stopped) return;
            settled = true;
            clearTimers();
            nextProviderOrFail();
          }
        };
        const cooldown = speechCancelCooldownMs();
        if (cooldown > 0) {
          globalThis.setTimeout(speakNow, cooldown);
        } else {
          speakNow();
        }
        // Watchdog: some engines silently never start (or never
        // end) an utterance, which used to wedge "speaking" with
        // no sound and no fallback. Fall to the next route.
        watchdogTimer = globalThis.setTimeout(
          () => {
            if (settled || stopped) return;
            settled = true;
            clearTimers();
            cancelSpeechSynthesisSafely();
            nextProviderOrFail();
          },
          startFired ? 0 : 3000 + cooldown,
        );
        // Re-arm as an end watchdog once started (generous: a
        // 180-char chunk at panic pace is well under this). Pause
        // defers expiry so pausing a line never cancels it.
        const armEndWatchdog = () => {
          if (settled || stopped) return;
          if (watchdogTimer !== null) globalThis.clearTimeout(watchdogTimer);
          watchdogTimer = globalThis.setTimeout(
            () => {
              if (settled || stopped) return;
              if (paused) {
                armEndWatchdog();
                return;
              }
              settled = true;
              clearTimers();
              cancelSpeechSynthesisSafely(true);
              nextProviderOrFail();
            },
            8000 + chunk.length * 250,
          );
        };
        endWatchdogTimer = globalThis.setInterval(() => {
          if (settled || stopped) {
            if (endWatchdogTimer !== null) {
              globalThis.clearInterval(endWatchdogTimer);
              endWatchdogTimer = null;
            }
            return;
          }
          if (!startFired) return;
          if (endWatchdogTimer !== null) {
            globalThis.clearInterval(endWatchdogTimer);
            endWatchdogTimer = null;
          }
          armEndWatchdog();
        }, 500);
        return;
      }

      if (provider === 'google-translate') {
        // Disclosure BEFORE any chunk text is sent to Google —
        // including the next-chunk preload below.
        announceRoute('google-translate');
        // Reuse the element preloaded during the previous chunk
        // (its text was already sent once; never send it twice).
        const reuse =
          !sharedAudio && preloaded && preloaded.chunkIdx === chunkIdx
            ? preloaded.audio
            : undefined;
        preloaded = null;
        // Preload the next chunk while this one plays (latency) —
        // only when there is no gesture-unlocked shared element:
        // a fresh preload element is exactly what autoplay policy
        // rejects on the next chunk, so with a shared element the
        // next chunk loads on it directly instead.
        if (!sharedAudio && chunkIdx + 1 < chunks.length) {
          const next = new Audio(
            googleTranslateTtsUrl(chunks[chunkIdx + 1], lang),
          );
          next.preload = 'auto';
          preloaded = { chunkIdx: chunkIdx + 1, audio: next };
        }
        let chunkFailed = false;
        const inner = playAudioUrl(
          googleTranslateTtsUrl(chunk, lang),
          {
            onAmplitude: callbacks.onAmplitude,
            onProgress: (p) =>
              callbacks.onProgress?.(
                Math.min(1, progressBase + progressSpan * p),
              ),
            onStart: () => markStarted('google-translate'),
            onEnd: () => {
              if (!chunkFailed) chunkDone();
            },
            onError: () => {
              chunkFailed = true;
              if (!stopped) nextProviderOrFail();
            },
          },
          {
            analyse: false, // cross-origin, no CORS: analyser = silence
            // Intelligibility first: native speed, never
            // time-stretch (stretching compressed MP3 smears
            // consonants — the main "voice not understandable"
            // mechanism) and never pitch-lower Joy over the
            // single Google voice. Pace comes from chunk pauses
            // + shorter chunks instead.
            playbackRate: 1,
            preservePitch: true,
            audioElement: reuse,
          },
        );
        activeInner = inner;
        activeStop = () => inner.stop();
        return;
      }

      if (provider === 'piper-local') {
        const synthesize = providerConfig.piperSynthesize;
        if (!synthesize) {
          nextProviderOrFail();
          return;
        }
        announceRoute('piper-local'); // on-device, disclosed as local
        let piperStopped = false;
        activeStop = () => {
          piperStopped = true;
        };
        void (async () => {
          try {
            const out = await synthesize(chunk, companion, lang);
            if (stopped || piperStopped) return;
            const objectUrl =
              typeof out === 'string' ? out : URL.createObjectURL(out);
            let chunkFailed = false;
            const inner = playAudioUrl(
              objectUrl,
              {
                onAmplitude: callbacks.onAmplitude,
                onProgress: (p) =>
                  callbacks.onProgress?.(
                    Math.min(1, progressBase + progressSpan * p),
                  ),
                onStart: () => markStarted('piper-local'),
                onEnd: () => {
                  if (typeof out !== 'string') URL.revokeObjectURL(objectUrl);
                  if (!chunkFailed) chunkDone();
                },
                onError: () => {
                  chunkFailed = true;
                  if (typeof out !== 'string') URL.revokeObjectURL(objectUrl);
                  if (!stopped) nextProviderOrFail();
                },
              },
              { analyse: false },
            );
            activeInner = inner;
            activeStop = () => inner.stop();
          } catch {
            if (!stopped) nextProviderOrFail();
          }
        })();
        return;
      }

      if (provider === 'edge-proxy' || provider === 'azure-proxy') {
        const url =
          provider === 'edge-proxy'
            ? providerConfig.edgeProxyUrl
            : providerConfig.azureProxyUrl;
        if (!url) {
          nextProviderOrFail();
          return;
        }
        abort = new AbortController();
        const controller = abort;
        activeStop = () => controller.abort();
        announceRoute(provider); // before text is POSTed
        void (async () => {
          try {
            const res = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: chunk,
                voice: CLOUD_NEURAL_VOICES[companion][lang],
                lang,
                rate: speechPaceRate(pace, lang),
              }),
              signal: controller.signal,
            });
            if (!res.ok) throw new Error(`tts proxy ${res.status}`);
            const blob = await res.blob();
            if (stopped) return;
            if (!blob.type.startsWith('audio/') && blob.size === 0) {
              throw new Error('tts proxy returned no audio');
            }
            const objectUrl = URL.createObjectURL(blob);
            let chunkFailed = false;
            const inner = playAudioUrl(
              objectUrl,
              {
                onAmplitude: callbacks.onAmplitude,
                onProgress: (p) =>
                  callbacks.onProgress?.(
                    Math.min(1, progressBase + progressSpan * p),
                  ),
                onStart: () => markStarted(provider),
                onEnd: () => {
                  URL.revokeObjectURL(objectUrl);
                  if (!chunkFailed) chunkDone();
                },
                onError: () => {
                  chunkFailed = true;
                  URL.revokeObjectURL(objectUrl);
                  if (!stopped) nextProviderOrFail();
                },
              },
              { analyse: true },
            );
            activeInner = inner;
            activeStop = () => inner.stop();
          } catch {
            if (!stopped) nextProviderOrFail();
          }
        })();
        return;
      }

      nextProviderOrFail();
    };

    speakChunk();
  };

  // Decide the chain. getVoices() is often empty on first call, so
  // wait once for it before declaring the device voiceless — but
  // never block Bangla speech on that wait when a cloud route is
  // already certain to be needed... it is not certain, so wait
  // briefly (<=900ms) for the private device voice first.
  const voicesNow =
    'speechSynthesis' in window ? window.speechSynthesis.getVoices() : [];
  if (voicesNow.length > 0 || !('speechSynthesis' in window)) {
    const voice = pickVoice(
      deviceVoices(voicesNow as VoiceLike[]),
      companion,
      lang,
      {
        allowOnlineVoice: onlineOk,
      },
    );
    const plan = planDynamicRoute({
      lang,
      companion,
      hasDeviceVoice: voice !== null,
      deviceVoiceQuality: assessDeviceVoiceQuality(voice, companion, lang),
      online,
      pace,
      lowData: opts.lowData,
      config: routeConfig(),
    });
    if (plan[0] === 'none') {
      return {
        outcome: lang === 'bn' ? 'no-bangla-voice' : 'no-tts',
        handle,
        plan,
      };
    }
    runPlan(plan, voice);
    return { outcome: 'speaking', handle, plan };
  }

  void primeVoices().then((voices) => {
    if (stopped) return;
    const voice = pickVoice(deviceVoices(voices), companion, lang, {
      allowOnlineVoice: onlineOk,
    });
    const plan = planDynamicRoute({
      lang,
      companion,
      hasDeviceVoice: voice !== null,
      deviceVoiceQuality: assessDeviceVoiceQuality(voice, companion, lang),
      online,
      pace,
      lowData: opts.lowData,
      config: routeConfig(),
    });
    if (plan[0] === 'none') {
      callbacks.onNoVoice?.(lang === 'bn' ? 'no-bangla-voice' : 'no-tts');
      finishAll(false);
      return;
    }
    runPlan(plan, voice);
  });
  return {
    outcome: 'speaking',
    handle,
    plan: planDynamicRoute({
      lang,
      companion,
      hasDeviceVoice: false,
      online,
      pace,
      lowData: opts.lowData,
      config: routeConfig(),
    }),
  };
}

/* ---------------- Sentence-streaming speaker ---------------- */

export interface StreamingSpeaker {
  /** Feed reply text as it streams; complete sentences speak now. */
  push: (text: string) => void;
  /** Flush any partial sentence and end after it. */
  finish: () => void;
  /** Barge-in: stop speaking instantly and drop the queue. */
  stop: () => void;
  /** Duck the current sentence (candidate barge-in speech). */
  setVolume: (volume: number) => void;
  readonly speaking: boolean;
}

/**
 * Realtime loop hook: the turn engine pushes streamed reply
 * fragments, sentences are spoken as soon as they complete
 * (low time-to-first-audio), and stop() is the barge-in the UI
 * calls when VAD hears the user or the user taps stop/talk.
 * Crisis lines must NOT stream through here — they use the fixed
 * MP3 bypass (playFixedLine) instantly.
 */
export function createStreamingSpeaker(
  companion: CompanionId,
  lang: CompanionLang,
  callbacks: SpeechCallbacks = {},
  pace: SpeechPace = 'normal',
  // Consent/low-data MUST be passed through: without this the
  // streamer silently ran opt-out (no online BN voice) forever.
  opts: { lowData?: boolean; allowOnlineVoice?: boolean } = {},
): StreamingSpeaker {
  let buffer = '';
  let queue: string[] = [];
  let current: SpeechHandle | null = null;
  let finished = false;
  let ended = false;
  let stopped = false;
  let sentenceIndex = 0;

  const pump = () => {
    if (stopped || current || queue.length === 0) {
      if (!stopped && finished && !ended && !current && queue.length === 0) {
        ended = true;
        callbacks.onEnd?.();
      }
      return;
    }
    const sentence = queue.shift()!;
    const index = sentenceIndex++;
    let myHandle: SpeechHandle | null = null;
    let settled = false;
    const settle = (error: boolean) => {
      if (settled) return;
      settled = true;
      if (current === myHandle) current = null;
      if (error) callbacks.onError?.();
      pump();
    };
    const { outcome, handle } = speakDynamic(
      sentence,
      companion,
      lang,
      {
        onAmplitude: callbacks.onAmplitude,
        onProgress: callbacks.onProgress,
        onRoute: callbacks.onRoute,
        onChunkStart: (_i, t) => callbacks.onChunkStart?.(index, t),
        onStart: callbacks.onStart,
        onError: () => settle(true),
        onEnd: () => settle(false),
      },
      pace,
      opts,
    );
    if (outcome !== 'speaking') {
      settle(true);
      return;
    }
    myHandle = handle;
    if (!settled) current = handle;
  };

  return {
    push: (text: string) => {
      if (stopped || finished) return;
      buffer += text;
      const parts = splitSentences(buffer);
      // Last part may be an unfinished sentence; hold it unless
      // it clearly ended (terminal punctuation / danda).
      const last = parts[parts.length - 1] ?? '';
      const complete = /[।.!?…]["')\]]*$/.test(last)
        ? parts
        : parts.slice(0, -1);
      buffer = complete.length === parts.length ? '' : last;
      queue.push(...complete);
      pump();
    },
    finish: () => {
      if (stopped || finished) return;
      finished = true;
      if (buffer.trim()) queue.push(...splitSentences(buffer));
      buffer = '';
      pump();
    },
    stop: () => {
      if (stopped) return;
      stopped = true;
      queue = [];
      buffer = '';
      current?.stop();
      current = null;
      callbacks.onAmplitude?.(0);
    },
    setVolume: (volume) => current?.setVolume?.(volume),
    get speaking() {
      return current !== null || queue.length > 0;
    },
  };
}

/**
 * Play an approved fixed-line MP3 (greeting / panic-guide / crisis).
 * Kept alongside the per-script-line pack below; captions in
 * FIXED_LINE_TEXT match these three recordings.
 */
export function playFixedLine(
  companion: CompanionId,
  lang: CompanionLang,
  kind: FixedLineKind,
  callbacks: SpeechCallbacks = {},
  opts: { allowOnlineVoice?: boolean } = {},
): SpeechHandle {
  const dedupeKey = `fixed:greeting:${companion}:${lang}`;
  const start = (): SpeechHandle => {
    let stopped = false;
    let fellBack = false;
    let active: SpeechHandle | null = null;
    callbacks.onRoute?.('scripted-mp3');
    active = playAudioUrl(COMPANIONS[companion].fixedAudio[lang][kind], {
      onAmplitude: callbacks.onAmplitude,
      onProgress: callbacks.onProgress,
      onStart: callbacks.onStart,
      // playAudioUrl reports onError then onEnd; once the TTS
      // fallback owns the line, its onEnd is the one that counts.
      onEnd: () => {
        if (!fellBack) callbacks.onEnd?.();
      },
      onError: () => {
        if (stopped) return;
        if (kind === 'greeting') clearIntroDedupeKey(dedupeKey);
        // The greeting/crisis line must never depend on one MP3
        // fetch or one autoplay decision: speak the exact fixed
        // words with the device voice (crisis/panic pace, online
        // routes off — crisis text never leaves the device; the
        // greeting may use a consented online route, still never
        // Google for Joy via planDynamicRoute).
        fellBack = true;
        const pace: SpeechPace =
          kind === 'greeting'
            ? 'greeting'
            : kind === 'panic-guide'
              ? 'panic-guide'
              : 'crisis';
        const fallback = speakDynamic(
          fixedLineText(kind, lang, companion),
          companion,
          lang,
          callbacks,
          pace,
          {
            allowOnlineVoice:
              kind === 'greeting' && opts.allowOnlineVoice === true,
          },
        );
        active = fallback.handle;
        if (fallback.outcome !== 'speaking') {
          if (
            fallback.outcome === 'no-bangla-voice' ||
            fallback.outcome === 'no-tts'
          )
            callbacks.onNoVoice?.(fallback.outcome);
          else callbacks.onError?.();
          callbacks.onEnd?.();
        }
      },
    });
    return {
      stop: () => {
        stopped = true;
        if (kind === 'greeting') clearIntroDedupeKey(dedupeKey);
        active?.stop();
      },
      pause: () => active?.pause?.(),
      resume: () => active?.resume?.(),
      setVolume: (volume) => active?.setVolume?.(volume),
    };
  };
  // Greeting dedupe only: a double pick/effect must not speak
  // two intros. Crisis/panic-guide always play when asked.
  return kind === 'greeting' ? dedupeIntro(dedupeKey, start) : start();
}

/** Lazy classification of the fixed-audio pack (reporting only). */
export type ScriptAudioGroup = 'core' | 'calm' | 'friend' | 'system';

export const SCRIPT_AUDIO_GROUPS: Record<ScriptAudioGroup, readonly string[]> =
  {
    // Greeting/identity + crisis + medical warning.
    core: [
      'greet_first_joya',
      'greet_returning',
      'greet_choice',
      'greet_limits',
      'greet_voice_label',
      'crisis_999_first',
      'crisis_kaan',
      'crisis_stay',
      'crisis_no_shame',
      'crisis_next_step',
      'medical_chest_pain',
      'medical_first_time',
      'medical_someone_nearby',
      'medical_after',
    ],
    // Panic guide, breathing, grounding, body, closing.
    calm: [
      'guide_start',
      'guide_breathe_intro',
      'guide_breathe_in',
      'guide_breathe_hold',
      'guide_breathe_out',
      'guide_breathe_again',
      'guide_breathe_check',
      'guide_stay',
      'ground_intro',
      'ground_5_see',
      'ground_4_touch',
      'ground_3_hear',
      'ground_2_smell',
      'ground_1_taste',
      'ground_done',
      'body_sit',
      'body_cold_water',
      'body_loosen',
      'body_feet',
      'body_wave',
      'closing_01',
      'closing_02',
      'closing_03',
      'closing_04',
      'closing_05',
      'closing_06',
    ],
    // Friend openers + anti-dependency.
    friend: [
      'friend_opener_01',
      'friend_opener_02',
      'friend_opener_03',
      'friend_opener_04',
      'friend_opener_05',
      'friend_opener_06',
      'friend_opener_07',
      'friend_opener_08',
      'break_nudge',
      'break_real_people',
    ],
    // Offline, mic, switching, errors.
    system: [
      'offline_notice',
      'offline_chat_limit',
      'offline_back_online',
      'mic_ask',
      'mic_privacy',
      'mic_denied',
      'mic_not_heard',
      'switch_to_joya',
      'switch_to_joy',
      'switch_language_bn',
      'switch_language_en',
      'switch_anytime',
      'error_generic',
      'error_slow',
      'error_dont_know',
    ],
  };

const AUDIO_GROUP_BY_ID: ReadonlyMap<string, ScriptAudioGroup> = new Map(
  (
    Object.entries(SCRIPT_AUDIO_GROUPS) as [
      ScriptAudioGroup,
      readonly string[],
    ][]
  ).flatMap(([group, ids]) => ids.map((id) => [id, group] as const)),
);

export function scriptAudioGroup(audioId: string): ScriptAudioGroup | null {
  return AUDIO_GROUP_BY_ID.get(audioId) ?? null;
}

/**
 * URL of one script line's approved MP3 for the chosen companion +
 * language, or null when that combination was never recorded
 * (switch lines are persona/language specific). Building the URL
 * downloads nothing; the file is fetched only when played.
 */
export function scriptAudioUrl(
  companion: CompanionId,
  lang: CompanionLang,
  audioId: string,
): string | null {
  if (!AUDIO_GROUP_BY_ID.has(audioId)) return null;
  if (audioId === 'switch_to_joya' && companion !== 'joya') return null;
  if (audioId === 'switch_to_joy' && companion !== 'joy') return null;
  if (audioId === 'switch_language_bn' && lang !== 'bn') return null;
  if (audioId === 'switch_language_en' && lang !== 'en') return null;
  return `/companion/audio/${companion}/${lang}/${audioId}.mp3`;
}

export function lineAudioUrl(
  companion: CompanionId,
  lang: CompanionLang,
  line: ScriptLine,
): string | null {
  return line.audioId ? scriptAudioUrl(companion, lang, line.audioId) : null;
}

export type ScriptSpeechOutcome = 'mp3' | TtsOutcome;

/**
 * Speak one script-library line: approved MP3 when recorded for this
 * companion+language (one lazy fetch), otherwise device TTS of the
 * exact caption. If the MP3 fails to load/play, falls back to TTS;
 * Bangla is never spoken with an English voice (speakDynamic returns
 * 'no-bangla-voice' and the caption stays the source of truth).
 * COORDINATOR WIRING: CompanionPrototype's speakText(lineText(...))
 * call for script lines should call this instead, passing the line,
 * and show the same no-bangla-voice / no-tts notices for outcomes
 * other than 'mp3'/'speaking'. Dynamic (non-script) replies keep
 * using speakDynamic.
 */
export function playScriptLine(
  companion: CompanionId,
  lang: CompanionLang,
  line: ScriptLine,
  callbacks: SpeechCallbacks = {},
  opts: { lowData?: boolean; allowOnlineVoice?: boolean } = {},
): { outcome: ScriptSpeechOutcome; handle: SpeechHandle } {
  const audioId = line.audioId ?? '';
  const isIntro = audioId.startsWith('switch_') || audioId.startsWith('greet_');
  const dedupeKey = `script:${audioId}:${companion}:${lang}`;
  const start = (): { outcome: ScriptSpeechOutcome; handle: SpeechHandle } => {
    const url = opts.lowData ? null : lineAudioUrl(companion, lang, line);
    const pace: SpeechPace =
      line.category === 'crisis' || line.category === 'medical'
        ? 'crisis'
        : line.category === 'breathing' ||
            line.category === 'grounding' ||
            line.category === 'panic-guide'
          ? 'panic-guide'
          : line.category === 'welcome'
            ? 'greeting'
            : 'normal';
    if (!url)
      return speakDynamic(
        lineText(line, lang, companion),
        companion,
        lang,
        callbacks,
        pace,
        opts,
      );
    let stopped = false;
    let fellBack = false;
    let active: SpeechHandle | null = null;
    callbacks.onRoute?.('scripted-mp3');
    active = playAudioUrl(url, {
      onAmplitude: callbacks.onAmplitude,
      onProgress: callbacks.onProgress,
      onStart: callbacks.onStart,
      // playAudioUrl reports onError then onEnd; once the TTS fallback
      // owns the line, its onEnd is the one that counts.
      onEnd: () => {
        if (!fellBack) callbacks.onEnd?.();
      },
      onError: () => {
        if (stopped) return;
        if (isIntro) clearIntroDedupeKey(dedupeKey);
        fellBack = true;
        const fallback = speakDynamic(
          lineText(line, lang, companion),
          companion,
          lang,
          callbacks,
          pace,
          opts,
        );
        active = fallback.handle;
        if (fallback.outcome !== 'speaking') {
          if (
            fallback.outcome === 'no-bangla-voice' ||
            fallback.outcome === 'no-tts'
          )
            callbacks.onNoVoice?.(fallback.outcome);
          else callbacks.onError?.();
          callbacks.onEnd?.();
        }
      },
    });
    return {
      outcome: 'mp3',
      handle: {
        stop: () => {
          stopped = true;
          if (isIntro) clearIntroDedupeKey(dedupeKey);
          active?.stop();
        },
        pause: () => active?.pause?.(),
        resume: () => active?.resume?.(),
        setVolume: (volume) => active?.setVolume?.(volume),
      },
    };
  };
  // Duplicate switch/greeting speech is dropped at the engine:
  // same intro line + companion + language within 1.5s returns
  // the already-playing handle. Crisis/medical never dedupe.
  return isIntro && line.category !== 'crisis' && line.category !== 'medical'
    ? dedupeIntro(dedupeKey, start)
    : start();
}
