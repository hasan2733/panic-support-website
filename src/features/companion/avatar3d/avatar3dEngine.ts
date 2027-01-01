/**
 * avatar3dEngine — dependency-free WebGL2 renderer for the real-3D
 * Joya / Joy companion (opt-in beta; 2.5D Avatar2D stays default).
 *
 * Why no three.js: the companion bundle budget forbids a new heavy
 * dependency, and this module is only reached through a dynamic
 * import() from Avatar3D, so it forms its own lazy chunk and never
 * enters the entry bundle or the PWA precache. The model file is
 * fetched only when Avatar3D mounts with an explicit modelUrl, for
 * the chosen companion only, and is never precached.
 *
 * Model contract (see docs/companion-3d-avatar.md): a static posed
 * bust exported from Blender/MPFB as .glb — no skinning needed at
 * runtime (arms are posed down in Blender and the armature applied
 * before export). Face motion is morph targets (shape keys) driven
 * on the GPU: morph position deltas are packed into an RGBA32F
 * texture and blended in the vertex shader by gl_VertexID, so a
 * 19k-vertex head with ~20 morphs costs one draw call and no
 * per-frame CPU vertex work. Eye meshes named EyeL/EyeR (or
 * containing "eye") rotate for gaze; everything else is morphs.
 *
 * Lip-sync is connected to the real voice pipeline, not a timer
 * alone: the mouth shape comes from Avatar2D's viseme timeline over
 * the exact `spokenText` (EN / BN script / Roman Bangla) positioned
 * by `progressRef` (MP3 clock) or speechStartedAt+duration, and the
 * *amount* of mouth opening is scaled every frame by the live
 * voice amplitude in `mouthRef` (voice.ts onAmplitude). The mouth
 * only moves while audio is actually playing: once a real amplitude
 * level has been seen this utterance, silence (pause/mute/gap)
 * closes it; with no amplitude path, an advancing playback clock
 * drives a modest viseme floor; speaking state alone stays shut.
 * Envelope attack ~35 ms, release ~90 ms, closures firmer. This is
 * viseme-lite, not true phoneme lip-sync — the same honest limit as
 * the 2.5D renderer. The model is a stylised game character, not
 * photoreal: shader work (wrap-lit skin, cloth weave/sheen, eye
 * catchlights, chin/contact grounding) improves material read, but
 * low-poly shoulders and painted textures remain what they are.
 *
 * Human-feel: irregular blinking (occasional double, fast-close /
 * slow-open), per-eyeball gaze saccades with dwell (listening = eye
 * contact, thinking = away), distinct listening/thinking/speaking/
 * concerned/calm-smile faces, head micro-motion + breathing with
 * shoulder rise, concerned = soft brow + lip press (never wide-eye
 * startle). Rendering pauses off-screen/hidden,
 * DPR is capped at 1.75, an FPS watchdog reports sustained <20 fps
 * so Avatar3D can fall back to 2.5D, and everything is disposed.
 */
import {
  amplitudeViseme,
  estimateSpeechMs,
  shapeAmountFactor,
  visemeBlendAtProgress,
  visemeSequence,
  type MouthShape,
} from '../lipSync';
import type { AvatarExpression, CompanionLang } from '../companionTypes';

export interface Avatar3DFrameState {
  expression: AvatarExpression;
  state: 'idle' | 'speaking';
  spokenText?: string;
  language: CompanionLang;
  /** Live voice amplitude 0..1 (voice.ts onAmplitude via mouthRef). */
  mouthRef: { current: number };
  progressRef?: { current: number | null };
  speechStartedAt?: number;
  speechDurationMs?: number;
  listening?: boolean;
  thinking?: boolean;
  interrupted?: boolean;
  guideMode?: boolean;
  /** True while playback is paused: mouth closes strictly immediately. */
  paused?: boolean;
  /** Rich expression state from speechTimeline.ts (matches Avatar2D). */
  expressionState?: string;
  darkTheme?: boolean;
  reducedMotion: boolean;
}

export interface Avatar3DEngineHandle {
  setFrameState(state: Avatar3DFrameState): void;
  /** Current driven morph weights (proof/debug + tests). */
  morphWeights(): Record<string, number>;
  dispose(): void;
}

export interface Avatar3DEngineOptions {
  canvas: HTMLCanvasElement;
  modelUrl: string;
  initial: Avatar3DFrameState;
  /** Fired once, after the first frame has actually rendered. */
  onReady?: () => void;
  /** Model download progress 0..1, or null when size is unknown. */
  onLoadProgress?: (fraction: number | null) => void;
  onShapeChange?: (shape: MouthShape) => void;
  /** Sustained <20 fps after warmup → caller falls back to 2.5D. */
  onSlowPerformance?: (avgFrameMs: number) => void;
  /** WebGL2 context lost (background tab / GPU pressure) → fallback to 2.5D. */
  onContextLost?: () => void;
  /** Headless/screenshot only: swiftshader FPS is not a device signal. */
  disableWatchdog?: boolean;
  /** Screenshot/proof hook: freeze blink/gaze at a fixed pose. */
  freezePose?: { blink?: number; gazeX?: number; gazeY?: number };
}

/* ------------------------------------------------------------------ */
/* Face rig vocabulary (pure, unit-tested)                             */
/* ------------------------------------------------------------------ */

/**
 * Morph weights for one mouth shape. Names cover our Blender shape
 * keys and ARKit/Oculus-style GLBs; missing morphs are ignored, so
 * one table drives both. `amount` is the live voice amplitude
 * scaling (0..1): closures (PP) stay firm, vowels open with voice.
 */
export function visemeMorphWeights(
  shape: MouthShape,
  amount: number,
): Record<string, number> {
  const a = Math.max(0, Math.min(1, amount));
  // Competing mouth morphs are explicitly zeroed so composeFaceTargets
  // can overwrite (not max-merge) expression mouth shapes: a closure
  // must beat a smile, and a vowel must release the previous pucker.
  const zero = {
    viseme_aa: 0,
    viseme_CH: 0,
    viseme_E: 0,
    viseme_I: 0,
    viseme_O: 0,
    viseme_PP: 0,
    viseme_U: 0,
    jawOpen: 0,
    mouthPucker: 0,
    mouthStretchLeft: 0,
    mouthStretchRight: 0,
  };
  // Mouth-open is capped (jaw ≤0.30, aa ≤0.66): full morph travel
  // read as gaping/stern on the shipped rig, especially Joya.
  switch (shape) {
    case 'wide': // আ / a — widest vowel, still capped
      return {
        ...zero,
        viseme_aa: 0.66 * a,
        jawOpen: 0.3 * a,
        mouthStretchLeft: 0.18 * a,
        mouthStretchRight: 0.18 * a,
      };
    case 'open': // অ / schwa — relaxed, narrower than wide
      return { ...zero, viseme_aa: 0.52 * a, jawOpen: 0.22 * a };
    case 'oo':
      return {
        ...zero,
        viseme_U: 0.95 * Math.max(a, 0.5),
        viseme_O: 0.38 * a,
        mouthPucker: 0.55 * Math.max(a, 0.5),
        jawOpen: 0.1 * a,
      };
    case 'ee':
      return {
        ...zero,
        viseme_E: 0.82 * Math.max(a, 0.45),
        viseme_I: 0.45 * a,
        mouthStretchLeft: 0.26 * a,
        mouthStretchRight: 0.26 * a,
        jawOpen: 0.09 * a,
      };
    case 'ch': // শ/ষ/স, sh/ch/jh — teeth close, lips slightly pushed
      return {
        ...zero,
        viseme_CH: 0.85 * Math.max(a, 0.55),
        mouthStretchLeft: 0.14 * a,
        mouthStretchRight: 0.14 * a,
        jawOpen: 0.06 * a,
      };
    case 'ff': // ফ/ভ, f/v — upper teeth on lower lip, jaw near shut
      return {
        ...zero,
        viseme_CH: 0.34 * Math.max(a, 0.5),
        mouthStretchLeft: 0.3 * Math.max(a, 0.5),
        mouthStretchRight: 0.3 * Math.max(a, 0.5),
        mouthPucker: 0.08,
        jawOpen: 0.03 * a,
      };
    case 'closed':
      // Firm closure: lips pressed, jaw fully released to shut.
      return { ...zero, viseme_PP: 0.92, mouthPucker: 0.14 };
  }
}

/** Distinct face modes; concerned/guide always wins over the rest. */
export type FaceMode =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'speaking-guide'
  | 'interrupted'
  | 'concerned'
  | 'offline-error'
  | 'calm';

export function faceModeOf(state: {
  expression: AvatarExpression;
  guideMode?: boolean;
  speaking?: boolean;
  listening?: boolean;
  thinking?: boolean;
  interrupted?: boolean;
  expressionState?: string;
}): FaceMode {
  if (state.expressionState === 'crisis') return 'concerned';
  if (state.expressionState === 'concerned') return 'concerned';
  if (state.expressionState === 'speaking-guide' && state.speaking) {
    return 'speaking-guide';
  }
  if (state.expressionState === 'offline-error') return 'offline-error';
  if (state.guideMode || state.expression === 'concerned') return 'concerned';
  if (state.speaking) return 'speaking';
  if (state.thinking) return 'thinking';
  if (state.listening) return 'listening';
  if (state.interrupted) return 'interrupted';
  if (state.expression === 'smile') return 'calm';
  return 'idle';
}

/**
 * Expression morphs per face mode, so listening / thinking / speaking /
 * concerned / calm-smile read as different faces, not one neutral mask.
 * Concerned is calm-guide, never startled (no eyeWide anywhere).
 */
