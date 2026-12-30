/**
 * Interruption-safe calm session checkpoint (#375 group C, F35 gap).
 *
 * Stores ONLY non-sensitive UI state — which calm tool was open and
 * which step it was on — so a phone call, refresh, or tab switch
 * does not force the user to start over. No journal text, panic
 * narrative, location, card message, or diagnosis-like label is
 * ever persisted here.
 *
 * sessionStorage (tab-scoped, gone when the tab closes) with a
 * two-hour expiry and a versioned schema. Corrupt/stale values
 * reset safely. The checkpoint carries an owner tag (`guest` or a
 * uid) and is only ever read back for that same owner: a guest
 * checkpoint is never offered inside an account, an account
 * checkpoint is never offered to a guest or on a PIN-locked screen
 * (the caller gates that), and nothing is uploaded anywhere.
 * Registered in dataStores (`calmSession`, session-only) so logout
 * and delete-all clear it.
 */
import type { CalmToolId } from './calmSetup';

export type CalmSessionTool = 'all' | 'for-me' | CalmToolId;
export type GroundingMode = 'pace' | 'timed';
export type BreathPatternId = 'calm' | 'box' | 'relax' | 'coherent' | 'triangle';

export interface CalmSessionCheckpoint {
  version: 1;
  /** `guest` or the signed-in uid that owns this checkpoint. */
  owner: string;
  tool: CalmSessionTool;
  /** 0-based step within the tool (grounding / plan), 0-4. */
  step: number;
  groundingMode: GroundingMode;
  breathPattern: BreathPatternId;
  savedAt: number;
}

export const CALM_SESSION_KEY = 'psw_calm_session_v1';
/** Two hours: long enough for an interruption, short enough to stay discreet. */
export const CALM_SESSION_TTL_MS = 2 * 60 * 60 * 1000;

const TOOLS: readonly CalmSessionTool[] = [
  'all',
  'for-me',
  'plan',
  'card',
  'breathe',
  'non-breathe',
  'games',
  'ground',
  'contacts',
];
const PATTERNS: readonly BreathPatternId[] = [
  'calm',
  'box',
  'relax',
  'coherent',
  'triangle',
];

const clampStep = (step: number): number =>
  Math.min(4, Math.max(0, Math.floor(step)));

function storage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function saveCalmSession(
  checkpoint: Omit<CalmSessionCheckpoint, 'version' | 'savedAt'>,
  now: number = Date.now(),
): void {
  const store = storage();
  if (!store || !checkpoint.owner) return;
  const value: CalmSessionCheckpoint = {
    version: 1,
    owner: checkpoint.owner,
    tool: checkpoint.tool,
    step: clampStep(checkpoint.step),
    groundingMode: checkpoint.groundingMode,
    breathPattern: checkpoint.breathPattern,
    savedAt: now,
  };
  try {
    store.setItem(CALM_SESSION_KEY, JSON.stringify(value));
  } catch {
    // Storage unavailable: resume is a convenience, never a blocker.
  }
}

/**
 * Read a still-valid checkpoint for `owner`, or null. Expired,
 * corrupt, wrong-version, or another owner's values are removed
 * and treated as "no session" so the caller falls back to a fresh
 * start instead of crashing or leaking across accounts.
 */
export function readCalmSession(
  owner: string,
  now: number = Date.now(),
): CalmSessionCheckpoint | null {
  const store = storage();
  if (!store || !owner) return null;
  let raw: string | null;
  try {
    raw = store.getItem(CALM_SESSION_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<CalmSessionCheckpoint>;
    const valid =
      value !== null &&
      typeof value === 'object' &&
      value.version === 1 &&
      value.owner === owner &&
      TOOLS.includes(value.tool as CalmSessionTool) &&
      typeof value.step === 'number' &&
      Number.isFinite(value.step) &&
      (value.groundingMode === 'pace' || value.groundingMode === 'timed') &&
      PATTERNS.includes(value.breathPattern as BreathPatternId) &&
      typeof value.savedAt === 'number' &&
      Number.isFinite(value.savedAt);
    if (!valid) {
      clearCalmSession();
      return null;
    }
    const checkpoint = value as CalmSessionCheckpoint;
    if (
      now - checkpoint.savedAt > CALM_SESSION_TTL_MS ||
      checkpoint.savedAt > now
    ) {
      clearCalmSession();
      return null;
    }
    // Rebuild field-by-field so no stray stored field can ride along.
    return {
      version: 1,
      owner: checkpoint.owner,
      tool: checkpoint.tool,
      step: clampStep(checkpoint.step),
      groundingMode: checkpoint.groundingMode,
      breathPattern: checkpoint.breathPattern,
      savedAt: checkpoint.savedAt,
    };
  } catch {
    clearCalmSession();
    return null;
  }
}

export function clearCalmSession(): void {
  try {
    storage()?.removeItem(CALM_SESSION_KEY);
  } catch {
    /* ignore */
  }
}

/** True when resuming would actually restore something non-default. */
export function isResumable(checkpoint: CalmSessionCheckpoint): boolean {
  return checkpoint.tool !== 'all' || checkpoint.step > 0;
}
