// @ts-expect-error node builtins have no types in this project
import { existsSync, readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReportView } from './ReportView';
import { buildAllData } from './allData';
import type { DailyCheckin, Lang } from './types';
// @ts-expect-error -- pure JS build helper tested directly from Vitest
import { buildAccessiblePdfFixture } from '../../scripts/build-accessible-pdf-fixture.mjs';

const ms = (day: string) => Date.parse(`${day}T12:00:00`);
const END = '2026-12-24';

const sampleCheckins: DailyCheckin[] = Array.from({ length: 6 }, (_, i) => {
  const day = `2026-12-${19 + i}`;
  return {
    schemaVersion: 1,
    date: day,
    timezone: 'Asia/Dhaka',
    sleepHours: 6 + (i % 3) * 0.5,
    sleepQuality: null,
    mood: 5 + (i % 3),
    anxietyAvg: 4 - (i % 2),
    anxietyPeak: 6,
    anxietyNow: 3,
    panicCount: i === 2 ? 1 : 0,
    episodes:
      i === 2
        ? [
            {
              id: 'ep-1',
              classification: 'yes',
              peak: 7,
              beliefBefore: 70,
              beliefAfter: 40,
              whatHelped: 'slow breathing',
            },
          ]
        : [],
    caffeine: 'none',
    avoidance: null,
    approach: null,
    rumination: null,
    stress: null,
    timeStructuring: {
      wakingMinutes: 900,
      allocations: {
        withdrawal: 60,
        rituals: 60,
        pastimes: 120,
        activities: 420,
        games: 120,
        intimacy: 120,
      },
    },
    egogram: {
      bankVersion: 1,
      rotationIndex: 0,
      answers: [
        { questionId: 'cp1', state: 'CP', value: 2 },
        { questionId: 'np1', state: 'NP', value: 3 },
        { questionId: 'a1', state: 'A', value: 3 },
        { questionId: 'fc1', state: 'FC', value: 2 },
        { questionId: 'ac1', state: 'AC', value: 2 },
      ],
    },
    note: i === 0 ? 'Felt calmer after walking.' : undefined,
  };
});

const sampleExtra = buildAllData({
  thoughtRecords: [
    {
      situation: 'Market',
      automaticThought: 'Heart racing',
      evidenceFor: '',
      evidenceAgainst: '',
      alternativeThought: '',
      balancedResponse: '',
      nextAction: '',
      entryMode: 'cbt',
      createdAt: ms('2026-12-20'),
    },
  ],
  sleepLogs: [
    { date: '2026-12-20', hours: 7, quality: 'good', createdAt: ms('2026-12-20') },
  ],
  practiceSessions: [
    {
      techniqueId: 'box-breathing',
      kind: 'technique',
      minutes: 5,
      createdAt: ms('2026-12-21'),
    },
  ],
  exposureSteps: [
    {
      title: 'Walk to corner shop',
      fear: 4,
      order: 0,
      attempts: [{ before: 5, after: 3, at: ms('2026-12-22') }],
      createdAt: ms('2026-12-19'),
    },
  ],
});

function renderSample(lang: Lang, status: 'ready' | 'guest' = 'ready') {
  return render(
    <ReportView
      checkins={sampleCheckins}
      period="week"
      lang={lang}
      endDate={END}
      extra={sampleExtra}
      status={status}
    />,
  );
}

