import { describe, expect, it } from 'vitest';
import { emptyTime, type DailyCheckIn } from '../lib/checkin';
import { toReportCheckin } from './adapter';

const base: DailyCheckIn = {
  date: '2026-12-24',
  sleepHours: 7,
  time: { ...emptyTime(), activities: 7, games: 3 },
  followUps: {},
  egogram: { cp1: 3, np1: null },
  mood: 6,
  anxietyAvg: 4,
  anxietyPeak: 8,
  anxietyNow: 3,
  panic: {
    hadEpisode: true,
    caffeine: 'more',
    place: 'class',
    sensation: 'heart racing',
    fearedThought: 'I will faint',
    beliefPeak: 80,
    beliefAfter: 30,
    avoidance: 'left early',
    whatHelped: 'breathing',
  },
  note: 'hard day',
  createdAt: 1,
  updatedAt: 2,
};

describe('toReportCheckin', () => {
  it('maps hours to minutes, caffeine, episode mechanism fields', () => {
    const r = toReportCheckin(base);
    expect(r.timeStructuring?.wakingMinutes).toBe(17 * 60);
    expect(r.timeStructuring?.allocations.activities).toBe(420);
    expect(r.caffeine).toBe('twoPlus');
    expect(r.panicCount).toBe(1);
    expect(r.episodes[0]).toMatchObject({
      place: 'class',
      beliefBefore: 80,
      beliefAfter: 30,
    });
    expect(r.avoidance).toBe(true);
  });
  it("keeps didn't-come-up as null and unknown fields null, not zero", () => {
    const r = toReportCheckin(base);
    expect(r.egogram?.answers).toContainEqual({
      questionId: 'np1',
      state: 'NP',
      value: null,
    });
    expect(r.sleepQuality).toBeNull();
    expect(r.rumination).toBeNull();
  });
  it('no episode → empty episodes, panicCount 0', () => {
    const r = toReportCheckin({
      ...base,
      panic: { ...base.panic, hadEpisode: false, caffeine: '' },
    });
    expect(r.episodes).toEqual([]);
    expect(r.panicCount).toBe(0);
    expect(r.caffeine).toBeNull();
  });
});

describe('toReportCheckin corrupt data', () => {
  it('missing nested objects/numbers degrade to null, never crash', () => {
    const r = toReportCheckin({
      date: '2026-12-24',
      sleepHours: 'seven',
      time: null,
      egogram: null,
      followUps: { activities: 42 },
      mood: NaN,
      panic: null,
      note: 7,
    } as never);
    expect(r.sleepHours).toBeNull();
    expect(r.mood).toBeNull();
    expect(r.panicCount).toBe(0);
    expect(r.timeStructuring).toBeNull();
    expect(r.note).toBeUndefined();
  });
});

describe('backfill provenance in report (#500)', () => {
  it('carries loggedAt/backfilled through and counts them separately', async () => {
    const { aggregate } = await import('./aggregate');
    const noon = (d: string) => new Date(`${d}T12:00:00`).getTime();
    const backfilled = toReportCheckin({
      ...base,
      date: '2026-12-24',
      loggedAt: noon('2026-12-28'),
      createdAt: noon('2026-12-28'),
    });
    const sameDay = toReportCheckin({
      ...base,
      date: '2026-12-25',
      loggedAt: noon('2026-12-25'),
      createdAt: noon('2026-12-25'),
    });
    expect(backfilled.backfilled).toBe(true);
    expect(backfilled.loggedAt).toBe(noon('2026-12-28'));
    expect(sameDay.backfilled).toBe(false);
    const d = aggregate([backfilled, sameDay], 7);
    expect(d.daysLogged).toBe(2);
    expect(d.backfilledDays).toBe(1);
    expect(d.missedDays).toBe(5);
  });
});
