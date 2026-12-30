import { beforeEach, describe, expect, it } from 'vitest';
import {
  CLOCK_JUMP_THRESHOLD_MS,
  FIRED_TTL_MS,
  MAX_FIRED_KEYS,
  buildMissedCatchUp,
  clearFiredLedger,
  defaultScheduleMode,
  detectBrowserFamily,
  detectClockOrZoneShift,
  hasFiredOccurrence,
  isValidTimeZone,
  markOccurrenceFired,
  migrateRoutineItemSchedule,
  notificationRecoveryGuidance,
  readClockState,
  readFiredLedger,
  resolveOccurrenceInstant,
  resolveWallClockInZone,
  writeClockState,
} from './routineSchedule';
import { dueState, occurrencesForDate, type RoutineItem } from './routine';
import { __resetActiveDataScopeForTests } from './dataStores';

const baseItem = (over: Partial<RoutineItem> = {}): RoutineItem => ({
  id: 'med-1',
  name: 'Evening tablet',
  type: 'medicine',
  times: ['08:00'],
  food: null,
  days: [],
  enabled: true,
  timeZone: 'Asia/Dhaka',
  scheduleVersion: 1,
  createdAt: Date.parse('2026-12-20T00:00:00Z'),
  updatedAt: Date.parse('2026-12-20T00:00:00Z'),
  ...over,
});

