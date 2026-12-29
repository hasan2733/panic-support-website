/**
 * Opt-in previous-period comparison for the report (#482).
 *
 * The previous window is the same-length calendar window immediately
 * before the current one. Wording is descriptive only: it says what was
 * logged/recorded in each period, never that health improved/worsened
 * and never why. Every number carries a denominator for both periods.
 *
 * Gates (documented thresholds):
 * - Means (sleep/mood/anxiety) need at least 5 answered days/nights in
 *   BOTH periods.
 * - Counts (panic episodes, practice sessions) need at least 5 logged
 *   check-in days in BOTH periods, so an empty/sparse period is never
 *   read as a real zero.
 * - Any gated comparison is also suppressed when the relevant coverage
 *   differs by more than 34 percentage points between periods, because
 *   a delta would mostly describe logging coverage, not the measure.
 * Coverage itself is always shown as logged days / days in period.
 */
import { aggregate } from './aggregate';
import { filterAllData, type AllReportData } from './allData';
import { unifyEpisodes } from './episodes';
import type { DailyCheckin, Lang } from './types';
import { inReportWindow, previousReportWindow, type ReportWindow } from './window';
import { toBengaliDigits } from '../i18n/digits';

export const PREVIOUS_PERIOD_MIN_DAYS = 5;
export const PREVIOUS_PERIOD_MAX_COVERAGE_GAP = 0.34;

export interface PreviousPeriodStats {
  window: ReportWindow;
  daysLogged: number;
  daysInPeriod: number;
  panicEpisodes: number;
  panicDays: number;
  sleepMean: number | null;
  sleepNights: number;
  moodMean: number | null;
  moodDays: number;
  anxietyMean: number | null;
  anxietyDays: number;
  practiceSessions: number;
}

export interface PreviousPeriodRow {
  id: 'coverage' | 'panic' | 'sleep' | 'mood' | 'anxiety' | 'practice';
  label: string;
  current: string;
  previous: string;
  shown: boolean;
  reason?: string;
}

export interface PreviousPeriodComparison {
  current: PreviousPeriodStats;
  previous: PreviousPeriodStats;
  narrative: string[];
  rows: PreviousPeriodRow[];
}

function statsFor(
  checkins: DailyCheckin[],
  extraAll: AllReportData,
  window: ReportWindow,
): PreviousPeriodStats {
  const rows = checkins
    .filter((c) => inReportWindow(c.date, window))
    .sort((a, b) => a.date.localeCompare(b.date));
  const extra = filterAllData(extraAll, window.start, window.end);
  const d = aggregate(rows, window.daysInPeriod, window);
  // Canonical de-duplication: a check-in episode and its tracker copy
  // count once. Count-only check-in days (panicCount with no episode
  // detail) still count, matching aggregate()'s panicTotal rule.
  const unified = unifyEpisodes(rows, extra.trackerEpisodes);
  const countOnly = rows.filter((c) => c.episodes.length === 0 && c.panicCount > 0);
  const panicDaySet = new Set(unified.panic.map((e) => e.date));
  countOnly.forEach((c) => panicDaySet.add(c.date));
  return {
    window,
    daysLogged: d.daysLogged,
    daysInPeriod: window.daysInPeriod,
    panicEpisodes:
      unified.panic.length +
      countOnly.reduce((sum, c) => sum + Math.max(0, c.panicCount), 0),
    panicDays: panicDaySet.size,
    sleepMean: d.sleepMean,
    sleepNights: d.sleepDays,
    moodMean: d.moodMean,
    moodDays: d.moodDays,
    anxietyMean: d.anxietyMean,
    anxietyDays: d.anxietyDays,
    practiceSessions: extra.practice?.length ?? 0,
  };
}

const num = (lang: Lang, value: number, digits = 0): string => {
  const text = digits > 0 ? value.toFixed(digits) : String(Math.round(value));
  return lang === 'bn' ? toBengaliDigits(text) : text;
};
const meanText = (lang: Lang, value: number | null): string =>
  value == null ? '–' : num(lang, value, 1);

