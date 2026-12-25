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
import { localDateKey, streakOf } from './streak';
import type {
  Episode,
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
  episodes: readonly Episode[];
}

/** Latest entry per local date; ties go to the later array element. */
export function latestSleepByDate<T extends SleepLog>(
  sleepLogs: readonly T[],
): Map<string, T> {
  const byDate = new Map<string, T>();
  for (const log of sleepLogs) {
    const current = byDate.get(log.date);
    if (!current || (log.createdAt ?? 0) >= (current.createdAt ?? 0)) {
      byDate.set(log.date, log);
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
  const sleepByDate = latestSleepByDate(input.sleepLogs);
  const checkinByDate = latestCheckinByDate(input.checkins);
  const todayCheckin = checkinByDate.get(todayKey) ?? null;

  // Today's mood: whichever source was written last — the one-tap face
  // (moodLogs) or the 0–10 score inside today's daily check-in.
  const latestMoodLog = input.moods
    .filter((m) => localDateKey(new Date(m.createdAt)) === todayKey)
    .reduce<MoodLog | null>(
      (best, m) => (!best || m.createdAt >= best.createdAt ? m : best),
      null,
    );
  let todayMood: TodayMood = null;
  if (latestMoodLog) {
    todayMood = {
      kind: 'label',
      mood: latestMoodLog.mood,
      at: latestMoodLog.createdAt,
    };
  }
  if (
    todayCheckin &&
    typeof todayCheckin.mood === 'number' &&
    (!todayMood || (todayCheckin.updatedAt ?? 0) > todayMood.at)
  ) {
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
  input.episodes.forEach((e) => addTs(e.createdAt));
  input.moods.forEach((m) => addTs(m.createdAt));
  sleepByDate.forEach((_log, date) => activeDays.add(date));
  checkinByDate.forEach((_checkin, date) => activeDays.add(date));

  const moodDays = new Set(
    input.moods.map((m) => localDateKey(new Date(m.createdAt))),
  );
  checkinByDate.forEach((checkin, date) => {
    if (typeof checkin.mood === 'number') moodDays.add(date);
  });
  const practicesByDay = new Map<string, number>();
  input.sessions.forEach((s) => {
    const key = localDateKey(new Date(s.createdAt));
    practicesByDay.set(key, (practicesByDay.get(key) ?? 0) + 1);
  });
  const episodesByDay = new Map<string, number>();
  input.episodes.forEach((e) => {
    const key = localDateKey(new Date(e.createdAt));
    episodesByDay.set(key, (episodesByDay.get(key) ?? 0) + 1);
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
