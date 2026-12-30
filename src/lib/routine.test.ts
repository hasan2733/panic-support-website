import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import {
  buildIcs,
  deleteRoutineItem,
  dueOccurrences,
  dueState,
  escapeIcsText,
  historySummary,
  isCurrentlyPaused,
  isPausedOn,
  logOccurrence,
  nextOccurrence,
  occurrencesForDate,
  pauseRoutineItem,
  readRoutineItems,
  readRoutineLog,
  restoreOccurrenceLog,
  resumeRoutineItem,
  routineDueCount,
  clearRoutineCache,
  flushRoutineWrites,
  routineItemsStorageKey,
  sanitizeRoutineItem,
  snoozeOccurrence,
  upsertRoutineItem,
  type RoutineItem,
} from './routine';
import { deviceTimeZone } from './reminderSettings';
import {
  __resetActiveDataScopeForTests,
  activateDataScope,
} from './dataStores';

const item = (over: Partial<RoutineItem> = {}): RoutineItem => ({
  id: 'item-1',
  name: 'Morning tablet',
  type: 'medicine',
  times: ['08:00'],
  food: 'after',
  days: [],
  enabled: true,
  timeZone: deviceTimeZone(),
  scheduleVersion: 1,
  createdAt: 1,
  updatedAt: 1,
  ...over,
});

// 2026-12-27 is a Sunday; 2026-12-28 a Monday (local calendar).
const SUN = '2026-12-27';
const MON = '2026-12-28';

describe('sanitizeRoutineItem', () => {
  it('trims, sorts and de-duplicates times and days', () => {
    const clean = sanitizeRoutineItem({
      name: '  Tablet  ',
      type: 'medicine',
      times: ['20:00', '08:00', '08:00'],
      food: 'before',
      days: [3, 1, 1],
    });
    expect(clean?.name).toBe('Tablet');
    expect(clean?.times).toEqual(['08:00', '20:00']);
    expect(clean?.days).toEqual([1, 3]);
  });

  it('rejects blank/overlong names, bad times, bad dates, end before start', () => {
    const base = { name: 'X', type: 'medicine', times: ['08:00'] };
    expect(sanitizeRoutineItem({ ...base, name: '   ' })).toBeNull();
    expect(sanitizeRoutineItem({ ...base, name: 'x'.repeat(81) })).toBeNull();
    expect(sanitizeRoutineItem({ ...base, times: [] })).toBeNull();
    expect(sanitizeRoutineItem({ ...base, times: ['25:00'] })).toBeNull();
    expect(sanitizeRoutineItem({ ...base, times: ['8:00'] })).toBeNull();
    expect(
      sanitizeRoutineItem({ ...base, times: ['08:00', 'nope'] }),
    ).toBeNull();
    expect(
      sanitizeRoutineItem({ ...base, startDate: '2026-02-30' }),
    ).toBeNull();
    expect(
      sanitizeRoutineItem({
        ...base,
        startDate: '2026-12-28',
        endDate: '2026-12-27',
      }),
    ).toBeNull();
    expect(sanitizeRoutineItem({ ...base, days: [7] })).toBeNull();
    expect(sanitizeRoutineItem(null)).toBeNull();
  });

  it('repairs non-positive stamps rules would permanently reject', () => {
    const clean = sanitizeRoutineItem(
      {
        name: 'X',
        type: 'medicine',
        times: ['08:00'],
        createdAt: 0,
        updatedAt: 0,
      },
      123456,
    );
    expect(clean?.createdAt).toBe(123456);
    expect(clean?.updatedAt).toBe(123456);
  });

  it('drops food for non-medicine types and normalises all-days to empty', () => {
    const clean = sanitizeRoutineItem({
      name: 'Walk',
      type: 'exercise',
      times: ['07:00'],
      food: 'before',
      days: [0, 1, 2, 3, 4, 5, 6],
    });
    expect(clean?.food).toBeNull();
    expect(clean?.days).toEqual([]);
  });
});

