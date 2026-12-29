import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EgogramBars, StackedDays, TrendDots } from './charts';
import type { DailyCheckin } from './types';

const day = (i: number): DailyCheckin => ({
  schemaVersion: 1,
  date: `2026-12-${String(i + 1).padStart(2, '0')}`,
  timezone: 'Asia/Dhaka',
  sleepHours: 7,
  sleepQuality: null,
  mood: 6,
  anxietyAvg: i + 1,
  anxietyPeak: null,
  anxietyNow: null,
  panicCount: 0,
  episodes: [],
  caffeine: 'none',
  avoidance: null,
  approach: null,
  rumination: null,
  stress: null,
  timeStructuring: {
    wakingMinutes: 960,
    allocations: {
      withdrawal: 60, rituals: 60, pastimes: 60,
      activities: 240, games: 120, intimacy: 60,
    },
  },
  egogram: null,
});
const data = [day(0), day(1), day(2)];
const labels = {
  withdrawal: 'Withdrawal', rituals: 'Rituals', pastimes: 'Pastimes',
  activities: 'Activities', games: 'Games', intimacy: 'Intimacy',
};

describe('report chart text alternatives (not hover-only)', () => {
  it('TrendDots values are in a data table', () => {
    render(<TrendDots data={data} pick={(c) => c.anxietyAvg} color="#000" label="Anxiety" />);
    expect(screen.getByText('View chart data as numbers')).toBeTruthy();
    expect(screen.getByText('2 Dec 2026')).toBeTruthy(); // #291 en-GB
    expect(screen.getByText('2')).toBeTruthy();
  });
  it('StackedDays hours are in a data table', () => {
    render(<StackedDays data={data} labels={labels} />);
    expect(screen.getByText('View chart data as numbers')).toBeTruthy();
    expect(screen.getAllByText('2.0h').length).toBeGreaterThan(0);
  });
  it('EgogramBars values are in a data table (BN toggle)', () => {
    render(
      <EgogramBars
        means={{ CP: 2.5, NP: 3, A: 3.5, FC: 2, AC: 1.5 }}
        labels={{ CP: 'Critical', NP: 'Nurturing', A: 'Adult', FC: 'Free', AC: 'Adapted' }}
        lang="bn"
      />,
    );
    expect(screen.getByText('চার্টের তথ্য সংখ্যায় দেখুন')).toBeTruthy();
    expect(screen.getByText('CP — Critical')).toBeTruthy();
    expect(screen.getAllByText('2.5').length).toBeGreaterThan(0);
  });
});
