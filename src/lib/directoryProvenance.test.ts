import { describe, expect, it } from 'vitest';
import { PREDEFINED_HELPLINES } from '../data/helplines';
import {
  DIRECTORY_STALE_AFTER_DAYS,
  buildVerifiedCatalog,
  computeDirectoryDiff,
  daysSinceVerified,
  hasRequiredProvenance,
  isProvenanceStale,
  isValidIsoDate,
  normalizeBdPhone,
} from './directoryProvenance';
import { VERIFIED_DIRECTORY } from './hospitals';

describe('directory provenance completeness (#383)', () => {
  it('every helpline and hospital directory entry carries complete provenance', () => {
    for (const h of PREDEFINED_HELPLINES) {
      expect(
        hasRequiredProvenance(h),
        `helpline ${h.id} is missing required provenance`,
      ).toBe(true);
    }
    for (const entry of VERIFIED_DIRECTORY) {
      expect(entry.id.trim().length).toBeGreaterThan(0);
      expect(
        hasRequiredProvenance(entry),
        `hospital ${entry.id} is missing required provenance`,
      ).toBe(true);
    }
  });

  it('keeps 999 first and preserves Kaan Pete Roi accuracy', () => {
    expect(PREDEFINED_HELPLINES[0].id).toBe('bd-999');
    expect(PREDEFINED_HELPLINES[0].phone).toBe('999');

    const kpr = PREDEFINED_HELPLINES.find((h) => h.id === 'kaan-pete-roi');
    expect(kpr?.phone).toBe('09612-119911');
    expect(kpr?.hours.en).toMatch(/3pm.*3am/i);
    expect(kpr?.hours.en).toMatch(/not 24 hours/i);
    expect(kpr?.cost.en.toLowerCase()).not.toContain('free');
  });
});

describe('staleness, BD phone normalization, and OSM diff (#383)', () => {
  it('normalizes BD phones without losing short codes', () => {
    expect(normalizeBdPhone('999')).toBe('999');
    expect(normalizeBdPhone('10678')).toBe('10678');
    expect(normalizeBdPhone('+880-2-55165761')).toBe('0255165761');
    expect(normalizeBdPhone('02 5516 5761')).toBe('0255165761');
    expect(normalizeBdPhone('+880 1776-632344; +880 1999999999')).toBe('01776632344');
    expect(normalizeBdPhone('01776632344')).toBe('01776632344');
    expect(normalizeBdPhone('09612-119911')).toBe('09612119911');
    expect(normalizeBdPhone('+8809612119911')).toBe('09612119911');
  });

  it('validates ISO dates and flags entries older than threshold', () => {
    expect(isValidIsoDate('2026-12-26')).toBe(true);
    expect(isValidIsoDate('2026-02-31')).toBe(false);
    expect(isValidIsoDate('not-a-date')).toBe(false);

    const verifiedMs = Date.parse('2026-12-26T00:00:00Z');
    expect(daysSinceVerified('2026-12-26', verifiedMs + 10 * 86_400_000)).toBe(10);
    expect(
      isProvenanceStale('2026-12-26', verifiedMs + DIRECTORY_STALE_AFTER_DAYS * 86_400_000),
    ).toBe(false);
    expect(
      isProvenanceStale(
        '2026-12-26',
        verifiedMs + (DIRECTORY_STALE_AFTER_DAYS + 1) * 86_400_000,
      ),
    ).toBe(true);
    expect(isProvenanceStale('bad-date', verifiedMs)).toBe(true);
  });

  it('ignores formatting-only BD phone differences and flags real OSM diffs', () => {
    const verified = {
      name: 'Bangladesh Medical University',
      phone: '+880-2-55165761',
      sourceName: 'BMU',
      sourceUrl: 'https://bmu.ac.bd',
      verifiedOn: '2026-12-26',
      verifiedBy: 'maintainer-manual-check',
      verificationMethod: 'official-website' as const,
    };

    expect(
      computeDirectoryDiff(verified, {
        name: 'Bangladesh Medical University',
        phone: '02 5516 5761',
      }),
    ).toEqual([]);

    expect(
      computeDirectoryDiff(verified, {
        name: 'BSMMU Hospital',
        phone: '02-99999999',
      }),
    ).toEqual([
      {
        field: 'name',
        before: 'Bangladesh Medical University',
        after: 'BSMMU Hospital',
      },
      {
        field: 'phone',
        before: '+880-2-55165761',
        after: '02-99999999',
      },
    ]);

    const catalog = buildVerifiedCatalog(
      PREDEFINED_HELPLINES,
      VERIFIED_DIRECTORY,
      Date.parse('2026-12-27T00:00:00Z'),
    );
    expect(catalog.length).toBe(
      PREDEFINED_HELPLINES.length + VERIFIED_DIRECTORY.length,
    );
    expect(catalog.every((r) => !r.stale)).toBe(true);
  });
});
