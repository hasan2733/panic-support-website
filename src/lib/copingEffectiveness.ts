/**
 * Coping feedback — pure aggregation logic.
 *
 * A user may optionally rate distress (0 = calm … 10 = worst) before
 * and after a technique/meditation and say whether it felt helpful.
 * These are self-reports for personal reflection only: a drop after
 * practising is not proof the technique caused it (panic waves ease
 * on their own), and nothing here is a clinical effectiveness measure.
 * Ranking therefore requires at least MIN_RATED_FOR_RANKING entries
 * that are BOTH paired-rated and helpful-answered (the same entries,
 * not two separate piles), and always carries its counts (n). A
 * distress drop alone never earns a "tends to help" claim.
 *
 * This store is also the single canonical "did this help?" store:
 * Panic Mode's adaptive suggestions write entries here too
 * (source 'panic-adaptive', helpful yes/no, distress null — no
 * rating was asked, so none is invented). Those entries feed the
 * adaptive ranking counts, but with no paired ratings they can
 * never move the dashboard means or its ranking gate.
 */

export type CopingKind = 'technique' | 'meditation';
export type HelpfulAnswer = 'yes' | 'somewhat' | 'no';
/**
 * Where an entry was recorded. Rows written before this field
 * existed (or with an unknown value) default to 'practice'.
 * 'panic-adaptive' = Panic Mode helped/didn't-help taps (helpful
 * yes/no, distress null — no rating was asked, none is invented);
 * 'panic' = the optional rating after a Panic Mode exercise.
 */
export type CopingSource = 'practice' | 'panic-adaptive' | 'panic' | 'manual';

export interface CopingEntry {
  id: string;
  techniqueId: string;
  kind: CopingKind;
  /** 0–10, or null when not answered. Never prefilled. */
  distressBefore: number | null;
  distressAfter: number | null;
  helpful: HelpfulAnswer | null;
  source: CopingSource;
  createdAt: number;
  updatedAt: number;
}

/**
 * Pre-unification adaptive feedback was counts only
 * ({techniqueId: {helped, notHelped}}), with no timestamps or
 * ratings. Migrated counts live here verbatim — never expanded
 * into fabricated entries, which would inflate helpful-answer
 * counts and recency. Adaptive ranking adds them to the
 * entry-derived counts; they are local-only (never synced as
 * entries) and dashboard means/gates ignore them.
 * Unmapped technique ids are kept as-is, never dropped/renamed.
 */
export interface LegacyHelpfulCounts {
  helped: number;
  notHelped: number;
}
export type LegacyCounts = Record<string, LegacyHelpfulCounts>;

/** The encrypted store value (v2). v1 was a bare entries array. */
export interface CopingFeedbackState {
  version: 2;
  entries: CopingEntry[];
  legacyCounts: LegacyCounts;
}

export const emptyCopingFeedbackState = (): CopingFeedbackState => ({
  version: 2,
  entries: [],
  legacyCounts: {},
});

export const MIN_RATED_FOR_RANKING = 3;
export const MAX_COPING_ENTRIES = 1000;

const TECHNIQUE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Clamp a rating to 0–10 (rounded); anything unusable becomes null. */
export function sanitizeDistress(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.round(Math.min(10, Math.max(0, value)));
}

export function sanitizeCopingEntry(value: unknown): CopingEntry | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id || r.id.length > 128) return null;
  if (typeof r.techniqueId !== 'string' || !TECHNIQUE_ID.test(r.techniqueId))
    return null;
  if (r.kind !== 'technique' && r.kind !== 'meditation') return null;
  const createdAt =
    typeof r.createdAt === 'number' &&
    Number.isFinite(r.createdAt) &&
    r.createdAt > 0
      ? r.createdAt
      : null;
  if (createdAt === null) return null;
  const updatedAt =
    typeof r.updatedAt === 'number' &&
    Number.isFinite(r.updatedAt) &&
    r.updatedAt > 0
      ? r.updatedAt
      : createdAt;
  return {
    id: r.id,
    techniqueId: r.techniqueId,
    kind: r.kind,
    distressBefore: sanitizeDistress(r.distressBefore),
    distressAfter: sanitizeDistress(r.distressAfter),
    helpful:
      r.helpful === 'yes' || r.helpful === 'somewhat' || r.helpful === 'no'
        ? r.helpful
        : null,
    source:
      r.source === 'panic-adaptive' ||
      r.source === 'panic' ||
      r.source === 'manual'
        ? r.source
        : 'practice',
    createdAt,
    updatedAt,
  };
}

const LEGACY_COUNT_CAP = 50;

/**
 * Sanitise a legacy counts block: pattern-valid technique ids are
 * kept verbatim (even ones no catalogue knows any more), counts
 * are floored and capped like the old adaptive store capped them.
 */
