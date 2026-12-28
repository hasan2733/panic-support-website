import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inReportWindow, reportWindow } from './window';

describe('report period window (#253)', () => {
  it('week, month and year cover 7, 30 and 365 calendar days ending on the end date', () => {
    expect(reportWindow('week', '2026-12-24')).toEqual({
      start: '2026-12-18',
      end: '2026-12-24',
      daysInPeriod: 7,
    });
    expect(reportWindow('month', '2026-12-24')).toEqual({
      start: '2026-11-25',
      end: '2026-12-24',
      daysInPeriod: 30,
    });
    expect(reportWindow('year', '2026-12-24')).toEqual({
      start: '2025-12-25',
      end: '2026-12-24',
      daysInPeriod: 365,
    });
  });

  it('month window crosses a month end', () => {
    expect(reportWindow('month', '2026-03-02')).toEqual({
      start: '2026-02-01',
      end: '2026-03-02',
      daysInPeriod: 30,
    });
  });

  it('week window crosses the year end', () => {
    expect(reportWindow('week', '2027-01-03')).toEqual({
      start: '2026-12-28',
      end: '2027-01-03',
      daysInPeriod: 7,
    });
  });

  it('year window crosses the year end and is 365 days long', () => {
    expect(reportWindow('year', '2027-01-10')).toEqual({
      start: '2026-01-11',
      end: '2027-01-10',
      daysInPeriod: 365,
    });
  });

  it('week window ending on leap day 2028-02-29 includes it, and nothing after it', () => {
    const w = reportWindow('week', '2028-02-29');
    expect(w).toEqual({
      start: '2028-02-23',
      end: '2028-02-29',
      daysInPeriod: 7,
    });
    const candidates = [
      '2028-02-22',
      '2028-02-23',
      '2028-02-28',
      '2028-02-29',
      '2028-03-01',
    ];
    expect(candidates.filter((d) => inReportWindow(d, w))).toEqual([
      '2028-02-23',
      '2028-02-28',
      '2028-02-29',
    ]);
  });

  it('month window ending 2028-03-01 covers all 29 days of February 2028', () => {
    expect(reportWindow('month', '2028-03-01')).toEqual({
      start: '2028-02-01',
      end: '2028-03-01',
      daysInPeriod: 30,
    });
  });

  it('year window ending 2028-12-31 spans a leap year (366 days) and starts 2028-01-02', () => {
    expect(reportWindow('year', '2028-12-31')).toEqual({
      start: '2028-01-02',
      end: '2028-12-31',
      daysInPeriod: 365,
    });
  });

  it('first and last day are inside; the day before the start and the day after the end are outside', () => {
    const w = reportWindow('week', '2026-12-24');
    const candidates = [
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
    ];
    expect(candidates.filter((d) => inReportWindow(d, w))).toEqual([
      '2026-12-18',
      '2026-12-19',
      '2026-12-23',
      '2026-12-24',
    ]);
  });
});

// The default end is the local calendar date. The old code used the UTC date
// (toISOString), which is one day behind in UTC+6 before 06:00 and one day
// ahead in UTC-5 after 19:00. Each block pins its zone, so the result does
// not depend on the machine running the tests; the sanity check fails loudly
// if the runtime ignored the change.
describe('report default end is the local date (#253)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  describe('UTC+6 (Asia/Dhaka)', () => {
    beforeEach(() => {
      vi.stubEnv('TZ', 'Asia/Dhaka');
      expect(new Date(2026, 11, 24).getTimezoneOffset()).toBe(-360);
    });

    it('at 00:30 on 2026-12-24 the window ends 2026-12-24, not the UTC date 2026-12-23', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-24T00:30:00+06:00'));
      expect(reportWindow('week')).toEqual({
        start: '2026-12-18',
        end: '2026-12-24',
        daysInPeriod: 7,
      });
    });
  });

  describe('UTC-5 (America/New_York)', () => {
    beforeEach(() => {
      vi.stubEnv('TZ', 'America/New_York');
      expect(new Date(2026, 11, 24).getTimezoneOffset()).toBe(300);
    });

    it('at 21:00 on 2026-12-24 the window ends 2026-12-24, not the UTC date 2026-12-25', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-24T21:00:00-05:00'));
      expect(reportWindow('week')).toEqual({
        start: '2026-12-18',
        end: '2026-12-24',
        daysInPeriod: 7,
      });
    });
  });
});
