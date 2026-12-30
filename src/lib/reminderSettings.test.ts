import { describe, expect, it } from 'vitest';
import {
  buildReminderNotification,
  dateKeyInZone,
  inQuietHours,
  isDiscreetPayloadSafe,
  isValidTimeZone,
  nextCheckInFire,
  sanitizeCheckInReminder,
  zonedWallToUtc,
  type CheckInReminderSettings,
} from './reminderSettings';

const settings = (
  over: Partial<CheckInReminderSettings> = {},
): CheckInReminderSettings => ({
  enabled: true,
  time: '19:30',
  days: [],
  quietHours: null,
  pausedUntil: null,
  discreet: true,
  timeZone: 'Asia/Dhaka',
  ...over,
});

describe('sanitizeCheckInReminder (v1 → v2 migration)', () => {
  it('migrates v1 {enabled,time} with discreet/device defaults', () => {
    const migrated = sanitizeCheckInReminder({ enabled: true, time: '07:15' });
    expect(migrated.enabled).toBe(true);
    expect(migrated.time).toBe('07:15');
    expect(migrated.days).toEqual([]);
    expect(migrated.quietHours).toBeNull();
    expect(migrated.pausedUntil).toBeNull();
    expect(migrated.discreet).toBe(true);
    expect(isValidTimeZone(migrated.timeZone)).toBe(true);
  });

  it('invalid time falls back to OFF, never an armed default', () => {
    expect(
      sanitizeCheckInReminder({ enabled: true, time: '99:99' }).enabled,
    ).toBe(false);
    expect(sanitizeCheckInReminder(null).enabled).toBe(false);
  });

  it('drops bad days/quiet/zone values instead of guessing', () => {
    const clean = sanitizeCheckInReminder({
      enabled: true,
      time: '08:00',
      days: [1, 1, 9, 'x'],
      quietHours: { start: '22:00', end: '22:00' },
      timeZone: 'Not/AZone',
      pausedUntil: 'junk',
    });
    expect(clean.days).toEqual([1]);
    expect(clean.quietHours).toBeNull();
    expect(clean.pausedUntil).toBeNull();
    expect(isValidTimeZone(clean.timeZone)).toBe(true);
  });
});

describe('zoned wall-clock math (F38)', () => {
  it('Asia/Dhaka wall time converts with +06 offset', () => {
    expect(
      zonedWallToUtc('2026-12-27', '08:00', 'Asia/Dhaka').toISOString(),
    ).toBe('2026-12-27T02:00:00.000Z');
    expect(dateKeyInZone(new Date('2026-12-26T19:00:00Z'), 'Asia/Dhaka')).toBe(
      '2026-12-27',
    );
  });

  it('DST spring-forward gap resolves after the gap, never invalid', () => {
    // 2026-03-08 02:30 does not exist in America/New_York.
    const instant = zonedWallToUtc('2026-03-08', '02:30', 'America/New_York');
    expect(Number.isNaN(instant.getTime())).toBe(false);
    const wall = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/New_York',
      hourCycle: 'h23',
      hour: '2-digit',
      minute: '2-digit',
    }).format(instant);
    expect(wall).toBe('03:30');
  });

  it('DST fall-back ambiguous time resolves to a real 01:30', () => {
    const instant = zonedWallToUtc('2026-11-01', '01:30', 'America/New_York');
    const wall = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/New_York',
      hourCycle: 'h23',
      hour: '2-digit',
      minute: '2-digit',
    }).format(instant);
    expect(wall).toBe('01:30');
  });

  it('same wall time keeps zone meaning across a DST change', () => {
    const winter = zonedWallToUtc('2026-01-15', '08:00', 'America/New_York');
    const summer = zonedWallToUtc('2026-07-15', '08:00', 'America/New_York');
    expect(winter.toISOString()).toBe('2026-01-15T13:00:00.000Z'); // EST
    expect(summer.toISOString()).toBe('2026-07-15T12:00:00.000Z'); // EDT
  });
});

describe('nextCheckInFire (F29)', () => {
  // 2026-12-27 is a Sunday in Dhaka; 12:00 Dhaka = 06:00Z.
  const sundayNoonDhaka = new Date('2026-12-27T06:00:00Z');

  it('fires today at the stored-zone wall time', () => {
    expect(nextCheckInFire(settings(), sundayNoonDhaka)?.toISOString()).toBe(
      '2026-12-27T13:30:00.000Z',
    );
  });

  it('honours chosen days (Mondays only)', () => {
    expect(
      nextCheckInFire(settings({ days: [1] }), sundayNoonDhaka)?.toISOString(),
    ).toBe('2026-12-28T13:30:00.000Z');
  });

  it('quiet hours wrap midnight and skip silently', () => {
    expect(inQuietHours('23:30', { start: '22:00', end: '07:00' })).toBe(true);
    expect(inQuietHours('06:59', { start: '22:00', end: '07:00' })).toBe(true);
    expect(inQuietHours('07:00', { start: '22:00', end: '07:00' })).toBe(false);
    expect(inQuietHours('19:30', { start: '22:00', end: '07:00' })).toBe(false);
    // Chosen time inside quiet hours can never ring: null, not a nag.
    expect(
      nextCheckInFire(
        settings({
          time: '23:00',
          quietHours: { start: '22:00', end: '07:00' },
        }),
        sundayNoonDhaka,
      ),
    ).toBeNull();
  });

  it('pause-until defers to the next allowed slot, then resumes', () => {
    const paused = settings({
      pausedUntil: '2026-12-28T00:00:00.000Z',
    });
    expect(nextCheckInFire(paused, sundayNoonDhaka)?.toISOString()).toBe(
      '2026-12-28T13:30:00.000Z',
    );
  });

  it('off or invalid never fires', () => {
    expect(
      nextCheckInFire(settings({ enabled: false }), sundayNoonDhaka),
    ).toBeNull();
  });
});

describe('discreet notification payloads (F37)', () => {
  it('generic text in EN and BN, no forbidden words or sensitive values', () => {
    for (const language of ['en', 'bn'] as const) {
      for (const kind of ['checkin', 'routine'] as const) {
        const text = buildReminderNotification(kind, true, language);
        expect(
          isDiscreetPayloadSafe(text, ['Morning tablet', 'with food']),
        ).toBe(true);
      }
    }
  });

  it('non-discreet routine text still never carries name or note', () => {
    const text = buildReminderNotification('routine', false, 'en');
    expect(`${text.title} ${text.body}`).not.toContain('tablet');
    expect(isDiscreetPayloadSafe(text, ['Morning tablet'])).toBe(true);
  });

  it('audit catches leaked sensitive values', () => {
    expect(
      isDiscreetPayloadSafe(
        { title: 'Reminder', body: 'Morning tablet is due' },
        ['Morning tablet'],
      ),
    ).toBe(false);
    expect(
      isDiscreetPayloadSafe({ title: 'Panic reminder', body: 'Tap' }),
    ).toBe(false);
  });
});
