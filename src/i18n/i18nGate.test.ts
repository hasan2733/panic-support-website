// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkI18nParity,
  extractDictionaries,
  extractPlaceholders,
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
});
