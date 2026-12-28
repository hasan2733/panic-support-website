/**
 * Personal Panic Pattern Intelligence — pure, rule-based episode
 * pattern logic. Descriptive only: counts, shares and medians from
 * the person's own logs, always with denominators and an explicit
 * uncertainty tier. Nothing here diagnoses, predicts, or claims a
 * cause; a bucket is only called "recurring" when it is both
 * repeated (count >= 3) and a substantial share (>= 1/3) of the
 * episodes where that field was answered.
 *
 * Only episodes the user classified 'yes' count as panic. 'unsure'
 * and 'no' are counted separately and never enter a pattern.
 * Context/place recurrence uses the exact normalised text the user
 * wrote (case/whitespace only) — a trigger is never inferred from
 * free text.
 */
import type { Lang } from './types';

export interface PatternEpisodeInput {
  /** Local calendar day YYYY-MM-DD. */
  date: string;
  /** Local hour 0-23 when known; null/undefined = not recorded. */
  hour?: number | null;
  classification?: string;
  intensity?: number | null;
  minutesToNormal?: number | null;
  context?: string;
  place?: string;
  symptoms?: string[];
  whatHelped?: string;
}

export type UncertaintyTier = 'insufficient' | 'early' | 'clearer';

export interface FrequencyBucket {
  label: string;
  start: string;
  end: string;
  count: number;
  /** 'panic' >0; zero days split by whether anything was logged. */
  state: 'panic' | 'logged-no-panic' | 'no-log' | 'unknown';
}

export interface BandCount {
  id: string;
  count: number;
  /** Share of answered episodes (0-1); 0 when none answered. */
  share: number;
}

export interface Distribution {
  answered: number;
  missing: number;
  median: number | null;
  mean: number | null;
  min: number | null;
  max: number | null;
  bands: BandCount[];
}

export interface RecurrenceEntry {
  /** Display label (user's own wording for free-text fields). */
  label: string;
  count: number;
  /** Episodes where this field was answered. */
  denominator: number;
  share: number;
  recurring: boolean;
}

export interface Recurrence {
  answered: number;
  missing: number;
  entries: RecurrenceEntry[];
}

export interface EpisodePatterns {
  /** Panic episodes (classification 'yes', valid date, in window). */
  total: number;
  panicDays: number;
  episodesPerWeek: number | null;
  unsure: number;
  notPanic: number;
  /** Rows dropped for an unusable date — never silently counted. */
  invalidDate: number;
  tier: UncertaintyTier;
  start: string;
  end: string;
  frequency: FrequencyBucket[];
  frequencyUnit: 'day' | 'week';
  intensity: Distribution;
  duration: Distribution;
  timeOfDay: Recurrence;
  weekday: Recurrence;
  context: Recurrence;
  symptoms: Recurrence;
  helped: Recurrence;
}

export const tierFor = (panicCount: number): UncertaintyTier =>
  panicCount < 5 ? 'insufficient' : panicCount < 12 ? 'early' : 'clearer';

/**
 * Tier for a claim about one field: gated on how many episodes
 * actually answered that field, not just the total panic count.
 * 12 episodes with time recorded for only 3 is 'insufficient' for a
 * time-of-day claim, however clear the overall picture looks.
 */
export const tierForField = (answered: number, total: number): UncertaintyTier =>
  tierFor(Math.min(answered, total));

export const isRecurring = (count: number, denominator: number): boolean =>
  denominator > 0 && count >= 3 && count / denominator >= 1 / 3;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;
const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const keyOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const validDate = (d: unknown): d is string =>
  typeof d === 'string' && DATE_RE.test(d) && !Number.isNaN(dayMs(d));

export const normaliseText = (v: string): string =>
  v.trim().replace(/\s+/g, ' ').toLowerCase();

const finite = (v: number | null | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v);

export function median(xs: number[]): number | null {
  const clean = xs.filter(finite).sort((a, b) => a - b);
  if (!clean.length) return null;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
}

function distribution(
  values: (number | null | undefined)[],
  total: number,
  bands: { id: string; test: (v: number) => boolean }[],
): Distribution {
  const answered = values.filter(finite);
  return {
    answered: answered.length,
    missing: total - answered.length,
    median: median(answered),
    mean: answered.length
      ? answered.reduce((a, b) => a + b, 0) / answered.length
      : null,
    min: answered.length ? Math.min(...answered) : null,
    max: answered.length ? Math.max(...answered) : null,
    bands: bands.map((b) => {
      const count = answered.filter(b.test).length;
      return {
        id: b.id,
        count,
        share: answered.length ? count / answered.length : 0,
      };
    }),
  };
}

