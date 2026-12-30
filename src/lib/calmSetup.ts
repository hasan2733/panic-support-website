/**
 * "My calm plan" setup (Phase 1): a personal recovery-plan sequence,
 * a one-tap communication card, a non-breathing preference, a
 * sensory-safe display profile, and discreet mode.
 *
 * Device-local only, account-scoped like the toolbox, so a guest's
 * choices never leak into an account (or the reverse) on a shared
 * device. Nothing here is medical advice: the plan is the user's own
 * order of existing calm tools, and every step can be skipped.
 *
 * Storage: AES-GCM encrypted at rest via encryptedObjectStore
 * (issue #381), under the same account-scoped key as before
 * (`psw_calm_setup` guest / `psw_calm_setup_<uid>`), so legacy
 * plaintext values migrate in place on first read. Reads are
 * sync-with-`pending` while decryption lands; consumers subscribe
 * (useCalmSetup) and must not save over a pending read, or a
 * stale default could overwrite the real card message. dataStores
 * registers the `encrypted-calm-setup` kind so export decrypts
 * (restorable backup JSON, never ciphertext) and import
 * re-encrypts; wipe/logout clear it like before.
 */
import { getActiveDataScope, scopedKey, type DataScope } from './dataStores';
import { createEncryptedObjectStore } from './encryptedObjectStore';
import { isA11yProfileId, type A11yProfileId } from './accessibility';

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

/** Calm-space tools the user can order/tag (#375 group C, F02 gap). */
export const CALM_TOOLS = [
  'plan',
  'card',
  'breathe',
  'non-breathe',
  'games',
  'ground',
  'contacts',
] as const;
export type CalmToolId = (typeof CALM_TOOLS)[number];

/**
 * The user's own tool order + "helpful for me" / "not preferred"
 * tags. Lives inside this encrypted setup (no second personalPlan
 * store): guest copies stay in the guest scope and are never
 * auto-uploaded on sign-in. A preference never hides help entirely:
 * not-preferred tools leave the All view and move last in the tab
 * row, but their tab stays reachable.
 */
export interface CalmToolPrefs {
  order: CalmToolId[];
  helpful: CalmToolId[];
  notPreferred: CalmToolId[];
}
export const DEFAULT_TOOL_PREFS: CalmToolPrefs = {
  order: [],
  helpful: [],
  notPreferred: [],
};

export interface SensoryProfile {
  reduceMotion: boolean;
  largeText: boolean;
  highContrast: boolean;
  minimalWords: boolean;
  noSound: boolean;
  /** Accessibility profile (F12): calmer, less dense layout app-wide. */
  lowDensity: boolean;
  /** Accessibility profile (F12): strong focus ring, underlined links, 48px targets. */
  srFriendly: boolean;
}

/** "My Calm Card" (#213): the user's own three steps + trusted person. */
export interface CalmCardData {
  steps: [string, string, string];
  trustedName: string;
  trustedPhone: string;
}

export const DEFAULT_CALM_CARD: CalmCardData = {
  steps: ['', '', ''],
  trustedName: '',
  trustedPhone: '',
};

export interface CalmSetup {
  /** Ordered plan steps (2–5 when customised; empty = not set up yet). */
  plan: PlanStepId[];
  /**
   * User's own words. Doubles as the My Calm Card calming line and
   * the communication-card message; empty = built-in card.
   */
  cardMessage: string;
  /** My Calm Card steps/trusted person (#213), same encrypted store. */
  calmCard: CalmCardData;
  /** Breathing focus feels wrong: lead with non-breathing tools. */
  preferNonBreathing: boolean;
  /**
   * Softer comfort preference (#375 F36 gap): show breathing less.
   * The breathing tab stays reachable; it just leaves the All view
   * and moves behind the non-breathing tab. `preferNonBreathing`
   * is the stronger setting and already implies this effect.
   */
  showBreathingLess: boolean;
  toolPrefs: CalmToolPrefs;
  sensory: SensoryProfile;
  /**
   * Accessibility preset last chosen in Settings (F12). The switches
   * in `sensory` are the single source of truth; this only remembers
   * which preset they came from ('custom' after hand-mixing). Same
   * encrypted store — no second, competing profile record.
   */
  a11yProfile: A11yProfileId;
  /** Neutral labels + a Quick Exit control in Panic Mode. */
  discreet: boolean;
  /**
   * Optional rehearsal reflection (#508): which step felt easiest,
   * saved only when the user explicitly taps save. Same encrypted
   * store, so export/import/delete-all/logout cover it. No score,
   * streak or completion record is kept.
   */
  rehearsalReflection: { step: PlanStepId; savedAt: number } | null;
}

