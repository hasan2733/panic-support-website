/**
 * Coping insights (Phase 2): the user's own "helpful / not for me"
 * ratings of calm tools, summarised back to them. This is preference
 * memory only — never a clinical claim, score, or prediction.
 * Device-local, account-scoped like the calm setup.
 */
import { getActiveDataScope, scopedKey, type DataScope } from './dataStores';

export const TOOL_FEEDBACK_STORAGE_KEY = 'psw_tool_feedback';
export const toolFeedbackStorageKey = (scope: DataScope = getActiveDataScope()) =>
  scopedKey(TOOL_FEEDBACK_STORAGE_KEY, scope);

export const FEEDBACK_TOOLS = [
  'grounding',
  'breathing',
  'non-breathing',
  'card',
  'plan',
  'games',
] as const;
export type FeedbackToolId = (typeof FEEDBACK_TOOLS)[number];
export type FeedbackRating = 'helpful' | 'neutral' | 'not-helpful';

export interface ToolFeedbackEntry {
  tool: FeedbackToolId;
  rating: FeedbackRating;
  at: number;
}

const MAX_ENTRIES = 200;
const isTool = (v: unknown): v is FeedbackToolId =>
  typeof v === 'string' && (FEEDBACK_TOOLS as readonly string[]).includes(v);
const isRating = (v: unknown): v is FeedbackRating =>
  v === 'helpful' || v === 'neutral' || v === 'not-helpful';

export function sanitizeToolFeedback(value: unknown): ToolFeedbackEntry[] {
  if (!Array.isArray(value)) return [];
  const out: ToolFeedbackEntry[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    if (isTool(raw.tool) && isRating(raw.rating) && typeof raw.at === 'number') {
      out.push({ tool: raw.tool, rating: raw.rating, at: raw.at });
    }
  }
  return out.slice(-MAX_ENTRIES);
}

export function readToolFeedback(
  scope: DataScope = getActiveDataScope(),
): ToolFeedbackEntry[] {
  try {
    const raw = localStorage.getItem(toolFeedbackStorageKey(scope));
    return raw ? sanitizeToolFeedback(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

export function addToolFeedback(
  tool: FeedbackToolId,
  rating: FeedbackRating,
  scope: DataScope = getActiveDataScope(),
  now = Date.now(),
): ToolFeedbackEntry[] {
  const next = sanitizeToolFeedback([
    ...readToolFeedback(scope),
    { tool, rating, at: now },
  ]);
  try {
    localStorage.setItem(toolFeedbackStorageKey(scope), JSON.stringify(next));
  } catch {
    /* storage unavailable: rating lasts until the page closes */
  }
  return next;
}

export function clearToolFeedback(scope: DataScope = getActiveDataScope()): void {
  try {
    localStorage.removeItem(toolFeedbackStorageKey(scope));
  } catch {
    /* ignore */
  }
}

export interface ToolInsight {
  tool: FeedbackToolId;
  helpful: number;
  total: number;
}

/**
 * Tools the user rated helpful most often. Needs at least 3 ratings
 * overall and 2 helpful for a tool, so one tap never becomes an
 * "insight". Sorted by helpful count, then share.
 */
export function copingInsights(entries: readonly ToolFeedbackEntry[]): ToolInsight[] {
  if (entries.length < 3) return [];
  const byTool = new Map<FeedbackToolId, ToolInsight>();
  for (const entry of entries) {
    const row = byTool.get(entry.tool) ?? { tool: entry.tool, helpful: 0, total: 0 };
    row.total += 1;
    if (entry.rating === 'helpful') row.helpful += 1;
    byTool.set(entry.tool, row);
  }
  return [...byTool.values()]
    .filter((row) => row.helpful >= 2)
    .sort(
      (a, b) =>
        b.helpful - a.helpful || b.helpful / b.total - a.helpful / a.total,
    );
}