describe('occurrencesForDate', () => {
  it('respects weekdays, start/end dates and enabled', () => {
    const mondays = item({ days: [1] });
    expect(occurrencesForDate([mondays], SUN)).toHaveLength(0);
    expect(occurrencesForDate([mondays], MON)).toHaveLength(1);

    const bounded = item({ startDate: MON, endDate: MON });
    expect(occurrencesForDate([bounded], SUN)).toHaveLength(0);
    expect(occurrencesForDate([bounded], MON)).toHaveLength(1);
    expect(occurrencesForDate([bounded], '2026-12-29')).toHaveLength(0);

    const off = item({ enabled: false });
    expect(occurrencesForDate([off], MON)).toHaveLength(0);
    expect(
      occurrencesForDate([off], MON, { includeDisabled: true }),
    ).toHaveLength(1);
  });

  it('orders multiple times and items by time of day', () => {
    const a = item({ id: 'a', name: 'A', times: ['20:00', '08:00'] });
    const b = item({ id: 'b', name: 'B', times: ['08:00', '13:00'] });
    const occ = occurrencesForDate([a, b], MON);
    expect(occ.map((o) => `${o.time}:${o.itemId}`)).toEqual([
      '08:00:a',
      '08:00:b',
      '13:00:b',
      '20:00:a',
    ]);
    expect(occ[0].scheduledFor).toBe(`${MON}T08:00`);
  });

  it('builds local wall-clock instants (midnight boundaries stay on their date)', () => {
    const late = item({ times: ['23:59'] });
    const early = item({ id: 'e', times: ['00:01'] });
    const [lateOcc] = occurrencesForDate([late], SUN);
    const [earlyOcc] = occurrencesForDate([early], MON);
    expect(lateOcc.at.getDate()).toBe(27);
    expect(lateOcc.at.getHours()).toBe(23);
    expect(earlyOcc.at.getDate()).toBe(28);
    expect(earlyOcc.at.getHours()).toBe(0);
    expect(earlyOcc.at.getTime() - lateOcc.at.getTime()).toBe(2 * 60_000);
  });

  it('shifts a DST-gap wall time forward instead of breaking', () => {
    const env = (
      globalThis as { process?: { env: Record<string, string | undefined> } }
    ).process?.env;
    const prev = env?.TZ;
    if (env) env.TZ = 'America/New_York';
    try {
      // 2026-03-08 02:30 does not exist in New York (spring forward).
      const [occ] = occurrencesForDate(
        [item({ times: ['02:30'] })],
        '2026-03-08',
      );
      if (occ.at.getTimezoneOffset() === 240) {
        // TZ switch took effect: gap time lands at 03:30 EDT.
        expect(occ.at.getHours()).toBe(3);
        expect(occ.at.getMinutes()).toBe(30);
      }
    } finally {
      if (env) {
        if (prev === undefined) delete env.TZ;
        else env.TZ = prev;
      }
    }
  });
});

describe('dueState', () => {
  const [occ] = occurrencesForDate([item()], MON); // 08:00
  const at = (hhmm: string) => new Date(`${MON}T${hhmm}:00`);

  it('upcoming → due (60 min window) → missed', () => {
    expect(dueState(occ, [], at('07:59'))).toBe('upcoming');
    expect(dueState(occ, [], at('08:00'))).toBe('due');
    expect(dueState(occ, [], at('09:00'))).toBe('due');
    expect(dueState(occ, [], at('09:01'))).toBe('missed');
  });

  it('taken/skipped log entries win over the clock', () => {
    const taken = [
      {
        id: 'l1',
        itemId: 'item-1',
        scheduledFor: occ.scheduledFor,
        status: 'taken' as const,
        at: at('08:05').toISOString(),
      },
    ];
    expect(dueState(occ, taken, at('23:00'))).toBe('taken');
    expect(
      dueState(occ, { ...taken[0], status: 'skipped' as const }, at('08:05')),
    ).toBe('skipped');
  });

  it('snooze pushes the due window, then it can be missed', () => {
    const snoozed = [
      {
        id: 'l1',
        itemId: 'item-1',
        scheduledFor: occ.scheduledFor,
        status: 'skipped' as const,
        at: at('08:05').toISOString(),
        snoozedUntil: at('08:15').toISOString(),
      },
    ];
    expect(dueState(occ, snoozed, at('08:10'))).toBe('upcoming');
    expect(dueState(occ, snoozed, at('08:15'))).toBe('due');
    expect(dueState(occ, snoozed, at('09:15'))).toBe('due');
    expect(dueState(occ, snoozed, at('09:16'))).toBe('missed');
  });
});