export function sanitizeLegacyCounts(value: unknown): LegacyCounts {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: LegacyCounts = {};
  for (const [techniqueId, raw] of Object.entries(
    value as Record<string, unknown>,
  )) {
    if (!TECHNIQUE_ID.test(techniqueId)) continue;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const entry = raw as Record<string, unknown>;
    const count = (v: unknown) =>
      typeof v === 'number' && Number.isFinite(v)
        ? Math.min(LEGACY_COUNT_CAP, Math.max(0, Math.floor(v)))
        : 0;
    const helped = count(entry.helped);
    const notHelped = count(entry.notHelped);
    if (helped || notHelped) out[techniqueId] = { helped, notHelped };
  }
  return out;
}

/**
 * Merge legacy counts taking the larger count per field. Max (not
 * sum) makes migration and backup re-import idempotent: merging
 * the same counts twice changes nothing.
 */
export function mergeLegacyCounts(
  a: LegacyCounts,
  b: LegacyCounts,
): LegacyCounts {
  const out: LegacyCounts = { ...sanitizeLegacyCounts(a) };
  for (const [techniqueId, counts] of Object.entries(sanitizeLegacyCounts(b))) {
    const cur = out[techniqueId];
    out[techniqueId] = cur
      ? {
          helped: Math.max(cur.helped, counts.helped),
          notHelped: Math.max(cur.notHelped, counts.notHelped),
        }
      : counts;
  }
  return out;
}

/**
 * Strict parse of a stored/imported value: invalid rows are dropped,
 * duplicate ids keep the newer updatedAt, newest first, capped.
 * Unknown fields (e.g. any free text) are never carried through.
 */
export function parseCopingEntries(value: unknown): CopingEntry[] {
  if (!Array.isArray(value)) return [];
  const byId = new Map<string, CopingEntry>();
  for (const row of value) {
    const entry = sanitizeCopingEntry(row);
    if (!entry) continue;
    const cur = byId.get(entry.id);
    if (!cur || entry.updatedAt >= cur.updatedAt) byId.set(entry.id, entry);
  }
  return [...byId.values()]
    .sort((a, b) => b.createdAt - a.createdAt || b.updatedAt - a.updatedAt)
    .slice(0, MAX_COPING_ENTRIES);
}

/**
 * Parse a stored/imported store value: v2 object
 * ({version, entries, legacyCounts}) or the v1 bare entries array.
 * Anything else is an empty state; unknown fields never survive.
 */
export function parseCopingFeedbackState(value: unknown): CopingFeedbackState {
  if (Array.isArray(value)) {
    return { version: 2, entries: parseCopingEntries(value), legacyCounts: {} };
  }
  if (!value || typeof value !== 'object') return emptyCopingFeedbackState();
  const r = value as Record<string, unknown>;
  return {
    version: 2,
    entries: parseCopingEntries(r.entries),
    legacyCounts: sanitizeLegacyCounts(r.legacyCounts),
  };
}

/**
 * Merge local + cloud entries for signed-in sync: newer updatedAt
 * wins per id, local wins ties (it is the copy this device just
 * wrote), a delete tombstone at/after an entry's updatedAt drops
 * it, newest first, capped at MAX_COPING_ENTRIES.
 */
export function mergeCopingEntries(
  local: readonly CopingEntry[],
  cloud: readonly CopingEntry[],
  tombstones: Record<string, number> = {},
): CopingEntry[] {
  const byId = new Map<string, CopingEntry>();
  for (const raw of cloud) {
    const entry = sanitizeCopingEntry(raw);
    if (entry) byId.set(entry.id, entry);
  }
  for (const raw of local) {
    const entry = sanitizeCopingEntry(raw);
    if (!entry) continue;
    const cur = byId.get(entry.id);
    if (!cur || entry.updatedAt >= cur.updatedAt) byId.set(entry.id, entry);
  }
  return [...byId.values()]
    .filter((e) => (tombstones[e.id] ?? 0) < e.updatedAt)
    .sort((a, b) => b.createdAt - a.createdAt || b.updatedAt - a.updatedAt)
    .slice(0, MAX_COPING_ENTRIES);
}

/* ------------------------------------------------------------------ */
/* Tombstone clash detection (#448)                                    */
/* ------------------------------------------------------------------ */

/**
 * A coping entry that was deleted on one device/session (a delete
 * tombstone exists) but edited afterwards on another, so its newest
 * copy is newer than the deletion. Before #448 sync silently
 * restored such an entry and cleared the tombstone; now the clash
 * is recorded and the user chooses. A stale copy at/before the
 * tombstone is NOT a clash: the deletion simply wins, as before,
 * so ordinary stale devices never nag.
 */
