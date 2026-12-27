/**
 * "My calm plan" setup (Phase 1): a personal recovery-plan sequence,
 * a one-tap communication card, a non-breathing preference, a
 * sensory-safe display profile, and discreet mode.
 *
 * Device-local only, account-scoped like the toolbox, so a guest's
 * choices never leak into an account (or the reverse) on a shared
 * device. Nothing here is medical advice: the plan is the user's own
 * order of existing calm tools, and every step can be skipped.
 */
import { getActiveDataScope, scopedKey, type DataScope } from './dataStores';

export const CALM_SETUP_STORAGE_KEY = 'psw_calm_setup';
export const calmSetupStorageKey = (scope: DataScope = getActiveDataScope()) =>
  scopedKey(CALM_SETUP_STORAGE_KEY, scope);

/** Steps a recovery plan can contain, in catalogue order. */
export const PLAN_STEPS = [
  'orient',
  'grounding',
  'breathing',
  'non-breathing',
  'card',
  'contact',
] as const;
export type PlanStepId = (typeof PLAN_STEPS)[number];
export const PLAN_MAX_STEPS = 5;

export interface SensoryProfile {
  reduceMotion: boolean;
  largeText: boolean;
  highContrast: boolean;
  minimalWords: boolean;
  noSound: boolean;
}

export interface CalmSetup {
  /** Ordered plan steps (2–5 when customised; empty = not set up yet). */
  plan: PlanStepId[];
  /** User's own communication-card message; empty = built-in card. */
  cardMessage: string;
  /** Breathing focus feels wrong: lead with non-breathing tools. */
  preferNonBreathing: boolean;
  sensory: SensoryProfile;
  /** Neutral labels + a Quick Exit control in Panic Mode. */
  discreet: boolean;
}

export const DEFAULT_CALM_SETUP: CalmSetup = {
  plan: [],
  cardMessage: '',
  preferNonBreathing: false,
  sensory: {
    reduceMotion: false,
    largeText: false,
    highContrast: false,
    minimalWords: false,
    noSound: false,
  },
  discreet: false,
};

/** Suggested starter plan shown until the user saves their own. */
export const SUGGESTED_PLAN: readonly PlanStepId[] = [
  'orient',
  'grounding',
  'card',
  'contact',
];

const isPlanStep = (v: unknown): v is PlanStepId =>
  typeof v === 'string' && (PLAN_STEPS as readonly string[]).includes(v);

const bool = (v: unknown): boolean => v === true;

/** Keeps known steps once each, in order, up to {@link PLAN_MAX_STEPS}. */
export function sanitizePlan(value: unknown): PlanStepId[] {
  if (!Array.isArray(value)) return [];
  const out: PlanStepId[] = [];
  for (const item of value) {
    if (isPlanStep(item) && !out.includes(item) && out.length < PLAN_MAX_STEPS)
      out.push(item);
  }
  return out;
}

export function sanitizeCalmSetup(value: unknown): CalmSetup {
  if (!value || typeof value !== 'object') return structuredClone(DEFAULT_CALM_SETUP);
  const raw = value as Record<string, unknown>;
  const sensory =
    raw.sensory && typeof raw.sensory === 'object'
      ? (raw.sensory as Record<string, unknown>)
      : {};
  return {
    plan: sanitizePlan(raw.plan),
    cardMessage:
      typeof raw.cardMessage === 'string' ? raw.cardMessage.slice(0, 500) : '',
    preferNonBreathing: bool(raw.preferNonBreathing),
    sensory: {
      reduceMotion: bool(sensory.reduceMotion),
      largeText: bool(sensory.largeText),
      highContrast: bool(sensory.highContrast),
      minimalWords: bool(sensory.minimalWords),
      noSound: bool(sensory.noSound),
    },
    discreet: bool(raw.discreet),
  };
}

export function readCalmSetup(
  scope: DataScope = getActiveDataScope(),
): CalmSetup {
  try {
    const raw = localStorage.getItem(calmSetupStorageKey(scope));
    return raw
      ? sanitizeCalmSetup(JSON.parse(raw))
      : structuredClone(DEFAULT_CALM_SETUP);
  } catch {
    return structuredClone(DEFAULT_CALM_SETUP);
  }
}

export function saveCalmSetup(
  setup: CalmSetup,
  scope: DataScope = getActiveDataScope(),
): void {
  try {
    localStorage.setItem(
      calmSetupStorageKey(scope),
      JSON.stringify(sanitizeCalmSetup(setup)),
    );
  } catch {
    /* storage unavailable: the choice lasts until the page is closed */
  }
}

/** Toggles a step in the plan; adding stops at {@link PLAN_MAX_STEPS}. */
export function togglePlanStep(
  plan: readonly PlanStepId[],
  step: PlanStepId,
): PlanStepId[] {
  if (plan.includes(step)) return plan.filter((s) => s !== step);
  if (plan.length >= PLAN_MAX_STEPS) return [...plan];
  return [...plan, step];
}

/** Moves a plan step one place earlier (-1) or later (1). */
export function movePlanStep(
  plan: readonly PlanStepId[],
  step: PlanStepId,
  direction: -1 | 1,
): PlanStepId[] {
  const from = plan.indexOf(step);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= plan.length) return [...plan];
  const next = [...plan];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** Built-in communication card, shown to a nearby person. */
export const CARD_MESSAGE_EN =
  'I am feeling very uncomfortable right now. Please stay near me, speak slowly, and help me contact my support person if I ask.';
export const CARD_MESSAGE_BN =
  'আমি এখন খুব অস্বস্তি অনুভব করছি। দয়া করে আমার পাশে একটু থাকুন, ধীরে কথা বলুন, আর আমি চাইলে আমার সাপোর্ট পারসনের সঙ্গে যোগাযোগ করতে সাহায্য করুন।';
