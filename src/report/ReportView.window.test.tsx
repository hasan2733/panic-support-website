import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ReportView } from './ReportView';
import { emptyAllData, type AllReportData } from './allData';
import type { DailyCheckin } from './types';

// Each block pins its own timezone, so the result does not depend on the
// machine running the tests. Node re-reads TZ when process.env.TZ is assigned
// (vi.stubEnv does this), and the sanity check in beforeEach fails loudly if
// the runtime ignored the change.

const checkin = (date: string, note?: string): DailyCheckin => ({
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
  note,
});

describe('report window in UTC+6 (Asia/Dhaka) (#253)', () => {
  beforeEach(() => {
    vi.stubEnv('TZ', 'Asia/Dhaka');
    expect(new Date(2026, 11, 24).getTimezoneOffset()).toBe(-360);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('week ending 2026-12-24: check-ins and notes both cover 12-18..12-24 and nothing else', () => {
    const extra: AllReportData = {
      ...emptyAllData(),
      notes: [
        { date: '2026-12-17', kind: 'cbt', text: 'note before window' },
        { date: '2026-12-18', kind: 'quick', text: 'note first day' },
        { date: '2026-12-24', kind: 'faith', text: 'note last day' },
        { date: '2026-12-25', kind: 'cbt', text: 'note after window' },
      ],
    };
    render(
      <ReportView
        checkins={[
          checkin('2026-12-17', 'checkin before window'),
          checkin('2026-12-18', 'checkin first day'),
          checkin('2026-12-24', 'checkin last day'),
          checkin('2026-12-25', 'checkin after window'),
        ]}
        period="week"
        lang="en"
        endDate="2026-12-24"
        extra={extra}
      />,
    );
    expect(screen.getByText(/18 Dec 2026 → 24 Dec 2026/)).toBeInTheDocument(); // #291 en-GB
    expect(screen.getByText('checkin first day')).toBeInTheDocument();
    expect(screen.getByText('checkin last day')).toBeInTheDocument();
    expect(screen.getByText('note first day')).toBeInTheDocument();
    expect(screen.getByText('note last day')).toBeInTheDocument();
    expect(screen.queryByText('checkin before window')).toBeNull();
    expect(screen.queryByText('checkin after window')).toBeNull();
    expect(screen.queryByText('note before window')).toBeNull();
    expect(screen.queryByText('note after window')).toBeNull();
  });

  it('without endDate, a 00:30 visit reports today (2026-12-24), not the UTC date 2026-12-23', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-24T00:30:00+06:00'));
    render(<ReportView checkins={[]} period="week" lang="en" />);
    // Period-empty: honest empty state naming the window, no zero report.
    expect(screen.getByText(/No data was logged in this period/)).toBeInTheDocument();
    expect(screen.getByText('18 Dec 2026 → 24 Dec 2026')).toBeInTheDocument(); // #291 en-GB
  });
});

describe('report window across the US DST change, America/New_York (#253)', () => {
  beforeEach(() => {
    vi.stubEnv('TZ', 'America/New_York');
    expect(new Date(2026, 9, 12).getTimezoneOffset()).toBe(240);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('month ending 2026-11-10 keeps its first day, 2026-10-12, which falls before the DST change', () => {
    render(
      <ReportView
        checkins={[
          checkin('2026-10-11', 'checkin before window'),
          checkin('2026-10-12', 'checkin first day'),
          checkin('2026-11-10', 'checkin last day'),
        ]}
        period="month"
        lang="en"
        endDate="2026-11-10"
      />,
    );
    expect(screen.getByText(/12 Oct 2026 → 10 Nov 2026/)).toBeInTheDocument(); // #291 en-GB
    expect(screen.getByText('checkin first day')).toBeInTheDocument();
    expect(screen.getByText('checkin last day')).toBeInTheDocument();
    expect(screen.queryByText('checkin before window')).toBeNull();
  });
});
