/**
 * Adaptive Panic Support Engine — transparent, rule-based ranking of
 * the calm tools that already exist in Panic Mode.
 *
 * No diagnosis, treatment or prediction: the user picks how this
 * moment feels, plain if/then rules score each existing technique,
 * and every suggestion carries the exact reasons it ranked there.
 * "Helped / didn't help" taps are entries in the one canonical
 * encrypted coping-feedback store (lib/copingFeedback.ts, source
 * 'panic-adaptive', no distress rating invented); the counts that
 * nudge future ranking within a fixed cap are derived from those
 * entries plus any migrated legacy counts. Free and offline.
 */
import type { CopingEntry, LegacyCounts } from './copingEffectiveness';

export const FEELINGS = [
  'panicky',
  'anxious',
  'overwhelmed',
  'numb',
  'restless',
  'low',
] as const;
export type Feeling = (typeof FEELINGS)[number];

export const SYMPTOMS = [
  'racing-heart',
  'short-breath',
  'dizzy',
  'shaky',
  'racing-thoughts',
  'unreal',
  'tense',
  'nauseous',
  // Red-flag symptoms: never "ranked away" — they surface an urgent
  // call-999-first banner above any suggestion.
  'chest-pain',
  'hard-to-breathe',
] as const;
export type Symptom = (typeof SYMPTOMS)[number];
export const RED_FLAG_SYMPTOMS: readonly Symptom[] = [
  'chest-pain',
  'hard-to-breathe',
];

export const ENVIRONMENTS = [
  'home',
  'public',
  'transport',
  'noisy',
  'with-people',
  'alone',
] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

export const STYLES = [
  'any',
  'breathing',
  'grounding',
  'mindfulness',
  'distraction',
  'non-breathing',
] as const;
export type PreferredStyle = (typeof STYLES)[number];
export type TechniqueCategory = Exclude<PreferredStyle, 'any'>;

export type Intensity = 'low' | 'medium' | 'high';

export interface AdaptiveInput {
  feeling?: Feeling;
  symptoms?: readonly Symptom[];
  intensity?: Intensity;
  environment?: Environment;
  style?: PreferredStyle;
  /** From calm setup: breathing focus feels wrong for this person. */
  preferNonBreathing?: boolean;
}

export type PanicToolTab = 'breathe' | 'ground' | 'non-breathe' | 'games';

export interface Technique {
  id: string;
  category: TechniqueCategory;
  /** Existing Panic Mode tool this opens, when there is one. */
  tool?: PanicToolTab;
  minutes: number;
  /** Works discreetly in public / on transport, eyes open. */
  discreet: boolean;
  /** Needs a quieter place to make sense. */
  needsQuiet: boolean;
  /** Simple enough at high intensity (few steps, no counting load). */
  simple: boolean;
}

export const TECHNIQUES: readonly Technique[] = [
  {
    id: 'slow-breathing',
    category: 'breathing',
    tool: 'breathe',
    minutes: 2,
    discreet: true,
    needsQuiet: false,
    simple: true,
  },
  {
    id: 'grounding-54321',
    category: 'grounding',
    tool: 'ground',
    minutes: 2,
    discreet: true,
    needsQuiet: false,
    simple: true,
  },
  {
    id: 'orient-here',
    category: 'grounding',
    minutes: 1,
    discreet: true,
    needsQuiet: false,
    simple: true,
  },
  {
    id: 'senses-no-breath',
    category: 'non-breathing',
    tool: 'non-breathe',
    minutes: 2,
    discreet: true,
    needsQuiet: false,
    simple: true,
  },
  {
    id: 'colour-hunt',
    category: 'distraction',
    minutes: 2,
    discreet: true,
    needsQuiet: false,
    simple: true,
  },
  {
    id: 'calm-game',
    category: 'distraction',
    tool: 'games',
    minutes: 3,
    discreet: false,
    needsQuiet: false,
    simple: false,
  },
  {
    id: 'mindful-noticing',
    category: 'mindfulness',
    minutes: 3,
    discreet: true,
    needsQuiet: true,
    simple: false,
  },
  {
    id: 'let-it-be',
    category: 'mindfulness',
    minutes: 2,
    discreet: true,
    needsQuiet: true,
    simple: false,
  },
];