/** Recurrence over one value per episode (null = not answered). */
function recurrence(
  values: (string | null)[],
  total: number,
  fixedLabels?: string[],
): Recurrence {
  const answeredValues = values.filter((v): v is string => v !== null);
  const counts = new Map<string, { label: string; count: number }>();
  for (const label of fixedLabels ?? []) {
    counts.set(normaliseText(label), { label, count: 0 });
  }
  for (const v of answeredValues) {
    const key = normaliseText(v);
    const cur = counts.get(key);
    if (cur) cur.count += 1;
    else counts.set(key, { label: v.trim().replace(/\s+/g, ' '), count: 1 });
  }
  const denominator = answeredValues.length;
  const entries = [...counts.values()]
    .map((e) => ({
      label: e.label,
      count: e.count,
      denominator,
      share: denominator ? e.count / denominator : 0,
      recurring: isRecurring(e.count, denominator),
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return { answered: denominator, missing: total - denominator, entries };
}

/** Recurrence over multi-value fields (symptoms): one vote per episode per value. */
function multiRecurrence(lists: string[][], total: number): Recurrence {
  const answeredLists = lists.filter((l) => l.length > 0);
  const counts = new Map<string, { label: string; count: number }>();
  for (const list of answeredLists) {
    for (const key of new Set(list.map(normaliseText).filter(Boolean))) {
      const cur = counts.get(key);
      if (cur) cur.count += 1;
      else {
        const original = list.find((x) => normaliseText(x) === key) ?? key;
        counts.set(key, { label: original.trim(), count: 1 });
      }
    }
  }
  const denominator = answeredLists.length;
  const entries = [...counts.values()]
    .map((e) => ({
      label: e.label,
      count: e.count,
      denominator,
      share: denominator ? e.count / denominator : 0,
      recurring: isRecurring(e.count, denominator),
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return { answered: denominator, missing: total - denominator, entries };
}

export const TIME_OF_DAY_IDS = [
  'night',
  'morning',
  'afternoon',
  'evening',
] as const;
export const WEEKDAY_IDS = [
  'sun',
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
] as const;

export function episodePatterns(
  episodes: PatternEpisodeInput[],
  opts: { start?: string; end?: string; loggedDates?: string[] } = {},
): EpisodePatterns {
  const rows = Array.isArray(episodes) ? episodes : [];
  let invalidDate = 0;
  const dated = rows.filter((e) => {
    if (validDate(e?.date)) return true;
    invalidDate += 1;
    return false;
  });
  const dates = dated.map((e) => e.date).sort();
  const start = validDate(opts.start) ? opts.start : (dates[0] ?? '');
  const end = validDate(opts.end) ? opts.end : (dates[dates.length - 1] ?? '');
  const inWindow = dated.filter(
    (e) => (!start || e.date >= start) && (!end || e.date <= end),
  );
  const panic = inWindow.filter((e) => e.classification === 'yes');
  const total = panic.length;
  const spanDays =
    start && end ? Math.round((dayMs(end) - dayMs(start)) / DAY_MS) + 1 : 0;

  // Frequency: daily buckets up to 31 days, then 7-day buckets.
  const frequencyUnit: 'day' | 'week' = spanDays > 31 ? 'week' : 'day';
  const frequency: FrequencyBucket[] = [];
  if (start && end && spanDays > 0) {
    // A tracker episode is itself a log: a day with only a
    // tracker entry (incl. 'no'/'unsure', which add no panic
    // count) must never read as "no log" just because the caller
    // passed check-in dates only.
    const logged = opts.loggedDates
      ? new Set([
          ...opts.loggedDates.filter(validDate),
          ...inWindow.map((e) => e.date),
        ])
      : null;
    const step = frequencyUnit === 'day' ? 1 : 7;
    for (let t = dayMs(start); t <= dayMs(end); t += step * DAY_MS) {
      const bStart = keyOf(t);
      const bEnd = keyOf(Math.min(t + (step - 1) * DAY_MS, dayMs(end)));
      const count = panic.filter(
        (e) => e.date >= bStart && e.date <= bEnd,
      ).length;
      let state: FrequencyBucket['state'] = 'unknown';
      if (count > 0) state = 'panic';
      else if (
        inWindow.some((e) => e.date >= bStart && e.date <= bEnd)
      ) {
        state = 'logged-no-panic';
      } else if (logged) {
        let anyLogged = false;
        for (let d = dayMs(bStart); d <= dayMs(bEnd); d += DAY_MS) {
          if (logged.has(keyOf(d))) anyLogged = true;
        }
        state = anyLogged ? 'logged-no-panic' : 'no-log';
      }
      frequency.push({
        label:
          frequencyUnit === 'day'
            ? bStart.slice(5)
            : `${bStart.slice(5)}–${bEnd.slice(5)}`,
        start: bStart,
        end: bEnd,
        count,
        state,
      });
    }
  }

  const hourOf = (e: PatternEpisodeInput): string | null =>
    finite(e.hour) && e.hour >= 0 && e.hour <= 23
      ? TIME_OF_DAY_IDS[Math.floor(e.hour / 6)]
      : null;
  const textOf = (v: string | undefined): string | null =>
    typeof v === 'string' && v.trim() ? v : null;

  return {
    total,
    panicDays: new Set(panic.map((e) => e.date)).size,
    episodesPerWeek: spanDays > 0 ? (total / spanDays) * 7 : null,
    unsure: inWindow.filter((e) => e.classification === 'unsure').length,
    notPanic: inWindow.filter((e) => e.classification === 'no').length,
    invalidDate,
    tier: tierFor(total),
    start,
    end,
    frequency,
    frequencyUnit,
    intensity: distribution(
      panic.map((e) =>
        finite(e.intensity) && e.intensity >= 1 && e.intensity <= 10
          ? e.intensity
          : null,
      ),
      total,
      [
        { id: '1-3', test: (v) => v <= 3 },
        { id: '4-6', test: (v) => v >= 4 && v <= 6 },
        { id: '7-10', test: (v) => v >= 7 },
      ],
    ),
    duration: distribution(
      panic.map((e) =>
        finite(e.minutesToNormal) && e.minutesToNormal >= 0
          ? e.minutesToNormal
          : null,
      ),
      total,
      [
        { id: '<10', test: (v) => v < 10 },
        { id: '10-30', test: (v) => v >= 10 && v <= 30 },
        { id: '>30', test: (v) => v > 30 },
      ],
    ),
    timeOfDay: recurrence(panic.map(hourOf), total, [...TIME_OF_DAY_IDS]),
    weekday: recurrence(
      panic.map((e) => WEEKDAY_IDS[new Date(dayMs(e.date)).getUTCDay()]),
      total,
      [...WEEKDAY_IDS],
    ),
    context: recurrence(
      panic.map((e) => textOf(e.place) ?? textOf(e.context)),
      total,
    ),
    symptoms: multiRecurrence(
      panic.map((e) =>
        Array.isArray(e.symptoms)
          ? e.symptoms.filter((s) => typeof s === 'string' && s.trim())
          : [],
      ),
      total,
    ),
    helped: recurrence(
      panic.map((e) => textOf(e.whatHelped)),
      total,
    ),
  };
}

export const uncertaintyText = (tier: UncertaintyTier, lang: Lang): string =>
  lang === 'bn'
    ? {
        insufficient: 'লগ করা এপিসোড এখনো কম, তাই এটিকে এখনো ধাঁচ বলা যাবে না।',
        early: 'এটি একটি প্রাথমিক ছবি — আরও কয়েকটি লগে এটি বদলে যেতে পারে।',
        clearer: 'আপনার লগে এগুলো একসঙ্গে যেতে দেখা যায় — এটি কারণের প্রমাণ নয়।',
      }[tier]
    : {
        insufficient: 'Not enough logged episodes to call this a pattern yet.',
        early: 'An early picture — a few more logs could change it.',
        clearer:
          'These tend to go together in your logs — that is not proof of cause.',
      }[tier];

const fmt = (v: number | null): string =>
  v == null ? '–' : String(Math.round(v * 10) / 10);

export const timeOfDayLabel = (id: string, lang: Lang): string =>
  lang === 'bn'
    ? ((
        {
          night: 'রাত (00–06)',
          morning: 'সকাল (06–12)',
          afternoon: 'বিকেল (12–18)',
          evening: 'সন্ধ্যা (18–24)',
        } as Record<string, string>
      )[id] ?? id)
    : ((
        {
          night: 'Night (12am–6am)',
          morning: 'Morning (6am–12pm)',
          afternoon: 'Afternoon (12pm–6pm)',
          evening: 'Evening (6pm–12am)',
        } as Record<string, string>
      )[id] ?? id);

export const weekdayLabel = (id: string, lang: Lang): string =>
  lang === 'bn'
    ? ((
        {
          sun: 'রবিবার',
          mon: 'সোমবার',
          tue: 'মঙ্গলবার',
          wed: 'বুধবার',
          thu: 'বৃহস্পতিবার',
          fri: 'শুক্রবার',
          sat: 'শনিবার',
        } as Record<string, string>
      )[id] ?? id)
    : ((
        {
          sun: 'Sunday',
          mon: 'Monday',
          tue: 'Tuesday',
          wed: 'Wednesday',
          thu: 'Thursday',
          fri: 'Friday',
          sat: 'Saturday',
        } as Record<string, string>
      )[id] ?? id);

/**
 * Plain weekly/monthly summary sentences. Every number carries its
 * denominator; wording stays descriptive and non-causal in both
 * languages.
 */
export function episodePatternSummary(
  p: EpisodePatterns,
  lang: Lang,
  period: 'week' | 'month' | 'period' = 'period',
): string[] {
  const bn = lang === 'bn';
  const head =
    period === 'week'
      ? bn
        ? 'এই সপ্তাহে'
        : 'This week'
      : period === 'month'
        ? bn
          ? 'এই মাসে'
          : 'This month'
        : bn
          ? 'এই সময়ে'
          : 'In this period';
  if (p.total === 0) {
    return [
      bn
        ? `${head} প্যানিক হিসেবে লগ করা এপিসোড নেই (n=0)${p.unsure ? `; নিশ্চিত নয় এমন ${p.unsure}টি প্যানিক হিসেবে গোনা হয়নি` : ''}। লগ না থাকা মানেই কিছু ঘটেনি — এমন নয়।`
        : `${head}: no episodes logged as panic (n=0)${p.unsure ? `; ${p.unsure} marked unsure, not counted as panic` : ''}. No log does not mean nothing happened.`,
    ];
  }
  const out: string[] = [
    bn
      ? `${head}: ${p.panicDays} দিনে ${p.total}টি প্যানিক এপিসোড লগ হয়েছে (n=${p.total})${p.unsure || p.notPanic ? `; নিশ্চিত নয় ${p.unsure}টি ও প্যানিক নয় ${p.notPanic}টি আলাদা রাখা হয়েছে` : ''}।`
      : `${head}: ${p.total} panic episode${p.total === 1 ? '' : 's'} logged on ${p.panicDays} day${p.panicDays === 1 ? '' : 's'} (n=${p.total})${p.unsure || p.notPanic ? `; ${p.unsure} unsure and ${p.notPanic} not-panic kept separate` : ''}.`,
  ];
  if (p.intensity.answered) {
    out.push(
      bn
        ? `তীব্রতার মধ্যমা ${fmt(p.intensity.median)}/10 (পরিসর ${fmt(p.intensity.min)}–${fmt(p.intensity.max)}, ${p.total}টির মধ্যে ${p.intensity.answered}টিতে উত্তর আছে)।`
        : `Intensity median ${fmt(p.intensity.median)}/10 (range ${fmt(p.intensity.min)}–${fmt(p.intensity.max)}, answered in ${p.intensity.answered} of ${p.total}).`,
    );
  }
  if (p.duration.answered) {
    out.push(
      bn
        ? `স্বাভাবিক বোধ করতে লাগা সময়ের মধ্যমা প্রায় ${fmt(p.duration.median)} মিনিট (${p.total}টির মধ্যে ${p.duration.answered}টিতে উত্তর আছে, ${p.duration.missing}টিতে নেই)।`
        : `Back to feeling normal in about ${fmt(p.duration.median)} minutes (median, answered in ${p.duration.answered} of ${p.total}; ${p.duration.missing} not answered).`,
    );
  } else {
    out.push(
      bn
        ? `স্বাভাবিক বোধ করতে কতক্ষণ লেগেছে তা কোনো এপিসোডেই লগ হয়নি (0/${p.total})।`
        : `Time to feel normal was not logged for any episode (0 of ${p.total}).`,
    );
  }
  const topTime = p.timeOfDay.entries[0];
  const timeTier = tierForField(p.timeOfDay.answered, p.total);
  if (topTime && topTime.count > 0 && timeTier !== 'insufficient') {
    // "Most" only for a strict majority; a plurality is the largest
    // group, and a tie singles out no time of day at all.
    const tied =
      p.timeOfDay.entries.filter((e) => e.count === topTime.count).length > 1;
    const majority = topTime.count * 2 > p.timeOfDay.answered;
    const when = timeOfDayLabel(topTime.label, lang);
    out.push(
      bn
        ? tied
          ? `দিনের কোনো একটি সময়েই সবচেয়ে বেশি লগ হয়নি (সবচেয়ে বড় সংখ্যা ${p.timeOfDay.answered}টির মধ্যে ${topTime.count}টি; ${p.total}টি এপিসোডের মধ্যে ${p.timeOfDay.answered}টিতে সময় জানা আছে)। ${uncertaintyText(timeTier, lang)}`
          : majority
            ? `অর্ধেকের বেশি লগ হয়েছে ${when} সময়ে (${p.timeOfDay.answered}টির মধ্যে ${topTime.count}টি, যেগুলোতে সময় জানা আছে; ${p.total}টি এপিসোডের মধ্যে ${p.timeOfDay.answered}টিতে সময় জানা আছে)। ${uncertaintyText(timeTier, lang)}`
            : `সবচেয়ে বড় দলটি লগ হয়েছে ${when} সময়ে (${p.timeOfDay.answered}টির মধ্যে ${topTime.count}টি, যেগুলোতে সময় জানা আছে; ${p.total}টি এপিসোডের মধ্যে ${p.timeOfDay.answered}টিতে সময় জানা আছে)। ${uncertaintyText(timeTier, lang)}`
        : tied
          ? `No single time of day had the most logs (largest count ${topTime.count} of ${p.timeOfDay.answered} with a recorded time; time recorded for ${p.timeOfDay.answered} of ${p.total} episodes). ${uncertaintyText(timeTier, lang)}`
          : majority
            ? `Most were logged in the ${when.toLowerCase()} (${topTime.count} of ${p.timeOfDay.answered} with a recorded time; time recorded for ${p.timeOfDay.answered} of ${p.total} episodes). ${uncertaintyText(timeTier, lang)}`
            : `The largest group was logged in the ${when.toLowerCase()} (${topTime.count} of ${p.timeOfDay.answered} with a recorded time; time recorded for ${p.timeOfDay.answered} of ${p.total} episodes). ${uncertaintyText(timeTier, lang)}`,
    );
  } else if (topTime && topTime.count > 0) {
    // Per-field insufficient: counts only, no "most"/pattern claim.
    out.push(
      bn
        ? `${p.total}টি এপিসোডের মধ্যে ${p.timeOfDay.answered}টিতে সময় জানা আছে। ${uncertaintyText(timeTier, lang)}`
        : `Time was recorded for ${p.timeOfDay.answered} of ${p.total} episodes. ${uncertaintyText(timeTier, lang)}`,
    );
  } else {
    out.push(uncertaintyText(timeTier, lang));
  }
  // Recurring claims are gated on the answered count for that field:
  // 3 of 3 answered out of 12 episodes is not a recurring pattern.
  const claimable = (e: RecurrenceEntry) =>
    e.recurring && tierForField(e.denominator, p.total) !== 'insufficient';
  const recurring = [
    ...p.context.entries
      .filter(claimable)
      .slice(0, 1)
      .map((e) => ({ kind: 'context' as const, e })),
    ...p.symptoms.entries
      .filter(claimable)
      .slice(0, 1)
      .map((e) => ({ kind: 'symptom' as const, e })),
    ...p.helped.entries
      .filter(claimable)
      .slice(0, 1)
      .map((e) => ({ kind: 'helped' as const, e })),
  ];
  for (const { kind, e } of recurring) {
    out.push(
      bn
        ? `${kind === 'context' ? 'বারবার লেখা পরিস্থিতি' : kind === 'symptom' ? 'বারবার লগ হওয়া লক্ষণ' : 'বারবার লেখা সাহায্য'}: "${e.label}" (${e.denominator}টি উত্তরের মধ্যে ${e.count}টি; ${p.total}টি এপিসোডের মধ্যে ${e.denominator}টিতে উত্তর আছে)। এটি শুধু আপনার লগের বর্ণনা।`
        : `${kind === 'context' ? 'Repeatedly written context' : kind === 'symptom' ? 'Repeatedly logged symptom' : 'Repeatedly written as helping'}: "${e.label}" (${e.count} of ${e.denominator} answered; answered in ${e.denominator} of ${p.total} episodes). This describes your logs only.`,
    );
  }
  return out;
}
