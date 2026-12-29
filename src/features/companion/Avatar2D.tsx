/* eslint-disable react-refresh/only-export-components -- viseme/asset helpers are co-located with Avatar2D by design (single-file scope) and unit-tested directly. */
/**
 * Avatar2D — 2.5D layered portrait for Joya / Joy (original characters).
 *
 * Perf architecture (low-end Android budget): at most THREE portrait
 * layers are ever mounted —
 *   1. base neutral,
 *   2. expression layer (blink ⇄ concerned, src-swapped),
 *   3. mouth layer (speaking / oo / ee / closed / concerned-speaking,
 *      src-swapped on the one img, never 8 mounted imgs).
 * Decoded memory: 3 × 720×900 ≈ 7.8 MB, 3 × 480×600 ≈ 3.5 MB
 * (8 mounted 720w layers would be ≈20.7 MB — tab-discard risk).
 * First paint mounts only the neutral (fetchPriority high; chunk +
 * neutral portrait; see bundle budgets for measured sizes). Expression/mouth layers idle-prefetch after
 * first paint, chosen character only, never precached; concerned
 * loads only on guide/concerned entry, concerned-speaking only on
 * guide entry. Viseme shapes (oo/ee/closed) idle-prefetch into the
 * HTTP cache on fast/unknown connections only; on slow connections
 * (2g/3g/Save-Data) speech uses the single speaking frame driven by
 * amplitude, so no shape fetch ever competes with the audio stream.
 *
 * Width policy: 480w when DPR ≤ 1.5, Save-Data, or slow connection;
 * 720w only when DPR ≥ 2 on a fast (4g/unknown) connection. Enforced
 * via a capped `sizes` on srcset layers and direct src on the mouth
 * layer. Each file ships as 480w-q80 + 720w-q75 under
 * public/companion/.
 *
 * Viseme-lite: while speaking, the mouth shape is picked phoneme-ish
 * from `spokenText` (English, Bengali script, Roman Bangla) on a
 * weighted timeline, gated by live amplitude in `mouthRef`
 * (near-silent moments close the mouth). Without `spokenText`:
 * amplitude-only shapes. Shape swaps crossfade in ~100 ms (opacity
 * dip + rAF smoothing, DOM writes only, no React re-render/frame).
 * This is viseme-lite, not true lip-sync.
 *
 * Guide mode (`guideMode`, or concerned expression while speaking)
 * uses concerned-speaking — never a smiling mouth in panic/crisis.
 *
 * Smile: the existing closed plate is a gentle closed-lip smile, so
 * idle `smile` shows that plate on the mouth layer (no new asset,
 * no extra mounted layer) once extras idle-prefetch — first paint
 * stays neutral-only. Speaking visemes replace it on the same img;
 * guide/concerned always overrides it. The eye-band blink overlay
 * sits above the mouth layer so a smiling (or speaking/concerned)
 * face still blinks.
 *
 * Still / paused modes:
 * - lowData prop OR Save-Data / 2g: exactly one 480w still
 *   (concerned in guide/concerned, closed for smile, else neutral).
 * - reducedMotion: fully still — no breathing/blink/crossfade/mouth
 *   cycling; one steady frame while talking.
 * - Hidden tab or off-screen (IntersectionObserver +
 *   visibilitychange): breathing, blink and mouth rAF all pause.
 *
 * Night themes: pass `darkTheme` (or set the CSS var
 * `--companion-portrait-filter` on an ancestor, or `portraitFilter`)
 * to dim the portrait — one filter on the wrapper, all layers
 * together, no extra layer or brightness pop. Spec value:
 * brightness(.84) saturate(.92) contrast(1.02); never below .82.
 *
 * Coordinator wiring (CompanionPrototype): pass `spokenText` = the
 * exact text being spoken (same string as the caption, fixed lines
 * and TTS alike), `guideMode` = true for panic-guide + crisis
 * (panic-guide sets expression 'smile', so this prop is what selects
 * concerned-speaking there), `darkTheme` for night/midnight themes,
 * and optionally `speechStartedAt` = performance.now() from the
 * voice onStart callback + `speechDurationMs` when known. All are
 * optional; omitting them keeps amplitude-only behaviour.
 *
 * Base load failure → initials/gradient fallback; an overlay failure
 * hides that layer and the base remains.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  COMPANIONS,
  PERSONA_FRAMING,
  type AvatarExpression,
  type AvatarState,
  type CompanionId,
  type CompanionLang,
} from './companionTypes';

/** Mouth shapes; 'open' is the existing speaking layer. */
export type MouthShape = 'open' | 'oo' | 'ee' | 'closed';

export type AvatarLayer =
  | 'neutral'
  | 'speaking'
  | 'blink'
  | 'concerned'
  | 'oo'
  | 'ee'
  | 'closed'
  | 'concerned-speaking';