export function expressionMorphWeights(
  expression: AvatarExpression,
  guideMode: boolean,
  mode: FaceMode = faceModeOf({ expression, guideMode }),
): Record<string, number> {
  switch (mode) {
    case 'concerned':
      // Calm concern: inner brow lifts, outer brow barely lowers —
      // browDown is what read as stern/angry on the live rig.
      return {
        browInnerUp: 0.52,
        browDownLeft: 0.05,
        browDownRight: 0.04,
        eyeSquintLeft: 0.09,
        eyeSquintRight: 0.07,
        mouthFrownLeft: 0.17,
        mouthFrownRight: 0.15,
        mouthPucker: 0.1,
      };
    case 'thinking':
      // Brows drawn slightly together, lips pressed in thought; the
      // gaze-away + head tilt in the render loop complete the read.
      return {
        browDownLeft: 0.18,
        browDownRight: 0.15,
        browInnerUp: 0.2,
        eyeSquintLeft: 0.18,
        eyeSquintRight: 0.14,
        mouthPucker: 0.22,
        mouthFrownLeft: 0.09,
        mouthFrownRight: 0.06,
      };
    case 'listening':
      // Subtle attentive presence — very soft warmth, never grinning.
      return {
        browInnerUp: 0.22,
        mouthSmileLeft: 0.09,
        mouthSmileRight: 0.07,
        cheekSquintLeft: 0.06,
        cheekSquintRight: 0.05,
      };
    case 'interrupted':
      // Calm yield pause when the user barges in or taps Stop: soft
      // attentive brow, closed neutral mouth, zero smile.
      return {
        browInnerUp: 0.16,
        viseme_PP: 0.24,
      };
    case 'speaking-guide':
      // Calm, reassuring guided practice/grounding face: gentle brow,
      // soft warmth, zero grin, never startled.
      return {
        browInnerUp: 0.3,
        browDownLeft: 0.05,
        browDownRight: 0.04,
        eyeSquintLeft: 0.06,
        eyeSquintRight: 0.05,
      };
    case 'speaking':
      // Restrained speaking warmth so vowels never read as a grin.
      return {
        browInnerUp: 0.14,
        mouthSmileLeft: 0.12,
        mouthSmileRight: 0.1,
        cheekSquintLeft: 0.08,
        cheekSquintRight: 0.07,
      };
    case 'offline-error':
      // Soft calm neutral while offline/error — never grinning.
      return {
        browInnerUp: 0.1,
        mouthFrownLeft: 0.04,
        mouthFrownRight: 0.04,
      };
    case 'calm':
      return {
        mouthSmileLeft: 0.28,
        mouthSmileRight: 0.24,
        cheekSquintLeft: 0.18,
        cheekSquintRight: 0.15,
        eyeSquintLeft: 0.08,
        eyeSquintRight: 0.07,
        browInnerUp: 0.06,
      };
    default:
      // Neutral calm rest (also used for offline/error — never cheerful).
      // Slight inner-brow lift keeps rest from reading stern.
      return {
        browInnerUp: 0.09,
        mouthSmileLeft: 0.05,
        mouthSmileRight: 0.04,
      };
  }
}

const MOUTH_MORPHS = /^(viseme_|jawOpen|mouth)/;

/**
 * Compose one frame of face targets. While speaking, expression mouth
 * shapes are attenuated and viseme weights overwrite mouth morphs, so
 * closures actually close over a smile and vowels are not grinned.
 * Brow/cheek/eye expression survives speech.
 */
export function composeFaceTargets(input: {
  expression: AvatarExpression;
  guideMode?: boolean;
  mode: FaceMode;
  shape: MouthShape;
  /** Coarticulation blend (current + pre-forming next shape). */
  shapeWeights?: Partial<Record<MouthShape, number>>;
  amount: number;
  speaking: boolean;
}): Record<string, number> {
  const targets: Record<string, number> = {};
  const expression = expressionMorphWeights(
    input.expression,
    Boolean(input.guideMode),
    input.mode,
  );
  for (const [name, w] of Object.entries(expression)) {
    targets[name] = input.speaking && MOUTH_MORPHS.test(name) ? w * 0.3 : w;
  }
  if (input.speaking) {
    const weights = input.shapeWeights ?? { [input.shape]: 1 };
    const blended: Record<string, number> = {};
    for (const [shape, weight] of Object.entries(weights)) {
      if (!weight) continue;
      for (const [name, w] of Object.entries(
        visemeMorphWeights(shape as MouthShape, input.amount),
      )) {
        blended[name] = (blended[name] ?? 0) + w * weight;
      }
    }
    for (const [name, w] of Object.entries(blended)) targets[name] = w;
  }
  return targets;
}

/**
 * Voice amplitude → mouth-opening amount. The mouth moves only while
 * audio is actually playing:
 * - Once the amplitude path has reported a real level this utterance
 *   (`amplitudeSeen`), it is trusted: near-zero amplitude (pause,
 *   mute, gap between sentences, paused player) closes the mouth.
 * - If no amplitude ever arrives (some TTS engines report no level)
 *   but the playback clock is advancing (`audioActive`), a modest
 *   viseme-driven floor keeps the mouth alive.
 * - Speaking state alone, with neither signal, keeps the mouth shut
 *   (e.g. the beat before audio starts) instead of flapping silently.
 */
export function amplitudeToAmount(
  amplitude: number,
  speaking: boolean,
  signals: { amplitudeSeen?: boolean; audioActive?: boolean } = {},
): number {
  if (!speaking) return 0;
  const amp = Math.max(0, Math.min(1, amplitude));
  if (signals.amplitudeSeen) {
    if (amp < 0.035) return 0; // silence gate: pause / mute / gap
    const expanded = Math.pow(amp, 0.65) * 1.25;
    return Math.max(0.22, Math.min(1, expanded));
  }
  if (amp >= 0.035) {
    return Math.max(0.22, Math.min(1, Math.pow(amp, 0.65) * 1.25));
  }
  return signals.audioActive ? 0.42 : 0;
}

/**
 * Mouth envelope smoothing: fast attack (~35 ms time constant) so
 * syllable onsets read, slower release (~90 ms) so the mouth does not
 * chatter between frames; a hard target of 0 (closure/silence) uses a
 * firmer ~55 ms release so lips meet on PP and on pauses.
 */
export function mouthEnvelope(
  previous: number,
  target: number,
  dtMs: number,
): number {
  const tau = target > previous ? 35 : target === 0 ? 55 : 90;
  const k = 1 - Math.exp(-Math.max(0, dtMs) / tau);
  const next = previous + (target - previous) * k;
  return Math.abs(next) < 0.004 ? 0 : next;
}

/**
 * Crossfade rate (1/s) for one morph. Blink snaps (the envelope is
 * already shaped; smoothing it again meant lids never fully closed),
 * closures attack hardest, jaw releases firmly, expression drifts.
 */
export function morphCrossfadeRate(
  name: string,
  target: number,
  current: number,
): number {
  if (/^eyeBlink/.test(name)) return 90;
  if (name === 'viseme_PP') return target > current ? 34 : 16;
  if (MOUTH_MORPHS.test(name)) {
    if (target > current) return 26;
    return name === 'jawOpen' ? 15 : 11;
  }
  return target > current ? 6.5 : 4.5;
}

/**
 * Blink envelope: lids close fast (~120 ms), reopen slower (~220 ms),
 * like a real blink; a symmetric sine read as sleepy/dead.
 */
export function blinkWeight(elapsedMs: number): number {
  if (elapsedMs <= 0 || elapsedMs >= 340) return 0;
  if (elapsedMs < 120) {
    const t = elapsedMs / 120;
    return t * t * (3 - 2 * t);
  }
  const t = (elapsedMs - 120) / 220;
  return 1 - t * t * (3 - 2 * t);
}

/** Gaze dwell target per mode: eye contact listening, away thinking. */
export function gazeGoalFor(
  mode: FaceMode,
  random: () => number,
): { x: number; y: number } {
  switch (mode) {
    case 'thinking':
      return { x: (random() - 0.5) * 1.0, y: -0.5 - random() * 0.3 };
    case 'listening':
      return { x: (random() - 0.5) * 0.18, y: (random() - 0.5) * 0.12 };
    case 'interrupted':
      return { x: (random() - 0.5) * 0.14, y: (random() - 0.5) * 0.08 };
    case 'speaking-guide':
    case 'concerned':
      return { x: (random() - 0.5) * 0.2, y: 0.02 + (random() - 0.5) * 0.1 };
    case 'offline-error':
      return { x: (random() - 0.5) * 0.22, y: (random() - 0.5) * 0.1 };
    case 'speaking':
      return { x: (random() - 0.5) * 0.4, y: (random() - 0.5) * 0.2 };
    default:
      return { x: (random() - 0.5) * 0.55, y: (random() - 0.5) * 0.3 };
  }
}

/** Shader material family from node+mesh+material names. */
export type MaterialKind =
  'skin' | 'eye' | 'hair' | 'cloth' | 'teeth' | 'other';
export function materialKind(name: string): MaterialKind {
  const n = name.toLowerCase();
  if (/brow|lash/.test(n)) return 'hair';
  if (/eye/.test(n)) return 'eye';
  if (/teeth|tongue/.test(n)) return 'teeth';
  if (/hair/.test(n)) return 'hair';
  if (/polo|sleeve|kurti|dress|shirt|cloth|fabric/.test(n)) return 'cloth';
  if (/skin|body|head|face/.test(n)) return 'skin';
  return 'other';
}

/**
 * Width-aware framing: the authored frame height assumes a wide
 * stage (phone companion plate aspect ≈1.28). On narrower canvases
 * (desktop slot / preview ≈0.8, any tall slot) the same frame height
 * crops shoulders and hair at the sides, so zoom out until the
 * visible half-width reaches ~0.26 m (dress/polo shoulders fit, arms
 * may still fade under the stage mask), capped so the face never
 * shrinks below ~30% of frame height.
 */
export function frameHeightForAspect(
  baseFrameHeight: number,
  aspect: number,
): number {
  if (!Number.isFinite(aspect) || aspect <= 0) return baseFrameHeight;
  const needed = 0.52 / aspect;
  return Math.min(Math.max(baseFrameHeight, needed), baseFrameHeight * 1.45);
}

/**
 * DPR cap tradeoff: phone-size canvases get full retina sharpness
 * (cap 2), large canvases cap lower so fill-rate stays phone-safe.
 */
export function dprCapFor(cssWidth: number, cssHeight: number): number {
  return Math.min(cssWidth, cssHeight) <= 560 ? 2 : 1.5;
}

export function nextBlinkDelayMs(
  random: () => number,
  doubleBlink: boolean,
): number {
  return doubleBlink ? 340 + random() * 160 : 1900 + random() * 3400;
}

