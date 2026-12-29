/**
 * AI companion (Joya / Joy) — shared types + 2.5D asset registry.
 *
 * Decisions (Abid, 2026-12-28): user chooses female Joya or male Joy,
 * Bengali realistic original characters (Joy v2 approved; anime and
 * 3D placeholder rejected), calm-friend tone normally and a gentle
 * guide during panic, Bengali + English everywhere, free-only.
 * Neither character is based on Abid or any real person's likeness.
 *
 * Rendering is 2.5D: layered still portraits (neutral / speaking /
 * blink / concerned) crossfaded in Avatar2D — no three.js, no model
 * files. Assets live under public/companion/ and are fetched lazily
 * on demand only; they are not in the PWA precache (precache.ts only
 * picks the entry/PanicMode chunks + PUBLIC_SHELL).
 */
export type CompanionId = 'joya' | 'joy';
/** What leaving does, decided by App from auth state (label must
 * match landing): guest=continue-as-guest, verify=back to verify
 * screen, back=plain shell back. */
export type CompanionExitKind = 'guest' | 'verify' | 'back';
export type CompanionLang = 'en' | 'bn';
export type AvatarExpression = 'neutral' | 'smile' | 'concerned';
export type AvatarState = 'idle' | 'speaking';
/** Portrait layer files per companion (720x900 webp). */
export type PortraitLayer = 'neutral' | 'speaking' | 'blink' | 'concerned';
/** Fixed lines with approved pre-recorded MP3 voices. */
export type FixedLineKind = 'greeting' | 'panic-guide' | 'crisis';

export interface CompanionProfile {
  id: CompanionId;
  name: Record<CompanionLang, string>;
  tagline: Record<CompanionLang, string>;
  /** 2.5D portrait layers; only the chosen companion's set loads. */
  portraits: Record<PortraitLayer, string>;
  /** Approved fixed-line MP3s per language, fetched on demand. */
  fixedAudio: Record<CompanionLang, Record<FixedLineKind, string>>;
  /** TTS pitch hint for dynamic replies: Joya higher, Joy lower. */
  pitch: number;
  voiceHints: string[];
}

const portraits = (id: CompanionId): Record<PortraitLayer, string> => ({
  neutral: `/companion/${id}-neutral.webp`,
  speaking: `/companion/${id}-speaking.webp`,
  blink: `/companion/${id}-blink.webp`,
  concerned: `/companion/${id}-concerned.webp`,
});

const fixedAudio = (
  id: CompanionId,
): Record<CompanionLang, Record<FixedLineKind, string>> => ({
  en: {
    greeting: `/companion/audio/${id}-en-greeting.mp3`,
    'panic-guide': `/companion/audio/${id}-en-panic-guide.mp3`,
    crisis: `/companion/audio/${id}-en-crisis.mp3`,
  },
  bn: {
    greeting: `/companion/audio/${id}-bn-greeting.mp3`,
    'panic-guide': `/companion/audio/${id}-bn-panic-guide.mp3`,
    crisis: `/companion/audio/${id}-bn-crisis.mp3`,
  },
});

export const COMPANIONS: Record<CompanionId, CompanionProfile> = {
  joya: {
    id: 'joya',
    name: { en: 'Joya', bn: 'জয়া' },
    tagline: {
      en: 'A calm, warm presence to sit with',
      bn: 'শান্ত, উষ্ণ একটা সঙ্গ',
    },
    portraits: portraits('joya'),
    fixedAudio: fixedAudio('joya'),
    pitch: 1.05,
    voiceHints: ['female', 'zira', 'samantha', 'google uk english female', 'nabanita', 'tanishaa'],
  },
  joy: {
    id: 'joy',
    name: { en: 'Joy', bn: 'জয়' },
    tagline: {
      en: 'A steady, gentle friend beside you',
      bn: 'স্থির, কোমল একজন বন্ধু',
    },
    portraits: portraits('joy'),
    fixedAudio: fixedAudio('joy'),
    pitch: 0.9,
    voiceHints: ['male', 'david', 'daniel', 'google uk english male', 'pradeep', 'bashkar'],
  },
};

export const COMPANION_ORDER: CompanionId[] = ['joya', 'joy'];

/**
 * Head equalisation (measured 720x900 plates): Joya is a tight bust
 * close-up, Joy is shot wider (head ~1.53x smaller, left of centre).
 * One scale+translate per persona/context aligns head size, centre
 * and eye line; object-position cannot (chooser box is exactly 4:5,
 * stage is contain). Ambient backdrop stays unframed.
 */
export const PERSONA_FRAMING: Record<
  CompanionId,
  { chooser: string; stage: string }
> = {
  joya: { chooser: 'none', stage: 'translate(0%, -1.2%) scale(0.90)' },
  joy: {
    chooser: 'translate(11.9%, 5.4%) scale(1.53)',
    stage: 'translate(10.6%, 3.6%) scale(1.37)',
  },
};

export const isCompanionId = (value: unknown): value is CompanionId =>
  value === 'joya' || value === 'joy';