export interface Avatar2DProps {
  companion: CompanionId;
  language: CompanionLang;
  expression: AvatarExpression;
  state: AvatarState;
  /** Mouth amplitude 0..1, updated by voice.ts callbacks (ref, no re-render). */
  mouthRef: React.RefObject<number>;
  reducedMotion: boolean;
  lowData: boolean;
  /** Offline: force packed 480w still, never unpacked layers. */
  offline?: boolean;
  ariaLabel: string;
  /** Exact text currently being spoken; enables viseme selection. */
  spokenText?: string;
  /** Panic-guide / crisis: concerned-speaking, concerned idle still. */
  guideMode?: boolean;
  /** Night/midnight theme: dim portrait per night spec. */
  darkTheme?: boolean;
  /** Explicit portrait filter; overrides darkTheme / CSS var. */
  portraitFilter?: string;
  /** Exact 0..1 playback clock ref (MP3 currentTime/duration or TTS boundary); prevents drift on 10s+ lines. */
  progressRef?: React.RefObject<number | null>;
  /** performance.now() when audio/TTS actually started (voice onStart). */
  speechStartedAt?: number;
  /** Known/estimated utterance length; estimated from text if omitted. */
  speechDurationMs?: number;
  /** User is talking (mic live): attentive gaze + gentle nod cycle. */
  listening?: boolean;
  /** Stage plate: cover fills the full-bleed room plate (face-focal);
   *  contain shows the whole body. */
  fit?: 'cover' | 'contain';
  /** Companion is thinking: gaze drifts down/side, then back. */
  thinking?: boolean;
  /** True briefly after user interrupts speech (barge-in / Stop). */
  interrupted?: boolean;
  /** True while playback is paused: mouth closes cleanly immediately. */
  paused?: boolean;
  /** Optional rich expression state from shared speech timeline (debug/a11y). */
  expressionState?: string;
}

/** Gaze poses: subtle head/eye-region shift (2.5D, not eye tracking). */
export type GazePose = 'center' | 'left' | 'right' | 'down' | 'nod' | 'tilt';
export const GAZE_TRANSFORMS: Record<GazePose, string> = {
  center: 'translate(0%, 0%) rotate(0deg)',
  left: 'translate(-0.55%, 0.1%) rotate(-0.5deg)',
  right: 'translate(0.55%, 0.1%) rotate(0.5deg)',
  down: 'translate(0%, 0.45%) rotate(0.25deg)',
  nod: 'translate(0%, 0.7%) rotate(0.4deg)',
  tilt: 'translate(0%, 0.15%) rotate(-0.6deg)',
};
/** Listening: mostly eye contact, subtle tilt + nod. Thinking: down/side. */
export const gazeSequence = (
  mode: 'listening' | 'thinking' | 'idle',
): { pose: GazePose; ms: number }[] =>
  mode === 'listening'
    ? [
        { pose: 'center', ms: 2600 },
        { pose: 'tilt', ms: 1400 },
        { pose: 'center', ms: 2200 },
        { pose: 'nod', ms: 900 },
        { pose: 'center', ms: 2600 },
        { pose: 'left', ms: 1000 },
        { pose: 'center', ms: 2400 },
        { pose: 'right', ms: 1000 },
      ]
    : mode === 'thinking'
      ? [
          { pose: 'down', ms: 1800 },
          { pose: 'left', ms: 1200 },
          { pose: 'center', ms: 1600 },
          { pose: 'right', ms: 1200 },
        ]
      : [
          { pose: 'center', ms: 4200 },
          { pose: 'left', ms: 1300 },
          { pose: 'center', ms: 3800 },
          { pose: 'right', ms: 1300 },
          { pose: 'center', ms: 4200 },
          { pose: 'down', ms: 1100 },
        ];

export const COMPANION_DARK_PORTRAIT_FILTER =
  'brightness(.84) saturate(.92) contrast(1.02)';

/** Immersive stage: avatar fills viewport height (4:5), so on
 * desktop it renders ~0.8x viewport-height wide; mobile full width. */
export const AVATAR_SIZES =
  '(max-width: 1023px) calc(100vw - 24px), (max-height: 900px) 720px, 864px';
/** Capped sizes so srcset can never pick 720w on the 480w policy. */
const AVATAR_SIZES_480 = '240px';

export const companionLayerSrc = (
  companion: CompanionId,
  layer: AvatarLayer,
  width: 480 | 720,
): string =>
  width === 480
    ? `/companion/${companion}-${layer}-480w.webp`
    : `/companion/${companion}-${layer}.webp`;

const layerSrcSet = (companion: CompanionId, layer: AvatarLayer): string =>
  `${companionLayerSrc(companion, layer, 480)} 480w, ${companionLayerSrc(companion, layer, 720)} 720w`;

export const mouthLayerForShape = (shape: MouthShape): AvatarLayer =>
  shape === 'open' ? 'speaking' : shape;

/* ------------------------------------------------------------------ */
/* Viseme-lite mapping (EN / BN script / Roman Bangla)                 */
/* ------------------------------------------------------------------ */

export interface VisemeSegment {
  shape: MouthShape;
  /** Relative duration weight (1 ≈ one short syllable beat). */
  weight: number;
}

