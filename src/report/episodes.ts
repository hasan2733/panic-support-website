/**
 * Defensive episode unification for the report.
 *
 * The same real-world episode can exist twice: once inside a daily
 * check-in (`panic.hadEpisode`) and once in the episode tracker. The
 * data layer is making episodes canonical (deterministic
 * `checkin_{date}` ids, `linkedCheckinDate`, `source`), but the report
 * must not double-count even before/without that migration, and must
 * never count an episode the user classified as "no" or "unsure" as a
 * panic episode.
 *
 * Dedupe rules (only strong identity signals — never merge on date
 * alone, two episodes can share a day):
 *  1. Same non-empty `id` on a check-in episode and a tracker episode.
 *  2. Tracker episode whose `linkedCheckinDate` matches a check-in day
 *     that has an episode (or whose id is `checkin_{thatDate}`).
 *  3. Duplicate ids inside the tracker list itself.
 * A merged episode keeps tracker detail (symptoms/intensity) plus
 * check-in detail (belief before/after, place, what helped).
 */
import type { DailyCheckin } from './types';
import type { ReportTrackerEpisode } from './allData';

export type EpisodeClass = 'yes' | 'no' | 'unsure';

export interface UnifiedEpisode {
  date: string;
  /** Local hour logged (0-23) when known; check-in rows have none. */
  hour: number | null;
  source: 'checkin' | 'tracker' | 'both';
  classification: EpisodeClass;
  intensity: number | null;
  symptoms: string[];
  context: string;
  afterwards: string;
  minutesToNormal: number | null;
  place?: string;
  sensation?: string;
  fearedThought?: string;
  beliefBefore?: number;
  beliefAfter?: number;
  whatHelped?: string;
  avoided?: string;
}

/**
 * Only an explicit 'yes' counts as panic (same rule as
 * lib/canonicalData.isPanicEpisode). Check-in-derived episodes pass
 * fallback 'yes' (hadEpisode is the claim); a tracker row with a
 * missing/unknown classification is 'unsure', never panic.
 */
export const asClass = (
  v: string | undefined | null,
  fallback: EpisodeClass = 'yes',
): EpisodeClass => (v === 'yes' || v === 'no' || v === 'unsure' ? v : fallback);

const checkinIdDate = (id: string | undefined): string | null => {
  const m = id?.match(/^checkin_(\d{4}-\d{2}-\d{2})$/);
  return m ? m[1] : null;
};

export interface UnifiedEpisodes {
  all: UnifiedEpisode[];
  /** Episodes counted as panic (classification yes only). */
  panic: UnifiedEpisode[];
  unsure: UnifiedEpisode[];
  notPanic: UnifiedEpisode[];
  panicDays: number;
  /** How many duplicate records were merged away. */
  duplicatesMerged: number;
}

export function unifyEpisodes(
  checkins: DailyCheckin[],
  tracker: ReportTrackerEpisode[],
): UnifiedEpisodes {
  const out: UnifiedEpisode[] = [];
  const byId = new Map<string, UnifiedEpisode>();
  const checkinEpByDate = new Map<string, UnifiedEpisode>();
  let duplicatesMerged = 0;

  for (const c of [...checkins].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const e of c.episodes) {
      const u: UnifiedEpisode = {
        date: c.date,
        hour: null,
        source: 'checkin',
        classification: asClass(e.classification),
        intensity: e.peak || null,
        symptoms: e.sensation ? [e.sensation] : [],
        context: e.place ?? '',
        afterwards: e.outcome ?? '',
        minutesToNormal: e.durationMin ?? null,
        place: e.place,
        sensation: e.sensation,
        fearedThought: e.fearedThought,
        beliefBefore: e.beliefBefore,
        beliefAfter: e.beliefAfter,
        whatHelped: e.whatHelped,
        avoided: e.avoided,
      };
      if (e.id && byId.has(e.id)) {
        duplicatesMerged += 1;
        continue;
      }
      if (e.id) byId.set(e.id, u);
      if (!checkinEpByDate.has(c.date)) checkinEpByDate.set(c.date, u);
      out.push(u);
    }
  }

  const seenTrackerIds = new Set<string>();
  for (const t of tracker) {
    if (t.id) {
      if (seenTrackerIds.has(t.id)) {
        duplicatesMerged += 1;
        continue;
      }
      seenTrackerIds.add(t.id);
    }
    const linkedDate = t.linkedCheckinDate ?? checkinIdDate(t.id) ?? undefined;
    const match =
      (t.id ? byId.get(t.id) : undefined) ??
      (linkedDate ? checkinEpByDate.get(linkedDate) : undefined);
    if (match && match.source !== 'both') {
      // Same episode seen from both sides: enrich, do not recount.
      match.source = 'both';
      match.symptoms = [...new Set([...t.symptoms, ...match.symptoms])];
      if (t.intensity) match.intensity = t.intensity;
      if (t.context) match.context = t.context;
      if (t.afterwards) match.afterwards = t.afterwards;
      if (t.minutesToNormal != null) match.minutesToNormal = t.minutesToNormal;
      if (t.hour != null) match.hour = t.hour;
      // The user's own classification wins over the check-in default.
      match.classification = asClass(t.classification, 'unsure');
      duplicatesMerged += 1;
      continue;
    }
    if (match && match.source === 'both') {
      duplicatesMerged += 1;
      continue;
    }
    out.push({
      date: t.date,
      hour: t.hour ?? null,
      source: 'tracker',
      classification: asClass(t.classification, 'unsure'),
      intensity: t.intensity || null,
      symptoms: t.symptoms,
      context: t.context,
      afterwards: t.afterwards,
      minutesToNormal: t.minutesToNormal,
    });
  }

  out.sort((a, b) => a.date.localeCompare(b.date));
  const panic = out.filter((e) => e.classification === 'yes');
  return {
    all: out,
    panic,
    unsure: out.filter((e) => e.classification === 'unsure'),
    notPanic: out.filter((e) => e.classification === 'no'),
    panicDays: new Set(panic.map((e) => e.date)).size,
    duplicatesMerged,
  };
}
