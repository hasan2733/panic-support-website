/**
 * F34/F32 (#375) — opt-in tool feedback + privacy-preserving local
 * insights.
 *
 * On-device only: no analytics SDK, no network, no admin/moderator
 * visibility. Entries carry only a tool id, a rating and a timestamp
 * — never journal text, narrative, location or any identifier.
 * (The admin directory metadata gate from the original patch already
 * landed separately: adminSync syncs identity only, stats zeroed.)
 *
 * Storage follows the current standard, not the patch's plain JSON:
 * AES-GCM encrypted at rest via encryptedObjectStore (issue #381),
 * account-scoped like calmSetup (guest keeps the base key, signed-in
 * copies are `<base>_<uid>`; guest marks are never adopted into an
 * account). Registered in dataStores (`encrypted-tool-feedback`), so
 * export decrypts, import re-encrypts, and wipe/logout clear it.
 * This is distinct from copingFeedback (before/after distress
 * ratings, cloud-synced when signed in): tool marks and open counts
 * never leave the device.
 *
 * Anonymous sending is intentionally NOT wired up: no feedback inbox
 * is configured, and routing through a third party would not be
 * anonymous in any honest sense. The sharing-consent switch records
 * the user's choice for a future destination Abid approves; today
 * nothing is sent either way, and the UI says so.
 */
import { getActiveDataScope, scopedKey, type DataScope } from './dataStores';
import { createEncryptedObjectStore } from './encryptedObjectStore';

export const FEEDBACK_STORAGE_KEY = 'psw_tool_feedback';
export const FEEDBACK_CHANGED_EVENT = 'psw-tool-feedback-changed';
export const FEEDBACK_MAX_ENTRIES = 200;

export const FEEDBACK_TOOLS = [
  'breathing',
  'grounding',
  'games',
  'coping-card',
] as const;
export type FeedbackTool = (typeof FEEDBACK_TOOLS)[number];

export type FeedbackRating = 'helpful' | 'not-for-me';

export interface FeedbackEntry {
  id: string;
  tool: FeedbackTool;
  rating: FeedbackRating;
  at: number;
}

export interface FeedbackState {
  version: 1;
  /** Consent for any future anonymous sharing. Default off. */
  sharingConsent: boolean;
  entries: FeedbackEntry[];
  /** On-device open counts per tool (local insights only). */
  usage: Partial<Record<FeedbackTool, number>>;
}

export const EMPTY_FEEDBACK: FeedbackState = {
  version: 1,
  sharingConsent: false,
  entries: [],
  usage: {},
};

export const feedbackStorageKey = (
  scope: DataScope = getActiveDataScope(),
): string => scopedKey(FEEDBACK_STORAGE_KEY, scope);

const isTool = (v: unknown): v is FeedbackTool =>
  typeof v === 'string' && (FEEDBACK_TOOLS as readonly string[]).includes(v);

const isRating = (v: unknown): v is FeedbackRating =>
  v === 'helpful' || v === 'not-for-me';

/** Keep only well-formed entries/counts; anything else is dropped. */
export function sanitizeFeedback(value: unknown): FeedbackState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { version: 1, sharingConsent: false, entries: [], usage: {} };
  }
  const raw = value as Record<string, unknown>;
  const entries: FeedbackEntry[] = [];
  if (Array.isArray(raw.entries)) {
    for (const row of raw.entries) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
      const r = row as Record<string, unknown>;
      if (
        typeof r.id === 'string' &&
        r.id &&
        r.id.length <= 80 &&
        isTool(r.tool) &&
        isRating(r.rating) &&
        typeof r.at === 'number' &&
        Number.isFinite(r.at) &&
        r.at > 0
      ) {
        entries.push({ id: r.id, tool: r.tool, rating: r.rating, at: r.at });
      }
      if (entries.length >= FEEDBACK_MAX_ENTRIES) break;
    }
  }
  const usage: Partial<Record<FeedbackTool, number>> = {};
  if (raw.usage && typeof raw.usage === 'object' && !Array.isArray(raw.usage)) {
    for (const tool of FEEDBACK_TOOLS) {
      const n = (raw.usage as Record<string, unknown>)[tool];
      if (typeof n === 'number' && Number.isFinite(n) && n > 0) {
        usage[tool] = Math.min(Math.floor(n), 100000);
      }
    }
  }
  return {
    version: 1,
    sharingConsent: raw.sharingConsent === true,
    entries,
    usage,
  };
}

