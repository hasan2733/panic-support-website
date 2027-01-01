/**
 * lipSync — shared viseme timeline for Avatar2D (2.5D plates) and
 * Avatar3D (morph rig), so both renderers move the same mouth.
 *
 * Shapes (7): closed (ম/ব/প, m/b/p lip closure), ff (ফ/ভ, f/v
 * teeth-on-lip), ch (শ/ষ/স/চ/ছ/জ/ঝ, sh/ch/jh/s hiss), ee (ই/এ, i/e
 * spread), oo (উ/ও, u/o rounded), open (অ, schwa-ish), wide (আ, a).
 * 2D maps ff/ch/wide onto its existing plates; 3D has a distinct
 * morph recipe per shape (avatar3dEngine.visemeMorphWeights).
 *
 * Bengali is segmented by orthographic syllable: a consonant cluster
 * plus its matra (or inherent vowel) is ONE segment whose shape is
 * the vowel's — কি goes straight to ee instead of opening wide on ক
 * first (the old per-character defect). A brief onset segment is
 * emitted only where the lips visibly do something before the vowel:
 * closure (ম/ব/প), ff (ফ/ভ) or ch (শ/স/চ…).
 *
 * Timing honesty: this is still viseme-lite over character/syllable
 * weights, positioned by the real playback clock (progressRef) or an
 * estimated duration — not phoneme forced alignment. Selector-level
 * drift (quantisation + anticipation) is measured in tests; real
 * mouth-vs-audio drift needs device/forced-alignment measurement and
 * is NOT claimed here. See docs/companion-3d-avatar.md.
 */
import type { CompanionLang } from './companionTypes';

export type MouthShape = 'open' | 'wide' | 'oo' | 'ee' | 'ff' | 'ch' | 'closed';

export interface VisemeSegment {
  shape: MouthShape;
  /** Relative duration weight (1 ≈ one short syllable beat). */
  weight: number;
}

/** Mouth leads the sound slightly, as real articulation does. */
export const LIP_SYNC_ANTICIPATION_MS = 30;
/** Shapes shorter than this are merged into a neighbour (no flicker). */
export const LIP_SYNC_MIN_HOLD_MS = 55;
/** Coarticulation window before a boundary: next shape pre-forms. */
export const LIP_SYNC_COARTICULATION_MS = 60;

/* ------------------------------------------------------------------ */
/* Bengali syllable segmentation                                       */
/* ------------------------------------------------------------------ */

const BN_INDEPENDENT_VOWEL: Record<string, MouthShape> = {
  অ: 'open',
  আ: 'wide',
  ই: 'ee',
  ঈ: 'ee',
  উ: 'oo',
  ঊ: 'oo',
  ঋ: 'ee',
  এ: 'ee',
  ঐ: 'ee',
  ও: 'oo',
  ঔ: 'oo',
};

const BN_MATRA: Record<string, MouthShape> = {
  'া': 'wide',
  'ি': 'ee',
  'ী': 'ee',
  'ু': 'oo',
  'ূ': 'oo',
  'ৃ': 'ee',
  'ে': 'ee',
  'ৈ': 'ee',
  'ো': 'oo',
  'ৌ': 'oo',
};

const BN_CLOSURE = 'মবপ'; // lips fully meet
const BN_FF = 'ফভ'; // teeth on lower lip
const BN_CH = 'শষসচছজঝ'; // hiss / affricate
const BN_CONSONANTS = 'কখগঘঙচছজঝঞটঠডঢণতথদধনপফবভমযরলশষসহড়ঢ়য়';
const BN_VIRAMA = '্';
const BN_NUKTA = '়';
const BN_SIGNS = 'ংঃঁ'; // anusvara / visarga / chandrabindu: nasal hold

const isBnConsonant = (ch: string): boolean =>
  BN_CONSONANTS.includes(ch) || ch === 'ড়' || ch === 'ঢ়' || ch === 'য়';

/** Visible lip onset before the vowel, or null for neutral onsets. */
function bnOnsetShape(consonant: string): MouthShape | null {
  if (BN_CLOSURE.includes(consonant)) return 'closed';
  if (BN_FF.includes(consonant)) return 'ff';
  if (BN_CH.includes(consonant)) return 'ch';
  return null;
}

/* ------------------------------------------------------------------ */
/* Latin / Roman Bangla                                                */
/* ------------------------------------------------------------------ */