export const DEFAULT_CALM_SETUP: CalmSetup = {
  plan: [],
  cardMessage: '',
  calmCard: structuredClone(DEFAULT_CALM_CARD),
  preferNonBreathing: false,
  showBreathingLess: false,
  toolPrefs: structuredClone(DEFAULT_TOOL_PREFS),
  sensory: {
    reduceMotion: false,
    largeText: false,
    highContrast: false,
    minimalWords: false,
    noSound: false,
    lowDensity: false,
    srFriendly: false,
  },
  a11yProfile: 'standard',
  discreet: false,
  rehearsalReflection: null,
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

const cleanText = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';

/** Three steps always (padded), trimmed and capped; junk -> empty card. */
export function sanitizeCalmCard(value: unknown): CalmCardData {
  if (!value || typeof value !== 'object')
    return structuredClone(DEFAULT_CALM_CARD);
  const raw = value as Record<string, unknown>;
  const steps = Array.isArray(raw.steps) ? raw.steps : [];
  return {
    steps: [cleanText(steps[0], 200), cleanText(steps[1], 200), cleanText(steps[2], 200)],
    trustedName: cleanText(raw.trustedName, 80),
    trustedPhone: cleanText(raw.trustedPhone, 32),
  };
}

export const isCalmCardEmpty = (
  card: CalmCardData,
  cardMessage = '',
): boolean =>
  card.steps.every((s) => !s.trim()) &&
  !card.trustedName.trim() &&
  !card.trustedPhone.trim() &&
  !cardMessage.trim();

/**
 * Tap-to-call href for a user-typed number, or null when it does not
 * look callable (letters, too short/long) — then it shows as text
 * only, never as a broken or surprising tel: link.
 */
export function calmCardTelHref(phone: string): string | null {
  const cleaned = phone.replace(/[\s().-]/g, '');
  return /^\+?\d{3,15}$/.test(cleaned) ? `tel:${cleaned}` : null;
}

const isCalmTool = (v: unknown): v is CalmToolId =>
  typeof v === 'string' && (CALM_TOOLS as readonly string[]).includes(v);

function sanitizeToolList(value: unknown): CalmToolId[] {
  if (!Array.isArray(value)) return [];
  const out: CalmToolId[] = [];
  for (const item of value) {
    if (isCalmTool(item) && !out.includes(item)) out.push(item);
  }
  return out;
}

export function sanitizeToolPrefs(value: unknown): CalmToolPrefs {
  if (!value || typeof value !== 'object')
    return structuredClone(DEFAULT_TOOL_PREFS);
  const raw = value as Record<string, unknown>;
  const helpful = sanitizeToolList(raw.helpful);
  // Helpful wins over not-preferred, so a hand-edited/imported value
  // can never bury a tool the user also marked helpful.
  const notPreferred = sanitizeToolList(raw.notPreferred).filter(
    (id) => !helpful.includes(id),
  );
  return {
    order: sanitizeToolList(raw.order).filter(
      (id) => !notPreferred.includes(id),
    ),
    helpful,
    notPreferred,
  };
}

/**
 * Tab-row order: the user's order first, then helpful tools, then
 * the rest of the catalogue, not-preferred last. When breathing is
 * shown less (either preference), it moves behind non-breathing.
 */
export function orderedCalmTools(setup: CalmSetup): CalmToolId[] {
  const { order, helpful, notPreferred } = setup.toolPrefs;
  const out: CalmToolId[] = [];
  for (const id of [...order, ...helpful, ...CALM_TOOLS]) {
    if (!notPreferred.includes(id) && !out.includes(id)) out.push(id);
  }
  if (setup.showBreathingLess || setup.preferNonBreathing) {
    const at = out.indexOf('breathe');
    if (at >= 0) {
      out.splice(at, 1);
      const after = out.indexOf('non-breathe');
      out.splice(after >= 0 ? after + 1 : out.length, 0, 'breathe');
    }
  }
  return [...out, ...notPreferred];
}

/** Tags a tool helpful / not-preferred / neither (mutually exclusive). */
export function tagCalmTool(
  prefs: CalmToolPrefs,
  id: CalmToolId,
  tag: 'helpful' | 'notPreferred' | null,
): CalmToolPrefs {
  return sanitizeToolPrefs({
    order:
      tag === 'notPreferred'
        ? prefs.order.filter((x) => x !== id)
        : prefs.order,
    helpful:
      tag === 'helpful'
        ? [...prefs.helpful.filter((x) => x !== id), id]
        : prefs.helpful.filter((x) => x !== id),
    notPreferred:
      tag === 'notPreferred'
        ? [...prefs.notPreferred.filter((x) => x !== id), id]
        : prefs.notPreferred.filter((x) => x !== id),
  });
}

/**
 * Moves a tool one place in the effective order, materialising the
 * full order so the move survives reload exactly as shown.
 */
export function moveCalmTool(
  setup: CalmSetup,
  id: CalmToolId,
  direction: -1 | 1,
): CalmToolPrefs {
  const effective = orderedCalmTools(setup).filter(
    (tool) => !setup.toolPrefs.notPreferred.includes(tool),
  );
  const from = effective.indexOf(id);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= effective.length) return setup.toolPrefs;
  const order = [...effective];
  [order[from], order[to]] = [order[to], order[from]];
  return { ...setup.toolPrefs, order };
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
    calmCard: sanitizeCalmCard(raw.calmCard),
    preferNonBreathing: bool(raw.preferNonBreathing),
    showBreathingLess: bool(raw.showBreathingLess),
    toolPrefs: sanitizeToolPrefs(raw.toolPrefs),
    sensory: {
      reduceMotion: bool(sensory.reduceMotion),
      largeText: bool(sensory.largeText),
      highContrast: bool(sensory.highContrast),
      minimalWords: bool(sensory.minimalWords),
      noSound: bool(sensory.noSound),
      lowDensity: bool(sensory.lowDensity),
      srFriendly: bool(sensory.srFriendly),
    },
    a11yProfile: isA11yProfileId(raw.a11yProfile)
      ? raw.a11yProfile
      : 'standard',
    discreet: bool(raw.discreet),
    rehearsalReflection: sanitizeRehearsalReflection(
      raw.rehearsalReflection,
    ),
  };
}

