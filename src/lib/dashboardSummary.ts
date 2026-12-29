/**
 * Pure Dashboard summary: today's state, the last 7 local days, streak and
 * the one gentle next step, derived from every live source the Dashboard
 * subscribes to (mood logs, daily check-ins, sleep logs, practice sessions,
 * thought records, episodes) so the strip, pattern and streak can never
 * disagree with each other. No React, no I/O — unit-tested directly.
 *
 * Dates are LOCAL calendar days throughout (Asia/Dhaka mornings must count
 * as today, not as yesterday UTC). `localDateKey`/`streakOf` from
 * ./streak are the single implementation; do not re-implement them here.
 */
import type { DailyCheckIn } from './checkin';
import {
  canonicalMoodByDate,
  dedupeEpisodes,
  episodeLocalDate,
  isPanicEpisode,
  sleepLogId,
  type EpisodeWithId,
  type MoodLogWithId,
} from './canonicalData';
import { localDateKey, streakOf } from './streak';
import type {
  MoodLog,
  PracticeSession,
  SleepLog,
  ThoughtRecord,
} from '../types';

export type NextStepKind =
  'mood' | 'sleep' | 'practice' | 'checkin' | 'small-step' | 'done';

export type TodayMood =
  | { kind: 'label'; mood: MoodLog['mood']; at: number }
  | { kind: 'score'; score: number; at: number }
  | null;

export interface DashboardDay {
  key: string;
  date: Date;
  active: boolean;
  mood: boolean;
  checkin: boolean;
  sleepHours: number | null;
  practices: number;
  episodes: number;
}

export interface DashboardSummary {
  todayKey: string;
  todayMood: TodayMood;
  checkinDoneToday: boolean;
  /** Latest sleep entry logged today (duplicate dates: latest wins). */
  sleepToday: SleepLog | null;
  practicesToday: number;
  smallStepDoneToday: boolean;
  streak: number;
  last7: DashboardDay[];
  activeDays7: number;
  checkinDays7: number;
  moodDays7: number;
  practices7: number;
  /** Mean of the latest entry per night over the last 7 days, or null. */
  avgSleep7: number | null;
  /** Nights avgSleep7 is based on (0-7; duplicate dates count once). */
  sleepNights7: number;
  hasAnyData: boolean;
  nextStep: NextStepKind;
}

export interface DashboardSummaryInput {
  now?: Date;
  moods: readonly MoodLog[];
  checkins: readonly DailyCheckIn[];
  sleepLogs: readonly SleepLog[];
  sessions: readonly PracticeSession[];
  records: readonly ThoughtRecord[];
  /** Raw episode docs (with ids); canonicalised inside. */
  episodes: readonly EpisodeWithId[];
}

/**
 * Canonical sleep entry per local date: latest updatedAt (falling
 * back to createdAt) wins, deterministic sleep_{date} wins ties —
 * the same rule as canonicalSleepByDate/report/check-in (P1-5).
 */
export function latestSleepByDate<
  T extends SleepLog & { id?: string; updatedAt?: number; localDate?: string },
>(sleepLogs: readonly T[]): Map<string, T> {
  const stamp = (log: T) => log.updatedAt ?? log.createdAt ?? 0;
  const byDate = new Map<string, T>();
  for (const log of sleepLogs) {
    const date = log.date || log.localDate;
    if (!date) continue;
    const current = byDate.get(date);
    if (
      !current ||
      stamp(log) > stamp(current) ||
      (stamp(log) === stamp(current) && log.id === sleepLogId(date))
    ) {
      byDate.set(date, log);
    }
  }
  return byDate;
}

/** Latest check-in per local date (cloud/local merge already dedupes). */
export function latestCheckinByDate(
  checkins: readonly DailyCheckIn[],
): Map<string, DailyCheckIn> {
  const byDate = new Map<string, DailyCheckIn>();
  for (const checkin of checkins) {
    const current = byDate.get(checkin.date);
    if (!current || (checkin.updatedAt ?? 0) >= (current.updatedAt ?? 0)) {
      byDate.set(checkin.date, checkin);
    }
  }
  return byDate;
}

/**
 * Small-step rotation by LOCAL date: the step changes at local midnight,
 * not at 06:00 Dhaka (UTC midnight). Day index is computed from the local
 * calendar components, so it is stable across timezones for a given date.
 */
export function smallStepIndexForDate(date: Date, count: number): number {
  if (count <= 0) return 0;
  const dayIndex = Math.floor(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000,
  );
  return ((dayIndex % count) + count) % count;
}