const LATIN_VOWEL_DIGRAPHS: Record<string, [MouthShape, number][]> = {
  oo: [['oo', 1.1]],
  ou: [
    ['open', 0.6],
    ['oo', 0.6],
  ],
  ow: [
    ['open', 0.6],
    ['oo', 0.6],
  ],
  ew: [['oo', 1.1]],
  ue: [['oo', 1.1]],
  oi: [
    ['open', 0.7],
    ['ee', 0.5],
  ],
  oy: [
    ['open', 0.7],
    ['ee', 0.5],
  ],
  ai: [
    ['open', 0.7],
    ['ee', 0.5],
  ],
  ay: [['ee', 1.1]],
  ee: [['ee', 1.1]],
  ea: [['ee', 1.1]],
  ie: [['ee', 1.1]],
  ey: [['ee', 1.1]],
  ei: [['ee', 1.1]],
  aa: [['wide', 1.1]],
};

const LATIN_ONSET_DIGRAPHS: Record<string, MouthShape> = {
  sh: 'ch',
  ch: 'ch',
  jh: 'ch',
  zh: 'ch',
  ph: 'ff', // EN ph = f; Roman ph = ফ — both teeth-on-lip
  bh: 'ff', // Roman ভ
  // kh/gh/th/dh are aspirated neutral onsets: the vowel carries them.
};

function latinVowelShape(ch: string): MouthShape | null {
  if (ch === 'a') return 'wide';
  if ('iey'.includes(ch)) return 'ee';
  if ('ouw'.includes(ch)) return 'oo';
  return null;
}

/** Visible lip onset for a Latin consonant, or null when neutral. */
function latinOnsetShape(ch: string): MouthShape | null {
  if ('mbp'.includes(ch)) return 'closed';
  if ('fv'.includes(ch)) return 'ff';
  if ('szjc'.includes(ch)) return 'ch';
  return null; // k g t d n l r h q x … — vowel carries the shape
}

const DIGIT_SHAPES: MouthShape[] = [
  'ee',
  'oo',
  'oo',
  'ee',
  'oo',
  'ee',
  'ee',
  'ee',
  'ee',
  'ee',
];
const digitShape = (ch: string): MouthShape | undefined => {
  const idx = '0123456789০১২৩৪৫৬৭৮৯'.indexOf(ch);
  return idx < 0 ? undefined : DIGIT_SHAPES[idx % 10];
};

const WORD_BOUNDARY = /[\s.,;:!?…।॥'"()[\]{}—–-]/;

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
    const next = chars[i + 1];
    const pair = ch + (next ?? '');

    const digit = digitShape(ch);
    if (digit) {
      // Digits get spoken-name segments (999 must not compress away).
      push(digit, 1.2);
      continue;
    }

    /* ---- Bengali ---- */
    if (BN_INDEPENDENT_VOWEL[ch]) {
      push(BN_INDEPENDENT_VOWEL[ch], 1);
      continue;
    }
    if (isBnConsonant(ch)) {
      // One orthographic syllable: consonant cluster (C virama C…)
      // + optional matra / signs. The vowel shape is the segment;
      // a lip-visible onset (closure/ff/ch) gets a brief lead-in.
      let j = i;
      let lastConsonant = ch;
      // Consume cluster: consonant (virama consonant)* nukta?
      for (;;) {
        if (chars[j + 1] === BN_NUKTA) j += 1;
        if (chars[j + 1] === BN_VIRAMA && isBnConsonant(chars[j + 2] ?? '')) {
          j += 2;
          lastConsonant = chars[j];
          continue;
        }
        break;
      }
      const after = chars[j + 1];
      const matra = after ? BN_MATRA[after] : undefined;
      const halantFinal = after === BN_VIRAMA; // explicit coda, e.g. মন্‌
      const wordFinal =
        after === undefined || WORD_BOUNDARY.test(after) || halantFinal;
      // Cluster onset: the first consonant is what the lips do
      // first (স্ত্রী starts with the স hiss), else the last.
      const onset = bnOnsetShape(ch) ?? bnOnsetShape(lastConsonant);
      if (matra) {
        if (onset) push(onset, 0.4);
        push(matra, 1);
        i = j + 1;
      } else if (wordFinal) {
        // Bare final consonant: inherent vowel is deleted in speech
        // (মন, ভাল্) — a coda, not an open vowel.
        push(onset ?? 'closed', 0.45);
        i = halantFinal ? j + 1 : j;
      } else {
        // Medial bare consonant carries its inherent অ.
        if (onset) push(onset, 0.4);
        push('open', 0.9);
        i = j;
      }
      continue;
    }
    if (BN_MATRA[ch]) {
      // Stray matra (malformed text): still shape the vowel.
      push(BN_MATRA[ch], 1);
      continue;
    }
    if (BN_SIGNS.includes(ch)) {
      push('closed', 0.45); // nasalised hold
      continue;
    }
    if (ch === BN_VIRAMA || ch === BN_NUKTA) continue; // handled above
    if (ch === '।' || ch === '॥') {
      push('closed', 1.6); // danda: sentence pause
      continue;
    }

    /* ---- Latin / Roman Bangla ---- */
    if (/^[a-z]{2}$/.test(pair)) {
      const glide = LATIN_VOWEL_DIGRAPHS[pair];
      if (glide) {
        for (const [shape, weight] of glide) push(shape, weight);
        i += 1;
        continue;
      }
      const onsetDigraph = LATIN_ONSET_DIGRAPHS[pair];
      if (onsetDigraph) {
        push(onsetDigraph, 0.45);
        i += 1;
        continue;
      }
      if ('khghthdh'.includes(pair) && pair[1] === 'h') {
        i += 1; // aspirated neutral onset — vowel carries it
        continue;
      }
    }
    if (/[a-z]/.test(ch)) {
      const vowel = latinVowelShape(ch);
      if (vowel) {
        push(vowel, 1);
        continue;
      }
      const onset = latinOnsetShape(ch);
      const wordFinal = next === undefined || WORD_BOUNDARY.test(next);
      if (wordFinal) {
        // Bare final consonant closes (no phantom final vowel);
        // ff/ch codas keep their own shape (safe, fish).
        push(onset ?? 'closed', 0.4);
      } else if (onset) {
        push(onset, 0.45);
      }
      // Neutral medial onsets emit nothing; the vowel shapes it.
      continue;
    }

    if (/\s/.test(ch)) push('closed', 0.35);
    else if (',;:'.includes(ch)) push('closed', 0.8);
    else if ('.!?…'.includes(ch)) push('closed', 1.6);
  }
  return segments;
}

