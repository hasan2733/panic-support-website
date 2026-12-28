import { describe, expect, it } from 'vitest';
import {
  EXAMPLE_DAY,
  TIME_CATEGORIES,
  adjustTime,
  emptyTime,
  rescaleTime,
  timeTotal,
  wakingHours,
  type TimeCategoryId,
} from './checkin';

// Sleep moves in 0.5 h steps. DailyCheckIn.tsx's "less sleep" and "more sleep"
// buttons use max(0, sleep − 0.5) and min(16, sleep + 0.5). There is no sleep
// slider; the only range input in that file is for mood and anxiety (0–10).
const UI_SLEEP_HOURS = Array.from({ length: 33 }, (_, i) => i / 2); // 0 … 16
const IDS = TIME_CATEGORIES.map((c) => c.id);

const isHalfHour = (h: number) => h >= 0 && Number.isInteger(h * 2);

/** Full day of `waking` hours with a seeded spread; some categories stay zero. */
function seededDay(
  waking: number,
  seed: number,
): Record<TimeCategoryId, number> {
  let state = seed;
  const rand = () => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return state / 2 ** 32;
  };
  const weights = IDS.map(() =>
    rand() < 0.3 ? 0 : 1 + Math.floor(rand() * 20),
  );
  if (Math.max(...weights) === 0) weights[0] = 1;
  const units = waking * 2;
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const counts = weights.map((w) => Math.floor((units * w) / weightSum));
  const biggest = weights.indexOf(Math.max(...weights));
  counts[biggest] += units - counts.reduce((a, b) => a + b, 0);
  const day = emptyTime();
  IDS.forEach((id, i) => {
    day[id] = counts[i] / 2;
  });
  return day;
}

/** Full-day edge splits: one category holds everything, or one holds all but five half hours. */
function edgeDays(waking: number): Record<TimeCategoryId, number>[] {
  const everything = IDS.map((id) => {
    const day = emptyTime();
    day[id] = waking;
    return day;
  });
  const oneLarge = IDS.map((id) => {
    const day = emptyTime();
    IDS.forEach((other) => {
      day[other] = other === id ? waking - 2.5 : 0.5;
    });
    return day;
  });
  return [...everything, ...oneLarge];
}

describe('waking hours sum after sleep changes (#273)', () => {
  it.each(UI_SLEEP_HOURS.slice(0, -1))(
    'a full day at %s h sleep stays at exactly 24 minus sleep after every larger sleep step',
    (before) => {
      const days = [
        ...edgeDays(wakingHours(before)),
        ...Array.from({ length: 12 }, (_, i) =>
          seededDay(wakingHours(before), i + 1),
        ),
      ];
      for (const day of days) {
        expect(timeTotal(day)).toBe(wakingHours(before));
        for (const after of UI_SLEEP_HOURS.filter((s) => s > before)) {
          const out = rescaleTime(day, after);
          expect(timeTotal(out)).toBe(wakingHours(after));
          for (const id of IDS) {
            expect(isHalfHour(out[id])).toBe(true);
            if (day[id] === 0) expect(out[id]).toBe(0);
          }
        }
      }
    },
  );

  it('six equal shares that do not fit half hours: the extra half hours go to the earliest categories', () => {
    const threeEach = emptyTime();
    IDS.forEach((id) => {
      threeEach[id] = 3;
    });
    expect(rescaleTime(threeEach, 7)).toEqual({
      withdrawal: 3,
      rituals: 3,
      pastimes: 3,
      activities: 3,
      games: 2.5,
      intimacy: 2.5,
    });

    const fourEach = emptyTime();
    IDS.forEach((id) => {
      fourEach[id] = 4;
    });
    expect(rescaleTime(fourEach, 1)).toEqual({
      withdrawal: 4,
      rituals: 4,
      pastimes: 4,
      activities: 4,
      games: 3.5,
      intimacy: 3.5,
    });
  });

  it('one large and five half-hour categories: total is exactly 9 h, not 10 (naive round) or 7.5 (naive floor)', () => {
    const day: Record<TimeCategoryId, number> = {
      withdrawal: 0.5,
      rituals: 0.5,
      pastimes: 0.5,
      activities: 14.5,
      games: 0.5,
      intimacy: 0.5,
    };
    expect(rescaleTime(day, 15)).toEqual({
      withdrawal: 0.5,
      rituals: 0.5,
      pastimes: 0.5,
      activities: 7.5,
      games: 0,
      intimacy: 0,
    });
  });
});

