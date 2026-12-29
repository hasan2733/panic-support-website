import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EpisodePatternPanel } from './EpisodePatternPanel';
import { episodePatterns, type PatternEpisodeInput } from './episodePatterns';

const eps: PatternEpisodeInput[] = Array.from({ length: 6 }, (_, i) => ({
  date: `2026-12-2${i}`,
  hour: 19,
  classification: 'yes',
  intensity: 7,
  minutesToNormal: 15,
  context: 'On the bus',
  symptoms: ['Racing heart'],
  whatHelped: 'Slow breathing',
}));

describe('EpisodePatternPanel', () => {
  it('EN: summary, charts and denominators render', () => {
    render(
      <EpisodePatternPanel
        patterns={episodePatterns(eps, {
          start: '2026-12-20',
          end: '2026-12-26',
          loggedDates: eps.map((e) => e.date),
        })}
        lang="en"
        period="week"
      />,
    );
    expect(screen.getByTestId('episode-pattern-panel')).toBeTruthy();
    expect(screen.getByText(/n=6/)).toBeTruthy();
    expect(screen.getByRole('img', { name: /Episodes per day/ })).toBeTruthy();
    expect(screen.getAllByText(/6\/6/).length).toBeGreaterThan(0);
    expect(screen.getByText(/not a diagnosis/)).toBeTruthy();
    // Chart values as a data table, not hover-only.
    expect(screen.getByText('View chart data as numbers')).toBeTruthy();
    expect(screen.getAllByText('20 Dec 2026').length).toBeGreaterThan(1); // #291 locale date
    expect(screen.getAllByText('panic logged').length).toBeGreaterThan(0);
    expect(screen.getByText('no log')).toBeTruthy();
  });

  it('insufficient tier shows counts but no recurring label', () => {
    render(
      <EpisodePatternPanel
        patterns={episodePatterns(eps.slice(0, 3), {
          start: '2026-12-20',
          end: '2026-12-26',
        })}
        lang="en"
        period="week"
      />,
    );
    expect(screen.getAllByText(/3\/3/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/recurring/)).toBeNull();
    expect(screen.queryByText(/Repeatedly/)).toBeNull();
  });

  it('BN insufficient state is explicit, no pattern claimed', () => {
    render(
      <EpisodePatternPanel
        patterns={episodePatterns(eps.slice(0, 2), {
          start: '2026-12-20',
          end: '2026-12-26',
        })}
        lang="bn"
        period="week"
      />,
    );
    expect(screen.getAllByText(/এখনো ধাঁচ বলা যাবে না/).length).toBeGreaterThan(
      0,
    );
    expect(screen.getByText(/n=2/)).toBeTruthy();
    // Honest empty state under 3 logs (#443): no charts claimed.
    expect(screen.getByTestId('pattern-empty-state')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('chart text alternatives include denominators (#421)', () => {
    render(
      <EpisodePatternPanel
        patterns={episodePatterns(eps, {
          start: '2026-12-20',
          end: '2026-12-26',
          loggedDates: eps.map((e) => e.date),
        })}
        lang="en"
        period="week"
      />,
    );
    // Frequency chart aria-label carries the total (denominator).
    expect(
      screen.getByRole('img', { name: /Episodes per day, 6 in total/ }),
    ).toBeTruthy();
    // Every bar row shows count/denominator as text, and section
    // titles state answered-of-total denominators.
    expect(screen.getAllByText(/6\/6/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Intensity \(answered 6 of 6\)/)).toBeTruthy();
    expect(
      screen.getByText(/Time of day \(time recorded for 6 of 6\)/),
    ).toBeTruthy();
  });

  it('uses CSS theme tokens and responsive pattern-bar-row layout (PR 10)', () => {
    const { container } = render(
      <EpisodePatternPanel
        patterns={episodePatterns(eps, {
          start: '2026-12-20',
          end: '2026-12-26',
        })}
        lang="en"
      />,
    );
    expect(container.querySelectorAll('.pattern-bar-row').length).toBeGreaterThan(0);
    expect(container.querySelector('.pattern-bar-track')).toBeTruthy();
    expect(container.querySelector('.pattern-bar-fill')).toBeTruthy();
    const svg = container.querySelector('svg');
    expect(svg?.querySelector('rect')?.getAttribute('fill')).toContain('var(--chart-pattern-bar');
    expect(svg?.querySelector('line')?.getAttribute('stroke')).toContain('var(--chart-axis-line');
    expect(svg?.querySelector('text')?.getAttribute('fill')).toContain('var(--chart-axis-text');
  });
});
