import { EGO_STATES, TIME_MODES, type DailyCheckin, type EgoState, type TimeMode } from './types';
import { asClass } from './episodes';

export const mean = (xs: (number | null | undefined)[]): number | null => {
  const v = xs.filter((x): x is number => x != null && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
export const round1 = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);

export interface HalfComparison {
  moodFirst: number | null; moodSecond: number | null;
  anxietyFirst: number | null; anxietySecond: number | null;
  sleepFirst: number | null; sleepSecond: number | null;
  /** Answered days in each half (mood), so wording can stay honest. */
  nFirst: number; nSecond: number;
}

export interface ReportData {
  daysLogged: number; daysInPeriod: number;
  /** Of daysLogged, how many were logged later than their day (#500).
   *  They count as answered for their date, but are named as
   *  backfilled so denominators stay transparent. */
  backfilledDays: number;
  moodMean: number | null; anxietyMean: number | null; anxietyPeakMean: number | null;
  sleepMean: number | null;
  /** Answered-day denominators, so every average can cite its n. */
  moodDays: number; anxietyDays: number; sleepDays: number;
  sleepQualityMean: number | null; sleepQualityDays: number;
  /** Check-in episodes classified as panic only (never no/unsure). */
  panicTotal: number; panicDays: number;
  bestDay: DailyCheckin | null; worstDay: DailyCheckin | null;
  timeAvgHours: Record<TimeMode, number | null>;
  timePct: Record<TimeMode, number | null>;
  /** Days with a real (non all-zero) time split. */
  timeDays: number;
  egogramMean: Record<EgoState, number | null>; // independent 0-4 means, NOT normalised
  egogramDays: number;
  egogramStateDays: Record<EgoState, number>;
  avoidanceDays: number;
  /** null when approach was never asked/answered — never printed as 0. */
  approachDays: number | null;
  /** Mean beliefBefore − beliefAfter; negative means belief rose. */
  beliefDrop: number | null;
  beliefPairs: number;
  topPlaces: [string, number][]; topSensations: [string, number][]; topHelped: [string, number][];
  /** Days in the period with no check-in, and the longest run of them. */
  missedDays: number;
  longestGapDays: number;
  halves: HalfComparison | null;
}

const topCounts = (items: (string | undefined)[], n = 3): [string, number][] => {
  const m = new Map<string, number>();
  items.forEach((i) => { if (i) m.set(i, (m.get(i) ?? 0) + 1); });
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
};

const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const DAY = 86400000;

/** A time split counts only if some waking time was actually allocated. */
export const hasRealTime = (c: DailyCheckin): boolean =>
  !!c.timeStructuring &&
  TIME_MODES.some((m) => (c.timeStructuring!.allocations[m] ?? 0) > 0);

export function aggregate(
  checkins: DailyCheckin[],
  daysInPeriod: number,
  window?: { start: string; end: string },
): ReportData {
  const byDate = new Map<string, DailyCheckin>();
  [...checkins].sort((a, b) => a.date.localeCompare(b.date)).forEach((c) => byDate.set(c.date, c));
  const sorted = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  const withMood = sorted.filter((c) => c.mood != null);
  const timeDaysList = sorted.filter(hasRealTime);
  const timeAvgHours = {} as Record<TimeMode, number | null>;
  const timePct = {} as Record<TimeMode, number | null>;
  for (const mode of TIME_MODES) {
    timeAvgHours[mode] = timeDaysList.length ? mean(timeDaysList.map((c) => c.timeStructuring!.allocations[mode] / 60)) : null;
    timePct[mode] = timeDaysList.length
      ? mean(timeDaysList.map((c) => (c.timeStructuring!.wakingMinutes ? (c.timeStructuring!.allocations[mode] / c.timeStructuring!.wakingMinutes) * 100 : null)))
      : null;
  }
  const egogramMean = {} as Record<EgoState, number | null>;
  for (const s of EGO_STATES) {
    egogramMean[s] = mean(sorted.flatMap((c) => (c.egogram?.answers ?? []).filter((a) => a.state === s).map((a) => a.value)));
  }
  const egogramDays = sorted.filter((c) => c.egogram?.answers.some((a) => a.value != null)).length;
  const egogramStateDays = Object.fromEntries(
    EGO_STATES.map((s) => [s, sorted.filter((c) => c.egogram?.answers.some((a) => a.state === s && a.value != null)).length]),
  ) as Record<EgoState, number>;

  // Panic counts come from episodes the user classified as panic.
  // Days that only carry a count (no episode detail) still count.
  const panicEps = sorted.flatMap((c) =>
    c.episodes.filter((e) => asClass(e.classification) === 'yes'));
  let panicTotal = panicEps.length;
  const panicDaySet = new Set(
    sorted.filter((c) => c.episodes.some((e) => asClass(e.classification) === 'yes'))
      .map((c) => c.date),
  );
  for (const c of sorted) {
    if (c.episodes.length === 0 && c.panicCount > 0) {
      panicTotal += c.panicCount;
      panicDaySet.add(c.date);
    }
  }
  const beliefDiffs = panicEps
    .map((e) => (e.beliefBefore != null && e.beliefAfter != null ? e.beliefBefore - e.beliefAfter : null))
    .filter((x): x is number => x != null);

  // Missed days / longest gap, using the real calendar window when given.
  let longestGapDays = 0;
  if (window) {
    const logged = new Set(sorted.map((c) => c.date));
    let run = 0;
    for (let t = dayMs(window.start); t <= dayMs(window.end); t += DAY) {
      const key = new Date(t).toISOString().slice(0, 10);
      run = logged.has(key) ? 0 : run + 1;
      longestGapDays = Math.max(longestGapDays, run);
    }
  } else if (sorted.length > 1) {
    for (let i = 1; i < sorted.length; i += 1) {
      const gap = Math.round((dayMs(sorted[i].date) - dayMs(sorted[i - 1].date)) / DAY) - 1;
      longestGapDays = Math.max(longestGapDays, gap);
    }
  }

  // First half vs second half of the period (by calendar midpoint).
  let halves: HalfComparison | null = null;
  if (window && daysInPeriod >= 14) {
    const mid = dayMs(window.start) + Math.floor(daysInPeriod / 2) * DAY;
    const first = sorted.filter((c) => dayMs(c.date) < mid);
    const second = sorted.filter((c) => dayMs(c.date) >= mid);
    const nFirst = first.filter((c) => c.mood != null).length;
    const nSecond = second.filter((c) => c.mood != null).length;
    if (nFirst >= 3 && nSecond >= 3) {
      halves = {
        moodFirst: mean(first.map((c) => c.mood)),
        moodSecond: mean(second.map((c) => c.mood)),
        anxietyFirst: mean(first.map((c) => c.anxietyAvg)),
        anxietySecond: mean(second.map((c) => c.anxietyAvg)),
        sleepFirst: mean(first.map((c) => c.sleepHours)),
        sleepSecond: mean(second.map((c) => c.sleepHours)),
        nFirst, nSecond,
      };
    }
  }

  const approachAnswered = sorted.filter((c) => c.approach != null);
  return {
    daysLogged: sorted.length, daysInPeriod,
    backfilledDays: sorted.filter((c) => c.backfilled).length,
    moodMean: mean(sorted.map((c) => c.mood)),
    anxietyMean: mean(sorted.map((c) => c.anxietyAvg)),
    anxietyPeakMean: mean(sorted.map((c) => c.anxietyPeak)),
    sleepMean: mean(sorted.map((c) => c.sleepHours)),
    moodDays: withMood.length,
    anxietyDays: sorted.filter((c) => c.anxietyAvg != null).length,
    sleepDays: sorted.filter((c) => c.sleepHours != null).length,
    sleepQualityMean: mean(sorted.map((c) => c.sleepQuality)),
    sleepQualityDays: sorted.filter((c) => c.sleepQuality != null).length,
    panicTotal,
    panicDays: panicDaySet.size,
    bestDay: withMood.length ? withMood.reduce((a, b) => ((b.mood ?? -1) > (a.mood ?? -1) ? b : a)) : null,
    worstDay: withMood.length ? withMood.reduce((a, b) => ((b.mood ?? 99) < (a.mood ?? 99) ? b : a)) : null,
    timeAvgHours, timePct, timeDays: timeDaysList.length,
    egogramMean, egogramDays, egogramStateDays,
    avoidanceDays: sorted.filter((c) => c.avoidance).length,
    approachDays: approachAnswered.length
      ? approachAnswered.filter((c) => c.approach).length
      : null,
    beliefDrop: beliefDiffs.length ? mean(beliefDiffs) : null,
    beliefPairs: beliefDiffs.length,
    topPlaces: topCounts(panicEps.map((e) => e.place)),
    topSensations: topCounts(panicEps.map((e) => e.sensation)),
    topHelped: topCounts(panicEps.map((e) => e.whatHelped)),
    missedDays: Math.max(0, daysInPeriod - sorted.length),
    longestGapDays,
    halves,
  };
}

/** Egogram bars only with enough days: ≥5 of last 7 (brief round 2). */
export const egogramBarsReady = (d: ReportData) => d.egogramDays >= 5;