export function sanitizeRehearsalReflection(
  value: unknown,
): CalmSetup['rehearsalReflection'] {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (!isPlanStep(raw.step)) return null;
  const savedAt =
    typeof raw.savedAt === 'number' &&
    Number.isFinite(raw.savedAt) &&
    raw.savedAt > 0
      ? raw.savedAt
      : 0;
  return { step: raw.step, savedAt };
}

/**
 * Steps for calm-time rehearsal (#508): the saved plan (or the
 * suggested starter), in saved order. "Breathing focus is not for
 * me" is fully respected: a breathing step is replaced in place by
 * the non-breathing step, or dropped when that is already present —
 * rehearsal never pushes a breathing step the user opted out of.
 */
export function rehearsalSteps(setup: CalmSetup): PlanStepId[] {
  const plan = setup.plan.length >= 2 ? setup.plan : SUGGESTED_PLAN;
  if (!setup.preferNonBreathing) {
    if (!setup.showBreathingLess || !plan.includes('breathing'))
      return [...plan];
    // Softer preference: keep the breathing step, just later.
    return [...plan.filter((s) => s !== 'breathing'), 'breathing'];
  }
  const out: PlanStepId[] = [];
  for (const step of plan) {
    const mapped = step === 'breathing' ? 'non-breathing' : step;
    if (!out.includes(mapped)) out.push(mapped);
  }
  return out;
}