export function summarizeDashboard(
  input: DashboardSummaryInput,
): DashboardSummary {
  const now = input.now ?? new Date();
  const todayKey = localDateKey(now);
  const checkinByDate = latestCheckinByDate(input.checkins);
  const todayCheckin = checkinByDate.get(todayKey) ?? null;
  // Sleep: canonical sleep logs merged with check-in sleep (guest
  // sleep lives only in the check-in), newer source wins per date.
  // The untouched blank-draft default (7h, no quality) is not
  // recorded sleep and never fabricates a night.
  const sleepByDate = new Map<string, SleepLog & { updatedAt?: number }>(
    latestSleepByDate(input.sleepLogs),
  );
  checkinByDate.forEach((checkin, date) => {
    const recorded = Boolean(checkin.sleepQuality) || checkin.sleepHours !== 7;
    if (!recorded || typeof checkin.sleepHours !== 'number') return;
    const current = sleepByDate.get(date);
    const currentStamp = current
      ? (current.updatedAt ?? current.createdAt ?? 0)
      : -1;
    if ((checkin.updatedAt ?? 0) >= currentStamp) {
      sleepByDate.set(date, {
        date,
        hours: checkin.sleepHours,
        quality: checkin.sleepQuality ?? current?.quality ?? 'okay',
        createdAt: checkin.createdAt,
        updatedAt: checkin.updatedAt,
      });
    }
  });

  // Today's mood: whichever source was written last — the one-tap face
  // (moodLogs) or the 0–10 score inside today's daily check-in.
  // Canonical one-mood-per-date pick (latest updatedAt), not the
  // latest append by createdAt (P1-2/P1-5).
  const moodByDate = canonicalMoodByDate(
    input.moods as readonly MoodLogWithId[],
  );
  const latestMoodLog = moodByDate.get(todayKey) ?? null;
  let todayMood: TodayMood = null;
  if (latestMoodLog) {
    todayMood = {
      kind: 'label',
      mood: latestMoodLog.mood,
      at: latestMoodLog.updatedAt ?? latestMoodLog.createdAt,
    };
  }
  if (
    todayCheckin &&
    typeof todayCheckin.mood === 'number' &&
    (!todayMood || (todayCheckin.updatedAt ?? 0) > todayMood.at)
  ) {
    // A newer check-in mood wins. A null check-in mood does not
    // clear a dashboard mood here: clearing in the check-in deletes
    // the canonical mood doc at save time, and a check-in that
    // never recorded mood must not erase a dashboard tap.
    todayMood = {
      kind: 'score',
      score: todayCheckin.mood,
      at: todayCheckin.updatedAt ?? 0,
    };
  }

  const practicesToday = input.sessions.filter(
    (s) => localDateKey(new Date(s.createdAt)) === todayKey,
  ).length;
  const smallStepDoneToday = input.sessions.some(
    (s) =>
      s.kind === 'small-step' &&
      localDateKey(new Date(s.createdAt)) === todayKey,
  );

  // Streak counts a day as lived-in if ANY source has an entry that day:
  // practice, journal, episode, mood face, sleep log or daily check-in.
  const activeDays = new Set<string>();
  const addTs = (ts?: number) => {
    if (ts) activeDays.add(localDateKey(new Date(ts)));
  };
  input.sessions.forEach((s) => addTs(s.createdAt));
  input.records.forEach((r) => addTs(r.createdAt));
  // Canonical episode rule (same as tracker/report): de-duplicated,
  // only classification 'yes' counts as panic, bucketed by the local
  // date the episode belongs to — not raw docs by createdAt.
  const panic = dedupeEpisodes(input.episodes).filter(isPanicEpisode);
  panic.forEach((e) => {
    const key = episodeLocalDate(e);
    if (key) activeDays.add(key);
  });
  moodByDate.forEach((_m, date) => activeDays.add(date));
  sleepByDate.forEach((_log, date) => activeDays.add(date));
  checkinByDate.forEach((_checkin, date) => activeDays.add(date));

  const moodDays = new Set<string>();
  moodByDate.forEach((_m, date) => {
    if (date) moodDays.add(date);
  });
  checkinByDate.forEach((checkin, date) => {
    if (typeof checkin.mood === 'number') moodDays.add(date);
  });
  const practicesByDay = new Map<string, number>();
  input.sessions.forEach((s) => {
    const key = localDateKey(new Date(s.createdAt));
    practicesByDay.set(key, (practicesByDay.get(key) ?? 0) + 1);
  });
  const episodesByDay = new Map<string, number>();
  panic.forEach((e) => {
    const key = episodeLocalDate(e);
    if (key) episodesByDay.set(key, (episodesByDay.get(key) ?? 0) + 1);
  });

  const last7: DashboardDay[] = [];
  const noon = new Date(now);
  noon.setHours(12, 0, 0, 0);
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = new Date(noon);
    date.setDate(noon.getDate() - offset);
    const key = localDateKey(date);
    last7.push({
      key,
      date,
      active: activeDays.has(key),
      mood: moodDays.has(key),
      checkin: checkinByDate.has(key),
      sleepHours: sleepByDate.get(key)?.hours ?? null,
      practices: practicesByDay.get(key) ?? 0,
      episodes: episodesByDay.get(key) ?? 0,
    });
  }

  const sleepNights = last7.filter((d) => d.sleepHours !== null);
  const avgSleep7 = sleepNights.length
    ? Math.round(
        (sleepNights.reduce((sum, d) => sum + (d.sleepHours ?? 0), 0) /
          sleepNights.length) *
          10,
      ) / 10
    : null;

  const checkinDoneToday = todayCheckin !== null;
  const sleepToday = sleepByDate.get(todayKey) ?? null;

  // One gentle next step, easiest first. The evening check-in is suggested
  // only after the quicker things, so mornings are never pushed into it.
  const nextStep: NextStepKind = !todayMood
    ? 'mood'
    : !sleepToday
      ? 'sleep'
      : practicesToday === 0
        ? 'practice'
        : !checkinDoneToday
          ? 'checkin'
          : !smallStepDoneToday
            ? 'small-step'
            : 'done';

  return {
    todayKey,
    todayMood,
    checkinDoneToday,
    sleepToday,
    practicesToday,
    smallStepDoneToday,
    streak: streakOf(activeDays, now),
    last7,
    activeDays7: last7.filter((d) => d.active).length,
    checkinDays7: last7.filter((d) => d.checkin).length,
    moodDays7: last7.filter((d) => d.mood).length,
    practices7: last7.reduce((sum, d) => sum + d.practices, 0),
    avgSleep7,
    sleepNights7: sleepNights.length,
    hasAnyData:
      input.moods.length > 0 ||
      input.checkins.length > 0 ||
      input.sleepLogs.length > 0 ||
      input.sessions.length > 0 ||
      input.records.length > 0 ||
      input.episodes.length > 0,
    nextStep,
  };
}
