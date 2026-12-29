// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EgogramBars, StackedDays, TrendDots } from './charts';
import type { DailyCheckin } from './types';

/**
 * #250 — report tables on small phones (360px).
 *
 * The layout itself lives in report.css: at <=640px screen width every
 * report table stacks into per-row cards (page never scrolls sideways),
 * and each stacked cell shows its column name via td[data-label]::before.
 * These tests pin both halves of that contract:
 *  1. the CSS stacking rules exist and stay screen-only (print keeps
 *     real tables), and
 *  2. every report <td> actually carries a data-label — a cell without
 *     one would stack as an unlabelled value on a phone.
 */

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

describe('report tables stack safely on small phones (#250)', () => {
  it('report.css stacks tables into row cards at <=640px, screen only', () => {
    const css = readFileSync(resolve('src/report/report.css'), 'utf8');
    const mobile = css.match(/@media screen and \(max-width:640px\)\{([\s\S]*?)\n\}/)?.[1] ?? '';
    expect(mobile).not.toBe('');
    // Table becomes a full-width block; rows become cards — nothing is
    // wider than the card, so the page cannot scroll sideways.
    expect(mobile).toContain('.report table,.report tbody{display:block;width:100%}');
    expect(mobile).toContain('.report tbody tr{display:block;width:100%');
    // Header row is visually hidden (kept for screen readers), and each
    // cell re-shows its column name from data-label instead.
    expect(mobile).toContain('.report thead{position:absolute');
    expect(mobile).toContain('.report tbody td[data-label]::before{content:attr(data-label)');
    // Long unbroken words/numbers wrap instead of forcing overflow.
    expect(mobile).toContain('overflow-wrap:anywhere');
    // Stacking is screen-only: print keeps real table layout.
    expect(css).toContain('@media print{');
    expect(css).toContain('.report thead{display:table-header-group}');
  });

  it('every chart-data cell carries its column name as data-label (EN + BN)', () => {
    const { container } = render(
      <div className="report">
        <TrendDots data={data} pick={(c) => c.anxietyAvg} color="#000" label="Anxiety" />
        <StackedDays data={data} labels={labels} />
        <EgogramBars
          means={{ CP: 2.5, NP: 3, A: 3.5, FC: 2, AC: 1.5 }}
          labels={{ CP: 'Critical', NP: 'Nurturing', A: 'Adult', FC: 'Free', AC: 'Adapted' }}
          lang="bn"
        />
      </div>,
    );
    const cells = [...container.querySelectorAll('td')];
    expect(cells.length).toBeGreaterThan(0);
    for (const td of cells) {
      expect(td.getAttribute('data-label'), `unlabelled cell: ${td.textContent}`).toBeTruthy();
    }
    // Labels are the real column headers, in the table's language.
    const allLabels = cells.map((td) => td.getAttribute('data-label'));
    expect(allLabels).toContain('Anxiety');
    expect(allLabels).toContain('Withdrawal');
    expect(allLabels).toContain('মান');
  });

  it('no report source renders a <td> without data-label', () => {
    for (const file of ['ReportView.tsx', 'charts.tsx', 'EpisodePatternPanel.tsx']) {
      const src = readFileSync(resolve('src/report', file), 'utf8');
      const bareCells = src.match(/<td(?![^>]*data-label)[\s>]/g) ?? [];
      expect(bareCells, `${file} has <td> without data-label`).toEqual([]);
    }
  });
});
