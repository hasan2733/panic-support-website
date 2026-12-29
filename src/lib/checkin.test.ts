import { describe, expect, it } from 'vitest';
import {
  adjustTime,
  dailyEgoMeans,
  egogramItemsForDate,
  emptyTime,
  lastSevenCount,
  localDateKey,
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

describe('egogram explicit 0 vs missing in rolling mean (#272)', () => {
  const END = '2026-12-24';
  const ago = (n: number) => shiftDateKey(END, -n);

  it('an explicit 0 counts as an answered day and enters the mean denominator', () => {
    // Same four answered days in both runs; the fifth day differs only
    // in explicit 0 vs missing (null = "didn't come up").
    const base = [0, 1, 2, 3].map((i) => mk(ago(i), { cp1: 4 }));
    const withZero = rollingEgo([...base, mk(ago(4), { cp1: 0 })], END);
    const withMissing = rollingEgo([...base, mk(ago(4), { cp1: null })], END);
    // Explicit 0: fifth answered day, bars ready, mean pulled down.
    expect(withZero.daysWithData).toBe(5);
    expect(withZero.ready).toBe(true);
    expect(withZero.means.CP).toBe(3.2); // (4 + 4 + 4 + 4 + 0) / 5
    // Missing: still only four answered days, mean untouched.
    expect(withMissing.daysWithData).toBe(4);
    expect(withMissing.ready).toBe(false);
    expect(withMissing.means.CP).toBe(4); // (4 + 4 + 4 + 4) / 4
  });

  it('five explicit zeros give a real mean of 0; five missing give no mean', () => {
    const zeros = rollingEgo([0, 1, 2, 3, 4].map((i) => mk(ago(i), { cp1: 0 })), END);
    expect(zeros.daysWithData).toBe(5);
    expect(zeros.ready).toBe(true);
    expect(zeros.means.CP).toBe(0);
    const missing = rollingEgo([0, 1, 2, 3, 4].map((i) => mk(ago(i), { cp1: null })), END);
    expect(missing.daysWithData).toBe(0);
    expect(missing.ready).toBe(false);
    expect(missing.means.CP).toBeUndefined();
  });

  it('daily means keep explicit 0 and drop missing', () => {
    const m = dailyEgoMeans(mk(END, { cp1: 0, np1: null, a1: 2 }));
    expect(m.CP).toBe(0);
    expect(m.NP).toBeUndefined();
    expect(m.A).toBe(2);
  });
});

describe('localDateKey and shiftDateKey edge cases (#309)', () => {
  it('localDateKey zero-pads single-digit month and day', () => {
    expect(localDateKey(new Date(2026, 0, 5, 12))).toBe('2026-01-05');
  });

  it('localDateKey uses local fields near midnight, not UTC', () => {
    expect(localDateKey(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
    expect(localDateKey(new Date(2027, 0, 1, 0, 1))).toBe('2027-01-01');
  });

  it('handles leap day in both helpers', () => {
    expect(localDateKey(new Date(2024, 1, 29, 12))).toBe('2024-02-29');
    expect(shiftDateKey('2024-02-28', 1)).toBe('2024-02-29');
    expect(shiftDateKey('2024-02-29', 1)).toBe('2024-03-01');
    expect(shiftDateKey('2023-02-28', 1)).toBe('2023-03-01');
  });

  it('shiftDateKey crosses month boundaries in both directions', () => {
    expect(shiftDateKey('2026-01-31', 1)).toBe('2026-02-01');
    expect(shiftDateKey('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftDateKey('2026-04-30', 1)).toBe('2026-05-01');
  });

  it('shiftDateKey crosses year boundaries and zero is identity', () => {
    expect(shiftDateKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDateKey('2027-01-01', -1)).toBe('2026-12-31');
    expect(shiftDateKey('2026-06-15', 0)).toBe('2026-06-15');
  });

  it('shiftDateKey handles large positive and negative offsets', () => {
    expect(shiftDateKey('2025-01-01', 365)).toBe('2026-01-01');
    expect(shiftDateKey('2026-01-01', -365)).toBe('2025-01-01');
    expect(shiftDateKey('2024-03-01', -366)).toBe('2023-03-01');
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

describe('honest 7-day backfill provenance (#500)', () => {
  it('selectable dates are today and the previous 6 days only', async () => {
    const { checkinSelectableDates } = await import('./checkin');
    expect(checkinSelectableDates('2026-12-29')).toEqual([
      '2026-12-29',
      '2026-12-28',
      '2026-12-27',
      '2026-12-26',
      '2026-12-25',
      '2026-12-24',
      '2026-12-23',
    ]);
  });

  it('logged later derives from loggedAt, legacy from createdAt, unknown never claimed', async () => {
    const { checkinLoggedAt, isBackfilledCheckin, backfilledCheckinCount } =
      await import('./checkin');
    const noon = (d: string) => new Date(`${d}T12:00:00`).getTime();
    // Backfilled: describes the 25th, first logged on the 29th.
    expect(
      isBackfilledCheckin({
        date: '2026-12-25',
        loggedAt: noon('2026-12-29'),
        createdAt: noon('2026-12-29'),
      }),
    ).toBe(true);
    // Same-day logging is not backfilled, even if edited later.
    expect(
      isBackfilledCheckin({
        date: '2026-12-25',
        loggedAt: noon('2026-12-25'),
        createdAt: noon('2026-12-25'),
      }),
    ).toBe(false);
    // Legacy entry without loggedAt: createdAt is the provenance.
    expect(
      isBackfilledCheckin({ date: '2026-12-25', createdAt: noon('2026-12-27') }),
    ).toBe(true);
    expect(checkinLoggedAt({ createdAt: noon('2026-12-27') })).toBe(
      noon('2026-12-27'),
    );
    // No usable timestamp: unknown, never claimed either way.
    expect(isBackfilledCheckin({ date: '2026-12-25', createdAt: 0 })).toBe(false);
    expect(checkinLoggedAt({ createdAt: Number.NaN })).toBeNull();
    expect(
      backfilledCheckinCount([
        { ...mk('2026-12-25', {}), loggedAt: noon('2026-12-29') },
        { ...mk('2026-12-29', {}), loggedAt: noon('2026-12-29') },
      ]),
    ).toBe(1);
  });
});

describe('backfill merge provenance (#500)', () => {
  it('same forDate edited on two devices: newer content wins, earliest loggedAt kept', async () => {
    const { blankCheckIn, mergeCheckinDraft } = await import('./canonicalData');
    const noon = (d: string) => new Date(`${d}T12:00:00`).getTime();
    const base = {
      ...blankCheckIn('2026-12-25', noon('2026-12-29')),
      loggedAt: noon('2026-12-29'),
      updatedAt: noon('2026-12-29'),
    };
    const draft = { ...base, mood: 4, updatedAt: noon('2026-12-29') + 1000 };
    // Other device logged the same day earlier (on the day itself)
    // and saved a newer version.
    const newer = {
      ...base,
      note: 'from other device',
      loggedAt: noon('2026-12-25'),
      createdAt: noon('2026-12-25'),
      updatedAt: noon('2026-12-29') + 2000,
    };
    const merged = mergeCheckinDraft(base, draft, newer);
    expect(merged.mood).toBe(4); // user's changed field
    expect(merged.note).toBe('from other device'); // newer version
    expect(merged.loggedAt).toBe(noon('2026-12-25')); // earliest provenance
  });
});