/** Normalise morph names across exporters (AK_/AA_VI_ prefixes etc). */
export function normalizeMorphName(raw: string): string {
  return raw
    .replace(/^AK_\d+_/, '')
    .replace(/^AA_VI_\d+_/, 'viseme_')
    .replace(/^[A-Z]/, (c) => c.toLowerCase());
}

/* ------------------------------------------------------------------ */
/* Minimal GLB loader                                                  */
/* ------------------------------------------------------------------ */

interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
  normalized?: boolean;
  sparse?: {
    count: number;
    indices: { bufferView: number; byteOffset?: number; componentType: number };
    values: { bufferView: number; byteOffset?: number };
  };
}
interface GltfPrimitive {
  attributes: Record<string, number>;
  indices?: number;
  material?: number;
  targets?: Record<string, number>[];
  mode?: number;
}
interface GltfNode {
  name?: string;
  mesh?: number;
  children?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  matrix?: number[];
}
interface Gltf {
  scene?: number;
  scenes: { nodes: number[] }[];
  nodes: GltfNode[];
  meshes: {
    name?: string;
    primitives: GltfPrimitive[];
    extras?: { targetNames?: string[] };
  }[];
  materials?: {
    name?: string;
    pbrMetallicRoughness?: {
      baseColorFactor?: number[];
      baseColorTexture?: { index: number };
      roughnessFactor?: number;
      metallicFactor?: number;
    };
    alphaMode?: string;
    alphaCutoff?: number;
    doubleSided?: boolean;
  }[];
  textures?: { source?: number }[];
  images?: { bufferView?: number; mimeType?: string; uri?: string }[];
  accessors: GltfAccessor[];
  bufferViews: {
    buffer: number;
    byteOffset?: number;
    byteLength: number;
    byteStride?: number;
  }[];
  extras?: { companionFrame?: { focusY?: number; height?: number } };
}

const COMPONENT_SIZE: Record<number, number> = {
  5120: 1,
  5121: 1,
  5122: 2,
  5123: 2,
  5125: 4,
  5126: 4,
};
const TYPE_COUNT: Record<string, number> = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT4: 16,
};

function readAccessor(
  gltf: Gltf,
  bin: ArrayBuffer,
  index: number,
): Float32Array | Uint32Array {
  const acc = gltf.accessors[index];
  if (acc.sparse) {
    // Sparse accessor (Blender morph deltas): zeros + indexed overrides.
    const comps = TYPE_COUNT[acc.type];
    const out = new Float32Array(acc.count * comps);
    const idxView = gltf.bufferViews[acc.sparse.indices.bufferView];
    const valView = gltf.bufferViews[acc.sparse.values.bufferView];
    const dv = new DataView(bin);
    const idxSize = COMPONENT_SIZE[acc.sparse.indices.componentType];
    for (let i = 0; i < acc.sparse.count; i += 1) {
      const io =
        (idxView.byteOffset ?? 0) +
        (acc.sparse.indices.byteOffset ?? 0) +
        i * idxSize;
      const vertex =
        acc.sparse.indices.componentType === 5125
          ? dv.getUint32(io, true)
          : acc.sparse.indices.componentType === 5123
            ? dv.getUint16(io, true)
            : dv.getUint8(io);
      const vo =
        (valView.byteOffset ?? 0) +
        (acc.sparse.values.byteOffset ?? 0) +
        i * comps * 4;
      for (let c = 0; c < comps; c += 1) {
        out[vertex * comps + c] = dv.getFloat32(vo + c * 4, true);
      }
    }
    return out;
  }
  const view = gltf.bufferViews[acc.bufferView ?? 0];
  const comps = TYPE_COUNT[acc.type];
  const size = COMPONENT_SIZE[acc.componentType];
  const stride = view.byteStride ?? size * comps;
  const base = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const dv = new DataView(bin);
  const isIndex = acc.type === 'SCALAR' && acc.componentType !== 5126;
  if (isIndex) {
    const out = new Uint32Array(acc.count);
    for (let i = 0; i < acc.count; i += 1) {
      const o = base + i * stride;
      out[i] =
        acc.componentType === 5125
          ? dv.getUint32(o, true)
          : acc.componentType === 5123
            ? dv.getUint16(o, true)
            : dv.getUint8(o);
    }
    return out;
  }
  const out = new Float32Array(acc.count * comps);
  for (let i = 0; i < acc.count; i += 1) {
    for (let c = 0; c < comps; c += 1) {
      const o = base + i * stride + c * size;
      let v: number;
      switch (acc.componentType) {
        case 5126:
          v = dv.getFloat32(o, true);
          break;
        case 5123:
          v = dv.getUint16(o, true) / 65535;
          break;
        case 5121:
          v = dv.getUint8(o) / 255;
          break;
        case 5122:
          v = Math.max(-1, dv.getInt16(o, true) / 32767);
          break;
        case 5120:
          v = Math.max(-1, dv.getInt8(o) / 127);
          break;
        default:
          v = dv.getUint32(o, true);
          break;
      }
      out[i * comps + c] = v;
    }
  }
  return out;
}

/* 4x4 matrices, column-major (glTF / WebGL convention). */
type Mat4 = Float32Array;
const matIdentity = (): Mat4 =>
  new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
function matMul(a: Mat4, b: Mat4): Mat4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c += 1)
    for (let r = 0; r < 4; r += 1) {
      let s = 0;
      for (let k = 0; k < 4; k += 1) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  return o;
}
function matTRS(t: number[], q: number[], s: number[]): Mat4 {
  const [x, y, z, w] = q;
  const x2 = x + x,
    y2 = y + y,
    z2 = z + z;
  const xx = x * x2,
    xy = x * y2,
    xz = x * z2;
  const yy = y * y2,
    yz = y * z2,
    zz = z * z2;
  const wx = w * x2,
    wy = w * y2,
    wz = w * z2;
  return new Float32Array([
    (1 - (yy + zz)) * s[0],
    (xy + wz) * s[0],
    (xz - wy) * s[0],
    0,
    (xy - wz) * s[1],
    (1 - (xx + zz)) * s[1],
    (yz + wx) * s[1],
    0,
    (xz + wy) * s[2],
    (yz - wx) * s[2],
    (1 - (xx + yy)) * s[2],
    0,
    t[0],
    t[1],
    t[2],
    1,
  ]);
}
function matPerspective(
  fovY: number,
  aspect: number,
  near: number,
  far: number,
): Mat4 {
  const f = 1 / Math.tan(fovY / 2);
  const o = new Float32Array(16);
  o[0] = f / aspect;
  o[5] = f;
  o[10] = (far + near) / (near - far);
  o[11] = -1;
  o[14] = (2 * far * near) / (near - far);
  return o;
}
const matTranslate = (x: number, y: number, z: number): Mat4 =>
  matTRS([x, y, z], [0, 0, 0, 1], [1, 1, 1]);
const matRotateX = (a: number): Mat4 =>
  matTRS([0, 0, 0], [Math.sin(a / 2), 0, 0, Math.cos(a / 2)], [1, 1, 1]);
const matRotateY = (a: number): Mat4 =>
  matTRS([0, 0, 0], [0, Math.sin(a / 2), 0, Math.cos(a / 2)], [1, 1, 1]);
const matRotateZ = (a: number): Mat4 =>
  matTRS([0, 0, 0], [0, 0, Math.sin(a / 2), Math.cos(a / 2)], [1, 1, 1]);

/* ------------------------------------------------------------------ */
/* Shaders                                                             */
/* ------------------------------------------------------------------ */