const LATIN_DIGRAPHS: Record<string, [MouthShape, number]> = {
  oo: ['oo', 1.1],
  ou: ['oo', 1.1],
  ew: ['oo', 1.1],
  ue: ['oo', 1.1],
  oi: ['oo', 1.1],
  ee: ['ee', 1.1],
  ea: ['ee', 1.1],
  ie: ['ee', 1.1],
  ey: ['ee', 1.1],
  ei: ['ee', 1.1],
  ay: ['ee', 1.1],
  ai: ['open', 1.1],
  aa: ['open', 1.1],
  sh: ['ee', 0.6],
  ch: ['ee', 0.6],
  jh: ['ee', 0.6],
  ph: ['closed', 0.6], // Roman ph = ফ closure; EN ph near-closure too
  bh: ['closed', 0.6],
  kh: ['open', 0.6],
  gh: ['open', 0.6],
  th: ['open', 0.6],
  dh: ['open', 0.6],
};

function latinShape(ch: string): [MouthShape, number] {
  if ('mbp'.includes(ch)) return ['closed', 0.7];
  if ('ouw'.includes(ch)) return ['oo', 1];
  if ('iey'.includes(ch)) return ['ee', 1];
  if (ch === 'a') return ['open', 1];
  if ('fvszjc'.includes(ch)) return ['ee', 0.55];
  return ['open', 0.55]; // k g t d n l r h q x …
}

function bengaliShape(ch: string): [MouthShape, number] | null {
  const code = ch.codePointAt(0) ?? 0;
  if (code < 0x0980 || code > 0x09fe) return null;
  if ('মবপফভ'.includes(ch)) return ['closed', 0.65]; // MBP-family incl ফ/ভ, never ee
  if ('উঊওঔুূোৌ'.includes(ch)) return ['oo', 1];
  if ('ইঈএঐিীেৈ'.includes(ch)) return ['ee', 1];
  if ('অআা'.includes(ch)) return ['open', 1];
  if ('শষসজচছঝয'.includes(ch)) return ['ee', 0.55];
  if (ch === '্') return null; // virama: keep previous consonant shape
  if ('ংঃঁ'.includes(ch)) return ['closed', 0.45];
  if (ch === '।') return ['closed', 1.6]; // danda: sentence pause
  return ['open', 0.55];
}

/**
 * Weighted mouth-shape timeline for a spoken line. Consecutive equal
 * shapes merge, so no shape flickers for a single letter. Pauses
 * (spaces, punctuation) close the mouth.
 */
export function visemeSequence(text: string): VisemeSegment[] {
  const chars = Array.from(text.toLowerCase());
  const segments: VisemeSegment[] = [];
  const push = (shape: MouthShape, weight: number) => {
    const last = segments[segments.length - 1];
    if (last && last.shape === shape) last.weight += weight;
    else segments.push({ shape, weight });
  };
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    const pair = ch + (chars[i + 1] ?? '');
    // Diphthongs glide through two shapes.
    const glide: Record<string, [MouthShape, number][]> = {
      oi: [['open', 0.7], ['ee', 0.5]],
      ou: [['open', 0.6], ['oo', 0.6]],
      ai: [['open', 0.7], ['ee', 0.5]],
    };
    if (glide[pair]) {
      for (const [s, w] of glide[pair]) push(s, w);
      i += 1;
      continue;
    }
    const digraph = LATIN_DIGRAPHS[pair];
    if (digraph && /^[a-z]{2}$/.test(pair)) {
      push(digraph[0], digraph[1]);
      i += 1;
      continue;
    }
    // Digits get spoken-name segments (999 must not compress away).
    const digitShape: Record<string, MouthShape> = {
      '0': 'ee', '1': 'oo', '2': 'oo', '3': 'ee', '4': 'oo',
      '5': 'ee', '6': 'ee', '7': 'ee', '8': 'ee', '9': 'ee',
      '০': 'ee', '১': 'oo', '২': 'oo', '৩': 'ee', '৪': 'oo',
      '৫': 'ee', '৬': 'ee', '৭': 'ee', '৮': 'ee', '৯': 'ee',
    };
    if (digitShape[ch]) {
      push(digitShape[ch], 1.2);
      continue;
    }
    const next = chars[i + 1];
    const wordFinal = next === undefined || /[\s.,;:!?…।]/.test(next);
    if (/[a-z]/.test(ch)) {
      const [shape, weight] = latinShape(ch);
      // No phantom final vowel: bare final consonant closes.
      if (wordFinal && !'aeiouwy'.includes(ch)) push('closed', 0.35);
      else push(shape, weight);
      continue;
    }
    if (ch === '্') {
      // Virama keeps previous consonant shape, slight hold.
      const last = segments[segments.length - 1];
      if (last) last.weight += 0.2;
      continue;
    }
    const bn = bengaliShape(ch);
    if (bn) {
      const isBareConsonant = bn[1] === 0.55 && bn[0] === 'open';
      if (wordFinal && isBareConsonant) push('closed', 0.35);
      else push(bn[0], bn[1]);
      continue;
    }
    if (/\s/.test(ch)) push('closed', 0.35);
    else if (',;:'.includes(ch)) push('closed', 0.8);
    else if ('.!?…।॥'.includes(ch)) push('closed', 1.6);
  }
  return segments;
}