export interface CopingConflict {
  /** Newest surviving copy of the clashed entry (snapshot). */
  entry: CopingEntry;
  /** When the entry was deleted (tombstone time, epoch ms). */
  deletedAt: number;
  /** When this device first recorded the clash (epoch ms). */
  detectedAt: number;
}

export const MAX_COPING_CONFLICTS = 50;

/** Sanitise one stored conflict record; unknown fields never survive. */
export function sanitizeCopingConflict(value: unknown): CopingConflict | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  const entry = sanitizeCopingEntry(r.entry);
  if (!entry) return null;
  const deletedAt =
    typeof r.deletedAt === 'number' &&
    Number.isFinite(r.deletedAt) &&
    r.deletedAt > 0
      ? r.deletedAt
      : null;
  if (deletedAt === null || entry.updatedAt <= deletedAt) return null;
  const detectedAt =
    typeof r.detectedAt === 'number' &&
    Number.isFinite(r.detectedAt) &&
    r.detectedAt > 0
      ? r.detectedAt
      : deletedAt;
  return { entry, deletedAt, detectedAt };
}

/** Parse a stored conflict list: dedupe by entry id, newest first. */
export function parseCopingConflicts(value: unknown): CopingConflict[] {
  if (!Array.isArray(value)) return [];
  const byId = new Map<string, CopingConflict>();
  for (const row of value) {
    const conflict = sanitizeCopingConflict(row);
    if (!conflict) continue;
    const cur = byId.get(conflict.entry.id);
    if (!cur || conflict.entry.updatedAt >= cur.entry.updatedAt) {
      byId.set(conflict.entry.id, conflict);
    }
  }
  return [...byId.values()]
    .sort((a, b) => b.detectedAt - a.detectedAt)
    .slice(0, MAX_COPING_CONFLICTS);
}

/**
 * Detect tombstone clashes across the local and cloud copies.
 * Pure: callers decide what to persist/present. `now` is stamped
 * as detectedAt for newly found clashes.
 */
export function detectCopingConflicts(
  local: readonly CopingEntry[],
  cloud: readonly CopingEntry[],
  tombstones: Record<string, number>,
  now: number = Date.now(),
): CopingConflict[] {
  const newest = new Map<string, CopingEntry>();
  for (const raw of [...cloud, ...local]) {
    const entry = sanitizeCopingEntry(raw);
    if (!entry) continue;
    const cur = newest.get(entry.id);
    if (!cur || entry.updatedAt >= cur.updatedAt) newest.set(entry.id, entry);
  }
  const conflicts: CopingConflict[] = [];
  for (const entry of newest.values()) {
    const deletedAt = tombstones[entry.id] ?? 0;
    if (deletedAt > 0 && entry.updatedAt > deletedAt) {
      conflicts.push({ entry, deletedAt, detectedAt: now });
    }
  }
  return conflicts.sort((a, b) => b.entry.updatedAt - a.entry.updatedAt);
}

/**
 * Second-device wipe guard (mirrors dropPreWipeRoutineRows): local
 * entries last touched at/before a delete-all wipe
 * (settings/dataTombstones.wipedAt) that are no longer in the
 * cloud were deleted by that wipe — drop them instead of pushing
 * them back. Entries still in the cloud (recreated / re-imported
 * after the wipe) and entries touched after it are kept.
 */
export function dropPreWipeCopingEntries(
  entries: readonly CopingEntry[],
  cloudIds: ReadonlySet<string>,
  wipedAt: number,
): CopingEntry[] {
  if (!wipedAt || wipedAt <= 0) return [...entries];
  return entries.filter((e) => cloudIds.has(e.id) || e.updatedAt > wipedAt);
}

export interface TechniqueFeedbackSummary {
  techniqueId: string;
  kind: CopingKind;
  /** All feedback entries for this technique/meditation. */
  nTotal: number;
  /** Entries with BOTH before and after ratings (paired). */
  nRated: number;
  meanBefore: number | null;
  meanAfter: number | null;
  /** meanBefore − meanAfter; positive = distress dropped on average. */
  meanDelta: number | null;
  /** Paired entries where after < before (descriptive count). */
  improvedCount: number;
  /** Share of paired entries where after < before (0–1). */
  improvedShare: number | null;
  /**
   * Weighted helpful share among answered: yes = 1, somewhat = 0.5,
   * no = 0. Null when nobody answered the helpful question.
   */
  helpfulShare: number | null;
  helpfulAnswered: number;
  helpfulYes: number;
  helpfulSomewhat: number;
  helpfulNo: number;
  /**
   * Entries that are BOTH paired-rated and helpful-answered. This
   * is the ranking gate count: null-rating entries (e.g. Panic
   * Mode helped taps) never raise it.
   */
  nRatedAnswered: number;
  lastUsedAt: number;
  /**
   * True when nRatedAnswered >= MIN_RATED_FOR_RANKING
   * (may be ranked/compared).
   */
  sufficient: boolean;
}

