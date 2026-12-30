import { describe, expect, it } from 'vitest';
import { PREDEFINED_HELPLINES } from '../data/helplines';
import { dhakaMinutes, helplineStatus } from './helplineHours';

/** Instant whose Asia/Dhaka wall time is hh:mm (Dhaka is UTC+6). */
function dhakaAt(hh: number, mm: number): Date {
  return new Date(Date.UTC(2026, 11, 30, hh - 6, mm));
}

const KAAN = { kind: 'daily', open: '15:00', close: '03:00' } as const;

describe('helplineStatus (#475)', () => {
  it('24h line is always open, including 999 at 4am Dhaka', () => {
    for (const [hh, mm] of [[0, 0], [4, 0], [12, 30], [23, 59]] as const) {
      expect(helplineStatus({ kind: '24h' }, dhakaAt(hh, mm))).toEqual({
        state: 'open',
      });
    }
    const nine = PREDEFINED_HELPLINES[0];
    expect(nine.id).toBe('bd-999');
    expect(helplineStatus(nine.structuredHours, dhakaAt(4, 0))).toEqual({
      state: 'open',
    });
  });

  it('overnight window: open before and after midnight, closed in the morning', () => {
    expect(helplineStatus(KAAN, dhakaAt(20, 0))).toEqual({ state: 'open' });
    expect(helplineStatus(KAAN, dhakaAt(23, 59))).toEqual({ state: 'open' });
    expect(helplineStatus(KAAN, dhakaAt(0, 30))).toEqual({ state: 'open' });
    expect(helplineStatus(KAAN, dhakaAt(2, 59))).toEqual({ state: 'open' });
    expect(helplineStatus(KAAN, dhakaAt(4, 0))).toEqual({
      state: 'closed',
      opensAt: '15:00',
    });
    expect(helplineStatus(KAAN, dhakaAt(14, 59))).toEqual({
      state: 'closed',
      opensAt: '15:00',
    });
  });

  it('boundary minutes: open inclusive, close exclusive', () => {
    expect(helplineStatus(KAAN, dhakaAt(15, 0))).toEqual({ state: 'open' });
    expect(helplineStatus(KAAN, dhakaAt(3, 0))).toEqual({
      state: 'closed',
      opensAt: '15:00',
    });
    const day = { kind: 'daily', open: '09:00', close: '17:00' } as const;
    expect(helplineStatus(day, dhakaAt(9, 0))).toEqual({ state: 'open' });
    expect(helplineStatus(day, dhakaAt(16, 59))).toEqual({ state: 'open' });
    expect(helplineStatus(day, dhakaAt(17, 0))).toEqual({
      state: 'closed',
      opensAt: '09:00',
    });
    expect(helplineStatus(day, dhakaAt(8, 59))).toEqual({
      state: 'closed',
      opensAt: '09:00',
    });
  });

  it('unknown hours get no badge (null), never a guess', () => {
    expect(helplineStatus(undefined, dhakaAt(12, 0))).toBeNull();
    const unknown = PREDEFINED_HELPLINES.filter((h) => !h.structuredHours);
    expect(unknown.map((h) => h.id).sort()).toEqual([
      'nimh-dhaka',
      'shastho-batayon-16263',
    ]);
    for (const h of unknown) {
      expect(helplineStatus(h.structuredHours, dhakaAt(12, 0))).toBeNull();
    }
    // Invalid structured data also yields no badge.
    expect(
      helplineStatus(
        { kind: 'daily', open: '25:00', close: '03:00' },
        dhakaAt(12, 0),
      ),
    ).toBeNull();
  });

  it('uses Asia/Dhaka regardless of device timezone', () => {
    // 2026-12-30T10:00:00Z is 16:00 in Dhaka (Kaan open) but 05:00
    // in New York and 19:00 in Tokyo — status must follow Dhaka.
    const instant = new Date('2026-12-30T10:00:00Z');
    expect(dhakaMinutes(instant)).toBe(16 * 60);
    expect(helplineStatus(KAAN, instant)).toEqual({ state: 'open' });
    // 22:00Z = 04:00 Dhaka next day: Kaan closed even though it is
    // still evening in many device timezones.
    expect(helplineStatus(KAAN, new Date('2026-12-30T22:00:00Z'))).toEqual({
      state: 'closed',
      opensAt: '15:00',
    });
  });

  it('structured hours only where the source states them', () => {
    const byId = new Map(PREDEFINED_HELPLINES.map((h) => [h.id, h]));
    expect(byId.get('kaan-pete-roi')?.structuredHours).toEqual({
      kind: 'daily',
      open: '15:00',
      close: '03:00',
    });
    for (const id of ['bd-999', 'moner-bondhu', 'women-children-109', 'child-helpline-1098']) {
      expect(byId.get(id)?.structuredHours).toEqual({ kind: '24h' });
    }
  });
});