const MAX_MORPHS = 28;
const VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUv;
uniform mat4 uMvp;
uniform mat4 uModel;
uniform sampler2D uMorphTex;   // width=vertexCount, height=morphCount, RGBA32F deltas
uniform float uMorphWeights[${MAX_MORPHS}];
uniform int uMorphCount;
uniform int uVertexCount;
uniform float uIsEye;
uniform vec2 uGaze;            // x right, y up, -1..1
uniform vec3 uEyeCenterL;      // per-eye centres in local space: the GLB
uniform vec3 uEyeCenterR;      // ships both eyeballs as ONE mesh, so each
uniform float uEyeMidX;        // half rotates around its own centre here
out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
vec3 rotY(vec3 p, float a) {
  float c = cos(a), s = sin(a);
  return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
}
vec3 rotX(vec3 p, float a) {
  float c = cos(a), s = sin(a);
  return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z);
}
void main() {
  vec3 pos = aPos;
  vec3 normal = aNormal;
  for (int i = 0; i < ${MAX_MORPHS}; i++) {
    if (i >= uMorphCount) break;
    float w = uMorphWeights[i];
    if (w != 0.0) {
      pos += w * texelFetch(uMorphTex, ivec2(gl_VertexID, i), 0).xyz;
    }
  }
  if (uIsEye > 0.5) {
    vec3 centre = aPos.x < uEyeMidX ? uEyeCenterL : uEyeCenterR;
    pos = centre + rotX(rotY(pos - centre, uGaze.x * 0.3), -uGaze.y * 0.2);
    normal = rotX(rotY(normal, uGaze.x * 0.3), -uGaze.y * 0.2);
  }
  vec4 world = uModel * vec4(pos, 1.0);
  vWorldPos = world.xyz;
  vNormal = normalize(mat3(uModel) * normal);
  vUv = aUv;
  gl_Position = uMvp * vec4(pos, 1.0);
}`;

export const AVATAR3D_FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
uniform sampler2D uMap;
uniform vec4 uBaseColor;
uniform float uHasMap;
uniform float uRoughness;
uniform float uAlphaCutoff;
uniform int uKind;         // 0 other 1 skin 2 eye 3 hair 4 cloth 5 teeth
uniform float uNight;      // 0 day .. 1 night dimming
uniform vec3 uCamPos;
uniform float uFocusY;     // face focus height (world) for grounding AO
uniform float uFrameH;
uniform float uIsTorso;    // 1.0 on bare torso mesh (for modest shoulder/sleeve coverage)
uniform float uIsJoya;     // 1.0 for Joya (teal kurti sleeves), 0.0 for Joy (green polo)
out vec4 outColor;
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
void main() {
  vec4 base = uBaseColor;
  if (uHasMap > 0.5) base *= texture(uMap, vUv);
  if (base.a < uAlphaCutoff) discard;
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  // Morph targets ship position deltas only (no normal deltas). Keep skin
  // strictly smooth (0.0) so forehead/cheeks/arms never look faceted;
  // blend a gentle derivative normal only on cloth/other.
  vec3 faceN = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)));
  if (dot(faceN, N) < 0.0) faceN = -faceN;
  N = normalize(mix(N, faceN, uKind == 1 ? 0.0 : uKind == 4 ? 0.14 : 0.2));
  vec3 V = normalize(uCamPos - vWorldPos);
  bool skin = uKind == 1, eye = uKind == 2, hair = uKind == 3;
  bool cloth = uKind == 4, teeth = uKind == 5;

  // Modest shoulder & upper-arm garment coverage directly on the torso mesh:
  // - Joya: converts the sleeveless kurti straps into full modest teal kurti
  //   shoulders/sleeves with a calm scoop neckline and woven cotton texture.
  // - Joy: fills clean rounded forest-green polo shoulders where the broken
  //   triangular sleeve fins are omitted.
  float coveredCloth = 0.0;
  if (skin && uIsTorso > 0.5) {
    float neckHalfW = uIsJoya > 0.5 ? 0.068 : 0.072;
    float neckBaseY = uIsJoya > 0.5 ? (uFocusY - 0.148) : (uFocusY - 0.132);
    float scoopY = neckBaseY + (vWorldPos.x * vWorldPos.x) * (uIsJoya > 0.5 ? 5.2 : 4.2);
    float shoulderMask = smoothstep(neckHalfW - 0.012, neckHalfW + 0.008, abs(vWorldPos.x));
    float belowNeckMask = smoothstep(scoopY + 0.012, scoopY - 0.008, vWorldPos.y);
    coveredCloth = clamp(max(shoulderMask * smoothstep(neckBaseY + 0.055, neckBaseY + 0.015, vWorldPos.y), belowNeckMask), 0.0, 1.0);
    if (coveredCloth > 0.01) {
      // Linear-space colours calibrated to match the shipped emerald-teal
      // kurti (Joya) and forest-green polo (Joy) after ACES + gamma.
      vec3 kurtiCol = vec3(0.008, 0.068, 0.056);
      vec3 poloCol = vec3(0.006, 0.075, 0.082); // Direction-A deep-teal panjabi
      vec3 garCol = uIsJoya > 0.5 ? kurtiCol : poloCol;
      float wv = sin(vWorldPos.x * 460.0) * sin(vWorldPos.y * 460.0);
      float foldG = vnoise(vec2(vWorldPos.x * 24.0, vWorldPos.y * 10.0));
      garCol *= 0.88 + foldG * 0.2 + wv * 0.025;
      // Soft stitched collar seam where sleeve/neckline meets skin.
      float seamEdge = smoothstep(0.05, 0.35, coveredCloth) * (1.0 - smoothstep(0.35, 0.85, coveredCloth));
      garCol *= 1.0 - seamEdge * 0.26;
      base.rgb = mix(base.rgb, garCol, coveredCloth);
    }
  }
  bool treatAsCloth = cloth || coveredCloth > 0.5;

  // Procedural micro-variation: keep skin smooth & warm (no blotchy noise),
  // soften harsh dark lipstick on Joya, add woven depth on cloth & silky
  // strand sheen on hair.
  float rough = uRoughness;
  if (skin && !treatAsCloth) {
    float mottle = vnoise(vWorldPos.xy * 120.0) * 0.6
                 + vnoise(vWorldPos.xz * 70.0) * 0.4;
    base.rgb *= 0.992 + mottle * 0.016;
    float luma = dot(base.rgb, vec3(0.299, 0.587, 0.114));
    // Keep natural calm South Asian skin tone without turning orange or grey.
    base.rgb = mix(base.rgb, vec3(luma), 0.14);
    // Soften overly dark brown lipstick painted onto Joya's lower face texture.
    if (uIsJoya > 0.5) {
      float lipZone = smoothstep(0.042, 0.018, abs(vWorldPos.x))
                    * smoothstep(0.032, 0.012, abs(vWorldPos.y - (uFocusY - 0.056)))
                    * smoothstep(0.06, 0.1, vWorldPos.z);
      float darkLip = smoothstep(0.18, 0.05, luma) * smoothstep(1.15, 1.45, base.r / max(base.b, 0.02));
      base.rgb = mix(base.rgb, vec3(0.36, 0.19, 0.185), lipZone * darkLip * 0.68);
    } else {
      // Repair near-black seam pixels along Joy's upper neck / jawline overlap.
      float neckZone = smoothstep(0.086, 0.052, abs(vWorldPos.x))
                     * smoothstep(0.052, 0.02, abs(vWorldPos.y - (uFocusY - 0.105)))
                     * smoothstep(0.02, 0.08, vWorldPos.z);
      float darkSeam = smoothstep(0.09, 0.025, luma);
      base.rgb = mix(base.rgb, vec3(0.42, 0.25, 0.18), neckZone * darkSeam * 0.92);
    }
    rough = clamp(rough + (mottle - 0.5) * 0.14, 0.42, 0.86);
  } else if (treatAsCloth) {
    vec2 weaveUv = vUv * vec2(260.0, 260.0);
    float weave = sin(weaveUv.x) * sin(weaveUv.y);
    float fold = vnoise(vec2(vWorldPos.x * 24.0, vWorldPos.y * 9.0));
    base.rgb *= 0.93 + fold * 0.12 + weave * 0.015;
    rough = clamp(rough + (fold - 0.5) * 0.14, 0.6, 1.0);
    vec3 tangent = normalize(cross(N, vec3(0.0, 1.0, 0.0)) + vec3(0.001));
    N = normalize(N + tangent * weave * 0.02);
  } else if (teeth) {
    // Teeth/tongue sit inside a dark mouth; keep them dim and warm.
    base.rgb *= vec3(0.54, 0.47, 0.43);
  } else if (eye) {
    base.rgb *= 1.12; // calm, alive iris/sclera clarity without glowing
  } else if (hair) {
    float strand = vnoise(vec2(vUv.x * 200.0, vUv.y * 16.0));
    base.rgb = base.rgb * (0.94 + strand * 0.22);
    rough = clamp(rough + (strand - 0.5) * 0.18, 0.38, 0.92);
  }

  // Calm studio three-point lighting: soft warm key, gentle cool fill,
  // subtle sage rim light separating hair/shoulders cleanly.
  vec3 keyDir = normalize(vec3(0.34, 0.55, 0.98));
  vec3 fillDir = normalize(vec3(-0.72, 0.2, 0.68));
  vec3 rimDir = normalize(vec3(-0.4, 0.6, -0.82));
  float wrap = (skin && !treatAsCloth) ? 0.64 : 0.16;
  float ndl = dot(N, keyDir);
  float key = pow(clamp((ndl + wrap) / (1.0 + wrap), 0.0, 1.0), 1.25);
  float fill = clamp(dot(N, fillDir) * 0.5 + 0.5, 0.0, 1.0);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  float rim = pow(clamp(dot(N, rimDir) * 0.5 + 0.5, 0.0, 1.0), 2.6)
            * (0.35 + 0.65 * fresnel);
  // Distinct calm Day vs Night lighting balance (warm soft studio vs moonlight).
  vec3 hemiDay = mix(vec3(0.2, 0.19, 0.18), vec3(0.38, 0.41, 0.39), N.y * 0.5 + 0.5);
  vec3 hemiNight = mix(vec3(0.07, 0.09, 0.12), vec3(0.16, 0.2, 0.24), N.y * 0.5 + 0.5);
  vec3 hemi = mix(hemiDay, hemiNight, uNight);
  vec3 keyCol = mix(vec3(1.0, 0.96, 0.91), vec3(0.92, 0.78, 0.62), uNight);
  vec3 fillCol = mix(vec3(0.2, 0.25, 0.28), vec3(0.11, 0.17, 0.25), uNight);
  vec3 rimCol = mix(vec3(0.42, 0.52, 0.49), vec3(0.32, 0.46, 0.56), uNight)
              * mix(1.0, 1.35, uNight);

  // Specular per family: soft broad skin glow, lush silk hair band,
  // twin natural window catchlights in eyes, matte woven cloth.
  vec3 H = normalize(keyDir + V);
  float ndh = max(dot(N, H), 0.0);
  vec3 spec = vec3(0.0);
  if (skin && !treatAsCloth) {
    spec = vec3(1.0, 0.95, 0.9) * (pow(ndh, 22.0) * 0.022 + pow(ndh, 110.0) * 0.018);
  } else if (eye) {
    vec3 H2 = normalize(normalize(vec3(-0.35, 0.52, 0.8)) + V);
    spec = vec3(1.0) * (pow(ndh, 64.0) * 0.38
           + pow(ndh, 175.0) * 0.58
           + pow(max(dot(N, H2), 0.0), 120.0) * 0.26)
         + fresnel * vec3(0.06, 0.08, 0.1);
  } else if (hair) {
    // Rich dark silk sheen only — keeps black hair and brows rich dark,
    // never washing them silvery-grey after ACES + gamma.
    spec = vec3(0.92, 0.88, 0.84) * pow(ndh, mix(54.0, 26.0, rough)) * 0.035
         + fresnel * rimCol * 0.035;
  } else if (treatAsCloth) {
    spec = vec3(0.9, 0.95, 0.93) * (pow(ndh, 16.0) * 0.02 + fresnel * 0.05);
  } else if (teeth) {
    spec = vec3(1.0) * pow(ndh, 90.0) * 0.03;
  } else {
    spec = vec3(1.0, 0.97, 0.92)
         * pow(ndh, mix(90.0, 14.0, rough)) * mix(0.3, 0.05, rough);
  }

  // Skin subsurface-ish: soft warm peach glow at cheekbones & silhouettes.
  vec3 sss = vec3(0.0);
  if (skin && !treatAsCloth) {
    float back = pow(clamp(dot(V, -keyDir) * 0.5 + 0.5, 0.0, 1.0), 3.0);
    float terminator = smoothstep(0.4, 0.0, abs(ndl + 0.06));
    sss = vec3(0.3, 0.13, 0.08) * (fresnel * back * 0.75 + terminator * 0.24);
  }

  // Grounding AO: gentle shadow under chin/collar; never crushes neck seams black.
  float chinY = uFocusY - uFrameH * 0.34;
  float chinBand = exp(-pow((vWorldPos.y - chinY) / (uFrameH * 0.13), 2.0));
  float front = clamp(dot(N, vec3(0.0, 0.0, 1.0)), 0.0, 1.0);
  float ao = 1.0 - chinBand * front * (skin || cloth ? 0.035 : 0.02);
  ao *= mix(0.86, 1.0, smoothstep(uFocusY - uFrameH * 0.66, uFocusY, vWorldPos.y));
  ao *= 0.9 + 0.1 * (N.y * 0.5 + 0.5);

  vec3 col = base.rgb * ao
    * (hemi + key * keyCol + fill * fill * fillCol);
  col += base.rgb * rim * rimCol * (hair ? 1.15 : 1.0);
  col += (spec + sss) * mix(1.0, 0.85, uNight);
  // Exposure before ACES: bright serene studio in Day, calm low-light Night.
  col *= mix(1.06, 0.82, uNight);
  col = aces(col);
  col = pow(col, vec3(1.0 / 2.2));
  // Softly fade lower torso & outer upper arms/hands so the portrait frames
  // cleanly around the head and covered shoulders without awkward T-pose arms.
  float bottomFade = smoothstep(uFocusY - uFrameH * 0.66, uFocusY - uFrameH * 0.42, vWorldPos.y);
  float sideFade = smoothstep(0.245, 0.175, abs(vWorldPos.x));
  float alpha = base.a * (uIsTorso > 0.5 || treatAsCloth ? bottomFade * sideFade : 1.0);
  if (alpha < 0.01) discard;
  outColor = vec4(col, alpha);
}`;

