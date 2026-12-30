// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkI18nParity,
  checkRomanCoverage,
  extractDictionaries,
  extractPlaceholders,
  extractRomanKeys,
  formatI18nReport,
  // @ts-expect-error pure JS script tested directly from Vitest
} from '../../scripts/check-i18n.mjs';

describe('i18n parity CI gate (#385)', () => {
  it('fails on a deliberately missing BN key and passes when fixed or allowlisted', () => {
    const en = { 'nav.home': 'Home', 'nav.about': 'About', 'brand.name': 'Panic Support' };
    const bnMissing = { 'nav.home': 'হোম', 'brand.name': 'Panic Support' };

    const fail = checkI18nParity(en, bnMissing, {
      sameInBothAllowed: { 'brand.name': 'Brand name' },
    });
    expect(fail.ok).toBe(false);
    expect(fail.issues.map((i: { kind: string }) => i.kind)).toEqual(['missing-bn']);
    expect(formatI18nReport(fail)).toContain('nav.about');

    const allowlisted = checkI18nParity(en, bnMissing, {
      missingBnAllowed: { 'nav.about': 'Temporarily pending' },
      sameInBothAllowed: { 'brand.name': 'Brand name' },
    });
    expect(allowlisted.ok).toBe(true);
    expect(allowlisted.allowlisted).toBe(2);

    const fixed = checkI18nParity(
      en,
      { ...bnMissing, 'nav.about': 'সম্পর্কে' },
      { sameInBothAllowed: { 'brand.name': 'Brand name' } },
    );
    expect(fixed.ok).toBe(true);
    expect(fixed.issues).toEqual([]);
  });

  it('catches placeholder mismatches (simple and ICU), untranslated copy, and orphan BN keys', () => {
    expect(
      extractPlaceholders('{count, plural, =0 {none} one {# by {name}} other {# items}}'),
    ).toEqual(['count', 'name']);

    const res = checkI18nParity(
      {
        a: 'Hello {name}',
        b: '{count, plural, one {# note} other {# notes}}',
        c: 'Settings',
      },
      {
        a: 'হ্যালো {user}',
        b: '{total, plural, one {#টি নোট} other {#টি নোট}}',
        c: 'Settings',
        orphan: 'অতিরিক্ত',
      },
      {},
    );
    expect(res.ok).toBe(false);
    expect(res.issues.map((i: { kind: string }) => i.kind).sort()).toEqual([
      'extra-bn',
      'placeholder-mismatch',
      'placeholder-mismatch',
      'untranslated',
    ]);
  });

  it('passes on the real LanguageContext.tsx dictionary with scripts/i18n-allowlist.json', () => {
    const src = readFileSync(resolve('src/i18n/LanguageContext.tsx'), 'utf8');
    const allowlist = JSON.parse(
      readFileSync(resolve('scripts/i18n-allowlist.json'), 'utf8'),
    );
    const { en, bn } = extractDictionaries(src);
    const result = checkI18nParity(en, bn, allowlist);
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.enCount).toBeGreaterThanOrEqual(400);
    expect(result.bnCount).toBe(result.enCount);
  });

  it('measures Roman Bangla coverage without requiring 100% of all keys', () => {
    const src = readFileSync(resolve('src/i18n/LanguageContext.tsx'), 'utf8');
    const { en, bn } = extractDictionaries(src);
    const romanSrc = readFileSync(resolve('src/i18n/bnLatn.ts'), 'utf8');
    const romanKeys = extractRomanKeys(romanSrc);

    expect(romanKeys.size).toBeGreaterThan(200);
    expect(romanKeys.has('nav.home')).toBe(true);

    const coverage = checkRomanCoverage(en, bn, romanKeys);
    // All core keys that exist in EN resolve to Roman, but the app as a
    // whole is not forced to 100% (out-of-scope screens fall back).
    expect(coverage.coreCount).toBe(romanKeys.size);
    expect(coverage.covered).toBe(coverage.coreCount);
    expect(coverage.percent).toBe(100);
    expect(coverage.overallPercent).toBeLessThan(100);

    const report = formatI18nReport(
      { ok: true, enCount: 430, bnCount: 430, allowlisted: 0, issues: [] },
      coverage,
    );
    expect(report).toContain(`roman coverage: ${coverage.covered}/${coverage.coreCount}`);
    expect(report).toContain(`${coverage.percent}%`);
  });
});