describe('ReportView PDF accessibility structure (#390)', () => {
  it.each([
    ['en', 'ready'],
    ['bn', 'ready'],
    ['en', 'guest'],
    ['bn', 'guest'],
  ] as const)(
    'has ordered headings, labelled sections, semantic lists, and tagged tables (%s / %s)',
    (lang, status) => {
      const { container } = renderSample(lang, status);
      const article = container.querySelector('article.report');
      expect(article).not.toBeNull();
      expect(article?.getAttribute('lang')).toBe(lang);
      expect(article?.getAttribute('aria-labelledby')).toBe('report-title');

      // Single H1 followed by sequential H2 sections 1..15 (no skipped levels).
      const headings = [...container.querySelectorAll('h1, h2, h3, h4, h5, h6')];
      expect(headings[0].tagName).toBe('H1');
      expect(headings[0].id).toBe('report-title');
      expect(headings.slice(1).map((h) => h.tagName)).toEqual(
        Array(15).fill('H2'),
      );
      headings.slice(1).forEach((h, i) => {
        expect(h.textContent?.startsWith(`${i + 1}. `)).toBe(true);
      });

      // Every table has a caption, thead with scope="col", and tbody th scope="row".
      const tables = [...container.querySelectorAll('table')];
      expect(tables.length).toBeGreaterThanOrEqual(4);
      for (const table of tables) {
        expect(table.querySelector('caption')).not.toBeNull();
        const colHeaders = [...table.querySelectorAll('thead th')];
        expect(colHeaders.length).toBeGreaterThan(0);
        for (const th of colHeaders) {
          expect(th.getAttribute('scope')).toBe('col');
        }
        const rowHeaders = [...table.querySelectorAll('tbody th')];
        expect(rowHeaders.length).toBeGreaterThan(0);
        for (const th of rowHeaders) {
          expect(th.getAttribute('scope')).toBe('row');
        }
      }

      // Notes timeline and chart legend use real list semantics.
      expect(container.querySelectorAll('ol.report-list li').length).toBeGreaterThan(0);
      expect(container.querySelectorAll('ul.report-legend li')).toHaveLength(6);

      // Charts expose unique title/desc SVG links + visible figcaption summaries.
      const figures = [...container.querySelectorAll('figure.report-figure')];
      expect(figures.length).toBeGreaterThanOrEqual(5);
      const seenIds = new Set<string>();
      for (const fig of figures) {
        const svg = fig.querySelector('svg[role="img"]');
        expect(svg).not.toBeNull();
        const labelledBy = (svg?.getAttribute('aria-labelledby') ?? '')
          .split(/\s+/)
          .filter(Boolean);
        expect(labelledBy).toHaveLength(2);
        for (const id of labelledBy) {
          expect(seenIds.has(id)).toBe(false);
          seenIds.add(id);
          expect(fig.querySelector(`#${CSS.escape(id)}`)).not.toBeNull();
        }
        expect(fig.querySelector('figcaption.report-chart-summary')?.textContent?.trim().length).toBeGreaterThan(15);
        // Main's numeric data-table alternative survives inside the figure.
        expect(fig.querySelector('details table')).toBeTruthy();
        expect(fig.lastElementChild?.tagName).toBe('FIGCAPTION');
      }

      // Footer includes date range, privacy note, and page counter.
      const styleText = container.querySelector('style')?.textContent ?? '';
      expect(styleText).toContain(lang === 'bn' ? '১৮ ডিসে, ২০২৬ → ২৪ ডিসে, ২০২৬' : '18 Dec 2026 → 24 Dec 2026'); // #291 locale dates
      expect(styleText).toContain('counter(page)');
      expect(styleText).toContain('counter(pages)');
      expect(styleText).toContain(lang === 'bn' ? 'ব্যক্তিগত' : 'Private');
      if (status === 'guest') {
        expect(
          screen.getByText(
            lang === 'bn' ? /অতিথি প্রতিবেদন/ : /Guest report/,
          ),
        ).toBeInTheDocument();
      }
      // Emergency numbers and privacy reminder stay intact.
      expect(container.textContent).toContain('999');
      expect(container.textContent).toContain('09612-119911');
    },
  );

  it('bundles SIL OFL 1.1 Noto Sans Bengali font and print page-break rules', () => {
    const css = readFileSync(resolve('src/report/report.css'), 'utf8');
    expect(css).toContain('/fonts/NotoSansBengali-Regular.ttf');
    expect(css).toContain('/fonts/NotoSansBengali-Bold.ttf');
    expect(css).toContain('display:table-header-group');
    expect(css).toContain('break-inside:avoid');
    expect(css).toContain('break-after:avoid');
    expect(css).toContain('orphans:3;widows:3');

    expect(existsSync(resolve('public/fonts/NotoSansBengali-Regular.ttf'))).toBe(true);
    expect(existsSync(resolve('public/fonts/NotoSansBengali-Bold.ttf'))).toBe(true);
    const license = readFileSync(
      resolve('public/fonts/OFL-NotoSansBengali.txt'),
      'utf8',
    );
    expect(license).toContain('SIL Open Font License');
    expect(license).toContain('OFL-1.1');
  });
});

describe('Tagged PDF 1.7 binary fixtures (#390)', () => {
  it.each(['en', 'bn'] as const)(
    'generates a valid tagged %s PDF with embedded Noto Sans Bengali and alt text',
    (lang) => {
      const pdfBytes = buildAccessiblePdfFixture(lang) as Uint8Array;
      const pdfText = new TextDecoder('latin1').decode(pdfBytes);

      expect(pdfText.startsWith('%PDF-1.7')).toBe(true);
      expect(pdfText).toContain(`/Lang (${lang})`);
      expect(pdfText).toContain('/MarkInfo << /Marked true >>');
      expect(pdfText).toContain('/DisplayDocTitle true');
      expect(pdfText).toContain('/StructTreeRoot');

      // Core PDF/UA structure tags in reading order.
      for (const tag of ['Document', 'H1', 'H2', 'P', 'L', 'LI', 'Table', 'TR', 'TH', 'TD', 'Figure']) {
        expect(pdfText).toContain(`/S /${tag}`);
      }
      expect(pdfText).toContain('/Alt <FEFF');
      // Structure parent/page links are indirect references (N 0 R),
      // never bare object numbers a validator cannot resolve.
      const structLines = pdfText.match(/\/Type \/StructElem[^\n]*/g) ?? [];
      expect(structLines.length).toBeGreaterThan(10);
      for (const line of structLines) {
        expect(line).not.toMatch(/\/(?:P|Pg) \d+ (?!0 R)/);
      }
      expect(pdfText).toMatch(/\/Type \/StructElem \/S \/H1 \/P \d+ 0 R \/Pg \d+ 0 R/);

      // Embedded free/open Noto Sans Bengali font + ToUnicode CMap.
      expect(pdfText).toContain('/BaseFont /NotoSansBengali');
      expect(pdfText).toContain('/Subtype /CIDFontType2');
      expect(pdfText).toContain('/FontFile2 ');
      expect(pdfText).toContain('/ToUnicode ');
      expect(pdfBytes.length).toBeGreaterThan(50_000);
    },
  );
});