/** Shape at a 0..1 progress point through the weighted timeline. */
export function visemeAtProgress(
  sequence: VisemeSegment[],
  progress: number,
): MouthShape {
  if (sequence.length === 0 || progress >= 1) return 'closed';
  const total = sequence.reduce((sum, s) => sum + s.weight, 0);
  let target = Math.max(0, progress) * total;
  for (const segment of sequence) {
    if (target < segment.weight) return segment.shape;
    target -= segment.weight;
  }
  return 'closed';
}

/** Rough spoken length when the coordinator does not know it. */
export function estimateSpeechMs(
  text: string,
  language: CompanionLang,
): number {
  const units = visemeSequence(text).reduce((sum, s) => sum + s.weight, 0);
  // ~68 ms per weight EN/Roman, ~85 ms BN script (slower syllables).
  return Math.max(600, units * (language === 'bn' ? 85 : 68));
}

/** Amplitude-only fallback shape (no spoken text available). */
export function amplitudeViseme(amplitude: number): MouthShape {
  if (amplitude < 0.12) return 'closed';
  if (amplitude < 0.45) return 'ee';
  return 'open';
}

/**
 * Pure 2.5D lip-sync target selector (parity with Avatar3D):
 * - Closes cleanly (opacity 0) before audio starts, during pauses,
 *   or when muted/silent — including guideSpeaking (no 0.55 ghost).
 * - If a shape (e.g. `closed`) failed to load, closed hides the
 *   open mouth layer (opacity 0) instead of keeping `speaking` open.
 */
export function mouthTarget2D(input: {
  amplitude: number;
  amplitudeSeen: boolean;
  audioActive: boolean;
  guideSpeaking: boolean;
  visemeAllowed: boolean;
  shape: MouthShape;
  closedFailed: boolean;
}): { layer: AvatarLayer; opacity: number } {
  const amp = Math.max(0, Math.min(1, input.amplitude));
  const silent = (input.amplitudeSeen && amp < 0.035) || !input.audioActive;
  if (input.guideSpeaking) {
    return {
      layer: 'concerned-speaking',
      opacity: silent ? 0 : Math.min(1, 0.72 + 0.35 * amp),
    };
  }
  if (silent) {
    return { layer: 'speaking', opacity: 0 };
  }
  if (!input.visemeAllowed) {
    return {
      layer: 'speaking',
      opacity: amp < 0.05 ? 0 : Math.min(1, 0.32 + 0.75 * amp),
    };
  }
  if (input.shape === 'closed') {
    return input.closedFailed
      ? { layer: 'speaking', opacity: 0 }
      : { layer: 'closed', opacity: 1 };
  }
  return {
    layer: mouthLayerForShape(input.shape),
    opacity: Math.min(1, 0.72 + 0.32 * amp),
  };
}

/* ------------------------------------------------------------------ */
/* Connection / width policy                                           */
/* ------------------------------------------------------------------ */

interface ConnectionLike {
  saveData?: boolean;
  effectiveType?: string;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

const connection = (): ConnectionLike | undefined =>
  typeof navigator !== 'undefined'
    ? (navigator as Navigator & { connection?: ConnectionLike }).connection
    : undefined;

/** Save-Data or 2g: single still, nothing else loads. */
const stillConnection = (): boolean => {
  const conn = connection();
  return Boolean(
    conn &&
    (conn.saveData ||
      conn.effectiveType === 'slow-2g' ||
      conn.effectiveType === '2g'),
  );
};

/** Slow enough that viseme shape fetches must not compete with audio. */
const slowConnection = (): boolean => {
  const conn = connection();
  return Boolean(
    conn &&
    (conn.saveData ||
      conn.effectiveType === 'slow-2g' ||
      conn.effectiveType === '2g' ||
      conn.effectiveType === '3g'),
  );
};

/** 720w only for DPR ≥ 2 on a fast/unknown connection; else 480w. */
export function preferredPortraitWidth(): 480 | 720 {
  if (slowConnection()) return 480;
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  // Desktop immersive stage renders the portrait ~720-864px wide, so
  // 480w would upscale soft even at DPR 1; mobile keeps the 480w cap.
  const desktop = typeof window !== 'undefined' && window.innerWidth >= 1024;
  if (dpr < 2 && !desktop) return 480;
  return 720;
}

function useConnectionTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const conn = connection();
    if (!conn?.addEventListener) return;
    const onChange = () => setTick((t) => t + 1);
    conn.addEventListener('change', onChange);
    return () => conn.removeEventListener?.('change', onChange);
  }, []);
  return tick;
}