export type ReasonCode =
  | 'style-match'
  | 'feeling-match'
  | 'symptom-match'
  | 'high-intensity-simple'
  | 'low-intensity-room'
  | 'public-discreet'
  | 'noisy-no-quiet-needed'
  | 'helped-before'
  | 'helped-less-before'
  | 'short';

export interface Recommendation {
  technique: Technique;
  score: number;
  reasons: ReasonCode[];
}

export interface AdaptiveResult {
  recommendations: Recommendation[];
  /** Chest pain / hard to breathe selected: call 999 first. */
  urgent: boolean;
}

export interface FeedbackEntry {
  helped: number;
  notHelped: number;
}
export type AdaptiveFeedback = Record<string, FeedbackEntry>;

const FEEDBACK_CAP = 50;
/** Feedback can move a score by at most this much, ever. */
export const FEEDBACK_SCORE_CAP = 6;

export function sanitizeFeedback(value: unknown): AdaptiveFeedback {
  if (!value || typeof value !== 'object') return {};
  const out: AdaptiveFeedback = {};
  for (const technique of TECHNIQUES) {
    const raw = (value as Record<string, unknown>)[technique.id];
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const count = (v: unknown) =>
      typeof v === 'number' && Number.isFinite(v)
        ? Math.min(FEEDBACK_CAP, Math.max(0, Math.floor(v)))
        : 0;
    const helped = count(entry.helped);
    const notHelped = count(entry.notHelped);
    if (helped || notHelped) out[technique.id] = { helped, notHelped };
  }
  return out;
}

/**
 * Derive the ranking counts from the canonical store: technique
 * entries with helpful 'yes'/'no' (Practice and Panic Mode alike;
 * 'somewhat' counts for neither), plus migrated legacy counts.
 * Only catalogue techniques can rank, so other ids are ignored
 * here (they stay in the store untouched).
 */
export function deriveAdaptiveFeedback(
  entries: readonly CopingEntry[],
  legacyCounts: LegacyCounts = {},
): AdaptiveFeedback {
  const out = sanitizeFeedback(legacyCounts);
  for (const entry of entries) {
    if (entry.kind !== 'technique') continue;
    if (entry.helpful !== 'yes' && entry.helpful !== 'no') continue;
    if (!TECHNIQUES.some((t) => t.id === entry.techniqueId)) continue;
    const current = out[entry.techniqueId] ?? { helped: 0, notHelped: 0 };
    out[entry.techniqueId] = {
      helped: Math.min(
        FEEDBACK_CAP,
        current.helped + (entry.helpful === 'yes' ? 1 : 0),
      ),
      notHelped: Math.min(
        FEEDBACK_CAP,
        current.notHelped + (entry.helpful === 'no' ? 1 : 0),
      ),
    };
  }
  return out;
}

/** In-memory count bump for one tap (optimistic UI); the tap itself
 *  is persisted as a coping-feedback entry by the caller. */
export function recordFeedback(
  feedback: AdaptiveFeedback,
  techniqueId: string,
  helped: boolean,
): AdaptiveFeedback {
  if (!TECHNIQUES.some((t) => t.id === techniqueId)) return feedback;
  const current = feedback[techniqueId] ?? { helped: 0, notHelped: 0 };
  return sanitizeFeedback({
    ...feedback,
    [techniqueId]: {
      helped: current.helped + (helped ? 1 : 0),
      notHelped: current.notHelped + (helped ? 0 : 1),
    },
  });
}

/**
 * Feeling -> categories that tend to fit, best first. Deliberately
 * small and readable: this table IS the explanation.
 */
const FEELING_FIT: Record<Feeling, TechniqueCategory[]> = {
  panicky: ['grounding', 'non-breathing', 'breathing'],
  anxious: ['breathing', 'mindfulness', 'grounding'],
  overwhelmed: ['non-breathing', 'grounding'],
  numb: ['grounding', 'non-breathing', 'distraction'],
  restless: ['distraction', 'grounding'],
  low: ['mindfulness', 'distraction'],
};