function gateReason(
  lang: Lang,
  currentN: number,
  previousN: number,
  daysInPeriod: number,
  kind: 'answered' | 'logged',
): string | undefined {
  const bn = lang === 'bn';
  if (currentN < PREVIOUS_PERIOD_MIN_DAYS || previousN < PREVIOUS_PERIOD_MIN_DAYS) {
    return bn
      ? `দেখানো হয়নি: দুই সময়েই অন্তত ${num(lang, PREVIOUS_PERIOD_MIN_DAYS)}টি ${kind === 'answered' ? 'উত্তর দেওয়া দিন/রাত' : 'লগ করা দিন'} লাগবে (এই সময়ে ${num(lang, currentN)}, আগের সময়ে ${num(lang, previousN)})। অনুপস্থিত দিন শূন্য হিসেবে গোনা হয়নি।`
      : `Not shown: each period needs at least ${PREVIOUS_PERIOD_MIN_DAYS} ${kind === 'answered' ? 'answered days/nights' : 'logged days'} (this period ${currentN}, previous period ${previousN}). Missing days are not counted as zero.`;
  }
  if (Math.abs(currentN - previousN) / daysInPeriod > PREVIOUS_PERIOD_MAX_COVERAGE_GAP) {
    return bn
      ? `দেখানো হয়নি: দুই সময়ের লগ/উত্তরের কভারেজ অনেক আলাদা (এই সময়ে ${num(lang, currentN)}/${num(lang, daysInPeriod)}, আগের সময়ে ${num(lang, previousN)}/${num(lang, daysInPeriod)}), তাই পার্থক্যটি বিভ্রান্ত করতে পারে।`
      : `Not shown: logging/answered coverage differs too much between periods (this period ${currentN}/${daysInPeriod}, previous period ${previousN}/${daysInPeriod}), so a difference could mislead.`;
  }
  return undefined;
}