/** Pause animation when the tab is hidden or the panel off-screen. */
function useAnimationActive(
  ref: React.RefObject<HTMLDivElement | null>,
): boolean {
  const [visible, setVisible] = useState(
    () => typeof document === 'undefined' || !document.hidden,
  );
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const onVisibility = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => setInView(entries.some((e) => e.isIntersecting)),
      { threshold: 0.05 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return visible && inView;
}

/* ------------------------------------------------------------------ */
/* Component — max 3 mounted portrait layers                           */
/* ------------------------------------------------------------------ */

export default function Avatar2D({
  companion,
  language,
  expression,
  state,
  mouthRef,
  reducedMotion,
  lowData,
  offline = false,
  ariaLabel,
  spokenText,
  guideMode = false,
  darkTheme = false,
  portraitFilter,
  speechStartedAt,
  speechDurationMs,
  progressRef,
  listening = false,
  fit = 'cover',
  thinking = false,
  interrupted = false,
  paused = false,
  expressionState,
}: Avatar2DProps) {
  const profile = COMPANIONS[companion];
  const connectionTick = useConnectionTick();
  // Recomputed on connection change; DPR is read fresh each render.
  void connectionTick;
  const still = lowData || offline || stillConnection();
  const width = still ? 480 : preferredPortraitWidth();
  const sizes = width === 480 ? AVATAR_SIZES_480 : AVATAR_SIZES;
  const speaking = state === 'speaking' && !paused;
  const concerned = expression === 'concerned' || guideMode;
  // Idle smile = existing closed plate (gentle closed-lip smile) on
  // the mouth layer. Guide/crisis always concerned, so a mis-tagged
  // smile line can never smile in crisis; speaking visemes replace
  // the smile on the same img.
  const smiling = expression === 'smile' && !concerned;
  const smileIdle = smiling && !speaking;
  const effectiveExpression = concerned
    ? 'concerned'
    : smiling
      ? 'smile'
      : 'neutral';
  const guideSpeaking = speaking && concerned;
  const visemeAllowed = !slowConnection();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const animationActive = useAnimationActive(containerRef);
  const animate = animationActive && !reducedMotion && !still;

  const [blinking, setBlinking] = useState(false);
  const [gaze, setGaze] = useState<GazePose>('center');
  const [failed, setFailed] = useState(false);
  const [expressionFailed, setExpressionFailed] = useState(false);
  const [mouthFailed, setMouthFailed] = useState(false);
  const [extrasReady, setExtrasReady] = useState(false);
  const mouthEl = useRef<HTMLImageElement | null>(null);
  const nodEl = useRef<HTMLDivElement | null>(null);
  const mouthShape = useRef<AvatarLayer>('speaking');
  const failedShapes = useRef(new Set<AvatarLayer>());

  const sequence = useMemo(
    () => (spokenText ? visemeSequence(spokenText) : []),
    [spokenText],
  );

  // Reset fallbacks / prefetch latch when the companion changes, so
  // only the newly chosen character's layers ever load.
  useEffect(() => {
    setFailed(false);
    setExpressionFailed(false);
    setMouthFailed(false);
    setExtrasReady(false);
    failedShapes.current = new Set();
    mouthShape.current = 'speaking';
  }, [companion]);

  // Idle-prefetch after first paint: mount expression + mouth layers
  // (blink + speaking) and, on fast connections, warm oo/ee/closed
  // into the HTTP cache (unmounted, evictable). Speaking/guide entry
  // mounts the needed layer immediately instead (see render).
  useEffect(() => {
    if (still || extrasReady) return;
    let idleId = 0;
    let timer = 0;
    let cancelled = false;
    const ready = () => {
      if (cancelled) return;
      if (document.hidden) {
        timer = window.setTimeout(ready, 1000);
        return;
      }
      setExtrasReady(true);
      if (!reducedMotion && visemeAllowed) {
        (['oo', 'ee', 'closed', 'concerned-speaking', 'speaking'] as AvatarLayer[]).forEach((layer, i) => {
          window.setTimeout(() => {
            if (cancelled) return;
            const img = new Image();
            img.src = companionLayerSrc(companion, layer, width);
            // Warm cache/decode; reference dropped so the bitmap is
            // evictable — mounted layer count stays at 3.
            img.decode?.().catch(() => undefined);
          }, i * 350);
        });
      }
    };
    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(ready, { timeout: 1500 });
    } else {
      timer = window.setTimeout(ready, 600);
    }
    return () => {
      cancelled = true;
      if (idleId) window.cancelIdleCallback?.(idleId);
      if (timer) window.clearTimeout(timer);
    };
  }, [still, extrasReady, companion, reducedMotion, visemeAllowed, width]);

  // A failed blink must not block the concerned layer later (or v.v.).
  useEffect(() => setExpressionFailed(false), [concerned]);

  // Blink loop in every expression/state (speaking + concerned too):
  // the blink overlay is clipped to the eye band, so the concerned /
  // speaking mouth below never swaps to a neutral face. Still/reduced/
  // hidden/off-screen pause via animate.
  useEffect(() => {
    if (!animate) return;
    let alive = true;
    let timer = 0;
    let openTimer = 0;
    let pendingDouble = false;
    const loop = () => {
      const delay = pendingDouble
        ? 300 + Math.random() * 140
        : listening
          ? 2000 + Math.random() * 1800
          : 2800 + Math.random() * 3000;
      timer = window.setTimeout(() => {
        if (!alive) return;
        setBlinking(true);
        openTimer = window.setTimeout(() => {
          if (!alive) return;
          setBlinking(false);
          pendingDouble = !pendingDouble && Math.random() < 0.18;
          loop();
        }, 155);
      }, delay);
    };
    loop();
    return () => {
      alive = false;
      window.clearTimeout(timer);
      window.clearTimeout(openTimer);
    };
  }, [animate, listening]);

  // Gaze: eye-contact first, brief glances away, nod while listening.
  // Speaking holds centre (talking to the user); concerned/guide and
  // interrupted hold centre too — calm presence, never startled.
  useEffect(() => {
    if (!animate || speaking || concerned || interrupted) {
      setGaze('center');
      return;
    }
    const seq = gazeSequence(
      listening ? 'listening' : thinking ? 'thinking' : 'idle',
    );
    let alive = true;
    let timer = 0;
    let i = 0;
    const step = () => {
      if (!alive) return;
      setGaze(seq[i % seq.length].pose);
      timer = window.setTimeout(step, seq[i % seq.length].ms);
      i += 1;
    };
    step();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [animate, speaking, concerned, interrupted, listening, thinking]);

  // Mouth: one src-swapped layer with audio-gated lip-sync (matches
  // Avatar3D) + subtle voice-linked head emphasis nod. DOM writes only.
  useEffect(() => {
    const el = mouthEl.current;
    const nod = nodEl.current;
    if (!el) return;
    if (!speaking || still) {
      // Idle smile rests on the closed plate; a failed closed plate
      // falls back to the neutral base, never an open mouth.
      const showSmile = smileIdle && !failedShapes.current.has('closed');
      if (showSmile) mouthShape.current = 'closed';
      el.style.opacity = showSmile ? '1' : '0';
      if (nod) nod.style.transform = '';
      containerRef.current?.setAttribute('data-mouth-shape', 'closed');
      return;
    }
    // Reduced motion: render style holds one steady frame; no rAF.
    if (reducedMotion) {
      containerRef.current?.setAttribute('data-mouth-shape', 'open');
      return;
    }
    if (!animationActive) return; // paused; resumes in sync via startedAt
    const startedAt = speechStartedAt ?? performance.now();
    const duration =
      speechDurationMs ??
      (spokenText ? estimateSpeechMs(spokenText, language) : 0);
    let raf = 0;
    let last = performance.now();
    let opacity = Number.parseFloat(el.style.opacity || '0') || 0;
    let fadeStart = 0;
    let amplitudeSeen = false;
    let lastProgressValue: number | null = null;
    let lastProgressChangeAt = 0;
    let lastShape: MouthShape | null = null;
    const tick = (now: number) => {
      const dt = Math.min(50, Math.max(1, now - last));
      last = now;
      const amplitude = Math.min(1, Math.max(0, mouthRef.current ?? 0));
      if (amplitude >= 0.06) amplitudeSeen = true;
      const clockProgress = progressRef?.current;
      const progress =
        typeof clockProgress === 'number' && Number.isFinite(clockProgress)
          ? clockProgress
          : duration > 0
            ? (now - startedAt) / duration
            : null;
      if (progress !== null && progress !== lastProgressValue) {
        lastProgressValue = progress;
        lastProgressChangeAt = now;
      }
      const clockAdvancing =
        progress !== null &&
        progress > 0 &&
        progress < 1 &&
        now - lastProgressChangeAt < 600;
      const audioActive = amplitude >= 0.035 || clockAdvancing;
      const shape: MouthShape =
        sequence.length > 0 && progress !== null
          ? visemeAtProgress(sequence, Math.min(1, progress))
          : amplitudeViseme(amplitude);
      if (shape !== lastShape) {
        lastShape = shape;
        containerRef.current?.setAttribute('data-mouth-shape', shape);
      }
      const picked = mouthTarget2D({
        amplitude,
        amplitudeSeen,
        audioActive,
        guideSpeaking,
        visemeAllowed,
        shape,
        closedFailed: failedShapes.current.has('closed'),
      });
      let layer = picked.layer;
      let target = picked.opacity;
      if (failedShapes.current.has(layer)) {
        layer = 'speaking';
        if (picked.layer === 'closed') target = 0;
      }
      // React may have reset src (idle-smile closed -> speaking) while
      // mouthShape still names the old plate; verify the actual src.
      const srcMatchesLayer = new RegExp(
        `-${layer}(?:-480w)?\\.webp$`,
      ).test(el.src);
      if (target > 0 && (layer !== mouthShape.current || !srcMatchesLayer)) {
        mouthShape.current = layer;
        el.src = companionLayerSrc(companion, layer, width);
        fadeStart = now;
      }
      const fade =
        fadeStart > 0 ? 0.7 + 0.3 * Math.min(1, (now - fadeStart) / 60) : 1;
      const tau = target === 0 ? 32 : 40; // slightly firmer close on silence
      const alpha = 1 - Math.exp(-dt / tau);
      opacity += (target * fade - opacity) * alpha;
      el.style.opacity = String(opacity < 0.008 ? 0 : opacity);
      if (nod && !concerned) {
        const energy = audioActive ? Math.max(amplitude, 0.25) : 0;
        const dy = energy * 0.32 * (0.5 + 0.5 * Math.sin(now * 0.0065));
        const rot = energy * 0.2 * Math.sin(now * 0.0031);
        nod.style.transform = `translateY(${dy.toFixed(3)}%) rotate(${rot.toFixed(3)}deg)`;
      } else if (nod) {
        nod.style.transform = '';
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      if (nod) nod.style.transform = '';
    };
  }, [
    speaking,
    smileIdle,
    still,
    reducedMotion,
    animationActive,
    guideSpeaking,
    concerned,
    visemeAllowed,
    sequence,
    spokenText,
    speechStartedAt,
    speechDurationMs,
    progressRef,
    language,
    mouthRef,
    companion,
    width,
  ]);

  const filter =
    portraitFilter ??
    (darkTheme
      ? COMPANION_DARK_PORTRAIT_FILTER
      : 'var(--companion-portrait-filter, none)');

  if (failed) {
    const initial = profile.name[language].charAt(0);
    return (
      <div
        ref={containerRef}
        role="img"
        aria-label={ariaLabel}
        className="flex h-full w-full items-center justify-center bg-[radial-gradient(ellipse_at_50%_30%,#2a6a5a_0%,#17453c_55%,#0e2b26_100%)]"
        style={{ contain: 'paint', filter }}
      >
        <span className="flex flex-col items-center gap-3 px-6 text-center">
          <span
            aria-hidden
            className="font-display flex h-24 w-24 items-center justify-center rounded-full bg-[#e8b04b]/20 text-5xl text-[#f4efe4] ring-1 ring-[#e8b04b]/50"
          >
            {initial}
          </span>
          <span className="max-w-[34ch] text-sm leading-relaxed text-[#d8e6dc]">
            {language === 'bn'
              ? `${profile.name.bn}-এর ছবিটি লোড হয়নি। লেখা, কণ্ঠ আর কল বাটনগুলো এখনও কাজ করছে — চালিয়ে যেতে ছবিটি লাগবে না।`
              : `${profile.name.en}'s picture could not load. The words, voice and call buttons still work — you do not need the picture to continue.`}
          </span>
        </span>
      </div>
    );
  }

  const layerClass = `pointer-events-none absolute inset-0 h-full w-full select-none ${
    fit === 'contain'
      ? 'object-contain object-[50%_0%]'
      : 'object-cover object-[50%_18%]'
  }`;
  // Expression crossfade 200ms (150-250ms smooth transition); blink uses
  // crisp 75ms so eyelids shut fully without half-blink or double image.
  const expressionFadeClass = animate
    ? concerned
      ? 'transition-opacity duration-200 ease-out'
      : 'transition-opacity duration-75 ease-out'
    : '';

  // Layer mounting (max 4 with eye-band blink overlay): base always; expression on idle-prefetch
  // or concerned/guide entry; mouth on idle-prefetch, speaking, or
  // guide entry (preloads concerned-speaking before speech starts).
  const expressionLayer: AvatarLayer = concerned ? 'concerned' : 'blink';
  const showExpression =
    !still && !expressionFailed && (extrasReady || concerned);
  const showMouth =
    !still && !mouthFailed && (extrasReady || speaking || guideMode);
  const mouthInitialLayer: AvatarLayer = concerned
    ? 'concerned-speaking'
    : smileIdle
      ? 'closed'
      : 'speaking';
  // Idle smile rests fully on the closed plate; reduced motion holds
  // one steady mouth frame while speaking.
  const steadyMouthOpacity = smileIdle
    ? 1
    : reducedMotion && speaking && !still
      ? guideSpeaking
        ? 0.95
        : 0.92
      : 0;

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={ariaLabel}
      data-expression={effectiveExpression}
      data-expression-state={expressionState ?? effectiveExpression}
      data-avatar-state={paused ? 'paused' : state}
      data-listening={listening ? '1' : undefined}
      data-mouth-shape="closed"
      data-interrupted={interrupted ? '1' : undefined}
      className="relative h-full w-full overflow-hidden"
      style={{ contain: 'paint' }}
    >
      <div
        aria-hidden
        data-gaze={gaze}
        className="absolute -inset-[1.5%] origin-[50%_38%]"
        style={{
          transform: animate ? GAZE_TRANSFORMS[gaze] : undefined,
          transition: animate
            ? 'transform 850ms cubic-bezier(.22,1,.36,1)'
            : undefined,
          willChange: animate ? 'transform' : undefined,
        }}
      >
        <div
          ref={nodEl}
          aria-hidden
          className="absolute inset-0 origin-[50%_58%]"
        >
        <div
          aria-hidden
          className="absolute inset-0 origin-[50%_78%]"
          style={{
            filter,
            ...(animate
              ? {
                  animation: 'companion-breathe 4.6s ease-in-out infinite',
                  willChange: 'transform',
                }
              : undefined),
          }}
        >
          {/* Persona framing: ONE wrapper for every layer so crossfades
              never jump (head equalisation, companionTypes). */}
          <div
            aria-hidden
            data-persona-framing={companion}
            className="absolute inset-0"
            style={{
              transform: PERSONA_FRAMING[companion].stage,
              transformOrigin: '50% 50%',
            }}
          >
          {still ? (
            // Save-Data / low-data: exactly one 480w still, nothing else.
            <img
              src={companionLayerSrc(
                companion,
                concerned ? 'concerned' : smiling ? 'closed' : 'neutral',
                480,
              )}
              alt=""
              draggable={false}
              width={480}
              height={600}
              fetchPriority="high"
              decoding="async"
              onError={() => setFailed(true)}
              className={layerClass}
            />
          ) : (
            <>
              {/* 1 — base neutral (first paint, fetchPriority high) */}
              <img
                src={profile.portraits.neutral}
                srcSet={layerSrcSet(companion, 'neutral')}
                sizes={sizes}
                alt=""
                draggable={false}
                width={720}
                height={900}
                fetchPriority="high"
                decoding="async"
                onError={() => setFailed(true)}
                className={layerClass}
              />
              {/* 2 — expression: blink ⇄ concerned (src-swap) */}
              {showExpression && (
                <img
                  src={companionLayerSrc(companion, expressionLayer, width)}
                  srcSet={layerSrcSet(companion, expressionLayer)}
                  sizes={sizes}
                  alt=""
                  draggable={false}
                  width={720}
                  height={900}
                  loading="eager"
                  fetchPriority="low"
                  decoding="async"
                  onError={() => setExpressionFailed(true)}
                  className={`${layerClass} ${expressionFadeClass}`}
                  style={{
                    opacity: concerned || (blinking && !speaking) ? 1 : 0,
                  }}
                />
              )}
              {/* 3 — mouth: speaking/oo/ee/closed/concerned-speaking;
                  idle smile rests here on the closed plate. */}
              {showMouth && (
                <img
                  ref={mouthEl}
                  src={companionLayerSrc(companion, mouthInitialLayer, width)}
                  alt=""
                  draggable={false}
                  width={720}
                  height={900}
                  loading="lazy"
                  fetchPriority="low"
                  decoding="async"
                  onError={() => {
                    // A failed shape never retries; speaking frame stays.
                    // Identify the failed plate from the actual src —
                    // mouthShape can lag a React src reset (smile).
                    const failedLayer =
                      (mouthEl.current?.src.match(
                        /-(concerned-speaking|speaking|closed|oo|ee)(?:-480w)?\.webp$/,
                      )?.[1] as AvatarLayer | undefined) ??
                      mouthShape.current;
                    failedShapes.current.add(failedLayer);
                    if (failedLayer === 'speaking') setMouthFailed(true);
                    else if (!speaking && mouthEl.current) {
                      // Idle smile's closed plate failed: hide the
                      // layer so the neutral base shows, never swap
                      // in an open speaking mouth at rest.
                      mouthEl.current.style.opacity = '0';
                    } else if (mouthEl.current) {
                      mouthShape.current = 'speaking';
                      mouthEl.current.src = companionLayerSrc(
                        companion,
                        'speaking',
                        width,
                      );
                    }
                  }}
                  className={`${layerClass} ${
                    smileIdle && animate
                      ? 'transition-opacity duration-200 ease-out'
                      : ''
                  }`}
                  style={{ opacity: steadyMouthOpacity }}
                />
              )}
              {/* Eye-band blink overlay above the mouth layer while
                  concerned/speaking/smiling: only the eye region of
                  the blink plate shows, so the opaque mouth/expression
                  plate below never swallows the blink and the mouth
                  below the band never flashes the neutral plate. */}
              {showExpression && (concerned || speaking || smileIdle) && (
                <img
                  src={companionLayerSrc(companion, 'blink', width)}
                  srcSet={layerSrcSet(companion, 'blink')}
                  sizes={sizes}
                  alt=""
                  draggable={false}
                  width={720}
                  height={900}
                  loading="eager"
                  fetchPriority="low"
                  decoding="async"
                  onError={() => setExpressionFailed(true)}
                  className={`${layerClass} ${animate ? 'transition-opacity duration-75 ease-out' : ''}`}
                  style={{
                    opacity: blinking ? 1 : 0,
                    clipPath: 'inset(23% 0 60% 0)',
                  }}
                />
              )}
            </>
          )}
          </div>
        </div>
        </div>
      </div>
      <style>{`@keyframes companion-breathe{0%,100%{transform:scale(1) rotate(0deg)}50%{transform:scale(1.016) rotate(.35deg)}}`}</style>
    </div>
  );
}