describe('routineSchedule timezone, DST, and travel (#389)', () => {
  beforeEach(() => {
    localStorage.clear();
    __resetActiveDataScopeForTests();
    clearFiredLedger(null);
    clearFiredLedger('user-a');
  });

  it('validates IANA timezones and defaults schedule mode per type', () => {
    expect(isValidTimeZone('Asia/Dhaka')).toBe(true);
    expect(isValidTimeZone('America/New_York')).toBe(true);
    expect(isValidTimeZone('Invalid/Zone')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);

    expect(defaultScheduleMode('medicine')).toBe('wall-clock');
    expect(defaultScheduleMode('exercise')).toBe('wall-clock');
    expect(defaultScheduleMode('breathing')).toBe('wall-clock');
    expect(defaultScheduleMode('routine')).toBe('wall-clock');
  });

  it('resolves Asia/Dhaka (no DST) consistently', () => {
    const instant = resolveWallClockInZone('2026-12-27', '08:00', 'Asia/Dhaka');
    // 08:00 Asia/Dhaka (+06:00) === 02:00 UTC
    expect(instant.toISOString()).toBe('2026-12-27T02:00:00.000Z');
  });

  it('handles DST spring-forward gap cleanly (America/New_York 2026-03-08 02:30)', () => {
    const instant = resolveWallClockInZone(
      '2026-03-08',
      '02:30',
      'America/New_York',
    );
    expect(Number.isFinite(instant.getTime())).toBe(true);
    // Shifted past the skipped 02:00-02:59 hour to 03:30 EDT (07:30 UTC), never invalid.
    expect(instant.toISOString()).toBe('2026-03-08T07:30:00.000Z');
  });

  it('handles DST fall-back fold deterministically (America/New_York 2026-11-01 01:30)', () => {
    const instant = resolveWallClockInZone(
      '2026-11-01',
      '01:30',
      'America/New_York',
    );
    // First occurrence: 01:30 EDT (-04:00) === 05:30 UTC (never double-fires).
    expect(instant.toISOString()).toBe('2026-11-01T05:30:00.000Z');
  });

  it('distinguishes wall-clock vs elapsed semantics across travel', () => {
    // User created reminder in Asia/Dhaka (+06:00) and travelled to Europe/London (UTC+0 in Dec).
    const wallClock = resolveOccurrenceInstant('2026-12-27', '08:00', {
      scheduleMode: 'wall-clock',
      anchorTimeZone: 'Asia/Dhaka',
      deviceTimeZone: 'Europe/London',
    });
    expect(wallClock.toISOString()).toBe('2026-12-27T08:00:00.000Z');

    const elapsed = resolveOccurrenceInstant('2026-12-27', '08:00', {
      scheduleMode: 'elapsed',
      anchorTimeZone: 'Asia/Dhaka',
      deviceTimeZone: 'Europe/London',
    });
    // Keeps exact Dhaka elapsed instant (02:00 London / 08:00 Dhaka).
    expect(elapsed.toISOString()).toBe('2026-12-27T02:00:00.000Z');
  });

  it('migrates legacy routineItems missing scheduleMode and timeZone', () => {
    const migrated = migrateRoutineItemSchedule(baseItem(), 'Asia/Dhaka');
    expect(migrated.scheduleMode).toBe('wall-clock');
    expect(migrated.timeZone).toBe('Asia/Dhaka');

    const preserved = migrateRoutineItemSchedule(
      baseItem({ scheduleMode: 'elapsed', timeZone: 'Europe/London' }),
      'Asia/Dhaka',
    );
    expect(preserved.scheduleMode).toBe('elapsed');
    expect(preserved.timeZone).toBe('Europe/London');
  });

  it('detects forward/backward clock jumps and timezone travel', () => {
    const t0 = 1_700_000_000_000;
    const normal = detectClockOrZoneShift(t0, t0 + 30_000, 'Asia/Dhaka', 'Asia/Dhaka');
    expect(normal.clockJumped).toBe(false);
    expect(normal.timeZoneChanged).toBe(false);

    const forward = detectClockOrZoneShift(
      t0,
      t0 + CLOCK_JUMP_THRESHOLD_MS + 1000,
      'Asia/Dhaka',
      'Asia/Dhaka',
    );
    expect(forward.clockJumped).toBe(true);
    expect(forward.direction).toBe('forward');

    const backward = detectClockOrZoneShift(
      t0,
      t0 - CLOCK_JUMP_THRESHOLD_MS - 1000,
      'Asia/Dhaka',
      'Europe/London',
    );
    expect(backward.clockJumped).toBe(true);
    expect(backward.direction).toBe('backward');
    expect(backward.timeZoneChanged).toBe(true);
    expect(backward.fromTimeZone).toBe('Asia/Dhaka');
    expect(backward.toTimeZone).toBe('Europe/London');
  });

  it('persists scoped dedup ledger, prunes expired entries, and caps size', () => {
    const now = 1_700_000_000_000;
    markOccurrenceFired('k1', null, now - FIRED_TTL_MS - 1000);
    markOccurrenceFired('k2', null, now);
    expect(hasFiredOccurrence('k1', null, now)).toBe(false);
    expect(hasFiredOccurrence('k2', null, now)).toBe(true);
    // Scoped separately for signed-in vs guest
    expect(hasFiredOccurrence('k2', 'user-a', now)).toBe(false);

    for (let i = 0; i < MAX_FIRED_KEYS + 20; i += 1) {
      markOccurrenceFired(`bulk-${i}`, 'user-a', now + i);
    }
    expect(Object.keys(readFiredLedger('user-a', now + 500)).length).toBe(
      MAX_FIRED_KEYS,
    );

    writeClockState({ lastCheckedAt: now, lastTimeZone: 'Asia/Dhaka' }, 'user-a');
    expect(readClockState('user-a')).toEqual({
      lastCheckedAt: now,
      lastTimeZone: 'Asia/Dhaka',
    });
    expect(readClockState(null)).toBeNull();
  });

  it('builds one calm missed catch-up without guilt/streak words or pre-creation doses', () => {
    const now = new Date('2026-12-28T15:00:00');
    const items = [
      baseItem({ id: 'a', times: ['08:00', '10:00'] }),
      // Created today afternoon -> yesterday must not count as missed.
      baseItem({
        id: 'b',
        times: ['08:00'],
        createdAt: new Date('2026-12-28T14:00:00').getTime(),
      }),
    ];
    const summary = buildMissedCatchUp(
      items,
      [],
      now,
      { occurrencesForDate, dueState },
      null,
    );
    expect(summary).not.toBeNull();
    // Yesterday (2) + today (2) from item 'a' = 4; item 'b' created after 08:00 today.
    expect(summary!.count).toBe(4);
    expect(summary!.title.en).toContain('4 earlier reminders passed');
    expect(summary!.title.bn).toContain('৪টি');
    expect(summary!.body.en.toLowerCase()).not.toMatch(/streak|score|fail|guilt/);
  });

  it('provides browser-specific EN/BN notification recovery steps', () => {
    expect(detectBrowserFamily('Mozilla/5.0 Edg/130.0')).toBe('edge');
    expect(detectBrowserFamily('Mozilla/5.0 Chrome/130.0')).toBe('chrome');
    expect(detectBrowserFamily('Mozilla/5.0 Firefox/130.0')).toBe('firefox');
    expect(detectBrowserFamily('Mozilla/5.0 Version/17.0 Safari/605.1')).toBe('safari');
    expect(detectBrowserFamily('UnknownBrowser/1.0')).toBe('other');

    for (const family of ['chrome', 'edge', 'firefox', 'safari', 'other'] as const) {
      const guide = notificationRecoveryGuidance(family);
      expect(guide.en.length).toBeGreaterThan(20);
      expect(guide.bn.length).toBeGreaterThan(20);
    }
  });
});