/* ------------------------------------------------------------------ */
/* Selector: min-hold + anticipation + coarticulation                  */
/* ------------------------------------------------------------------ */

const totalWeight = (sequence: VisemeSegment[]): number =>
  sequence.reduce((sum, s) => sum + s.weight, 0);

/**
 * Merge segments shorter than the minimum hold into a neighbour so
 * short shapes do not flicker for one frame. Closures are exempt
 * below half the hold only — a lip closure must still land.
 */
export function applyMinHold(
  sequence: VisemeSegment[],
  durationMs: number,
  minHoldMs: number = LIP_SYNC_MIN_HOLD_MS,
): VisemeSegment[] {
  const total = totalWeight(sequence);
  if (total <= 0 || durationMs <= 0 || sequence.length < 2) return sequence;
  const msPerWeight = durationMs / total;
  const out: VisemeSegment[] = [];
  for (const segment of sequence) {
    const ms = segment.weight * msPerWeight;
    const floor = segment.shape === 'closed' ? minHoldMs * 0.6 : minHoldMs;
    const prev = out[out.length - 1];
    if (prev && ms < floor && segment.shape !== 'closed') {
      prev.weight += segment.weight; // absorbed by previous shape
    } else if (
      prev &&
      prev.weight * msPerWeight < floor &&
      prev.shape !== 'closed'
    ) {
      // Previous was too short to read: this shape takes its time.
      out[out.length - 1] = {
        shape: segment.shape,
        weight: prev.weight + segment.weight,
      };
    } else {
      out.push({ ...segment });
    }
  }
  // Re-merge neighbours that became equal.
  return out.filter((segment, idx) => {
    const prev = out[idx - 1];
    if (prev && prev.shape === segment.shape) {
      prev.weight += segment.weight;
      return false;
    }
    return true;
  });
}

export interface VisemeBlend {
  /** Dominant shape (2D plate choice). */
  shape: MouthShape;
  /** Shape weights summing to 1 (3D morph coarticulation). */
  weights: Partial<Record<MouthShape, number>>;
}

/**
 * Shape blend at a 0..1 progress point. `durationMs` (real audio
 * duration when known, else estimate) drives anticipation (mouth
 * leads by ~30 ms), min-hold merging, and coarticulation (the next
 * shape pre-forms up to 25% in the last 60 ms before a boundary).
 */
export function visemeBlendAtProgress(
  sequence: VisemeSegment[],
  progress: number,
  durationMs?: number,
): VisemeBlend {
  if (sequence.length === 0 || progress >= 1) {
    return { shape: 'closed', weights: { closed: 1 } };
  }
  const total = totalWeight(sequence);
  const duration = durationMs && durationMs > 0 ? durationMs : total * 68;
  const held = applyMinHold(sequence, duration);
  const heldTotal = totalWeight(held);
  const msPerWeight = duration / heldTotal;
  // Anticipation: sample the timeline slightly ahead of the audio.
  const aheadMs = Math.max(0, progress) * duration + LIP_SYNC_ANTICIPATION_MS;
  let target = aheadMs / msPerWeight;
  for (let idx = 0; idx < held.length; idx += 1) {
    const segment = held[idx];
    if (target < segment.weight) {
      const msToBoundary = (segment.weight - target) * msPerWeight;
      const nextSegment = held[idx + 1];
      if (
        nextSegment &&
        nextSegment.shape !== segment.shape &&
        msToBoundary < LIP_SYNC_COARTICULATION_MS
      ) {
        const blend = 0.25 * (1 - msToBoundary / LIP_SYNC_COARTICULATION_MS);
        return {
          shape: segment.shape,
          weights: {
            [segment.shape]: 1 - blend,
            [nextSegment.shape]: blend,
          },
        };
      }
      return { shape: segment.shape, weights: { [segment.shape]: 1 } };
    }
    target -= segment.weight;
  }
  return { shape: 'closed', weights: { closed: 1 } };
}

