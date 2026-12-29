// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Report PDF/print page-break audit (#436): EN/BN print preview must
 * not orphan headings/captions or split figures/cards/rows. These
 * rules live in report.css + index.css @media print; pin them so a
 * CSS cleanup cannot silently regress print layout. (Visual proof
 * still needs a real print preview — this pins the mechanism.)
 */
const reportCss = readFileSync(resolve('src/report/report.css'), 'utf8');
const indexCss = readFileSync(resolve('src/index.css'), 'utf8');

describe('report print page breaks (#436)', () => {
  it('headings and captions stay with the following content', () => {
    expect(reportCss).toMatch(/\.report-cover h1\{[^}]*break-after:avoid/);
    expect(reportCss).toMatch(/\.report-section h2\{[^}]*break-after:avoid/);
    expect(reportCss).toMatch(/\.report caption\{[^}]*break-after:avoid/);
  });

  it('figures, pattern cards and table rows do not split across pages', () => {
    expect(reportCss).toMatch(/\.report-figure[^}]*break-inside:avoid/);
    expect(reportCss).toMatch(/pattern-card[^}]*break-inside:avoid/);
    expect(reportCss).toMatch(/\.report tr\{[^}]*break-inside:avoid/);
    expect(reportCss).toMatch(/\.report-cover\{[^}]*break-inside:avoid/);
  });

  it('paragraphs keep orphan/widow control (EN and BN text alike)', () => {
    expect(reportCss).toMatch(/\.report p,\.report li\{orphans:3;widows:3\}/);
  });

  it('app print stylesheet exists with break-inside protection', () => {
    expect(indexCss).toContain('@media print');
    expect(indexCss).toMatch(/break-inside:\s*avoid/);
  });
});