/* Soft luminous studio backdrop halo drawn behind the bust (clip space). */
const SHADOW_VERT = `#version 300 es
layout(location=0) in vec2 aPos;
out vec2 vP;
void main() { vP = aPos; gl_Position = vec4(aPos, 0.0, 1.0); }`;
const SHADOW_FRAG = `#version 300 es
precision highp float;
in vec2 vP;
uniform float uAspect;
uniform float uNight;
out vec4 outColor;
void main() {
  vec2 p = vec2(vP.x * uAspect, vP.y);
  float halo = exp(-dot(p - vec2(0.0, 0.18), p - vec2(0.0, 0.18)) * 2.1);
  vec2 q = (p - vec2(0.0, -0.78)) / vec2(0.65, 0.22);
  float contact = exp(-dot(q, q) * 1.4);
  vec3 dayHalo = vec3(0.46, 0.62, 0.54);
  vec3 nightHalo = vec3(0.14, 0.25, 0.26);
  vec3 col = mix(dayHalo, nightHalo, uNight);
  float a = halo * mix(0.28, 0.22, uNight);
  vec3 outRgb = mix(col, vec3(0.01, 0.04, 0.04), contact * 0.45);
  outColor = vec4(outRgb, max(a, contact * 0.26));
}`;

/* ------------------------------------------------------------------ */
/* Engine                                                              */
/* ------------------------------------------------------------------ */

interface DrawItem {
  vao: WebGLVertexArrayObject;
  indexCount: number;
  indexType: number;
  nodeMatrix: Mat4;
  nodeName: string;
  morphNames: string[];
  morphTex: WebGLTexture | null;
  vertexCount: number;
  texture: WebGLTexture | null;
  baseColor: [number, number, number, number];
  roughness: number;
  alphaCutoff: number;
  transparent: boolean;
  doubleSided: boolean;
  kind: MaterialKind;
  isEye: boolean;
  eyeCenterL: [number, number, number];
  eyeCenterR: [number, number, number];
  eyeMidX: number;
  center: [number, number, number];
}

/**
 * Decoded-model cache: retry / companion switch back / StrictMode
 * remount must not re-download 2+ MB on metered data. One entry per
 * URL, shared promise so concurrent loads fetch once.
 */
const modelBufferCache = new Map<string, Promise<ArrayBuffer>>();

/**
 * Canvas ownership: two engines can briefly share one canvas
 * (StrictMode double-mount, companion switch mid-load). Only the
 * current owner may lose the shared WebGL context on dispose —
 * a superseded engine disposing used to kill the live engine's
 * context, which latched 3D into 2D until manual off→on.
 */
const canvasOwners = new WeakMap<HTMLCanvasElement, symbol>();

async function fetchModelBuffer(
  modelUrl: string,
  onProgress?: (fraction: number | null) => void,
): Promise<ArrayBuffer> {
  const cached = modelBufferCache.get(modelUrl);
  if (cached) {
    onProgress?.(1);
    return cached;
  }
  const load = (async (): Promise<ArrayBuffer> => {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(new Error('model load timeout')),
      20_000,
    );
    try {
      const response = await fetch(modelUrl, { signal: controller.signal });
      if (!response.ok) throw new Error(`model fetch ${response.status}`);
      const total = Number(response.headers.get('content-length')) || 0;
      let text: string;
      let bytes: Uint8Array | null = null;
      if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let received = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            received += value.byteLength;
            onProgress?.(total > 0 ? received / total : null);
          }
        }
        bytes = new Uint8Array(received);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.byteLength;
        }
        text = new TextDecoder().decode(bytes);
      } else {
        text = await response.text();
        onProgress?.(1);
      }
      if (!modelUrl.endsWith('.b64')) {
        return bytes
          ? (bytes.buffer as ArrayBuffer)
          : (new TextEncoder().encode(text).buffer as ArrayBuffer);
      }
      // Chunked base64 decode, yielding between slices so a 2.6 MB
      // decode never hitches the main thread in one long task.
      const clean = text.replace(/\s+/g, '');
      const binaryParts: string[] = [];
      const SLICE = 256 * 1024;
      for (let i = 0; i < clean.length; i += SLICE) {
        binaryParts.push(atob(clean.slice(i, i + SLICE)));
        if (i + SLICE < clean.length) {
          onProgress?.(0.9 + 0.1 * (i / clean.length));
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }
      const binary = binaryParts.join('');
      const out = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
      onProgress?.(1);
      return out.buffer as ArrayBuffer;
    } finally {
      clearTimeout(timeout);
    }
  })();
  modelBufferCache.set(modelUrl, load);
  // A failed load must not poison the cache: retry refetches.
  load.catch(() => {
    if (modelBufferCache.get(modelUrl) === load) {
      modelBufferCache.delete(modelUrl);
    }
  });
  return load;
}

