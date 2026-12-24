import { describe, expect, it } from 'vitest';
import {
  adjustTime,
  dailyEgoMeans,
  egogramItemsForDate,
  emptyTime,
  lastSevenCount,
  rescaleTime,
  rollingEgo,
  shiftDateKey,
  timeTotal,
  wakingHours,
  type DailyCheckIn,
} from './checkin';

const mk = (date: string, egogram: Record<string, number | null>): DailyCheckIn => ({
  date,
  sleepHours: 7,
  time: emptyTime(),
  followUps: {},
  egogram,
  mood: null,
  anxietyAvg: null,
  anxietyPeak: null,
  anxietyNow: null,
  panic: {
    hadEpisode: false, caffeine: '', place: '', sensation: '',
    fearedThought: '', beliefPeak: null, beliefAfter: null,
    avoidance: '', whatHelped: '',
  },
  note: '',
  createdAt: 1,
  updatedAt: 1,
});

describe('time structuring balance', () => {
  it('waking hours excludes sleep', () => {
    expect(wakingHours(7)).toBe(17);
    expect(wakingHours(24)).toBe(0);
  });
  it('adjust caps at remaining waking hours', () => {
    let t = emptyTime();
    t = adjustTime(t, 'activities', 10, 7);
    t = adjustTime(t, 'games', 10, 7);
    expect(timeTotal(t)).toBe(17);
    expect(t.games).toBe(7);
  });
  it('adjust floors at zero, half-hour steps', () => {
    let t = adjustTime(emptyTime(), 'rituals', 0.5, 8);
    t = adjustTime(t, 'rituals', -2, 8);
    expect(t.rituals).toBe(0);
  });
  it('rescale shrinks split when sleep increases', () => {
    const t = { ...emptyTime(), activities: 10, pastimes: 7 };
    const r = rescaleTime(t, 10); // waking 14
    expect(timeTotal(r)).toBeLessThanOrEqual(14);
    expect(r.activities).toBeGreaterThan(r.pastimes);
  });
});

describe('rescaleTime edge cases', () => {
  it('keeps the split and returns a copy when sleep is unchanged or reduced', () => {
    const split = { ...emptyTime(), activities: 10, pastimes: 5, games: 2 };
    const untouched = { ...split };
    const unchanged = rescaleTime(split, 7); // waking 17h: already full
    expect(unchanged).toEqual(untouched);
    expect(unchanged).not.toBe(split);
    const reduced = rescaleTime(split, 5); // waking 19h
    expect(reduced).toEqual(untouched);
    expect(reduced).not.toBe(split);
    expect(split).toEqual(untouched); // input is not mutated
  });
  it('a 24h sleep leaves no waking hours, so every category is zero', () => {
    const split = { ...emptyTime(), activities: 10, games: 5 };
    expect(rescaleTime(split, 24)).toEqual(emptyTime());
  });
  it('an all-zero split stays all zero for any sleep', () => {
    expect(rescaleTime(emptyTime(), 14)).toEqual(emptyTime());
    expect(rescaleTime(emptyTime(), 24)).toEqual(emptyTime());
  });
  it('when sleep goes up, scales the split proportionally in exact half hours', () => {
    // 12h split scaled to 8h waking: 6:3:3 becomes 4:2:2
    const split = { ...emptyTime(), withdrawal: 6, activities: 3, games: 3 };
    const r = rescaleTime(split, 16);
    expect(r).toEqual({
      ...emptyTime(),
      withdrawal: 4,
      activities: 2,
      games: 2,
    });
  });
});

describe('egogram rotation', () => {
  it('gives 5 items, one per state', () => {
    const items = egogramItemsForDate('2026-12-24');
    expect(items).toHaveLength(5);
    expect(new Set(items.map((i) => i.state)).size).toBe(5);
  });
  it('rotates items over 5 days, full cycle covers all 25', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 5; i += 1) {
      egogramItemsForDate(shiftDateKey('2026-12-24', i)).forEach((it) => seen.add(it.id));
    }
    expect(seen.size).toBe(25);
  });
  it('daily means exclude missing (didnt come up)', () => {
    const c = mk('2026-12-24', { cp1: 4, np1: null, a1: 2 });
    const m = dailyEgoMeans(c);
    expect(m.CP).toBe(4);
    expect(m.NP).toBeUndefined();
    expect(m.A).toBe(2);
  });
});

describe('rolling ego + streak', () => {
  it('needs 5 of 7 days before bars are ready', () => {
    const days = [0, 1, 2, 3].map((i) =>
      mk(shiftDateKey('2026-12-24', -i), { cp1: 2 }),
    );
    expect(rollingEgo(days, '2026-12-24').ready).toBe(false);
    days.push(mk(shiftDateKey('2026-12-24', -4), { cp1: 4 }));
    const r = rollingEgo(days, '2026-12-24');
    expect(r.ready).toBe(true);
    expect(r.daysWithData).toBe(5);
    expect(r.means.CP).toBeCloseTo(2.4);
  });
  it('lastSevenCount is guilt-free count, missing days not zero-filled', () => {
    const days = [mk('2026-12-24', {}), mk('2026-12-22', {}), mk('2026-12-10', {})];
    expect(lastSevenCount(days, '2026-12-24')).toBe(2);
  });
});

describe('account-scoped storage + rescale safety', () => {
  it('keys differ per account and guest', async () => {
    const { checkinStorageKey, checkinLearnedKey, clearLocalFeatureData } = await import('./checkin');
    expect(checkinStorageKey(null)).not.toBe(checkinStorageKey('uid-a'));
    expect(checkinStorageKey('uid-a')).not.toBe(checkinStorageKey('uid-b'));
    localStorage.setItem(checkinStorageKey('uid-a'), '[]');
    localStorage.setItem(checkinStorageKey('uid-b'), '[]');
    localStorage.setItem(checkinLearnedKey('uid-a'), '1');
    localStorage.setItem('psw_daily_checkins', '[]');
    clearLocalFeatureData('uid-a');
    expect(localStorage.getItem(checkinStorageKey('uid-a'))).toBeNull();
    expect(localStorage.getItem(checkinLearnedKey('uid-a'))).toBeNull();
    expect(localStorage.getItem('psw_daily_checkins')).toBeNull();
    expect(localStorage.getItem(checkinStorageKey('uid-b'))).not.toBeNull();
  });
  it('rescale never invents Intimacy', async () => {
    const { rescaleTime, emptyTime } = await import('./checkin');
    const t = { ...emptyTime(), activities: 10, games: 5 };
    const out = rescaleTime(t, 14); // waking 10h
    expect(out.intimacy).toBe(0);
    expect(out.withdrawal).toBe(0);
    expect(out.activities + out.games).toBeCloseTo(10);
  });
});