describe('nextOccurrence', () => {
  it('crosses midnight to the next day', () => {
    const early = item({ times: ['00:01'] });
    const next = nextOccurrence(early, new Date(`${SUN}T23:59:00`));
    expect(next?.scheduledFor).toBe(`${MON}T00:01`);
  });

  it('skips to the next selected weekday and respects end date / disabled', () => {
    const mondays = item({ days: [1], times: ['08:00'] });
    // Sunday evening → Monday 08:00; Monday 09:00 → next Monday.
    expect(
      nextOccurrence(mondays, new Date(`${SUN}T20:00:00`))?.scheduledFor,
    ).toBe(`${MON}T08:00`);
    expect(
      nextOccurrence(mondays, new Date(`${MON}T09:00:00`))?.scheduledFor,
    ).toBe('2027-01-04T08:00');

    expect(
      nextOccurrence(item({ endDate: SUN }), new Date(`${MON}T00:00:00`)),
    ).toBeNull();
    expect(nextOccurrence(item({ enabled: false }), new Date())).toBeNull();
    // Future start date is honoured.
    expect(
      nextOccurrence(
        item({ startDate: '2027-01-10' }),
        new Date(`${MON}T00:00:00`),
      )?.scheduledFor,
    ).toBe('2027-01-10T08:00');
  });
});

describe('historySummary + due count', () => {
  it('counts taken/skipped/missed over 7 days, ignoring upcoming today', () => {
    const daily = item({ times: ['08:00', '20:00'] });
    const log = [
      {
        id: '1',
        itemId: 'item-1',
        scheduledFor: `${SUN}T08:00`,
        status: 'taken' as const,
        at: `${SUN}T08:05:00.000Z`,
      },
      {
        id: '2',
        itemId: 'item-1',
        scheduledFor: `${SUN}T20:00`,
        status: 'skipped' as const,
        at: `${SUN}T20:05:00.000Z`,
      },
      {
        id: '3',
        itemId: 'item-1',
        scheduledFor: `${MON}T08:00`,
        status: 'taken' as const,
        at: `${MON}T08:05:00.000Z`,
      },
    ];
    const now = new Date(`${MON}T12:00:00`);
    const summary = historySummary([daily], log, now);
    expect(summary.days).toHaveLength(7);
    expect(summary.taken).toBe(2);
    expect(summary.skipped).toBe(1);
    // 5 earlier days × 2 missed + none today (20:00 still upcoming).
    expect(summary.missed).toBe(10);
    expect(summary.total).toBe(13);
  });

  it('history does not count days before the reminder was created', () => {
    const createdToday = item({
      times: ['08:00'],
      createdAt: new Date(`${MON}T07:00:00`).getTime(),
    });
    const summary = historySummary(
      [createdToday],
      [],
      new Date(`${MON}T12:00:00`),
    );
    expect(summary.missed).toBe(1); // today 08:00 only, not the past week
    expect(summary.total).toBe(1);
  });

  it('dueOccurrences/routineDueCount see only the due window', () => {
    const daily = item({ times: ['08:00', '20:00'] });
    expect(routineDueCount([daily], [], new Date(`${MON}T08:30:00`))).toBe(1);
    expect(routineDueCount([daily], [], new Date(`${MON}T12:00:00`))).toBe(0);
    expect(
      dueOccurrences([daily], [], new Date(`${MON}T20:00:00`)),
    ).toHaveLength(1);
  });
});

describe('storage', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    clearRoutineCache(null);
    clearRoutineCache('user-a');
    __resetActiveDataScopeForTests();
  });

  it('round-trips items and log, scoped per account', async () => {
    const saved = upsertRoutineItem({
      name: 'Tablet',
      type: 'medicine',
      times: ['08:00'],
    });
    expect(saved).not.toBeNull();
    expect(readRoutineItems()).toHaveLength(1);
    // Encrypted at rest: no medicine name in raw localStorage.
    await flushRoutineWrites(null);
    const raw = localStorage.getItem(routineItemsStorageKey(null));
    expect(raw).not.toContain('Tablet');
    expect(JSON.parse(raw ?? '{}')).toMatchObject({ v: 2 });

    activateDataScope('user-a');
    expect(readRoutineItems()).toHaveLength(0);
    upsertRoutineItem({ name: 'A only', type: 'routine', times: ['09:00'] });
    activateDataScope(null);
    expect(readRoutineItems().map((i) => i.name)).toEqual(['Tablet']);
  });

  it('log/snooze replace each other; delete cascades to log', () => {
    const saved = upsertRoutineItem({
      name: 'Tablet',
      type: 'medicine',
      times: ['08:00'],
    })!;
    const key = `${MON}T08:00`;
    snoozeOccurrence(saved.id, key, 10, null, new Date(`${MON}T08:05:00`));
    expect(readRoutineLog()[0].snoozedUntil).toBeTruthy();
    logOccurrence(saved.id, key, 'taken', null, new Date(`${MON}T08:20:00`));
    const log = readRoutineLog();
    expect(log).toHaveLength(1);
    expect(log[0].status).toBe('taken');
    expect(log[0].snoozedUntil).toBeUndefined();

    deleteRoutineItem(saved.id);
    expect(readRoutineItems()).toHaveLength(0);
    expect(readRoutineLog()).toHaveLength(0);
  });

  it('ignores corrupt stored rows instead of crashing', () => {
    localStorage.setItem(
      routineItemsStorageKey(null),
      JSON.stringify([{ name: '' }, 'junk', item()]),
    );
    expect(readRoutineItems()).toHaveLength(1);
  });
});