describe('adjustTime and EXAMPLE_DAY keep the waking total (#273)', () => {
  it.each(UI_SLEEP_HOURS)(
    'clicking + from an empty day at %s h sleep stops exactly at waking hours',
    (sleep) => {
      let t = emptyTime();
      for (let click = 0; click < 60; click += 1) {
        t = adjustTime(t, IDS[click % IDS.length], 0.5, sleep);
        expect(timeTotal(t), `after click ${click + 1}`).toBeLessThanOrEqual(
          wakingHours(sleep),
        );
        IDS.forEach((id) => expect(isHalfHour(t[id])).toBe(true));
      }
      expect(timeTotal(t)).toBe(wakingHours(sleep));
    },
  );

  it('at 7.5 h sleep, + stops at the last half hour, and − on an empty category stays at 0', () => {
    const start: Record<TimeCategoryId, number> = {
      withdrawal: 3,
      rituals: 3,
      pastimes: 3,
      activities: 3,
      games: 3,
      intimacy: 1,
    };
    const filled = adjustTime(start, 'intimacy', 0.5, 7.5);
    expect(timeTotal(filled)).toBe(16.5);
    expect(adjustTime(filled, 'games', 0.5, 7.5).games).toBe(3);
    expect(adjustTime(emptyTime(), 'games', -0.5, 7).games).toBe(0);

    const reopened = adjustTime(
      adjustTime(filled, 'withdrawal', -0.5, 7.5),
      'games',
      0.5,
      7.5,
    );
    expect(reopened).toEqual({
      withdrawal: 2.5,
      rituals: 3,
      pastimes: 3,
      activities: 3,
      games: 3.5,
      intimacy: 1.5,
    });
    expect(timeTotal(reopened)).toBe(16.5);
  });

  it('after sleep rises on a full day, + uses the new waking hours as its cap', () => {
    const rescaled = rescaleTime({ ...emptyTime(), activities: 18 }, 7);
    expect(adjustTime(rescaled, 'games', 0.5, 7).games).toBe(0);
    const freed = adjustTime(rescaled, 'activities', -0.5, 7);
    expect(adjustTime(freed, 'games', 0.5, 7)).toEqual({
      withdrawal: 0,
      rituals: 0,
      pastimes: 0,
      activities: 16.5,
      games: 0.5,
      intimacy: 0,
    });
  });

  it('EXAMPLE_DAY sums to its waking hours, and still does after sleep goes to 8 h', () => {
    expect(wakingHours(EXAMPLE_DAY.sleep)).toBe(17);
    expect(timeTotal(EXAMPLE_DAY.time)).toBe(17);
    expect(timeTotal(EXAMPLE_DAY.time)).toBe(wakingHours(EXAMPLE_DAY.sleep));
    expect(rescaleTime(EXAMPLE_DAY.time, 8)).toEqual({
      withdrawal: 1,
      rituals: 1,
      pastimes: 3,
      activities: 6.5,
      games: 2.5,
      intimacy: 2,
    });
  });

  it('a mixed run of sleep and category clicks, handled as DailyCheckIn does, keeps every value valid', () => {
    let sleep = 7;
    let time = { ...EXAMPLE_DAY.time };
    let state = 99;
    const rand = () => {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      return state / 2 ** 32;
    };
    for (let step = 0; step < 500; step += 1) {
      if (rand() < 0.3) {
        const up = rand() < 0.5;
        const wasFull = timeTotal(time) === wakingHours(sleep);
        const next = up ? Math.min(16, sleep + 0.5) : Math.max(0, sleep - 0.5);
        time = rescaleTime(time, next);
        if (up && wasFull)
          expect(timeTotal(time), `step ${step}`).toBe(wakingHours(next));
        sleep = next;
      } else {
        const id = IDS[Math.floor(rand() * IDS.length)];
        time = adjustTime(time, id, rand() < 0.5 ? 0.5 : -0.5, sleep);
      }
      expect(timeTotal(time), `step ${step}`).toBeLessThanOrEqual(
        wakingHours(sleep),
      );
      expect(sleep, `step ${step}`).toBeGreaterThanOrEqual(0);
      expect(sleep, `step ${step}`).toBeLessThanOrEqual(16);
      IDS.forEach((id) =>
        expect(isHalfHour(time[id]), `step ${step} ${id}`).toBe(true),
      );
    }
  });
});
