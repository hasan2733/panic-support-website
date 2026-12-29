import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Episode, MoodLog } from '../types';
import ProgressTrendChart from './ProgressTrendChart';

const TODAY = new Date(2026, 11, 9, 12);

function timestampDaysAgo(daysAgo: number): number {
  const date = new Date(TODAY);
  date.setDate(date.getDate() - daysAgo);
  return date.getTime();
}

function mood(moodType: MoodLog['mood'], daysAgo: number): MoodLog {
  return { mood: moodType, createdAt: timestampDaysAgo(daysAgo) };
}

function episode(daysAgo: number, intensity: number): Episode {
  return {
    symptoms: ['Tension'],
    intensity,
    context: 'Test entry',
    afterwards: 'Test entry',
    classification: 'yes',
    minutesToNormal: null,
    createdAt: timestampDaysAgo(daysAgo),
  };
}

function chooseView(label: string) {
  fireEvent.click(screen.getByRole('button', { name: `Show ${label} on the chart` }));
}

describe('ProgressTrendChart', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(TODAY);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('stays compact on desktop: 600x180 viewBox, not the mobile size (#416)', () => {
    render(
      <ProgressTrendChart
        moods={[mood('calm', 1), mood('okay', 3)]}
        episodes={[episode(2, 5)]}
        loading={false}
      />,
    );
    const chart = screen.getByRole('img', { name: '30-day trend chart' });
    // jsdom width is desktop-like, so the compact desktop geometry applies:
    // height capped at 180 units (was ~430px tall stretched on desktop).
    expect(chart.getAttribute('viewBox')).toBe('0 0 600 180');
  });

  it('shows a loading state without rendering an empty chart', () => {
    render(<ProgressTrendChart moods={[]} episodes={[]} loading />);

    expect(screen.getByText('Loading your 30-day trend…')).toBeTruthy();
    expect(screen.queryByRole('img', { name: '30-day trend chart' })).toBeNull();
  });

  it('explains an empty trend and provides a screen-reader summary', () => {
    render(<ProgressTrendChart moods={[]} episodes={[]} loading={false} />);

    expect(
      screen.getByText('Your 30-day trend will appear here as mood check-ins and episodes accumulate.'),
    ).toBeTruthy();
    expect(
      screen.getByText('No mood check-ins or episodes are recorded in the last 30 days.'),
    ).toBeTruthy();
    expect(screen.getByRole('img', { name: '30-day trend chart' })).toBeTruthy();
  });

  it('uses distinct integer Y-axis ticks when the maximum count is one or two', () => {
    const { rerender } = render(
      <ProgressTrendChart
        moods={[]}
        episodes={[episode(0, 5)]}
        loading={false}
      />,
    );
    chooseView('episodes');
    const chart = screen.getByRole('img', { name: '30-day trend chart' });
    const readYAxisTicks = () =>
      Array.from(chart.querySelectorAll('g > text')).map((tick) => tick.textContent);

    expect(readYAxisTicks()).toEqual(['1', '0']);

    rerender(
      <ProgressTrendChart
        moods={[]}
        episodes={[episode(0, 5), episode(0, 6)]}
        loading={false}
      />,
    );
    expect(readYAxisTicks()).toEqual(['2', '1', '0']);
  });

  it('provides an expandable daily data table and period counts for screen readers', () => {
    render(
      <ProgressTrendChart
        moods={[mood('calm', 2)]}
        episodes={[episode(25, 5), episode(0, 4)]}
        loading={false}
      />,
    );
    chooseView('episodes');

    expect(
      screen.getByText(/Previous 15 days: 1 episode logs\. Latest 15 days: 1 episode logs\./i),
    ).toBeTruthy();

    fireEvent.click(screen.getByText('View daily data for the last 30 days'));
    const table = screen.getByRole('table', {
      name: 'Daily mood check-in and episode counts for the last 30 days',
    });
    expect(within(table).getByRole('columnheader', { name: 'Date' })).toBeTruthy();
    expect(within(table).getByRole('columnheader', { name: 'Episodes' })).toBeTruthy();
    expect(within(table).queryByRole('columnheader', { name: 'Mood score' })).toBeNull();
    expect(within(table).getAllByRole('row')).toHaveLength(31);
    expect(within(table).getAllByRole('row').slice(-1)[0].textContent).toContain('1');
  });

  it('gently explains sparse mood data and waits for both periods before showing progress', () => {
    render(
      <ProgressTrendChart
        moods={[mood('okay', 2)]}
        episodes={[]}
        loading={false}
      />,
    );

    chooseView('mood check-ins');

    const report = screen.getByRole('region', { name: '30-day mood progress report' });
    expect(within(report).getByText(/keep checking in to build a clearer picture/i)).toBeTruthy();
    expect(within(report).queryByRole('progressbar')).toBeNull();
    expect(screen.getByText(/A few records are here/i)).toBeTruthy();
  });

  it('does not describe a mood trend with only one check-in in each period', () => {
    render(
      <ProgressTrendChart
        moods={[mood('low', 20), mood('calm', 2)]}
        episodes={[]}
        loading={false}
      />,
    );

    chooseView('mood check-ins');

    const report = screen.getByRole('region', { name: '30-day mood progress report' });
    expect(within(report).getByText(/keep checking in to build a clearer picture/i)).toBeTruthy();
    expect(within(report).queryByText(/trending calmer/i)).toBeNull();
    expect(within(report).queryByRole('progressbar')).toBeNull();
    expect(within(report).getByText('Previous 15 days: — / 5')).toBeTruthy();
    expect(within(report).getByText('Latest 15 days: — / 5')).toBeTruthy();
  });

  it('calculates the mood progress indicator from all mood types', () => {
    render(
      <ProgressTrendChart
        moods={[
          mood('low', 20),
          mood('calm', 25),
          mood('okay', 18),
          mood('calm', 10),
          mood('tense', 5),
          mood('calm', 2),
        ]}
        episodes={[]}
        loading={false}
      />,
    );

    chooseView('mood check-ins');

    const report = screen.getByRole('region', { name: '30-day mood progress report' });
    expect(within(report).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('4');
    expect(within(report).getByText(/trending calmer/i)).toBeTruthy();
    expect(within(report).getByText(/low \(1\), tense \(2\), anxious \(3\), okay \(4\), calm \(5\)/i)).toBeTruthy();
  });

  it('describes a lower average mood trend', () => {
    render(
      <ProgressTrendChart
        moods={[
          mood('calm', 25),
          mood('calm', 22),
          mood('calm', 20),
          mood('low', 5),
          mood('low', 3),
          mood('low', 2),
        ]}
        episodes={[]}
        loading={false}
      />,
    );

    chooseView('mood check-ins');

    const report = screen.getByRole('region', { name: '30-day mood progress report' });
    expect(within(report).getByText(/trending lower/i)).toBeTruthy();
    expect(within(report).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('1');
  });

  it('describes an unchanged average mood trend', () => {
    render(
      <ProgressTrendChart
        moods={[
          mood('anxious', 25),
          mood('anxious', 22),
          mood('anxious', 20),
          mood('anxious', 3),
          mood('anxious', 2),
          mood('anxious', 1),
        ]}
        episodes={[]}
        loading={false}
      />,
    );

    chooseView('mood check-ins');

    const report = screen.getByRole('region', { name: '30-day mood progress report' });
    expect(within(report).getByText(/stayed about the same recently/i)).toBeTruthy();
    expect(within(report).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('3');
  });

  it('compares episode logs and shows an intensity bar without intensity in the count labels', () => {
    render(
      <ProgressTrendChart
        moods={[]}
        episodes={[
          episode(25, 8),
          episode(22, 6),
          episode(19, 8),
          episode(16, 6),
          episode(5, 6),
          episode(2, 4),
          episode(4, 5),
        ]}
        loading={false}
      />,
    );

    chooseView('episodes');

    const report = screen.getByRole('region', { name: '30-day episode trend report' });
    expect(within(report).getByText('Previous: 4 logs')).toBeTruthy();
    expect(within(report).getByText('Latest: 3 logs')).toBeTruthy();
    expect(within(report).queryByText(/Avg\. intensity/i)).toBeNull();
    expect(within(report).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('5');
    expect(within(report).getByText(/Episode logs are down 25% recently/i)).toBeTruthy();
  });

  it('describes an increase in episode logs', () => {
    render(
      <ProgressTrendChart
        moods={[]}
        episodes={[
          episode(25, 7),
          episode(20, 7),
          episode(15, 7),
          episode(10, 4),
          episode(7, 4),
          episode(5, 4),
          episode(2, 4),
        ]}
        loading={false}
      />,
    );

    chooseView('episodes');

    const report = screen.getByRole('region', { name: '30-day episode trend report' });
    expect(within(report).getByText('Previous: 3 logs')).toBeTruthy();
    expect(within(report).getByText('Latest: 4 logs')).toBeTruthy();
    expect(within(report).getByText(/Episode logs are up 33% recently/i)).toBeTruthy();
  });

  it('describes unchanged episode logs', () => {
    render(
      <ProgressTrendChart
        moods={[]}
        episodes={[
          episode(25, 7),
          episode(20, 7),
          episode(15, 7),
          episode(5, 4),
          episode(2, 4),
          episode(1, 4),
        ]}
        loading={false}
      />,
    );

    chooseView('episodes');

    const report = screen.getByRole('region', { name: '30-day episode trend report' });
    expect(within(report).getByText('Your episode logs have stayed about the same recently.')).toBeTruthy();
    expect(within(report).getByText('Previous: 3 logs')).toBeTruthy();
    expect(within(report).getByText('Latest: 3 logs')).toBeTruthy();
  });

  it('uses neutral wording when there are too few episode logs to compare', () => {
    render(
      <ProgressTrendChart
        moods={[]}
        episodes={[episode(25, 7), episode(20, 7)]}
        loading={false}
      />,
    );

    chooseView('episodes');

    const report = screen.getByRole('region', { name: '30-day episode trend report' });
    expect(within(report).getByText(/keep logging episodes to build a clearer picture/i)).toBeTruthy();
    expect(within(report).queryByRole('progressbar')).toBeNull();
  });

  it('uses neutral wording and hides the intensity bar when episode data is sparse', () => {
    render(
      <ProgressTrendChart
        moods={[]}
        episodes={[episode(4, 5)]}
        loading={false}
      />,
    );

    chooseView('episodes');

    const report = screen.getByRole('region', { name: '30-day episode trend report' });
    expect(within(report).getByText(/keep logging episodes to build a clearer picture/i)).toBeTruthy();
    expect(within(report).queryByRole('progressbar')).toBeNull();
  });

  it('describes zero episode logs in both periods', () => {
    render(<ProgressTrendChart moods={[]} episodes={[]} loading={false} />);

    chooseView('episodes');

    const report = screen.getByRole('region', { name: '30-day episode trend report' });
    expect(within(report).getByText('Your episode logs have stayed at zero recently.')).toBeTruthy();
    expect(within(report).queryByRole('progressbar')).toBeNull();
  });

  it('switches between individual series and the combined chart', () => {
    render(
      <ProgressTrendChart
        moods={[mood('calm', 2)]}
        episodes={[episode(2, 5)]}
        loading={false}
      />,
    );

    const moodButton = screen.getByRole('button', { name: 'Show mood check-ins on the chart' });
    const episodeButton = screen.getByRole('button', { name: 'Show episodes on the chart' });
    const allButton = screen.getByRole('button', { name: 'Show all activity on the chart' });
    const chart = screen.getByRole('img', { name: '30-day trend chart' });
    vi.spyOn(chart, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 100, 600, 220),
    );
    expect(allButton.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('View daily data for the last 30 days')).toBeTruthy();

    fireEvent.pointerMove(chart, { clientX: 300, clientY: 200 });
    expect(screen.getByRole('tooltip')).toBeTruthy();
    fireEvent.click(moodButton);
    expect(moodButton.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('region', { name: '30-day mood progress report' })).toBeTruthy();
    expect(screen.getByText('View daily data for the last 30 days')).toBeTruthy();
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(chart.querySelector('path')).toBeTruthy();
    expect(chart.querySelector('rect')).toBeNull();

    fireEvent.click(episodeButton);
    expect(episodeButton.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('region', { name: '30-day episode trend report' })).toBeTruthy();
    expect(chart.querySelector('path')).toBeNull();
    expect(chart.querySelector('rect')).toBeTruthy();

    fireEvent.click(allButton);
    expect(allButton.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('region', { name: '30-day mood progress report' })).toBeNull();
    expect(screen.queryByRole('region', { name: '30-day episode trend report' })).toBeNull();
    expect(chart.querySelector('path')).toBeTruthy();
    expect(chart.querySelector('rect')).toBeTruthy();
  });

  it('counts canonical entries per day and excludes entries older than 30 days', () => {
    render(
      <ProgressTrendChart
        moods={[mood('calm', 0), mood('okay', 0)]}
        episodes={[episode(0, 5), episode(0, 4), episode(30, 8)]}
        loading={false}
      />,
    );

    const chart = screen.getByRole('img', { name: '30-day trend chart' });
    vi.spyOn(chart, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 100, 600, 220),
    );
    fireEvent.pointerMove(chart, { clientX: 588, clientY: 200 });

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.textContent).toContain('Mood 5.0 / 5');
    expect(tooltip.textContent).toContain('2 episodes');
    expect(tooltip.textContent).not.toContain('3 episodes');
  });

  it('shows the hovered day tooltip below the pointer near the chart top', () => {
    render(
      <ProgressTrendChart
        moods={[]}
        episodes={[episode(2, 5)]}
        loading={false}
      />,
    );

    const chart = screen.getByRole('img', { name: '30-day trend chart' });
    vi.spyOn(chart, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 100, 600, 220),
    );
    fireEvent.pointerMove(chart, { clientX: 300, clientY: 110 });

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.textContent).toContain('episodes');
    expect(tooltip.style.top).toBe('18px');
    expect(tooltip.className).not.toContain('-translate-y-full');
  });

  it('places the tooltip above the pointer near the bottom and hides it on pointer leave', () => {
    render(
      <ProgressTrendChart
        moods={[mood('okay', 2)]}
        episodes={[episode(2, 5)]}
        loading={false}
      />,
    );

    const chart = screen.getByRole('img', { name: '30-day trend chart' });
    vi.spyOn(chart, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 100, 600, 220),
    );
    fireEvent.pointerMove(chart, { clientX: 300, clientY: 310 });

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.style.top).toBe('202px');
    expect(tooltip.className).toContain('-translate-y-full');

    fireEvent.pointerLeave(chart);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('clamps the tooltip within the chart width at the horizontal edges', () => {
    render(<ProgressTrendChart moods={[]} episodes={[]} loading={false} />);

    const chart = screen.getByRole('img', { name: '30-day trend chart' });
    vi.spyOn(chart, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 100, 600, 220),
    );

    fireEvent.pointerMove(chart, { clientX: 0, clientY: 200 });
    expect(screen.getByRole('tooltip').style.left).toBe('110px');

    fireEvent.pointerMove(chart, { clientX: 600, clientY: 200 });
    expect(screen.getByRole('tooltip').style.left).toBe('490px');
  });

  it('plots mood score (not count), breaks line at gaps, and supports arrow keys', () => {
    render(
      <ProgressTrendChart
        moods={[mood('low', 6), mood('calm', 5), mood('okay', 1), mood('calm', 0)]}
        episodes={[episode(0, 8)]}
        loading={false}
      />,
    );
    const chart = screen.getByRole('img', { name: '30-day trend chart' });
    // Two segments (gap between day-5 and day-1) => at least 2 line paths + areas.
    expect(chart.querySelectorAll('path').length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText('Mood avg · 15d')).toBeTruthy();
    expect(screen.getByText('Recorded days')).toBeTruthy();
    vi.spyOn(chart, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 220));
    fireEvent.keyDown(chart, { key: 'ArrowLeft' });
    expect(screen.getByRole('tooltip').textContent).toContain('Mood 4.0 / 5');
    fireEvent.keyDown(chart, { key: 'ArrowRight' });
    expect(screen.getByRole('tooltip').textContent).toContain('avg intensity 8.0 / 10');
  });
});