describe('buildIcs', () => {
  it('emits weekly RRULE, floating DTSTART, VALARM and CRLF', () => {
    const ics = buildIcs(
      [
        item({
          days: [1, 3],
          times: ['08:00', '20:00'],
          endDate: '2027-01-31',
        }),
      ],
      new Date(`${SUN}T10:00:00`),
    );
    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('DTSTART:20261228T080000'); // first Monday, wall-clock floating
    expect(ics).toContain(
      'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270131T235900',
    );
    expect(ics).toContain('TRIGGER:-PT0M');
    expect(ics).toContain('SUMMARY:Morning tablet');
    expect(ics).toContain('DESCRIPTION:After food');
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).not.toMatch(/[^\r]\n/);
  });

  it('every-day items list all BYDAY; disabled and ended items are skipped', () => {
    const ics = buildIcs(
      [
        item(),
        item({ id: 'off', name: 'Off', enabled: false }),
        item({ id: 'ended', name: 'Ended', endDate: '2026-12-01' }),
      ],
      new Date(`${SUN}T10:00:00`),
    );
    expect(ics).toContain('BYDAY=SU,MO,TU,WE,TH,FR,SA');
    expect(ics).not.toContain('SUMMARY:Off');
    expect(ics).not.toContain('SUMMARY:Ended');
  });

  it('escapes text per RFC 5545', () => {
    expect(escapeIcsText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
    const ics = buildIcs(
      [item({ name: 'Tablet, morning; with water' })],
      new Date(`${SUN}T10:00:00`),
    );
    expect(ics).toContain('SUMMARY:Tablet\\, morning\\; with water');
  });
});

describe('undo mark (#496)', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    clearRoutineCache(null);
    __resetActiveDataScopeForTests();
  });

  it('restores no-entry state when there was no previous mark', () => {
    const saved = upsertRoutineItem({
      name: 'Tablet',
      type: 'medicine',
      times: ['08:00'],
    })!;
    logOccurrence(saved.id, `${SUN}T08:00`, 'taken');
    expect(readRoutineLog()).toHaveLength(1);
    restoreOccurrenceLog(saved.id, `${SUN}T08:00`, null);
    expect(readRoutineLog()).toHaveLength(0);
  });

  it('restores a prior snooze marker with a fresh sync timestamp', () => {
    const saved = upsertRoutineItem({
      name: 'Tablet',
      type: 'medicine',
      times: ['08:00'],
    })!;
    const snoozed = snoozeOccurrence(
      saved.id,
      `${SUN}T08:00`,
      10,
      null,
      new Date(`${SUN}T08:01:00`),
    );
    logOccurrence(
      saved.id,
      `${SUN}T08:00`,
      'skipped',
      null,
      new Date(`${SUN}T08:02:00`),
    );
    expect(readRoutineLog()[0].snoozedUntil).toBeUndefined();
    restoreOccurrenceLog(
      saved.id,
      `${SUN}T08:00`,
      snoozed,
      null,
      new Date(`${SUN}T08:03:00`),
    );
    const [entry] = readRoutineLog();
    expect(entry.snoozedUntil).toBe(snoozed.snoozedUntil);
    // Fresh `at` so cloud merge (newer wins) keeps the undo.
    expect(entry.at).toBe(new Date(`${SUN}T08:03:00`).toISOString());
  });
});