/** Dominant shape at a 0..1 progress point (2D plate / debug). */
export function visemeAtProgress(
  sequence: VisemeSegment[],
  progress: number,
  durationMs?: number,
): MouthShape {
  return visemeBlendAtProgress(sequence, progress, durationMs).shape;
}

/** Rough spoken length when the coordinator does not know it. */
export function estimateSpeechMs(
  text: string,
  language: CompanionLang,
): number {
  const units = totalWeight(visemeSequence(text));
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
 * How much a shape may open for a given voice amount. On routes with
 * no real amplitude (device TTS / cross-origin TTS report a synthetic
 * rhythm), this keeps the mouth amount agreeing with the shape:
 * closures/ff/ch never gape whatever the rhythm says. On the real
 * AnalyserNode route it only trims shapes that cannot open wide.
 */
const SHAPE_AMOUNT: Record<MouthShape, number> = {
  closed: 0,
  ff: 0.22,
  ch: 0.42,
  ee: 0.68,
  oo: 0.78,
  open: 0.92,
  wide: 1,
};
export function shapeAmountFactor(shape: MouthShape): number {
  return SHAPE_AMOUNT[shape];
}

/* ------------------------------------------------------------------ */
/* Drift measurement (selector-level; honest scope)                    */
/* ------------------------------------------------------------------ */

export interface DriftStats {
  count: number;
  medianAbsMs: number;
  p95AbsMs: number;
  maxAbsMs: number;
  /** Share of samples within ±80 ms (closure hit window). */
  within80Rate: number;
}

/** Summarise signed drift samples (shape onset − audio onset, ms). */
export function summarizeDriftMs(samplesMs: number[]): DriftStats {
  if (samplesMs.length === 0) {
    return {
      count: 0,
      medianAbsMs: 0,
      p95AbsMs: 0,
      maxAbsMs: 0,
      within80Rate: 0,
    };
  }
  const abs = samplesMs.map(Math.abs).sort((a, b) => a - b);
  const at = (q: number) =>
    abs[Math.min(abs.length - 1, Math.floor(q * abs.length))];
  return {
    count: abs.length,
    medianAbsMs: at(0.5),
    p95AbsMs: at(0.95),
    maxAbsMs: abs[abs.length - 1],
    within80Rate:
      samplesMs.filter((s) => Math.abs(s) <= 80).length / samplesMs.length,
  };
}

/**
 * Selector drift simulation: sample the blend selector at `fps`
 * against the timeline's own segment boundaries (ground truth =
 * weighted timeline, NOT recorded audio). This measures frame
 * quantisation + anticipation + min-hold error only; it does not
 * prove mouth-vs-sound sync on a device.
 */
export function simulateSelectorDrift(
  text: string,
  durationMs: number,
  fps = 60,
): DriftStats {
  const sequence = applyMinHold(visemeSequence(text), durationMs);
  const total = totalWeight(sequence);
  if (total <= 0 || durationMs <= 0) return summarizeDriftMs([]);
  const msPerWeight = durationMs / total;
  // Ground-truth onsets per segment index.
  const onsets: number[] = [];
  let acc = 0;
  for (const segment of sequence) {
    onsets.push(acc * msPerWeight);
    acc += segment.weight;
  }
  const drifts: number[] = [];
  const frameMs = 1000 / fps;
  let seenIndex = -1;
  for (let t = 0; t <= durationMs; t += frameMs) {
    const blend = visemeBlendAtProgress(sequence, t / durationMs, durationMs);
    // Which segment does the selector think we are in? Re-derive from
    // the anticipated position, matching visemeBlendAtProgress.
    const ahead = (t + LIP_SYNC_ANTICIPATION_MS) / msPerWeight;
    let idx = 0;
    let rest = ahead;
    while (idx < sequence.length - 1 && rest >= sequence[idx].weight) {
      rest -= sequence[idx].weight;
      idx += 1;
    }
    void blend;
    if (idx !== seenIndex) {
      if (seenIndex >= 0 || idx > 0) drifts.push(t - onsets[idx]);
      seenIndex = idx;
    }
  }
  return summarizeDriftMs(drifts);
}