export function buildPreviousPeriodComparison(
  checkins: DailyCheckin[],
  extraAll: AllReportData,
  currentWindow: ReportWindow,
  lang: Lang,
): PreviousPeriodComparison {
  const bn = lang === 'bn';
  const current = statsFor(checkins, extraAll, currentWindow);
  const previous = statsFor(checkins, extraAll, previousReportWindow(currentWindow));
  const days = currentWindow.daysInPeriod;

  const coverage = (s: PreviousPeriodStats) =>
    bn
      ? `${num(lang, s.daysLogged)}/${num(lang, s.daysInPeriod)} দিন লগ করা`
      : `${s.daysLogged}/${s.daysInPeriod} days logged`;
  const panic = (s: PreviousPeriodStats) =>
    bn
      ? `${num(lang, s.panicEpisodes)}টি এপিসোড (${num(lang, s.panicDays)} দিনে; ${coverage(s)})`
      : `${s.panicEpisodes} episodes on ${s.panicDays} days (${coverage(s)})`;
  const sleep = (s: PreviousPeriodStats) =>
    bn
      ? `গড় ${meanText(lang, s.sleepMean)} ঘণ্টা (${num(lang, s.sleepNights)} রাত)`
      : `average ${meanText(lang, s.sleepMean)}h (${s.sleepNights} nights)`;
  const mood = (s: PreviousPeriodStats) =>
    bn
      ? `গড় ${meanText(lang, s.moodMean)}/${num(lang, 10)} (${num(lang, s.moodDays)} উত্তর দেওয়া দিন)`
      : `average ${meanText(lang, s.moodMean)}/10 (${s.moodDays} answered days)`;
  const anxiety = (s: PreviousPeriodStats) =>
    bn
      ? `গড় ${meanText(lang, s.anxietyMean)}/${num(lang, 10)} (${num(lang, s.anxietyDays)} উত্তর দেওয়া দিন)`
      : `average ${meanText(lang, s.anxietyMean)}/10 (${s.anxietyDays} answered days)`;
  const practice = (s: PreviousPeriodStats) =>
    bn
      ? `${num(lang, s.practiceSessions)}টি সেশন (${num(lang, s.daysInPeriod)} দিনের সময়ে; ${coverage(s)})`
      : `${s.practiceSessions} sessions in ${s.daysInPeriod} days (${coverage(s)})`;

  const countReason = gateReason(lang, current.daysLogged, previous.daysLogged, days, 'logged');
  const rows: PreviousPeriodRow[] = [
    {
      id: 'coverage',
      label: bn ? 'চেক-ইন কভারেজ' : 'Check-in coverage',
      current: coverage(current),
      previous: coverage(previous),
      shown: true,
    },
    {
      id: 'panic',
      label: bn ? 'প্যানিক এপিসোড (লগ করা)' : 'Panic episodes recorded',
      current: panic(current),
      previous: panic(previous),
      shown: !countReason,
      reason: countReason,
    },
    {
      id: 'sleep',
      label: bn ? 'ঘুম' : 'Sleep',
      current: sleep(current),
      previous: sleep(previous),
      shown: !gateReason(lang, current.sleepNights, previous.sleepNights, days, 'answered'),
      reason: gateReason(lang, current.sleepNights, previous.sleepNights, days, 'answered'),
    },
    {
      id: 'mood',
      label: bn ? 'মেজাজ' : 'Mood',
      current: mood(current),
      previous: mood(previous),
      shown: !gateReason(lang, current.moodDays, previous.moodDays, days, 'answered'),
      reason: gateReason(lang, current.moodDays, previous.moodDays, days, 'answered'),
    },
    {
      id: 'anxiety',
      label: bn ? 'উদ্বেগ' : 'Anxiety',
      current: anxiety(current),
      previous: anxiety(previous),
      shown: !gateReason(lang, current.anxietyDays, previous.anxietyDays, days, 'answered'),
      reason: gateReason(lang, current.anxietyDays, previous.anxietyDays, days, 'answered'),
    },
    {
      id: 'practice',
      label: bn ? 'অনুশীলন সেশন' : 'Practice sessions',
      current: practice(current),
      previous: practice(previous),
      shown: !countReason,
      reason: countReason,
    },
  ];

  const direction = (a: number, b: number, more: string, fewer: string, same: string) =>
    a > b ? more : a < b ? fewer : same;
  const narrative: string[] = [
    bn
      ? `এই সময়ে ${coverage(current)}; আগের একই দৈর্ঘ্যের সময়ে ${coverage(previous)}। এটি শুধু লগ করা তথ্যের বর্ণনা — কোনো কারণ বা স্বাস্থ্যের সিদ্ধান্ত নয়।`
      : `In this period you logged check-ins on ${coverage(current)}; in the previous same-length period, ${coverage(previous)}. This describes logged data only — it is not a cause or a health judgement.`,
  ];
  if (previous.daysLogged === 0) {
    narrative.push(
      bn
        ? 'আগের সময়ে কোনো চেক-ইন দিন লগ করা নেই, তাই এপিসোড, ঘুম, মেজাজ, উদ্বেগ ও অনুশীলনের তুলনা দেখানো হয়নি। অনুপস্থিত দিন শূন্য হিসেবে গোনা হয়নি।'
        : 'The previous period has no logged check-in days, so episode, sleep, mood, anxiety and practice comparisons are not shown. Missing days are not counted as zero.',
    );
  } else {
    const parts: string[] = [];
    parts.push(
      bn
        ? `চেক-ইন ${direction(current.daysLogged, previous.daysLogged, 'বেশি দিনে', 'কম দিনে', 'একই সংখ্যক দিনে')} লগ করা হয়েছে`
        : `check-ins were logged on ${direction(current.daysLogged, previous.daysLogged, 'more days', 'fewer days', 'the same number of days')}`,
    );
    if (!countReason) {
      parts.push(
        bn
          ? `প্যানিক এপিসোড ${direction(current.panicEpisodes, previous.panicEpisodes, 'বেশি', 'কম', 'একই সংখ্যক')} লগ করা হয়েছে`
          : `${direction(current.panicEpisodes, previous.panicEpisodes, 'more', 'fewer', 'the same number of')} panic episodes were recorded`,
      );
      parts.push(
        bn
          ? `অনুশীলন সেশন ${direction(current.practiceSessions, previous.practiceSessions, 'বেশি', 'কম', 'একই সংখ্যক')} লগ করা হয়েছে`
          : `${direction(current.practiceSessions, previous.practiceSessions, 'more', 'fewer', 'the same number of')} practice sessions were logged`,
      );
    }
    narrative.push(
      bn
        ? `আগের সময়ের তুলনায়, ${parts.join('; ')}। নিচের টেবিলে প্রতিটি সংখ্যার সঙ্গে দুই সময়েরই হর (denominator) দেওয়া আছে।`
        : `Compared with the previous period, ${parts.join('; ')}. The table below gives the denominator for both periods beside every number.`,
    );
    if (rows.some((r) => !r.shown)) {
      narrative.push(
        bn
          ? 'কিছু তুলনা লুকানো হয়েছে, কারণ কোনো এক সময়ে যথেষ্ট উত্তর/লগ করা দিন নেই অথবা কভারেজের পার্থক্য অনেক বেশি; প্রতিটি লুকানো সারিতে কারণ দেওয়া আছে।'
          : 'Some comparisons are hidden because one period has too few answered/logged days or coverage differs too much; each hidden row gives its reason.',
      );
    }
  }

  return { current, previous, narrative, rows };
}