/** Symptom -> technique ids it points to. */
const SYMPTOM_FIT: Partial<Record<Symptom, string[]>> = {
  'racing-heart': ['slow-breathing', 'grounding-54321'],
  'short-breath': ['senses-no-breath', 'grounding-54321'],
  dizzy: ['orient-here', 'senses-no-breath'],
  shaky: ['senses-no-breath', 'grounding-54321'],
  'racing-thoughts': ['colour-hunt', 'grounding-54321', 'calm-game'],
  unreal: ['grounding-54321', 'orient-here', 'senses-no-breath'],
  tense: ['slow-breathing', 'mindful-noticing'],
  nauseous: ['orient-here', 'senses-no-breath'],
};

/**
 * Ranks techniques for this moment. Deterministic: equal scores keep
 * catalogue order. Breathing techniques are excluded outright (not
 * merely down-ranked) when the person prefers non-breathing, picks
 * the non-breathing style, or reports short breath — breathing focus
 * is the one thing they have told us not to lead with.
 */
export function recommend(
  input: AdaptiveInput,
  feedback: AdaptiveFeedback = {},
  limit = 3,
): AdaptiveResult {
  const symptoms = input.symptoms ?? [];
  const urgent = symptoms.some((s) => RED_FLAG_SYMPTOMS.includes(s));
  // Medical-first: red-flag symptoms suppress every suggestion (not
  // just breathing) so no calm exercise — breathing included — can
  // rank or be started ahead of urgent care / calling 999.
  if (urgent) return { recommendations: [], urgent: true };
  const excludeBreathing =
    input.preferNonBreathing === true ||
    input.style === 'non-breathing' ||
    symptoms.includes('short-breath');
  const publicPlace =
    input.environment === 'public' ||
    input.environment === 'transport' ||
    input.environment === 'with-people';

  const scored: Recommendation[] = [];
  for (const technique of TECHNIQUES) {
    if (excludeBreathing && technique.category === 'breathing') continue;
    let score = 0;
    const reasons: ReasonCode[] = [];
    const add = (points: number, reason: ReasonCode) => {
      score += points;
      if (!reasons.includes(reason)) reasons.push(reason);
    };

    if (
      input.style &&
      input.style !== 'any' &&
      technique.category === input.style
    )
      add(5, 'style-match');

    if (input.feeling) {
      const rank = FEELING_FIT[input.feeling].indexOf(technique.category);
      if (rank === 0) add(4, 'feeling-match');
      else if (rank > 0) add(4 - rank, 'feeling-match');
    }

    for (const symptom of symptoms) {
      if (SYMPTOM_FIT[symptom]?.includes(technique.id)) add(3, 'symptom-match');
    }

    if (input.intensity === 'high') {
      if (technique.simple) add(3, 'high-intensity-simple');
      else score -= 3;
    } else if (
      input.intensity === 'low' &&
      technique.category === 'mindfulness'
    ) {
      add(2, 'low-intensity-room');
    }

    if (publicPlace) {
      if (technique.discreet) add(2, 'public-discreet');
      else score -= 4;
    }
    if (input.environment === 'noisy') {
      if (technique.needsQuiet) score -= 4;
      else add(1, 'noisy-no-quiet-needed');
    }
    if (technique.minutes <= 1 && !reasons.includes('short'))
      reasons.push('short');

    const entry = feedback[technique.id];
    if (entry) {
      const delta = Math.max(
        -FEEDBACK_SCORE_CAP,
        Math.min(FEEDBACK_SCORE_CAP, entry.helped * 2 - entry.notHelped * 2),
      );
      if (delta > 0) add(delta, 'helped-before');
      else if (delta < 0) {
        score += delta;
        reasons.push('helped-less-before');
      }
    }

    scored.push({ technique, score, reasons });
  }

  // Stable sort: ties keep catalogue order (Array.sort is stable).
  scored.sort((a, b) => b.score - a.score);
  return { recommendations: scored.slice(0, Math.max(1, limit)), urgent };
}
