import { describe, expect, it } from 'vitest';
import {
  latestSleepByDate,
  smallStepIndexForDate,
  summarizeDashboard,
  type DashboardSummaryInput,
} from './dashboardSummary';
import { emptyTime, type DailyCheckIn } from './checkin';
import type { SleepLog } from '../types';

// Local noon on 2026-12-25; offsets are local days from there.
const now = new Date(2026, 11, 25, 12, 0, 0);
const at = (dayOffset: number, hour = 10) => {
  const d = new Date(now);
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
};
const key = (dayOffset: number) => {
  const d = new Date(now);
  d.setDate(d.getDate() + dayOffset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const checkin = (
  dayOffset: number,
  patch: Partial<DailyCheckIn> = {},
): DailyCheckIn => ({
  date: key(dayOffset),
  sleepHours: 7,
  time: emptyTime(),
  followUps: {},
  egogram: {},
  mood: null,
  anxietyAvg: null,
  anxietyPeak: null,
  anxietyNow: null,
  panic: {
    hadEpisode: false,
    caffeine: '',
    place: '',
    sensation: '',
    fearedThought: '',
    beliefPeak: null,
    beliefAfter: null,
    avoidance: '',
    whatHelped: '',
  },
  note: '',
  createdAt: at(dayOffset, 20),
  updatedAt: at(dayOffset, 20),
  ...patch,
});

const sleep = (
  dayOffset: number,
  hours: number,
  createdAt = at(dayOffset, 8),
): SleepLog => ({ date: key(dayOffset), hours, quality: 'okay', createdAt });

const empty: DashboardSummaryInput = {
  now,
  moods: [],
  checkins: [],
  sleepLogs: [],
  sessions: [],
  records: [],
  episodes: [],
};

describe('summarizeDashboard', () => {
  it('is empty and suggests mood first for a brand-new user', () => {
    const s = summarizeDashboard(empty);
    expect(s.hasAnyData).toBe(false);
    expect(s.todayMood).toBeNull();
    expect(s.checkinDoneToday).toBe(false);
    expect(s.sleepToday).toBeNull();
    expect(s.streak).toBe(0);
    expect(s.avgSleep7).toBeNull();
    expect(s.sleepNights7).toBe(0);
    expect(s.last7).toHaveLength(7);
    expect(s.last7[6].key).toBe(key(0));
    expect(s.nextStep).toBe('mood');
  });

  it('streak includes mood-only, sleep-only and check-in-only days', () => {
    const s = summarizeDashboard({
      ...empty,
      moods: [{ mood: 'calm', createdAt: at(0) }],
      sleepLogs: [sleep(-1, 7)],
      checkins: [checkin(-2)],
      sessions: [{ techniqueId: 'box', kind: 'technique', createdAt: at(-3) }],
    });
    expect(s.streak).toBe(4);
    expect(s.activeDays7).toBe(4);
  });

  it('streak ending yesterday still counts before anything is logged today', () => {
    const s = summarizeDashboard({
      ...empty,
      checkins: [checkin(-1), checkin(-2)],
    });
    expect(s.streak).toBe(2);
  });

  it('today mood is the latest source: check-in score can win, face can win back', () => {
    const faceFirst = summarizeDashboard({
      ...empty,
      moods: [{ mood: 'anxious', createdAt: at(0, 9) }],
      checkins: [checkin(0, { mood: 6, updatedAt: at(0, 21) })],
    });
    expect(faceFirst.todayMood).toEqual({
      kind: 'score',
      score: 6,
      at: at(0, 21),
    });

    const faceLater = summarizeDashboard({
      ...empty,
      moods: [{ mood: 'calm', createdAt: at(0, 22) }],
      checkins: [checkin(0, { mood: 6, updatedAt: at(0, 21) })],
    });
    expect(faceLater.todayMood).toMatchObject({ kind: 'label', mood: 'calm' });
  });

  it('a check-in without a mood score does not invent one', () => {
    const s = summarizeDashboard({ ...empty, checkins: [checkin(0)] });
    expect(s.checkinDoneToday).toBe(true);
    expect(s.todayMood).toBeNull();
    expect(s.moodDays7).toBe(0);
  });

  it('duplicate sleep dates: latest createdAt wins everywhere', () => {
    const logs = [sleep(0, 5, at(0, 7)), sleep(0, 8, at(0, 9)), sleep(-1, 6)];
    expect(latestSleepByDate(logs).get(key(0))?.hours).toBe(8);
    const s = summarizeDashboard({ ...empty, sleepLogs: logs });
    expect(s.sleepToday?.hours).toBe(8);
    expect(s.last7[6].sleepHours).toBe(8);
    expect(s.avgSleep7).toBe(7);
    // Duplicate date counts once: 2 nights, not 3 logs (#472).
    expect(s.sleepNights7).toBe(2);
  });

  it('sleepNights7 counts 1 and 7 nights (#472)', () => {
    expect(
      summarizeDashboard({ ...empty, sleepLogs: [sleep(0, 6)] }).sleepNights7,
    ).toBe(1);
    const week = [0, -1, -2, -3, -4, -5, -6].map((d) => sleep(d, 7));
    const s = summarizeDashboard({ ...empty, sleepLogs: week });
    expect(s.sleepNights7).toBe(7);
    expect(s.avgSleep7).toBe(7);
  });

  it('next step walks mood → sleep → practice → check-in → small step → done', () => {
    const mood = [{ mood: 'okay' as const, createdAt: at(0) }];
    expect(summarizeDashboard({ ...empty, moods: mood }).nextStep).toBe(
      'sleep',
    );
    const withSleep = { ...empty, moods: mood, sleepLogs: [sleep(0, 7)] };
    expect(summarizeDashboard(withSleep).nextStep).toBe('practice');
    const withPractice = {
      ...withSleep,
      sessions: [
        { techniqueId: 'box', kind: 'technique' as const, createdAt: at(0) },
      ],
    };
    expect(summarizeDashboard(withPractice).nextStep).toBe('checkin');
    const withCheckin = { ...withPractice, checkins: [checkin(0)] };
    expect(summarizeDashboard(withCheckin).nextStep).toBe('small-step');
    const done = {
      ...withCheckin,
      sessions: [
        ...withCheckin.sessions,
        {
          techniqueId: 'small-step',
          kind: 'small-step' as const,
          createdAt: at(0),
        },
      ],
    };
    const s = summarizeDashboard(done);
    expect(s.nextStep).toBe('done');
    expect(s.smallStepDoneToday).toBe(true);
    expect(s.practicesToday).toBe(2);
  });

  it('last 7 days excludes day -7 and counts practices/check-ins in window', () => {
    const s = summarizeDashboard({
      ...empty,
      checkins: [checkin(-6), checkin(-7)],
      sessions: [
        { techniqueId: 'a', kind: 'technique', createdAt: at(-6) },
        { techniqueId: 'b', kind: 'technique', createdAt: at(-7) },
        { techniqueId: 'c', kind: 'meditation', createdAt: at(0) },
      ],
    });
    expect(s.checkinDays7).toBe(1);
    expect(s.practices7).toBe(2);
    expect(s.last7[0].key).toBe(key(-6));
  });
});

describe('canonical episode counts', () => {
  const ep = (patch: Record<string, unknown>) =>
    ({
      symptoms: [],
      intensity: 5,
      context: '',
      afterwards: '',
      classification: 'yes',
      minutesToNormal: null,
      createdAt: at(0),
      ...patch,
    }) as never;

  it('counts only yes, de-duplicated, bucketed by localDate', () => {
    const s = summarizeDashboard({
      ...empty,
      episodes: [
        // Manual linked episode + deterministic check-in doc: one panic.
        ep({
          id: 'manual-1',
          linkedCheckinDate: key(-1),
          localDate: key(-1),
          createdAt: at(0),
        }),
        ep({
          id: `checkin_${key(-1)}`,
          linkedCheckinDate: key(-1),
          localDate: key(-1),
          createdAt: at(0),
        }),
        // Not panic: never counted.
        ep({ id: 'no-1', classification: 'no', localDate: key(-1) }),
        ep({ id: 'unsure-1', classification: 'unsure', localDate: key(0) }),
        // Backfilled: belongs to its localDate, not createdAt day.
        ep({ id: 'back-1', localDate: key(-2), createdAt: at(0) }),
      ],
    });
    const byKey = new Map(s.last7.map((d) => [d.key, d.episodes]));
    expect(byKey.get(key(-1))).toBe(1);
    expect(byKey.get(key(-2))).toBe(1);
    expect(byKey.get(key(0))).toBe(0);
  });
});

describe('smallStepIndexForDate', () => {
  it('rotates at LOCAL midnight, not UTC midnight', () => {
    // 2026-12-25 00:30 local vs 2026-12-24 23:30 local: different local
    // dates must give consecutive indices whatever the timezone is.
    const before = smallStepIndexForDate(new Date(2026, 11, 24, 23, 30), 18);
    const after = smallStepIndexForDate(new Date(2026, 11, 25, 0, 30), 18);
    expect(after).toBe((before + 1) % 18);
    // Same local date, morning and night: same step all day.
    expect(smallStepIndexForDate(new Date(2026, 11, 25, 5, 0), 18)).toBe(after);
    expect(smallStepIndexForDate(new Date(2026, 11, 25, 23, 59), 18)).toBe(
      after,
    );
  });

  it('stays in range and handles an empty list', () => {
    expect(smallStepIndexForDate(now, 0)).toBe(0);
    for (let d = 1; d <= 31; d += 1) {
      const idx = smallStepIndexForDate(new Date(2026, 0, d), 18);
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(18);
    }
  });
});