export const isFeedbackEmpty = (state: FeedbackState): boolean =>
  !state.sharingConsent &&
  state.entries.length === 0 &&
  Object.keys(state.usage).length === 0;

const store = createEncryptedObjectStore<FeedbackState>({
  keyId: 'tool-feedback-aes-gcm',
  storageKey: feedbackStorageKey,
  storageKeyPrefix: FEEDBACK_STORAGE_KEY,
  parse: sanitizeFeedback,
  empty: () => sanitizeFeedback(null),
  changedEvent: FEEDBACK_CHANGED_EVENT,
});

/**
 * Sync read; `pending` while an encrypted state is decrypting.
 * Callers must not save while pending (a stale empty state would
 * overwrite real marks).
 */
export function readFeedback(scope: DataScope = getActiveDataScope()): {
  state: FeedbackState;
  pending: boolean;
} {
  const { value, pending } = store.read(scope);
  return { state: value, pending };
}

export const readFeedbackAsync = (
  scope: DataScope = getActiveDataScope(),
): Promise<FeedbackState> => store.readAsync(scope);

export function saveFeedback(
  state: FeedbackState,
  scope: DataScope = getActiveDataScope(),
): FeedbackState {
  const clean = sanitizeFeedback(state);
  store.write(clean, scope);
  return clean;
}

export const flushFeedbackWrites = (
  scope: DataScope = getActiveDataScope(),
): Promise<void> => store.flush(scope);
export const decryptFeedback = (raw: string): Promise<FeedbackState> =>
  store.decryptRaw(raw);
export const clearFeedbackCache = (scope: DataScope): void =>
  store.clearCache(scope);
export const subscribeFeedback = (onChange: () => void): (() => void) =>
  store.subscribe(onChange);

/** Count one on-device tool open for the private local insights view. */
export function recordToolUse(
  tool: FeedbackTool,
  scope: DataScope = getActiveDataScope(),
): FeedbackState | null {
  const { state, pending } = readFeedback(scope);
  if (pending) return null;
  return saveFeedback(
    {
      ...state,
      usage: { ...state.usage, [tool]: (state.usage[tool] ?? 0) + 1 },
    },
    scope,
  );
}

/** Store one optional helpful / not-for-me mark. Local only. */
export function addFeedback(
  tool: FeedbackTool,
  rating: FeedbackRating,
  scope: DataScope = getActiveDataScope(),
  now: number = Date.now(),
): FeedbackState | null {
  const { state, pending } = readFeedback(scope);
  if (pending) return null;
  const entry: FeedbackEntry = {
    id: `fb_${now.toString(36)}_${state.entries.length.toString(36)}`,
    tool,
    rating,
    at: now,
  };
  return saveFeedback(
    {
      ...state,
      entries: [...state.entries, entry].slice(-FEEDBACK_MAX_ENTRIES),
    },
    scope,
  );
}

export function setSharingConsent(
  consent: boolean,
  scope: DataScope = getActiveDataScope(),
): FeedbackState | null {
  const { state, pending } = readFeedback(scope);
  if (pending) return null;
  return saveFeedback({ ...state, sharingConsent: consent }, scope);
}

/** Delete all local feedback + usage counts for a scope. */
export function clearFeedback(
  scope: DataScope = getActiveDataScope(),
): FeedbackState {
  store.remove(scope);
  return sanitizeFeedback(null);
}

export interface ToolInsight {
  tool: FeedbackTool;
  used: number;
  helpful: number;
  notForMe: number;
}

/** Per-tool on-device summary for the private insights view. */
export function summarizeFeedback(state: FeedbackState): ToolInsight[] {
  return FEEDBACK_TOOLS.map((tool) => ({
    tool,
    used: state.usage[tool] ?? 0,
    helpful: state.entries.filter(
      (e) => e.tool === tool && e.rating === 'helpful',
    ).length,
    notForMe: state.entries.filter(
      (e) => e.tool === tool && e.rating === 'not-for-me',
    ).length,
  })).filter((row) => row.used > 0 || row.helpful > 0 || row.notForMe > 0);
}
