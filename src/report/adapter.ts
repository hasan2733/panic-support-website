/**
 * Adapter: Phase 1 stored DailyCheckIn (src/lib/checkin.ts) → report
 * DailyCheckin (src/report/types.ts). Missing stays null, never zero.
 *
 * Unfilled defaults are not data: a fresh check-in starts with
 * sleepHours = 7 and an all-zero time split. If the time split is
 * still all zero, the user never allocated waking time, so
 * timeStructuring is null; and if sleep is still exactly the 7h
 * default with no time allocated, sleep is treated as not answered
 * (null) rather than a real 7-hour night — a fabricated average is
 * worse than an honest missing value. Allocating any time (which is
 * scaled against sleep) or moving sleep off 7 makes it real data.
 */
import {
  EGOGRAM_ITEMS,
  TIME_CATEGORIES,
  dayIndex,
  wakingHours,
  type DailyCheckIn,
} from '../lib/checkin';
import type { DailyCheckin, TimeMode } from './types';

const CAFFEINE = { '': null, none: 'none', usual: 'one', more: 'twoPlus' } as const;

/** The untouched sleep slider value in a blank check-in. */
export const DEFAULT_SLEEP_HOURS = 7;

export function toReportCheckin(c: DailyCheckIn): DailyCheckin {
  const allocations = Object.fromEntries(
    TIME_CATEGORIES.map((t) => [t.id, Math.round((c.time[t.id] || 0) * 60)]),
  ) as Record<TimeMode, number>;
  const allocatedMinutes = Object.values(allocations).reduce((a, b) => a + b, 0);
  const timeAnswered = allocatedMinutes > 0;
  const sleepAnswered = timeAnswered || c.sleepHours !== DEFAULT_SLEEP_HOURS;
  const answers = Object.entries(c.egogram)
    .map(([questionId, value]) => {
      const item = EGOGRAM_ITEMS.find((i) => i.id === questionId);
      return item ? { questionId, state: item.state, value } : null;
    })
    .filter((a): a is NonNullable<typeof a> => a !== null);
  const followUps = Object.fromEntries(
    Object.entries(c.followUps ?? {}).filter(([, v]) => v && v.trim()),
  ) as Partial<Record<TimeMode, string>>;
  const p = c.panic;
  return {
    schemaVersion: 1,
    date: c.date,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'local',
    sleepHours: sleepAnswered ? c.sleepHours : null,
    sleepQuality: null,
    mood: c.mood,
    anxietyAvg: c.anxietyAvg,
    anxietyPeak: c.anxietyPeak,
    anxietyNow: c.anxietyNow,
    panicCount: p.hadEpisode ? 1 : 0,
    episodes: p.hadEpisode
      ? [{
          // Deterministic id matching the canonical episode doc id, so
          // the report can dedupe check-in vs tracker copies by id.
          id: `checkin_${c.date}`,
          linkedCheckinDate: c.date,
          source: 'checkin' as const,
          classification: 'yes' as const,
          place: p.place || undefined,
          sensation: p.sensation || undefined,
          fearedThought: p.fearedThought || undefined,
          peak: c.anxietyPeak ?? 0,
          beliefBefore: p.beliefPeak ?? undefined,
          beliefAfter: p.beliefAfter ?? undefined,
          avoided: p.avoidance || undefined,
          whatHelped: p.whatHelped || undefined,
        }]
      : [],
    caffeine: CAFFEINE[p.caffeine] ?? null,
    avoidance: p.avoidance ? true : null,
    approach: null,
    rumination: null,
    stress: null,
    timeStructuring: timeAnswered
      ? {
          wakingMinutes: Math.round(wakingHours(c.sleepHours) * 60),
          allocations,
        }
      : null,
    egogram: answers.length
      ? { bankVersion: 1, rotationIndex: ((dayIndex(c.date) % 5) + 5) % 5, answers }
      : null,
    followUps: Object.keys(followUps).length ? followUps : undefined,
    note: c.note || undefined,
  };
}

export const toReportCheckins = (list: DailyCheckIn[]): DailyCheckin[] =>
  [...list].sort((a, b) => a.date.localeCompare(b.date)).map(toReportCheckin);