const store = createEncryptedObjectStore<CalmSetup>({
  keyId: 'calm-setup-aes-gcm',
  storageKey: calmSetupStorageKey,
  storageKeyPrefix: CALM_SETUP_STORAGE_KEY,
  parse: sanitizeCalmSetup,
  empty: () => structuredClone(DEFAULT_CALM_SETUP),
  changedEvent: 'psw-calm-setup-changed',
});

export const isCalmSetupEmpty = (setup: CalmSetup): boolean =>
  setup.plan.length === 0 &&
  isCalmCardEmpty(setup.calmCard, setup.cardMessage) &&
  !setup.preferNonBreathing &&
  !setup.showBreathingLess &&
  setup.toolPrefs.order.length === 0 &&
  setup.toolPrefs.helpful.length === 0 &&
  setup.toolPrefs.notPreferred.length === 0 &&
  !setup.discreet &&
  !setup.rehearsalReflection &&
  setup.a11yProfile === 'standard' &&
  !Object.values(setup.sensory).some(Boolean);

/**
 * Sync read; `pending` while an encrypted setup is decrypting
 * (legacy plaintext is served immediately and migrated in place).
 * Callers must not save while pending.
 */
export function readCalmSetup(
  scope: DataScope = getActiveDataScope(),
): { setup: CalmSetup; pending: boolean } {
  const { value, pending } = store.read(scope);
  return { setup: value, pending };
}

/** Async read that waits for decryption/migration (export/import). */
export const readCalmSetupAsync = (
  scope: DataScope = getActiveDataScope(),
): Promise<CalmSetup> => store.readAsync(scope);

export function saveCalmSetup(
  setup: CalmSetup,
  scope: DataScope = getActiveDataScope(),
): void {
  store.write(setup, scope);
}

export const flushCalmSetupWrites = (
  scope: DataScope = getActiveDataScope(),
): Promise<void> => store.flush(scope);
export const decryptCalmSetup = (raw: string): Promise<CalmSetup> =>
  store.decryptRaw(raw);
export const clearCalmSetupCache = (scope: DataScope): void =>
  store.clearCache(scope);
export const subscribeCalmSetup = (onChange: () => void): (() => void) =>
  store.subscribe(onChange);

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

/** True when the text contains Bengali script (U+0980–U+09FF). */
export const hasBengaliScript = (text: string): boolean =>
  /[\u0980-\u09FF]/.test(text);

/**
 * Voice language for reading the communication card aloud.
 *
 * A custom message is read in the language it is actually written
 * in: Bengali script => bn-BD, anything else (English, Roman
 * Bangla, digits) => en-US, regardless of the built-in card's
 * EN/BN toggle. The built-in card follows the toggle. Callers must
 * pair this with pickVoice and, when no voice for the language
 * exists on the device, say so instead of reading Bangla text in
 * an English voice (the AIChat/LearningAudio pattern).
 */
export function cardVoiceLang(
  message: string,
  showBn: boolean,
  hasCustom: boolean,
): 'bn-BD' | 'en-US' {
  if (hasCustom) return hasBengaliScript(message) ? 'bn-BD' : 'en-US';
  return showBn ? 'bn-BD' : 'en-US';
}

/** Built-in communication card, shown to a nearby person. */
export const CARD_MESSAGE_EN =
  'I am feeling very uncomfortable right now. Please stay near me, speak slowly, and help me contact my support person if I ask.';
export const CARD_MESSAGE_BN =
  'আমি এখন খুব অস্বস্তি অনুভব করছি। দয়া করে আমার পাশে একটু থাকুন, ধীরে কথা বলুন, আর আমি চাইলে আমার সাপোর্ট পারসনের সঙ্গে যোগাযোগ করতে সাহায্য করুন।';