const mean = (xs: number[]): number | null =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;

export type CopingWindow = '30d' | '90d' | 'all';

const DAY_MS = 86_400_000;

/**
 * Entries inside a time window (#479), filtered BEFORE aggregation so
 * means, helpful share and the n>=3 ranking gate are all computed
 * inside the window only. Boundary is inclusive (exactly 30/90 days
 * ago counts); future-dated entries are excluded from windowed views
 * (they cannot be "in the last 30 days" yet) but kept in all-time.
 * Legacy undated counts are never entries, so they can never enter a
 * window — they belong to all-time only, labelled undated.
 */
export function filterCopingEntriesByWindow(
  entries: readonly CopingEntry[],
  window: CopingWindow,
  now: number = Date.now(),
): CopingEntry[] {
  if (window === 'all') return [...entries];
  const days = window === '30d' ? 30 : 90;
  const cutoff = now - days * DAY_MS;
  return entries.filter((e) => e.createdAt >= cutoff && e.createdAt <= now);
}

/** Aggregate entries per techniqueId + kind. Invalid rows are ignored. */
export function summarizeCopingFeedback(
  entries: readonly CopingEntry[],
  options: { window?: CopingWindow; now?: number } = {},
): TechniqueFeedbackSummary[] {
  const scoped = filterCopingEntriesByWindow(
    entries,
    options.window ?? 'all',
    options.now,
  );
  const groups = new Map<string, CopingEntry[]>();
  for (const raw of scoped) {
    const entry = sanitizeCopingEntry(raw);
    if (!entry) continue;
    const key = `${entry.kind}:${entry.techniqueId}`;
    const list = groups.get(key) ?? [];
    list.push(entry);
    groups.set(key, list);
  }
  const summaries: TechniqueFeedbackSummary[] = [];
  for (const list of groups.values()) {
    const paired = list.filter(
      (e) => e.distressBefore !== null && e.distressAfter !== null,
    );
    const befores = paired.map((e) => e.distressBefore as number);
    const afters = paired.map((e) => e.distressAfter as number);
    const meanBefore = mean(befores);
    const meanAfter = mean(afters);
    const yes = list.filter((e) => e.helpful === 'yes').length;
    const somewhat = list.filter((e) => e.helpful === 'somewhat').length;
    const no = list.filter((e) => e.helpful === 'no').length;
    const answered = yes + somewhat + no;
    summaries.push({
      techniqueId: list[0].techniqueId,
      kind: list[0].kind,
      nTotal: list.length,
      nRated: paired.length,
      meanBefore,
      meanAfter,
      meanDelta:
        meanBefore !== null && meanAfter !== null
          ? meanBefore - meanAfter
          : null,
      improvedCount: paired.filter(
        (e) => (e.distressAfter as number) < (e.distressBefore as number),
      ).length,
      improvedShare: paired.length
        ? paired.filter(
            (e) => (e.distressAfter as number) < (e.distressBefore as number),
          ).length / paired.length
        : null,
      helpfulShare: answered ? (yes + 0.5 * somewhat) / answered : null,
      helpfulAnswered: answered,
      helpfulYes: yes,
      helpfulSomewhat: somewhat,
      helpfulNo: no,
      nRatedAnswered: paired.filter((e) => e.helpful !== null).length,
      lastUsedAt: Math.max(...list.map((e) => e.createdAt)),
      sufficient:
        paired.filter((e) => e.helpful !== null).length >=
        MIN_RATED_FOR_RANKING,
    });
  }
  return summaries;
}

export interface CopingRanking {
  /** nRatedAnswered >= 3, largest meanDelta first; ties: higher n, recency. */
  ranked: TechniqueFeedbackSummary[];
  /** Rated at least once but below the ranking gate (or unrated). */
  insufficient: TechniqueFeedbackSummary[];
}

export function rankTechniquesByFeedback(
  entries: readonly CopingEntry[],
  options: { window?: CopingWindow; now?: number } = {},
): CopingRanking {
  const summaries = summarizeCopingFeedback(entries, options);
  const ranked = summaries
    .filter((s) => s.sufficient && s.meanDelta !== null)
    .sort(
      (a, b) =>
        (b.meanDelta as number) - (a.meanDelta as number) ||
        b.nRated - a.nRated ||
        b.lastUsedAt - a.lastUsedAt,
    );
  const insufficient = summaries
    .filter((s) => !s.sufficient)
    .sort((a, b) => b.nRated - a.nRated || b.lastUsedAt - a.lastUsedAt);
  return { ranked, insufficient };
}
