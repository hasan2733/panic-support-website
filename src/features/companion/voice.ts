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
 * planDynamicRoute(): device TTS first (on Microsoft Edge the
 * device voices ARE the approved neural Aria/Andrew/Nabanita/
 * Pradeep — see detectVoiceCapability), then a configured cloud
 * neural proxy, then Google Translate TTS. A Bangla reply is only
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
 *   language, so Joy's Bangla is pitch-lowered playback, not
 *   Pradeep. Privacy: the reply text is sent to Google. It is
 *   used only when the device has no voice for the language,
 *   never for crisis-pace lines, and can be disabled with
 *   configureVoiceProviders({allowGoogleTranslate:false}).
 *   CSP wiring (essential): firebase.json media-src must include
 *   https://translate.google.com or production blocks playback.
 *
 * Both paths report a mouth amplitude (0..1) via onAmplitude so
 * Avatar2D can crossfade the speaking layer in time with speech:
 * MP3 via an AnalyserNode, TTS via word boundaries + a soft rhythm.
 */
import {
  COMPANIONS,
  type CompanionId,
  type CompanionLang,
  type FixedLineKind,
} from './companionTypes';
import { lineText, type ScriptLine } from './scriptLibrary';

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

export function pickVoice<T extends VoiceLike>(
  voices: T[],
  companion: CompanionId,
  lang: CompanionLang,
): T | null {
  const norm = (l: string) => l.toLowerCase().replace(/_/g, '-');
  const inLang = voices.filter((v) => norm(v.lang).split('-')[0] === lang);
  if (inLang.length === 0) return null; // never fake another language
  const want = companion === 'joya' ? 'female' : 'male';
  const score = (v: T): number => {
    const l = norm(v.lang);
    let s =
      lang === 'bn'
        ? l.startsWith('bn-bd')
          ? 40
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
    if (/natural|neural|online|premium|enhanced/i.test(v.name)) s += 8;
    if (/google|microsoft|apple/i.test(v.name)) s += 5;
    if (v.default) s += 3;
    if (v.localService) s += 2;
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
  | 'edge-proxy'
  | 'azure-proxy'
  | 'google-translate'
  | 'scripted-mp3'
  | 'none';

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
}

let providerConfig: VoiceProviderConfig = {
  edgeProxyUrl: null,
  azureProxyUrl: null,
  allowGoogleTranslate: false,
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

/**
 * Ordered fallback chain for one dynamic reply. Device first
 * (private, lowest latency; on Edge it is the approved neural
 * voice itself), then configured exact-voice proxies, then the
 * keyless Google route. Crisis pace never leaves the device:
 * fixed crisis MP3 / device voice / caption only, no cloud text.
 */
export function planDynamicRoute(input: {
  lang: CompanionLang;
  hasDeviceVoice: boolean;
  online?: boolean;
  pace?: SpeechPace;
  config?: VoiceProviderConfig;
  lowData?: boolean;
}): VoiceProviderId[] {
  const config = input.config ?? providerConfig;
  const plan: VoiceProviderId[] = [];
  if (input.hasDeviceVoice) plan.push('device');
  if (
    input.pace !== 'crisis' &&
    input.online !== false &&
    !(input as { lowData?: boolean }).lowData
  ) {
    if (config.edgeProxyUrl) plan.push('edge-proxy');
    if (config.azureProxyUrl) plan.push('azure-proxy');
    if (config.allowGoogleTranslate) plan.push('google-translate');
  }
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
 * Android expose the approved neural voices as device voices, so
 * `approvedNeural` is the "best voice, nothing leaves the device"
 * state the UI can surface.
 */
export function detectVoiceCapability(
  voices: VoiceLike[],
  companion: CompanionId,
  lang: CompanionLang,
  opts: { userAgent?: string; online?: boolean; pace?: SpeechPace } = {},
): VoiceCapability {
  const deviceVoice = pickVoice(voices, companion, lang);
  return {
    deviceVoice,
    approvedNeural: deviceVoice
      ? isApprovedNeuralVoice(deviceVoice, companion, lang)
      : false,
    edgeBrowser: isEdgeBrowser(opts.userAgent),
    plan: planDynamicRoute({
      lang,
      hasDeviceVoice: deviceVoice !== null,
      online: opts.online,
      pace: opts.pace,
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

/* ---------------- Sentence chunking ---------------- */

/**
 * Split a reply into speakable sentence chunks. Chunking keeps
 * device TTS under Chrome's long-utterance cutoff, keeps Google
 * chunks under its ~200-char limit, and lets sentence-streaming
 * start speaking before the full reply exists. Bangla danda (।)
 * is a sentence end. Chunks joined with spaces reproduce the text
 * (modulo whitespace), so captions still match what is spoken.
 */
export function splitSentences(text: string, maxChars = 180): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.match(/[^।.!?…]+[।.!?…]+["')\]]*|[^।.!?…]+$/g) ?? [
    clean,
  ];
  const chunks: string[] = [];
  for (const raw of sentences) {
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
let unlockedAudio: HTMLAudioElement | null = null;
export function unlockVoice(): void {
  try {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.resume?.();
      window.speechSynthesis.getVoices();
    }
    // iOS: unlock an audio element + AudioContext in the gesture too.
    if (!unlockedAudio && typeof Audio !== 'undefined') {
      unlockedAudio = new Audio(
        'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=',
      );
      unlockedAudio.volume = 0;
      void unlockedAudio.play().then(() => unlockedAudio?.pause()).catch(() => undefined);
    }
    const AC = window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AC) { const ctx = new AC(); void ctx.resume().then(() => ctx.close()).catch(() => undefined); }
  } catch {
    /* voice is best-effort; captions remain */
  }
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
      window.clearTimeout(timer);
      synth.removeEventListener?.('voiceschanged', done);
      resolve(synth.getVoices() as VoiceLike[]);
    };
    const timer = window.setTimeout(done, timeoutMs);
    synth.addEventListener?.('voiceschanged', done);
    synth.getVoices();
  });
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

  feed(
    level: number,
    now: number = Date.now(),
  ): 'speech-start' | 'silence-end' | null {
    const threshold = Math.max(this.opts.threshold ?? 0.02, this.noiseFloor * 3);
    const silenceMs = this.opts.silenceMs ?? 1500;
    const minSpeechMs = this.opts.minSpeechMs ?? 180;
    const confirmMs = this.opts.confirmMs ?? 220;
    if (level >= threshold) {
      this.lastLoud = now;
      if (!this.speaking) {
        this.speaking = true;
        this.confirmed = false;
        this.speechSince = now;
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
  opts: VadOptions = {},
): SpeechHandle {
  const detector = new VadDetector(opts);
  let ctx: AudioContext | null = null;
  let timer: number | null = null;
  try {
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AC) return { stop: () => undefined };
    ctx = new AC();
    void ctx.resume().catch(() => undefined);
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    timer = window.setInterval(() => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const v of data) {
        const d = (v - 128) / 128;
        sum += d * d;
      }
      detector.feed(Math.sqrt(sum / data.length));
    }, 50);
  } catch {
    /* no VAD; push-to-talk still works */
  }
  return {
    stop: () => {
      if (timer !== null) window.clearInterval(timer);
      timer = null;
      detector.reset();
      for (const track of stream.getTracks()) track.stop();
      if (ctx) void ctx.close().catch(() => undefined);
      ctx = null;
    },
  };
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
}

export type SpeechPace = 'greeting' | 'panic-guide' | 'crisis' | 'normal';

export const SPEECH_PACE_RATE: Record<SpeechPace, number> = {
  greeting: 0.98,
  normal: 0.95,
  'panic-guide': 0.82,
  crisis: 0.88,
};

export interface SpeechCallbacks {
  /** Mouth amplitude 0..1 while speaking; called with 0 at the end. */
  onAmplitude?: (value: number) => void;
  /** Exact 0..1 playback progress (MP3 currentTime/duration or TTS boundary). */
  onProgress?: (progress: number, durationMs?: number) => void;
  onStart?: () => void;
  onEnd?: () => void;
  /** Playback/TTS failed; caption remains the source of truth. */
  onError?: () => void;
  /** A sentence chunk started; caption highlight can follow this. */
  onChunkStart?: (index: number, text: string) => void;
  /** Which provider actually spoke (device / cloud / google). */
  onRoute?: (provider: VoiceProviderId) => void;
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
  /** False lowers pitch with rate (Joy over the single Google voice). */
  preservePitch?: boolean;
}

export function playAudioUrl(
  src: string,
  callbacks: SpeechCallbacks = {},
  options: PlayAudioOptions = {},
): SpeechHandle {
  const audio = new Audio(src);
  audio.preload = 'auto';
  if (options.playbackRate) audio.playbackRate = options.playbackRate;
  if (options.preservePitch !== undefined) {
    (audio as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch =
      options.preservePitch;
  }
  let stopped = false;
  let raf = 0;
  let ctx: AudioContext | null = null;
  let rhythmTimer: number | null = null;

  const reportAudioProgress = () => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      callbacks.onProgress?.(
        Math.min(1, Math.max(0, audio.currentTime / audio.duration)),
        audio.duration * 1000,
      );
    }
  };
  const cleanup = () => {
    cancelAnimationFrame(raf);
    if (rhythmTimer !== null) window.clearInterval(rhythmTimer);
    rhythmTimer = null;
    callbacks.onAmplitude?.(0);
    callbacks.onProgress?.(1);
    if (ctx) void ctx.close().catch(() => undefined);
    ctx = null;
  };
  const finish = () => {
    if (stopped) return;
    stopped = true;
    cleanup();
    callbacks.onEnd?.();
  };
  const fail = () => {
    if (stopped) return;
    stopped = true;
    cleanup();
    callbacks.onError?.();
    callbacks.onEnd?.();
  };

  audio.onended = finish;
  audio.onerror = fail;

  const rhythm = () => {
    let phase = 0;
    rhythmTimer = window.setInterval(() => {
      phase += 1;
      callbacks.onAmplitude?.(phase % 2 ? 0.85 : 0.15);
      reportAudioProgress();
    }, 190);
  };
  const startPlayback = () => {
    if (stopped) return;
    callbacks.onStart?.();
    void audio.play()?.catch(fail);
  };
  // Amplitude from the real waveform when WebAudio is actually
  // running. A suspended AudioContext (async turn, no fresh user
  // gesture) would silence an element routed through it, so resume
  // BEFORE connecting the graph; if it stays suspended, play the
  // plain element (audible) with a rhythm-driven mouth instead.
  void (async () => {
    if (options.analyse === false) {
      rhythm();
      startPlayback();
      return;
    }
    try {
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) throw new Error('no webaudio');
      ctx = new AC();
      if (ctx.state === 'suspended') {
        await Promise.race([
          ctx.resume(),
          new Promise((resolve) => window.setTimeout(resolve, 350)),
        ]);
      }
      if (stopped) return;
      if (!ctx || ctx.state !== 'running') {
        if (ctx) void ctx.close().catch(() => undefined);
        ctx = null;
        rhythm();
        startPlayback();
        return;
      }
      const source = ctx.createMediaElementSource(audio);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      analyser.connect(ctx.destination);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (stopped) return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const v of data) {
          const d = (v - 128) / 128;
          sum += d * d;
        }
        const rms = Math.sqrt(sum / data.length);
        callbacks.onAmplitude?.(Math.min(1, Math.max(0, (rms - 0.015) * 9)));
        reportAudioProgress();
        raf = requestAnimationFrame(tick);
      };
      tick();
      startPlayback();
    } catch {
      if (stopped) return;
      ctx = null;
      rhythm();
      startPlayback();
    }
  })();

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      audio.pause();
      audio.removeAttribute('src');
      cleanup();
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
 * Captions stay exact — chunks are the reply text itself.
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
  const chunks = splitSentences(text, 180).flatMap((c, i) => (i === 0 && c.length > 90 ? splitSentences(c, 90) : [c]));
  const totalChars = Math.max(1, chunks.join(' ').length);
  let stopped = false;
  let started = false;
  let activeStop: (() => void) | null = null;
  let mouthTimer: number | null = null;
  let resumeTimer: number | null = null;
  let abort: AbortController | null = null;
  let preloaded: HTMLAudioElement | null = null;

  const clearTimers = () => {
    if (mouthTimer !== null) window.clearInterval(mouthTimer);
    if (resumeTimer !== null) window.clearInterval(resumeTimer);
    mouthTimer = null;
    resumeTimer = null;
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
  const markStarted = (provider: VoiceProviderId) => {
    callbacks.onRoute?.(provider);
    if (!started) {
      started = true;
      callbacks.onStart?.();
    }
  };

  const handle: SpeechHandle = {
    stop: () => {
      if (stopped) return;
      stopped = true;
      clearTimers();
      abort?.abort();
      if (preloaded) {
        preloaded.removeAttribute('src');
        preloaded = null;
      }
      activeStop?.();
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      callbacks.onAmplitude?.(0);
      callbacks.onProgress?.(1);
    },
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
      speakChunk();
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
        utterance.rate = SPEECH_PACE_RATE[pace];
        utterance.pitch = COMPANIONS[companion].pitch;
        let mouth = 0;
        utterance.onboundary = (e) => {
          mouth = 0.85;
          if (typeof e?.charIndex === 'number' && chunk.length > 0) {
            callbacks.onProgress?.(
              Math.min(
                1,
                progressBase + progressSpan * (e.charIndex / chunk.length),
              ),
            );
          }
        };
        utterance.onstart = () => {
          markStarted('device');
          const t0 = Date.now();
          clearTimers();
          mouthTimer = window.setInterval(() => {
            const t = (Date.now() - t0) / 1000;
            const rhythm =
              0.45 +
              0.4 * Math.abs(Math.sin(t * 9.5)) * Math.abs(Math.sin(t * 2.7));
            mouth = Math.max(mouth * 0.55, rhythm);
            callbacks.onAmplitude?.(mouth);
          }, 50);
          // Chrome silently pauses long synthesis; nudge it awake.
          resumeTimer = window.setInterval(() => {
            if (synth.paused) synth.resume?.();
          }, 5000);
        };
        let settled = false;
        utterance.onend = () => {
          if (settled) return;
          settled = true;
          clearTimers();
          chunkDone();
        };
        utterance.onerror = (e) => {
          if (settled) return;
          settled = true;
          clearTimers();
          if (stopped) return;
          const kind = (e as SpeechSynthesisErrorEvent).error;
          if (kind === 'interrupted' || kind === 'canceled') return;
          nextProviderOrFail();
        };
        activeStop = () => synth.cancel();
        synth.speak(utterance);
        return;
      }

      if (provider === 'google-translate') {
        // Preload the next chunk while this one plays (latency).
        if (chunkIdx + 1 < chunks.length) {
          preloaded = new Audio(
            googleTranslateTtsUrl(chunks[chunkIdx + 1], lang),
          );
          preloaded.preload = 'auto';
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
            playbackRate:
              SPEECH_PACE_RATE[pace] * (companion === 'joy' ? 0.9 : 1),
            preservePitch: companion !== 'joy',
          },
        );
        activeStop = () => inner.stop();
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
        void (async () => {
          try {
            const res = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: chunk,
                voice: CLOUD_NEURAL_VOICES[companion][lang],
                lang,
                rate: SPEECH_PACE_RATE[pace],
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
    const voice = pickVoice(deviceVoices(voicesNow as VoiceLike[]), companion, lang);
    const plan = planDynamicRoute({
      lang,
      hasDeviceVoice: voice !== null,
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
    const voice = pickVoice(deviceVoices(voices), companion, lang);
    const plan = planDynamicRoute({
      lang,
      hasDeviceVoice: voice !== null,
      online,
      pace,
      lowData: opts.lowData,
      config: routeConfig(),
    });
    if (plan[0] === 'none') {
      finishAll(true);
      return;
    }
    runPlan(plan, voice);
  });
  return {
    outcome: 'speaking',
    handle,
    plan: planDynamicRoute({ lang, hasDeviceVoice: false, online, pace, lowData: opts.lowData, config: routeConfig() }),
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
): SpeechHandle {
  return playAudioUrl(COMPANIONS[companion].fixedAudio[lang][kind], {
    ...callbacks,
  });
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
        callbacks.onError?.();
        callbacks.onEnd?.();
      }
    },
  });
  return {
    outcome: 'mp3',
    handle: {
      stop: () => {
        stopped = true;
        active?.stop();
      },
    },
  };
}