export async function createAvatar3DEngine(
  options: Avatar3DEngineOptions,
): Promise<Avatar3DEngineHandle> {
  const { canvas } = options;
  const ownerToken = Symbol('avatar3d-engine');
  canvasOwners.set(canvas, ownerToken);
  let frame = options.initial;
  let disposed = false;
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    powerPreference: 'low-power',
  });
  if (!gl) throw new Error('WebGL2 unavailable');
  const glBuffers: WebGLBuffer[] = [];
  const glVaos: WebGLVertexArrayObject[] = [];
  const glTextures: WebGLTexture[] = [];
  const glShaders: WebGLShader[] = [];
  const glPrograms: WebGLProgram[] = [];
  let contextLost = false;
  const onWebglContextLost = (e: Event) => {
    e.preventDefault();
    if (disposed || contextLost) return;
    contextLost = true;
    if (options.onContextLost) options.onContextLost();
    else options.onSlowPerformance?.(999);
  };
  canvas.addEventListener('webglcontextlost', onWebglContextLost);
  const cleanupGpu = () => {
    for (const tex of glTextures) gl.deleteTexture(tex);
    for (const buf of glBuffers) gl.deleteBuffer(buf);
    for (const vao of glVaos) gl.deleteVertexArray(vao);
    for (const prog of glPrograms) gl.deleteProgram(prog);
    for (const sh of glShaders) gl.deleteShader(sh);
    glTextures.length = 0;
    glBuffers.length = 0;
    glVaos.length = 0;
    glPrograms.length = 0;
    glShaders.length = 0;
  };
  if (!gl.getExtension('EXT_color_buffer_float')) {
    // RGBA32F texelFetch sampling works without render-to-float in
    // WebGL2 core; extension absence is fine, kept as a probe only.
  }

  const compile = (type: number, src: string): WebGLShader => {
    const sh = gl.createShader(type)!;
    glShaders.push(sh);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error(`shader: ${gl.getShaderInfoLog(sh)}`);
    }
    return sh;
  };
  const program = gl.createProgram()!;
  glPrograms.push(program);
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERT));
  gl.attachShader(
    program,
    compile(gl.FRAGMENT_SHADER, AVATAR3D_FRAGMENT_SHADER),
  );
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`program: ${gl.getProgramInfoLog(program)}`);
  }
  const uni = (name: string) => gl.getUniformLocation(program, name);
  const uMvp = uni('uMvp'),
    uModel = uni('uModel'),
    uMorphTex = uni('uMorphTex');
  const uMorphCount = uni('uMorphCount'),
    uVertexCount = uni('uVertexCount');
  const uMap = uni('uMap'),
    uBaseColor = uni('uBaseColor'),
    uHasMap = uni('uHasMap');
  const uRoughness = uni('uRoughness'),
    uAlphaCutoff = uni('uAlphaCutoff');
  const uKind = uni('uKind'),
    uNight = uni('uNight'),
    uCamPos = uni('uCamPos');
  const uFocusY = uni('uFocusY'),
    uFrameH = uni('uFrameH');
  const uIsTorso = uni('uIsTorso'),
    uIsJoya = uni('uIsJoya');
  const uIsEye = uni('uIsEye'),
    uGaze = uni('uGaze');
  const uEyeCenterL = uni('uEyeCenterL'),
    uEyeCenterR = uni('uEyeCenterR');
  const uEyeMidX = uni('uEyeMidX');
  const shadowProgram = gl.createProgram()!;
  glPrograms.push(shadowProgram);
  gl.attachShader(shadowProgram, compile(gl.VERTEX_SHADER, SHADOW_VERT));
  gl.attachShader(shadowProgram, compile(gl.FRAGMENT_SHADER, SHADOW_FRAG));
  gl.linkProgram(shadowProgram);
  const uShadowAspect = gl.getUniformLocation(shadowProgram, 'uAspect');
  const uShadowNight = gl.getUniformLocation(shadowProgram, 'uNight');
  const shadowVao = gl.createVertexArray()!;
  glVaos.push(shadowVao);
  gl.bindVertexArray(shadowVao);
  const shadowBuf = gl.createBuffer();
  if (shadowBuf) glBuffers.push(shadowBuf);
  gl.bindBuffer(gl.ARRAY_BUFFER, shadowBuf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  const uWeights = gl.getUniformLocation(program, 'uMorphWeights[0]');

  /* ---- fetch + parse GLB ---- */
  // Models ship as .glb.b64 text (same posture as learning audio:
  // binary assets travel as base64 in this repo); decode to bytes.
  // A plain .glb URL still works for local preview builds. Progress,
  // 20 s timeout, chunked decode and the shared cache live in
  // fetchModelBuffer above.
  const buffer = await fetchModelBuffer(
    options.modelUrl,
    options.onLoadProgress,
  );
  const dv = new DataView(buffer);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB');
  const jsonLength = dv.getUint32(12, true);
  const gltf = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLength)),
  ) as Gltf;
  let bin = new ArrayBuffer(0);
  const binHeader = 20 + jsonLength;
  if (binHeader + 8 <= buffer.byteLength) {
    const binLength = dv.getUint32(binHeader, true);
    bin = buffer.slice(binHeader + 8, binHeader + 8 + binLength);
  }

  /* ---- textures ---- */
  const textureCache = new Map<number, WebGLTexture | null>();
  const loadTexture = async (
    texIndex: number,
  ): Promise<WebGLTexture | null> => {
    if (textureCache.has(texIndex)) return textureCache.get(texIndex) ?? null;
    const tex = gltf.textures?.[texIndex];
    const image = tex?.source != null ? gltf.images?.[tex.source] : undefined;
    let result: WebGLTexture | null = null;
    if (image?.bufferView != null) {
      const view = gltf.bufferViews[image.bufferView];
      const bytes = new Uint8Array(bin, view.byteOffset ?? 0, view.byteLength);
      const blob = new Blob([bytes.slice()], {
        type: image.mimeType ?? 'image/png',
      });
      const bitmap = await createImageBitmap(blob);
      result = gl.createTexture();
      if (result) glTextures.push(result);
      gl.bindTexture(gl.TEXTURE_2D, result);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.SRGB8_ALPHA8,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        bitmap,
      );
      gl.generateMipmap(gl.TEXTURE_2D);
      // Anisotropic filtering keeps cloth weave / hair texture from
      // smearing at grazing angles on the shoulders and hair fall.
      const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
      if (aniso) {
        gl.texParameterf(
          gl.TEXTURE_2D,
          aniso.TEXTURE_MAX_ANISOTROPY_EXT,
          Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)),
        );
      }
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        gl.LINEAR_MIPMAP_LINEAR,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      bitmap.close();
    }
    textureCache.set(texIndex, result);
    return result;
  };

  /* ---- build draw items ---- */
  const items: DrawItem[] = [];
  const bounds = {
    min: [Infinity, Infinity, Infinity],
    max: [-Infinity, -Infinity, -Infinity],
  };
  const dummyTex = gl.createTexture();
  if (dummyTex) glTextures.push(dummyTex);
  gl.bindTexture(gl.TEXTURE_2D, dummyTex);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA32F,
    1,
    1,
    0,
    gl.RGBA,
    gl.FLOAT,
    new Float32Array(4),
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  const isJoyaModel = options.modelUrl.toLowerCase().includes('joya');
  const visit = async (nodeIndex: number, parent: Mat4): Promise<void> => {
    const node = gltf.nodes[nodeIndex];
    // Omit Joy's broken triangular sleeve cap fins; the torso shader fills
    // smooth rounded polo shoulders in matching forest-green cotton.
    if (node.name === 'joy-sleeve-L' || node.name === 'joy-sleeve-R') return;
    const local = node.matrix
      ? new Float32Array(node.matrix)
      : matTRS(
          node.translation ?? [0, 0, 0],
          node.rotation ?? [0, 0, 0, 1],
          node.scale ?? [1, 1, 1],
        );
    const world = matMul(parent, local);
    if (node.mesh != null) {
      const mesh = gltf.meshes[node.mesh];
      const targetNames = (mesh.extras?.targetNames ?? []).map(
        normalizeMorphName,
      );
      for (const prim of mesh.primitives) {
        if ((prim.mode ?? 4) !== 4) continue;
        const pos = readAccessor(
          gltf,
          bin,
          prim.attributes.POSITION,
        ) as Float32Array;
        const vertexCount = pos.length / 3;
        const normal =
          prim.attributes.NORMAL != null
            ? (readAccessor(gltf, bin, prim.attributes.NORMAL) as Float32Array)
            : new Float32Array(vertexCount * 3).fill(0);
        const uv =
          prim.attributes.TEXCOORD_0 != null
            ? (readAccessor(
                gltf,
                bin,
                prim.attributes.TEXCOORD_0,
              ) as Float32Array)
            : new Float32Array(vertexCount * 2);
        const indices =
          prim.indices != null
            ? (readAccessor(gltf, bin, prim.indices) as Uint32Array)
            : Uint32Array.from({ length: vertexCount }, (_, i) => i);
        // bounds in world space (approx: transform corners of local bbox)
        const center: [number, number, number] = [0, 0, 0];
        for (let i = 0; i < vertexCount; i += 1) {
          const x = pos[i * 3],
            y = pos[i * 3 + 1],
            z = pos[i * 3 + 2];
          const wx = world[0] * x + world[4] * y + world[8] * z + world[12];
          const wy = world[1] * x + world[5] * y + world[9] * z + world[13];
          const wz = world[2] * x + world[6] * y + world[10] * z + world[14];
          center[0] += wx;
          center[1] += wy;
          center[2] += wz;
          bounds.min[0] = Math.min(bounds.min[0], wx);
          bounds.min[1] = Math.min(bounds.min[1], wy);
          bounds.min[2] = Math.min(bounds.min[2], wz);
          bounds.max[0] = Math.max(bounds.max[0], wx);
          bounds.max[1] = Math.max(bounds.max[1], wy);
          bounds.max[2] = Math.max(bounds.max[2], wz);
        }
        center[0] /= vertexCount;
        center[1] /= vertexCount;
        center[2] /= vertexCount;

        const vao = gl.createVertexArray()!;
        glVaos.push(vao);
        gl.bindVertexArray(vao);
        const bindAttr = (loc: number, data: Float32Array, comps: number) => {
          const buf = gl.createBuffer();
          if (buf) glBuffers.push(buf);
          gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, comps, gl.FLOAT, false, 0, 0);
        };
        bindAttr(0, pos, 3);
        bindAttr(1, normal, 3);
        bindAttr(2, uv, 2);
        const ibo = gl.createBuffer();
        if (ibo) glBuffers.push(ibo);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
        gl.bindVertexArray(null);

        // morph deltas → RGBA32F texture (width=verts, height=morphs)
        const morphNames = (prim.targets ?? [])
          .map((_, i) => targetNames[i] ?? `morph${i}`)
          .slice(0, MAX_MORPHS);
        let morphTex: WebGLTexture | null = null;
        if (morphNames.length > 0) {
          const data = new Float32Array(vertexCount * morphNames.length * 4);
          morphNames.forEach((_, mi) => {
            const target = prim.targets![mi];
            if (target.POSITION == null) return;
            const delta = readAccessor(
              gltf,
              bin,
              target.POSITION,
            ) as Float32Array;
            for (let v = 0; v < vertexCount; v += 1) {
              const o = (mi * vertexCount + v) * 4;
              data[o] = delta[v * 3];
              data[o + 1] = delta[v * 3 + 1];
              data[o + 2] = delta[v * 3 + 2];
            }
          });
          morphTex = gl.createTexture();
          if (morphTex) glTextures.push(morphTex);
          gl.bindTexture(gl.TEXTURE_2D, morphTex);
          gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA32F,
            vertexCount,
            morphNames.length,
            0,
            gl.RGBA,
            gl.FLOAT,
            data,
          );
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        }

        const material =
          prim.material != null ? gltf.materials?.[prim.material] : undefined;
        const pbr = material?.pbrMetallicRoughness;
        const base = pbr?.baseColorFactor ?? [1, 1, 1, 1];
        const texture = pbr?.baseColorTexture
          ? await loadTexture(pbr.baseColorTexture.index)
          : null;
        const name = `${node.name ?? ''} ${mesh.name ?? ''} ${material?.name ?? ''}`;
        const kind = materialKind(name);
        const isEye = kind === 'eye';
        // Both eyeballs share one mesh: split local verts at mid-X so
        // the vertex shader can rotate each eye around its own centre
        // (rotating the pair around their midpoint slid them sideways).
        let eyeCenterL: [number, number, number] = [0, 0, 0];
        let eyeCenterR: [number, number, number] = [0, 0, 0];
        let eyeMidX = 0;
        if (isEye) {
          let minX = Infinity,
            maxX = -Infinity;
          for (let i = 0; i < vertexCount; i += 1) {
            minX = Math.min(minX, pos[i * 3]);
            maxX = Math.max(maxX, pos[i * 3]);
          }
          eyeMidX = (minX + maxX) / 2;
          const sums = { l: [0, 0, 0, 0], r: [0, 0, 0, 0] };
          for (let i = 0; i < vertexCount; i += 1) {
            const side = pos[i * 3] < eyeMidX ? sums.l : sums.r;
            side[0] += pos[i * 3];
            side[1] += pos[i * 3 + 1];
            side[2] += pos[i * 3 + 2];
            side[3] += 1;
          }
          const avg = (v: number[]): [number, number, number] => [
            v[0] / Math.max(v[3], 1),
            v[1] / Math.max(v[3], 1),
            v[2] / Math.max(v[3], 1),
          ];
          eyeCenterL = avg(sums.l);
          eyeCenterR = avg(sums.r);
        }
        items.push({
          vao,
          indexCount: indices.length,
          indexType: gl.UNSIGNED_INT,
          nodeMatrix: world,
          nodeName: node.name ?? '',
          morphNames,
          morphTex,
          vertexCount,
          texture,
          baseColor: [base[0], base[1], base[2], base[3] ?? 1],
          roughness: pbr?.roughnessFactor ?? 0.75,
          alphaCutoff:
            material?.alphaMode === 'MASK' ? (material.alphaCutoff ?? 0.5) : 0,
          transparent: material?.alphaMode === 'BLEND',
          doubleSided: Boolean(material?.doubleSided),
          kind,
          isEye,
          eyeCenterL,
          eyeCenterR,
          eyeMidX,
          center,
        });
      }
    }
    for (const child of node.children ?? []) await visit(child, world);
  };
  const sceneNodes = gltf.scenes[gltf.scene ?? 0]?.nodes ?? [];
  for (const n of sceneNodes) await visit(n, matIdentity());
  if (items.length === 0) throw new Error('model has no drawable meshes');
  // opaque first, transparent (hair tips, lashes) last
  items.sort((a, b) => Number(a.transparent) - Number(b.transparent));

  const modelHeight = bounds.max[1] - bounds.min[1];
  const frameSpec = gltf.extras?.companionFrame;
  const specHeight = frameSpec?.height ?? Math.min(modelHeight * 0.72, 0.6);
  const focusY = frameSpec?.focusY ?? bounds.max[1] - specHeight * 0.36;
  // Closer portrait framing keeps face, hair, and covered shoulders calm
  // and balanced on both phone and desktop without exposing wide T-pose arms.
  const frameHeight = specHeight * 0.72;
  const centerX = (bounds.min[0] + bounds.max[0]) / 2;
  const centerZ = (bounds.min[2] + bounds.max[2]) / 2;

  /* ---- animation state ---- */
  const currentWeights = new Map<string, number>();
  let currentShape: MouthShape = 'closed';
  let blinkStartedAt = -1;
  let nextBlinkAt = performance.now() + 1300;
  let pendingDouble = false;
  let gaze = { x: 0, y: 0 };
  let gazeGoal = { x: 0, y: 0 };
  let nextGazeAt = 0;
  let visible = true;
  let raf = 0;
  let lastT = performance.now();
  const startedAt = performance.now();
  let slowCount = 0;
  let slowTotal = 0;
  let watchdogFired = false;
  let readyFired = false;
  let sequenceCache: {
    text: string;
    seq: ReturnType<typeof visemeSequence>;
  } | null = null;
  // Lip-sync audio gating: amplitudeSeen latches per utterance once a
  // real level arrives; lastProgress* detects a frozen (paused) clock.
  let amplitudeSeen = false;
  let lastSpokenText: string | undefined;
  let lastProgressValue: number | null = null;
  let lastProgressChangeAt = 0;
  let smoothedAmount = 0;
  let nightLevel = frame.darkTheme ? 1 : 0;
  const KIND_ID: Record<MaterialKind, number> = {
    other: 0,
    skin: 1,
    eye: 2,
    hair: 3,
    cloth: 4,
    teeth: 5,
  };

  const intersection = new IntersectionObserver(
    (entries) => {
      visible = entries[0]?.isIntersecting ?? true;
    },
    { threshold: 0.02 },
  );
  intersection.observe(canvas);

  /**
   * Mouth shape + whether audio is actually playing this frame.
   * Silent speaking state (before start, paused, muted) = closed.
   */
  const mouthForFrame = (
    now: number,
  ): {
    shape: MouthShape;
    shapeWeights?: Partial<Record<MouthShape, number>>;
    audioActive: boolean;
  } => {
    if (frame.state !== 'speaking')
      return { shape: 'closed', audioActive: false };
    const amplitude = frame.mouthRef.current ?? 0;
    if (amplitude >= 0.06) amplitudeSeen = true;
    let progress = frame.progressRef?.current ?? null;
    const durationMs =
      frame.speechDurationMs ??
      (frame.spokenText
        ? estimateSpeechMs(frame.spokenText, frame.language)
        : undefined);
    if (progress == null && frame.speechStartedAt != null && durationMs) {
      progress = (now - frame.speechStartedAt) / Math.max(durationMs, 1);
    }
    if (progress != null && progress !== lastProgressValue) {
      lastProgressValue = progress;
      lastProgressChangeAt = now;
    }
    const clockAdvancing =
      progress != null &&
      progress > 0 &&
      progress < 1 &&
      now - lastProgressChangeAt < 600;
    const audioActive = amplitude >= 0.035 || clockAdvancing;
    // Trusted amplitude path reporting silence (pause/mute/gap), or no
    // audio signal at all yet: lips stay shut whatever the timeline says.
    if ((amplitudeSeen && amplitude < 0.035) || !audioActive) {
      return { shape: 'closed', audioActive };
    }
    if (frame.spokenText) {
      if (!sequenceCache || sequenceCache.text !== frame.spokenText) {
        sequenceCache = {
          text: frame.spokenText,
          seq: visemeSequence(frame.spokenText),
        };
      }
      if (progress != null) {
        const blend = visemeBlendAtProgress(
          sequenceCache.seq,
          Math.min(progress, 1),
          durationMs,
        );
        return { shape: blend.shape, shapeWeights: blend.weights, audioActive };
      }
    }
    return { shape: amplitudeViseme(amplitude), audioActive };
  };

  const render = (now: number) => {
    const cssW = canvas.clientWidth || 360;
    const cssH = canvas.clientHeight || 450;
    const dpr = Math.min(window.devicePixelRatio || 1, dprCapFor(cssW, cssH));
    const w = Math.max(2, Math.round(cssW * dpr));
    const h = Math.max(2, Math.round(cssH * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    // Contact shadow + halo behind the bust, then the model over it.
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(shadowProgram);
    gl.uniform1f(uShadowAspect, w / h);
    gl.uniform1f(uShadowNight, nightLevel);
    gl.bindVertexArray(shadowVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);

    const still = frame.reducedMotion;
    const t = now / 1000;
    const mode = faceModeOf({
      expression: frame.expression,
      guideMode: frame.guideMode,
      speaking: frame.state === 'speaking' && !frame.paused,
      listening: frame.listening,
      thinking: frame.thinking,
      interrupted: frame.interrupted,
      expressionState: frame.expressionState,
    });
    // Guided practice uses a slow calm 4-in / 6-out breath cycle (10s);
    // idle/speaking uses a natural 5.2s resting breath.
    const breathPeriod = mode === 'speaking-guide' ? 10.0 : 5.2;
    const breathPhase = (t % breathPeriod) / breathPeriod;
    const breathe = still
      ? 0
      : mode === 'speaking-guide'
        ? breathPhase < 0.4
          ? -Math.cos((breathPhase / 0.4) * Math.PI)
          : Math.cos(((breathPhase - 0.4) / 0.6) * Math.PI)
        : Math.sin(t * ((2 * Math.PI) / 5.2));
    // Chest rises slightly ahead of the head (natural wave, not a rigid block).
    const chestBreathe = still
      ? 0
      : mode === 'speaking-guide'
        ? Math.sin(((t + 0.45) / 10.0) * Math.PI * 2) * 1.15
        : Math.sin((t + 0.35) * ((2 * Math.PI) / 5.2));
    // Idle motion amplitudes ~1.6x the first build (yaw was ±0.75°,
    // breath 1.6 mm — read as still at phone size), mode-scaled so
    // concerned/guide stays calmer than listening. Reduced motion
    // (`still`) zeroes every term below.
    const motionScale =
      mode === 'concerned' || mode === 'speaking-guide'
        ? 0.6
        : mode === 'listening'
          ? 1.15
          : 1;
    // Occasional listening nod: slow gate so it is not metronomic.
    const nodGate = Math.max(0, Math.sin(t * 0.42)) ** 3;
    const listenNod =
      !still && mode === 'listening'
        ? Math.max(0, Math.sin(t * 1.7)) * 0.026 * nodGate
        : 0;
    // Small emphasis nod driven by the live mouth envelope, so head
    // motion is tied to the voice instead of a free-running timer.
    const speakNod =
      !still &&
      (mode === 'speaking' || mode === 'speaking-guide') &&
      !frame.paused
        ? smoothedAmount *
          (mode === 'speaking-guide' ? 0.012 : 0.018) *
          (0.5 + 0.5 * Math.sin(t * 5.8))
        : 0;
    const tilt =
      mode === 'concerned' || mode === 'speaking-guide'
        ? 0.04
        : mode === 'listening'
          ? 0.032
          : mode === 'thinking'
            ? -0.035
            : mode === 'offline-error'
              ? 0.015
              : 0.012;
    const headRotY = still
      ? 0
      : gaze.x * 0.15 + Math.sin(t * 0.37) * 0.021 * motionScale;
    const headRotX = still
      ? 0
      : -gaze.y * 0.06 +
        breathe * 0.008 * motionScale +
        listenNod +
        speakNod +
        (mode === 'thinking' ? 0.03 : 0);
    // Slow sway (~0.07 Hz) layered on the mode tilt.
    const headRotZ = still
      ? 0
      : Math.sin(t * 0.23) * tilt +
        Math.sin(t * 0.44) * 0.01 * motionScale +
        tilt * 0.4;

    // Rotate the whole bust around the neck pivot (focus point).
    const pivotY = focusY - frameHeight * 0.32;
    const group = matMul(
      matTranslate(centerX, pivotY + breathe * 0.0026 * motionScale, centerZ),
      matMul(
        matRotateY(headRotY),
        matMul(
          matRotateX(headRotX),
          matMul(
            matRotateZ(headRotZ),
            matTranslate(-centerX, -pivotY, -centerZ),
          ),
        ),
      ),
    );
    const aspect = w / h;
    const fov = 0.5; // ~28.6°
    // Width-aware: narrow canvases zoom out so shoulders/hair are
    // not side-cropped; the focus drops a little with the zoom so
    // the face stays in the upper third instead of centring low.
    const effFrameHeight = frameHeightForAspect(frameHeight, aspect);
    const dist = effFrameHeight / 2 / Math.tan(fov / 2);
    const camPos: [number, number, number] = [
      centerX,
      focusY + frameHeight * 0.03 - (effFrameHeight - frameHeight) * 0.22,
      centerZ + dist,
    ];
    const view = matTranslate(-camPos[0], -camPos[1], -camPos[2]);
    const proj = matPerspective(fov, aspect, 0.05, 50);
    const viewProj = matMul(proj, view);

    gl.useProgram(program);
    gl.uniform3f(uCamPos, camPos[0], camPos[1], camPos[2]);
    gl.uniform1f(uNight, nightLevel);
    gl.uniform1f(uFocusY, focusY);
    gl.uniform1f(uFrameH, frameHeight);
    gl.uniform1f(uIsJoya, isJoyaModel ? 1 : 0);

    for (const item of items) {
      gl.uniform1f(
        uIsTorso,
        item.nodeName.toLowerCase().includes('torso') ? 1 : 0,
      );
      let model = matMul(group, item.nodeMatrix);
      if (item.kind === 'teeth') {
        const jaw = currentWeights.get('jawOpen') ?? 0;
        if (jaw > 0.01) {
          model = matMul(matTranslate(0, -jaw * 0.016, jaw * 0.004), model);
        }
      }
      if (
        !still &&
        (item.kind === 'cloth' || item.nodeName.includes('torso'))
      ) {
        // Shoulders/chest rise ahead of the head with the breath,
        // instead of the whole bust bobbing as one rigid block.
        model = matMul(
          matTranslate(0, chestBreathe * 0.0045 * motionScale, 0),
          model,
        );
      }
      if (item.nodeName.toLowerCase().includes('torso')) {
        // Tuck torso up 3mm and slightly back to close the head/neck seam.
        model = matMul(matTranslate(0, 0.003, -0.001), model);
      }
      // Gaze rotates each eyeball in the vertex shader (see uIsEye).
      gl.uniform1f(uIsEye, item.isEye && !still ? 1 : 0);
      gl.uniform2f(uGaze, gaze.x, gaze.y);
      gl.uniform3f(uEyeCenterL, ...item.eyeCenterL);
      gl.uniform3f(uEyeCenterR, ...item.eyeCenterR);
      gl.uniform1f(uEyeMidX, item.eyeMidX);
      gl.uniformMatrix4fv(uModel, false, model);
      gl.uniformMatrix4fv(uMvp, false, matMul(viewProj, model));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, item.texture);
      gl.uniform1i(uMap, 0);
      gl.uniform1f(uHasMap, item.texture ? 1 : 0);
      gl.uniform4f(uBaseColor, ...item.baseColor);
      gl.uniform1f(uRoughness, item.roughness);
      gl.uniform1f(uAlphaCutoff, item.alphaCutoff);
      gl.uniform1i(uKind, KIND_ID[item.kind]);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, item.morphTex ?? dummyTex);
      gl.uniform1i(uMorphTex, 1);
      gl.uniform1i(uMorphCount, item.morphNames.length);
      gl.uniform1i(uVertexCount, item.vertexCount);
      const weights = new Float32Array(MAX_MORPHS);
      item.morphNames.forEach((name, i) => {
        weights[i] = currentWeights.get(name) ?? 0;
      });
      gl.uniform1fv(uWeights, weights);
      if (item.doubleSided) gl.disable(gl.CULL_FACE);
      else {
        gl.enable(gl.CULL_FACE);
        gl.cullFace(gl.BACK);
      }
      if (item.transparent) gl.depthMask(false);
      gl.bindVertexArray(item.vao);
      gl.drawElements(gl.TRIANGLES, item.indexCount, item.indexType, 0);
      gl.bindVertexArray(null);
      gl.depthMask(true);
    }
  };

  const tick = () => {
    if (disposed || contextLost) return;
    raf = requestAnimationFrame(tick);
    const now = performance.now();
    const dtMs = Math.min(now - lastT, 100);
    lastT = now;
    if (!visible || document.hidden) return;
    if (!watchdogFired && !options.disableWatchdog && now - startedAt > 4000) {
      slowCount += 1;
      slowTotal += dtMs;
      if (slowCount >= 90) {
        const avg = slowTotal / slowCount;
        slowCount = 0;
        slowTotal = 0;
        if (avg > 50) {
          watchdogFired = true;
          options.onSlowPerformance?.(avg);
        }
      }
    }
    const dt = dtMs / 1000;
    const still = frame.reducedMotion;
    const targetNight = frame.darkTheme ? 1 : 0;
    nightLevel += (targetNight - nightLevel) * (1 - Math.exp(-dt * 4));

    /* Mouth: shape from viseme timeline, amount from live amplitude,
       gated on audio actually playing; envelope attack/release. */
    if (frame.spokenText !== lastSpokenText) {
      lastSpokenText = frame.spokenText;
      amplitudeSeen = false;
      lastProgressValue = null;
    }
    if (frame.state !== 'speaking' || frame.paused) amplitudeSeen = false;
    const speaking = frame.state === 'speaking' && !frame.paused;
    const { shape, shapeWeights, audioActive } = frame.paused
      ? {
          shape: 'closed' as MouthShape,
          shapeWeights: undefined,
          audioActive: false,
        }
      : mouthForFrame(now);
    if (shape !== currentShape) {
      currentShape = shape;
      canvas.dataset.currentShape = shape;
      options.onShapeChange?.(shape);
      // People blink at phrase boundaries: a closure after speech
      // pulls the next blink closer (never during reduced motion).
      if (
        shape === 'closed' &&
        speaking &&
        !still &&
        blinkStartedAt < 0 &&
        nextBlinkAt - now > 700
      ) {
        nextBlinkAt = now + 250 + Math.random() * 350;
      }
    }
    const targetAmount =
      amplitudeToAmount(frame.mouthRef.current ?? 0, speaking, {
        amplitudeSeen,
        audioActive,
      }) *
      // ff/ch/ee cannot gape: on synthetic-amplitude routes (device /
      // cross-origin TTS) this keeps amount agreeing with the shape;
      // closures stay firm via the PP recipe regardless.
      (shape === 'closed' ? 1 : shapeAmountFactor(shape)) *
      (still ? 0.35 : 1);
    smoothedAmount = mouthEnvelope(smoothedAmount, targetAmount, dtMs);
    const mode = faceModeOf({
      expression: frame.expression,
      guideMode: frame.guideMode,
      speaking,
      listening: frame.listening,
      thinking: frame.thinking,
      interrupted: frame.interrupted,
      expressionState: frame.expressionState,
    });
    const targets = new Map<string, number>(
      Object.entries(
        composeFaceTargets({
          expression: frame.expression,
          guideMode: frame.guideMode,
          mode,
          shape,
          shapeWeights,
          amount: smoothedAmount,
          speaking,
        }),
      ),
    );

    /* blink */
    let blink = options.freezePose?.blink ?? 0;
    if (!still && options.freezePose?.blink == null) {
      if (blinkStartedAt < 0 && now >= nextBlinkAt) {
        blinkStartedAt = now;
        pendingDouble = !pendingDouble && Math.random() < 0.18;
      }
      if (blinkStartedAt >= 0) {
        blink = blinkWeight(now - blinkStartedAt);
        if (now - blinkStartedAt > 340) {
          blinkStartedAt = -1;
          nextBlinkAt =
            now +
            nextBlinkDelayMs(Math.random, pendingDouble) *
              (speaking ? 1.35 : 1);
          pendingDouble = false;
        }
      }
    }
    targets.set('eyeBlinkLeft', blink);
    targets.set('eyeBlinkRight', blink);
    targets.set('eyeBlink', blink);

    /* gaze saccades + dwell */
    if (options.freezePose?.gazeX != null) {
      gaze = { x: options.freezePose.gazeX, y: options.freezePose.gazeY ?? 0 };
    } else if (!still && now >= nextGazeAt) {
      gazeGoal = gazeGoalFor(mode, Math.random);
      // Listening holds eye contact longer; thinking dwells away.
      nextGazeAt =
        now + (mode === 'listening' ? 1600 : 900) + Math.random() * 2200;
    }
    if (!still && options.freezePose?.gazeX == null) {
      // Saccades are fast jumps, then gentle micro-drift while dwelling
      // so eyes never read as dead pixels between jumps.
      const k = 1 - Math.exp(-dt * 26);
      const tSec = now / 1000;
      const microX = Math.sin(tSec * 1.13) * 0.022;
      const microY = Math.cos(tSec * 0.87) * 0.016;
      gaze = {
        x: gaze.x + (gazeGoal.x + microX - gaze.x) * k,
        y: gaze.y + (gazeGoal.y + microY - gaze.y) * k,
      };
    }

    /* crossfade weights: fast attack for mouth, slower for face */
    const allNames = new Set<string>([
      ...targets.keys(),
      ...currentWeights.keys(),
    ]);
    for (const name of allNames) {
      const target = targets.get(name) ?? 0;
      const current = currentWeights.get(name) ?? 0;
      const rate = morphCrossfadeRate(name, target, current);
      const next =
        still && !MOUTH_MORPHS.test(name)
          ? target
          : current + (target - current) * (1 - Math.exp(-dt * rate));
      currentWeights.set(name, Math.abs(next) < 0.001 ? 0 : next);
    }

    render(now);
    if (!readyFired) {
      readyFired = true;
      options.onReady?.();
    }
  };
  canvas.dataset.currentShape = 'closed';
  raf = requestAnimationFrame(tick);

  return {
    setFrameState(state) {
      frame = state;
    },
    morphWeights() {
      return Object.fromEntries(currentWeights);
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      intersection.disconnect();
      canvas.removeEventListener('webglcontextlost', onWebglContextLost);
      if (!contextLost) cleanupGpu();
      // Only the canvas's current owner may lose the shared context;
      // a superseded engine must not kill its successor (race fix).
      if (canvasOwners.get(canvas) === ownerToken) {
        canvasOwners.delete(canvas);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
    },
  };
}
