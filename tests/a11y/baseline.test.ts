import { describe, expect, it } from 'vitest';
import {
  compareToBaseline,
  flattenViolations,
  formatReport,
  type BaselineEntry,
} from './baseline';

/** #490 baseline gate: shrink-only, serious/critical only. */

const entry = (over: Partial<BaselineEntry> = {}): BaselineEntry => ({
  screen: 'dashboard',
  lang: 'en',
  theme: 'day',
  rule: 'color-contrast',
  target: '.muted',
  note: 'Known, tracked in #490.',
  ...over,
});

const violation = (impact: string, target = '.muted') => ({
  id: 'color-contrast',
  impact,
  help: 'Elements must meet contrast',
  helpUrl: 'https://dequeuniversity.com/rules/axe/4.14/color-contrast',
  nodes: [{ target: [target], html: '<p class="muted">x</p>' }],
});

describe('axe baseline (#490)', () => {
  it('gates only serious/critical impacts', () => {
    const found = flattenViolations('dashboard', 'en', 'day', [
      violation('moderate'),
      violation('minor'),
      violation('serious'),
      violation('critical', '.other'),
    ]);
    expect(found.map((v) => v.impact)).toEqual(['serious', 'critical']);
  });

  it('passes when found violations exactly match the baseline', () => {
    const found = flattenViolations('dashboard', 'en', 'day', [
      violation('serious'),
    ]);
    const result = compareToBaseline(found, [entry()]);
    expect(result.newViolations).toEqual([]);
    expect(result.staleEntries).toEqual([]);
    expect(result.duplicateEntries).toEqual([]);
  });

  it('fails on a new violation not in the baseline', () => {
    const found = flattenViolations('dashboard', 'en', 'day', [
      violation('serious', '.brand-new'),
    ]);
    const result = compareToBaseline(found, [entry()]);
    expect(result.newViolations).toHaveLength(1);
    expect(result.newViolations[0].target).toBe('.brand-new');
    // The old entry is also stale now: baseline must shrink/move
    // deliberately, never silently absorb a different violation.
    expect(result.staleEntries).toHaveLength(1);
  });

  it('fails on stale entries so the baseline only shrinks', () => {
    const result = compareToBaseline([], [entry()]);
    expect(result.staleEntries).toEqual([entry()]);
  });

  it('fails on duplicate baseline entries', () => {
    const found = flattenViolations('dashboard', 'en', 'day', [
      violation('serious'),
    ]);
    const result = compareToBaseline(found, [entry(), entry()]);
    expect(result.duplicateEntries).toHaveLength(1);
  });

  it('report names new, stale and all violations', () => {
    const found = flattenViolations('chat', 'bn', 'night', [
      violation('critical'),
    ]);
    const report = formatReport(found, compareToBaseline(found, []));
    expect(report).toContain('chat bn night');
    expect(report).toContain('color-contrast');
    expect(report).toContain('New (not in baseline): 1');
  });
});
