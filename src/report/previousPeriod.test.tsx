import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { emptyAllData, type AllReportData } from './allData';
import { buildPreviousPeriodComparison } from './previousPeriod';
import { ReportView } from './ReportView';
import type { DailyCheckin } from './types';
import { previousReportWindow, reportWindow } from './window';

const checkin = (
  date: string,
  over: Partial<DailyCheckin> = {},
): DailyCheckin => ({
  schemaVersion: 1,
  date,
  timezone: 'Asia/Dhaka',
  sleepHours: 7,
  sleepQuality: null,
  mood: 6,
  anxietyAvg: 4,
  anxietyPeak: null,
  anxietyNow: null,
  panicCount: 0,
  episodes: [],
  caffeine: null,
  avoidance: null,
  approach: null,
  rumination: null,
  stress: null,
  timeStructuring: null,
  egogram: null,
  ...over,
});

const days = (
  prefix: string,
  count: number,
  over: Partial<DailyCheckin> = {},
) =>
  Array.from({ length: count }, (_, i) =>
    checkin(`${prefix}-${String(i + 1).padStart(2, '0')}`, over),
  );

// Month ending 2026-12-30: current 2026-12-01..30, previous 2026-11-01..30.
const WIN = reportWindow('month', '2026-12-30');

describe('previous-period window (#482)', () => {
  it('leap-year month: previous window is the same length immediately before', () => {
    const current = reportWindow('month', '2028-03-01');
    expect(current).toEqual({ start: '2028-02-01', end: '2028-03-01', daysInPeriod: 30 });
    expect(previousReportWindow(current)).toEqual({
      start: '2028-01-02',
      end: '2028-01-31',
      daysInPeriod: 30,
    });
  });

  it('year window crossing the year end keeps 365 days', () => {
    const current = reportWindow('year', '2027-01-10');
    expect(previousReportWindow(current)).toEqual({
      start: '2025-01-11',
      end: '2026-01-10',
      daysInPeriod: 365,
    });
  });
});

describe('previous-period comparison (#482)', () => {
  it('shows denominators, de-duplicates episodes, and stays descriptive', () => {
    const previous = days('2026-11', 10, { mood: 5, anxietyAvg: 5, sleepHours: 6 });
    previous[0] = checkin('2026-11-01', {
      mood: 5,
      anxietyAvg: 5,
      sleepHours: 6,
      panicCount: 1,
      episodes: [{ id: 'ep-1', classification: 'yes', peak: 8 }],
    });
    const current = days('2026-12', 10, { mood: 7, anxietyAvg: 3, sleepHours: 8 });
    const extra: AllReportData = {
      ...emptyAllData(),
      trackerEpisodes: [
        {
          id: 'ep-1',
          date: '2026-11-01',
          linkedCheckinDate: '2026-11-01',
          intensity: 8,
          symptoms: [],
          context: '',
          afterwards: '',
          classification: 'yes',
          minutesToNormal: null,
        },
      ],
      practice: [
        { date: '2026-11-02', techniqueId: 'calm-breath-46', kind: 'technique', minutes: 5 },
        { date: '2026-11-03', techniqueId: 'calm-breath-46', kind: 'technique', minutes: 5 },
        { date: '2026-12-02', techniqueId: 'calm-breath-46', kind: 'technique', minutes: 5 },
        { date: '2026-12-03', techniqueId: 'calm-breath-46', kind: 'technique', minutes: 5 },
        { date: '2026-12-04', techniqueId: 'calm-breath-46', kind: 'technique', minutes: 5 },
        { date: '2026-12-05', techniqueId: 'calm-breath-46', kind: 'technique', minutes: 5 },
      ],
    };
    const c = buildPreviousPeriodComparison([...previous, ...current], extra, WIN, 'en');
    expect(c.rows.every((r) => r.shown)).toBe(true);
    expect(c.previous.panicEpisodes).toBe(1); // tracker copy not double-counted
    expect(c.current.practiceSessions).toBe(4);
    expect(c.previous.practiceSessions).toBe(2);
    const text = [...c.narrative, ...c.rows.flatMap((r) => [r.current, r.previous])].join(' ');
    expect(text).toContain('10/30 days logged');
    expect(text).toContain('average 8.0h (10 nights)');
    expect(text).toContain('average 5.0/10 (10 answered days)');
    expect(text).not.toMatch(/improved|worsened|because|caused/i);
  });

  it('empty previous period suppresses comparisons instead of reading zero', () => {
    const c = buildPreviousPeriodComparison(days('2026-12', 10), emptyAllData(), WIN, 'en');
    expect(c.previous.daysLogged).toBe(0);
    expect(c.rows.find((r) => r.id === 'coverage')?.shown).toBe(true);
    expect(c.rows.filter((r) => r.id !== 'coverage').every((r) => !r.shown && r.reason)).toBe(true);
    expect(c.narrative.join(' ')).toMatch(/no logged check-in days/);
    expect(c.narrative.join(' ')).toMatch(/not counted as zero/);
  });

  it('coverage gate suppresses means when answered coverage differs too much', () => {
    const previous = days('2026-11', 5);
    const current = days('2026-12', 30);
    const c = buildPreviousPeriodComparison([...previous, ...current], emptyAllData(), WIN, 'en');
    const mood = c.rows.find((r) => r.id === 'mood');
    expect(mood?.shown).toBe(false);
    expect(mood?.reason).toMatch(/coverage differs too much/);
    expect(mood?.reason).toContain('30/30');
    expect(mood?.reason).toContain('5/30');
  });

  it('Bangla narrative and rows use Bangla digits', () => {
    const c = buildPreviousPeriodComparison(
      [...days('2026-11', 10), ...days('2026-12', 10)],
      emptyAllData(),
      WIN,
      'bn',
    );
    const text = [...c.narrative, ...c.rows.flatMap((r) => [r.label, r.current, r.previous])].join(' ');
    expect(text).toContain('১০/৩০');
    expect(text).not.toMatch(/[0-9]/);
  });

  it('ReportView comparison is opt-in and appears only after the toggle', () => {
    render(
      <ReportView
        checkins={[...days('2026-11', 10), ...days('2026-12', 10)]}
        period="month"
        lang="en"
        endDate="2026-12-30"
      />,
    );
    expect(screen.queryByRole('heading', { name: /Compared with the previous period/ })).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Show previous-period comparison' }),
    );
    expect(
      screen.getByRole('heading', { name: /Compared with the previous period/ }),
    ).toBeInTheDocument();
    expect(screen.getByText(/CSV export stays this-period only/)).toBeInTheDocument();
  });
});
