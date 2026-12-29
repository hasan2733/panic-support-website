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
  checkinLoggedAt,
  dayIndex,
  isBackfilledCheckin,
  wakingHours,
  type DailyCheckIn,
} from '../lib/checkin';
import type { DailyCheckin, TimeMode } from './types';

const CAFFEINE = {
  '': null,
  none: 'none',
  usual: 'one',
  more: 'twoPlus',
} as const;

/** The untouched sleep slider value in a blank check-in. */
export const DEFAULT_SLEEP_HOURS = 7;

const finiteOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;
const strOrUndef = (v: unknown): string | undefined =>
  typeof v === 'string' && v ? v : undefined;

/**
 * Corrupt/partial stored check-ins (old imports, hand-edited storage)
 * must degrade to missing values, never crash the report: every
 * nested object and number is read defensively.
 */
export function toReportCheckin(c: DailyCheckIn): DailyCheckin {
  const raw = (c ?? {}) as Partial<DailyCheckIn>;
  const time = (raw.time ?? {}) as DailyCheckIn['time'];
  const sleepHoursRaw = finiteOrNull(raw.sleepHours);
  const allocations = Object.fromEntries(
    TIME_CATEGORIES.map((t) => [
      t.id,
      Math.round((finiteOrNull(time[t.id]) ?? 0) * 60),
    ]),
  ) as Record<TimeMode, number>;
  const allocatedMinutes = Object.values(allocations).reduce(
    (a, b) => a + b,
    0,
  );
  const timeAnswered = allocatedMinutes > 0;
  const sleepAnswered =
    sleepHoursRaw !== null &&
    (timeAnswered || sleepHoursRaw !== DEFAULT_SLEEP_HOURS);
  const answers = Object.entries(raw.egogram ?? {})
    .map(([questionId, value]) => {
      const item = EGOGRAM_ITEMS.find((i) => i.id === questionId);
      return item ? { questionId, state: item.state, value } : null;
    })
    .filter((a): a is NonNullable<typeof a> => a !== null);
  const followUps = Object.fromEntries(
    Object.entries(raw.followUps ?? {}).filter(
      ([, v]) => typeof v === 'string' && v.trim(),
    ),
  ) as Partial<Record<TimeMode, string>>;
  const p = (raw.panic ?? {}) as DailyCheckIn['panic'];
  const date = typeof raw.date === 'string' ? raw.date : '';
  return {
    schemaVersion: 1,
    date,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'local',
    sleepHours: sleepAnswered ? sleepHoursRaw : null,
    sleepQuality: null,
    mood: finiteOrNull(raw.mood),
    anxietyAvg: finiteOrNull(raw.anxietyAvg),
    anxietyPeak: finiteOrNull(raw.anxietyPeak),
    anxietyNow: finiteOrNull(raw.anxietyNow),
    panicCount: p.hadEpisode ? 1 : 0,
    episodes: p.hadEpisode
      ? [
          {
            // Deterministic id matching the canonical episode doc id, so
            // the report can dedupe check-in vs tracker copies by id.
            id: `checkin_${date}`,
            linkedCheckinDate: date,
            source: 'checkin' as const,
            classification: 'yes' as const,
            place: strOrUndef(p.place),
            sensation: strOrUndef(p.sensation),
            fearedThought: strOrUndef(p.fearedThought),
            peak: finiteOrNull(raw.anxietyPeak) ?? 0,
            beliefBefore: finiteOrNull(p.beliefPeak) ?? undefined,
            beliefAfter: finiteOrNull(p.beliefAfter) ?? undefined,
            avoided: strOrUndef(p.avoidance),
            whatHelped: strOrUndef(p.whatHelped),
          },
        ]
      : [],
    caffeine: CAFFEINE[p.caffeine as keyof typeof CAFFEINE] ?? null,
    avoidance: p.avoidance ? true : null,
    approach: null,
    rumination: null,
    stress: null,
    timeStructuring: timeAnswered
      ? {
          wakingMinutes: Math.round(
            wakingHours(sleepHoursRaw ?? DEFAULT_SLEEP_HOURS) * 60,
          ),
          allocations,
        }
      : null,
    egogram: answers.length
      ? {
          bankVersion: 1,
          rotationIndex: ((dayIndex(date) % 5) + 5) % 5,
          answers,
        }
      : null,
    followUps: Object.keys(followUps).length ? followUps : undefined,
    note: strOrUndef(raw.note),
    // Honest backfill provenance (#500): carried through, counted
    // separately in the report, never silently merged as same-day.
    loggedAt: checkinLoggedAt(raw as DailyCheckIn) ?? undefined,
    backfilled: isBackfilledCheckin(raw as DailyCheckIn),
  };
}

export const toReportCheckins = (list: DailyCheckIn[]): DailyCheckin[] =>
  [...(list ?? [])]
    .filter((c) => c && typeof c.date === 'string' && c.date)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(toReportCheckin);
