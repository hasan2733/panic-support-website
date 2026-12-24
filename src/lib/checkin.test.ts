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

describe('rolling ego gating edges (#252)', () => {
  const END = '2026-12-24';
  const ago = (n: number) => shiftDateKey(END, -n);

  it('a day whose answers are all missing does not count toward the 5 days', () => {
    const days = [0, 1, 2, 3].map((i) => mk(ago(i), { cp1: 2 }));
    days.push(mk(ago(4), { cp1: null, np1: null, a1: null }));
    const before = rollingEgo(days, END);
    expect(before.daysWithData).toBe(4);
    expect(before.ready).toBe(false);
    expect(before.means.CP).toBe(2);
    days.push(mk(ago(5), { cp1: 4 }));
    const after = rollingEgo(days, END);
    expect(after.daysWithData).toBe(5);
    expect(after.ready).toBe(true);
    expect(after.means.CP).toBe(2.4); // (2 + 2 + 2 + 2 + 4) / 5
  });
  it('the 7th day back counts; the 8th day back and future days do not', () => {
    const days = [0, 1, 2, 3].map((i) => mk(ago(i), { cp1: 2 }));
    days.push(mk(ago(6), { cp1: 4 })); // 7th day back: inside the window
    days.push(mk(ago(7), { cp1: 0 })); // 8th day back: outside
    days.push(mk(shiftDateKey(END, 1), { cp1: 0 })); // future
    days.push(mk(shiftDateKey(END, 2), { cp1: 0 })); // future
    const r = rollingEgo(days, END);
    expect(r.daysWithData).toBe(5);
    expect(r.ready).toBe(true);
    expect(r.means.CP).toBe(2.4); // (2 + 2 + 2 + 2 + 4) / 5
  });
  it('a state missing on some days is averaged only over the days it was answered', () => {
    const days = [
      mk(ago(0), { cp1: 2, np1: 4 }),
      mk(ago(1), { cp1: 4, np1: null }),
      mk(ago(2), { cp1: 3, np1: 2 }),
      mk(ago(3), { cp1: null, np1: 3 }),
      mk(ago(4), { cp1: 1, np1: null }),
    ];
    const r = rollingEgo(days, END);
    expect(r.daysWithData).toBe(5);
    expect(r.means.CP).toBe(2.5); // (2 + 4 + 3 + 1) / 4 answered days, not / 5
    expect(r.means.NP).toBe(3); // (4 + 2 + 3) / 3 answered days
    expect(r.means.AC).toBeUndefined();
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