describe('pause until date (#499)', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    clearRoutineCache(null);
    __resetActiveDataScopeForTests();
  });

  const paused = (over: Partial<RoutineItem> = {}) =>
    item({ pausedFrom: SUN, pausedUntil: MON, ...over });

  it('sanitize keeps a valid window, drops malformed/reversed, old items unaffected', () => {
    const base = { name: 'X', type: 'medicine', times: ['08:00'] };
    expect(sanitizeRoutineItem(base)?.pausedUntil).toBeUndefined();
    expect(
      sanitizeRoutineItem({ ...base, pausedFrom: SUN, pausedUntil: MON }),
    ).toMatchObject({ pausedFrom: SUN, pausedUntil: MON });
    // Lone pausedUntil pauses only that day (no history erasure).
    expect(sanitizeRoutineItem({ ...base, pausedUntil: MON })).toMatchObject({
      pausedFrom: MON,
      pausedUntil: MON,
    });
    expect(
      sanitizeRoutineItem({ ...base, pausedFrom: MON, pausedUntil: SUN })
        ?.pausedUntil,
    ).toBeUndefined();
    expect(
      sanitizeRoutineItem({ ...base, pausedUntil: '2026-02-30' })?.pausedUntil,
    ).toBeUndefined();
  });

  it('boundaries: paused through chosen date, resumes the next day', () => {
    const it1 = paused();
    expect(isPausedOn(it1, '2026-12-26')).toBe(false);
    expect(isPausedOn(it1, SUN)).toBe(true);
    expect(isPausedOn(it1, MON)).toBe(true);
    expect(isPausedOn(it1, '2026-12-29')).toBe(false);
    expect(isCurrentlyPaused(it1, new Date(`${MON}T23:59:00`))).toBe(true);
    expect(isCurrentlyPaused(it1, new Date('2026-12-29T00:01:00'))).toBe(false);
    // Past pause = already resumed.
    expect(
      isCurrentlyPaused(
        paused({ pausedFrom: '2026-12-20', pausedUntil: '2026-12-21' }),
        new Date(`${SUN}T10:00:00`),
      ),
    ).toBe(false);
  });

  it('paused occurrences do not fire, show due, or come next', () => {
    const it1 = paused();
    expect(occurrencesForDate([it1], SUN)).toHaveLength(0);
    expect(occurrencesForDate([it1], '2026-12-29')).toHaveLength(1);
    expect(dueOccurrences([it1], [], new Date(`${SUN}T08:30:00`))).toHaveLength(
      0,
    );
    expect(nextOccurrence(it1, new Date(`${SUN}T07:00:00`))?.scheduledFor).toBe(
      '2026-12-29T08:00',
    );
    // endDate inside the pause: nothing resumes after the end.
    expect(
      nextOccurrence(paused({ endDate: MON }), new Date(`${SUN}T07:00:00`)),
    ).toBeNull();
  });

  it('history excludes paused misses but keeps marks recorded in the pause', () => {
    const it1 = paused({
      createdAt: new Date('2026-12-20T00:00:00').getTime(),
    });
    const now = new Date('2026-12-29T10:00:00');
    const summary = historySummary([it1], [], now);
    // 2026-12-23..26 + 29 missed (5); SUN+MON paused, not missed.
    expect(summary.missed).toBe(5);
    expect(summary.total).toBe(5);
    const withMark = historySummary(
      [it1],
      [
        {
          id: 'log-1',
          itemId: it1.id,
          scheduledFor: `${SUN}T08:00`,
          status: 'taken',
          at: `${SUN}T08:05:00.000Z`,
        },
      ],
      now,
    );
    expect(withMark.taken).toBe(1);
    expect(withMark.missed).toBe(5);
  });

  it('ics export starts on the resume day', () => {
    const ics = buildIcs([paused()], new Date(`${SUN}T10:00:00`));
    expect(ics).toContain('DTSTART:20261229T080000');
    expect(ics).not.toContain('DTSTART:20261227');
    expect(ics).not.toContain('DTSTART:20261228');
  });

  it('pause/resume round-trip through the store; past date rejected', () => {
    const saved = upsertRoutineItem({
      name: 'Tablet',
      type: 'medicine',
      times: ['08:00'],
    })!;
    const now = new Date(`${SUN}T10:00:00`);
    expect(pauseRoutineItem(saved.id, '2026-12-26', null, now)).toBeNull();
    const p = pauseRoutineItem(saved.id, MON, null, now)!;
    expect(p).toMatchObject({ pausedFrom: SUN, pausedUntil: MON });
    expect(readRoutineItems()[0].pausedUntil).toBe(MON);
    // Extending keeps the original start.
    const extended = pauseRoutineItem(
      saved.id,
      '2026-12-30',
      null,
      new Date(`${MON}T10:00:00`),
    )!;
    expect(extended).toMatchObject({
      pausedFrom: SUN,
      pausedUntil: '2026-12-30',
    });
    const resumed = resumeRoutineItem(saved.id)!;
    expect(resumed.pausedFrom).toBeUndefined();
    expect(resumed.pausedUntil).toBeUndefined();
    expect(readRoutineItems()[0].pausedUntil).toBeUndefined();
  });
});
