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
 * Dynamic replies use device TTS; a Bangla reply is only spoken
 * with a Bangla voice — never faked with an English voice, the
 * panel shows the caption + a notice instead.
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
const KNOWN_FEMALE = ['zira','samantha','karen','moira','tessa','fiona','veena','lekha','aria','jenny','emma','ava','allison','susan','catherine','hazel','heera','kalpana','nabanita','tanishaa','martha','shelley','flo','grandma'];
const KNOWN_MALE = ['david','daniel','alex','fred','rishi','george','ravi','andrew','christopher','brian','guy','eric','arthur','eddy','reed','rocko','grandpa','pradeep','bashkar','hemant'];
const voiceTokens = (s: string): Set<string> =>
  new Set(s.toLowerCase().split(/[^a-z]+/).filter(Boolean));

export function voiceGender(voice: VoiceLike): 'female' | 'male' | 'unknown' {
  const t = new Set([...voiceTokens(voice.name), ...voiceTokens(voice.voiceURI ?? '')]);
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
        ? l.startsWith('bn-bd') ? 40 : l.startsWith('bn-in') ? 25 : 12
        : l.startsWith('en-us') ? 30 : l.startsWith('en-gb') ? 22 : 10;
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
}

/**
 * Play one approved MP3 URL (fetched by the browser on this call —
 * that is the lazy, per-line download). Returns a handle whose
 * stop() halts audio immediately (crisis/mute/stop paths).
 */
export function playAudioUrl(
  src: string,
  callbacks: SpeechCallbacks = {},
): SpeechHandle {
  const audio = new Audio(src);
  audio.preload = 'auto';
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

/**
 * Speak a dynamic reply with device TTS. Returns the outcome so the
 * panel can show a caption notice; Bangla is never faked.
 */
export function speakDynamic(
  text: string,
  companion: CompanionId,
  lang: CompanionLang,
  callbacks: SpeechCallbacks = {},
  pace: SpeechPace = 'normal',
): { outcome: TtsOutcome; handle: SpeechHandle } {
  const noop: SpeechHandle = { stop: () => undefined };
  if (!('speechSynthesis' in window)) {
    return { outcome: 'no-tts', handle: noop };
  }
  const voice = pickVoice(window.speechSynthesis.getVoices(), companion, lang);
  if (!voice) {
    // getVoices() is often empty on first call; wait once for
    // voiceschanged before declaring no Bangla voice.
    if (window.speechSynthesis.getVoices().length === 0) {
      let stoppedWait = false;
      const onVoices = () => {
        window.speechSynthesis.removeEventListener('voiceschanged', onVoices);
        if (stoppedWait) return;
        const retry = speakDynamic(text, companion, lang, callbacks, pace);
        if (retry.outcome !== 'speaking') callbacks.onError?.();
      };
      window.speechSynthesis.addEventListener('voiceschanged', onVoices);
      window.setTimeout(() => {
        window.speechSynthesis.removeEventListener('voiceschanged', onVoices);
        if (!stoppedWait && !pickVoice(window.speechSynthesis.getVoices(), companion, lang)) {
          callbacks.onError?.();
        }
      }, 1200);
      return {
        outcome: 'speaking',
        handle: {
          stop: () => {
            stoppedWait = true;
            window.speechSynthesis.removeEventListener('voiceschanged', onVoices);
            if ('speechSynthesis' in window) window.speechSynthesis.cancel();
          },
        },
      };
    }
    return { outcome: lang === 'bn' ? 'no-bangla-voice' : 'no-tts', handle: noop };
  }
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = voice ? voice.lang.replace('_', '-') : utteranceLang(lang);
  if (voice) utterance.voice = voice as SpeechSynthesisVoice;
  utterance.rate = SPEECH_PACE_RATE[pace];
  utterance.pitch = COMPANIONS[companion].pitch;

  let stopped = false;
  let timer: number | null = null;
  let mouth = 0;
  const cleanup = () => {
    if (timer !== null) window.clearInterval(timer);
    timer = null;
    callbacks.onAmplitude?.(0);
    callbacks.onProgress?.(1);
  };
  const finish = () => {
    if (stopped) return;
    stopped = true;
    cleanup();
    callbacks.onEnd?.();
  };
  utterance.onboundary = (e) => {
    mouth = 0.85;
    if (text.length > 0 && typeof e?.charIndex === 'number') {
      callbacks.onProgress?.(
        Math.min(1, Math.max(0, e.charIndex / text.length)),
      );
    }
  };
  utterance.onstart = () => {
    callbacks.onStart?.();
    const started = Date.now();
    timer = window.setInterval(() => {
      const t = (Date.now() - started) / 1000;
      const rhythm =
        0.45 + 0.4 * Math.abs(Math.sin(t * 9.5)) * Math.abs(Math.sin(t * 2.7));
      mouth = Math.max(mouth * 0.55, rhythm);
      callbacks.onAmplitude?.(mouth);
    }, 50);
  };
  utterance.onend = finish;
  utterance.onerror = (e) => {
    const kind = (e as SpeechSynthesisErrorEvent).error;
    if (!stopped && kind !== 'interrupted' && kind !== 'canceled') {
      callbacks.onError?.();
    }
    finish();
  };
  window.speechSynthesis.speak(utterance);

  return {
    outcome: 'speaking',
    handle: {
      stop: () => {
        if (stopped) return;
        stopped = true;
        if ('speechSynthesis' in window) window.speechSynthesis.cancel();
        cleanup();
      },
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
): { outcome: ScriptSpeechOutcome; handle: SpeechHandle } {
  const url = lineAudioUrl(companion, lang, line);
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
