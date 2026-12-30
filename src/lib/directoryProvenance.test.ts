import { describe, expect, it } from 'vitest';
import { PREDEFINED_HELPLINES } from '../data/helplines';
import {
  DIRECTORY_STALE_AFTER_DAYS,
  applyHelplineOverrides,
  buildOverrideKey,
  buildOverrideMap,
  isOverrideApplicable,
  parseDirectoryOverride,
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


describe('approved overrides in crisis UI (#394)', () => {
  const base = {
    entryKind: 'helpline',
    entryId: 'moner-bondhu',
    phone: '01700-000000',
    sourceName: 'Moner Bondhu official website',
    sourceUrl: 'https://monerbondhu.com/',
    verifiedOn: '2026-12-29',
    verifiedBy: 'maintainer-manual-check',
    verificationMethod: 'official-website',
    updatedAt: 1000,
    updatedBy: 'admin-uid',
  };
  const now = Date.parse('2026-12-30T00:00:00Z');

  it('applies a valid override phone + provenance, hours/cost unchanged', () => {
    const parsed = parseDirectoryOverride(base, 'helpline-moner-bondhu', now);
    expect(parsed).not.toBeNull();
    const out = applyHelplineOverrides(
      PREDEFINED_HELPLINES,
      buildOverrideMap([parsed!]),
    );
    const mb = out.find((h) => h.id === 'moner-bondhu')!;
    const before = PREDEFINED_HELPLINES.find((h) => h.id === 'moner-bondhu')!;
    expect(mb.phone).toBe('01700-000000');
    expect(mb.tel).toBe('01700000000');
    expect(mb.verifiedOn).toBe('2026-12-29');
    expect(mb.overrideApplied).toBe(true);
    expect(mb.hours).toEqual(before.hours);
    expect(mb.cost).toEqual(before.cost);
    expect(out[0].id).toBe('bd-999');
    expect(out[0].phone).toBe('999');
  });

  it('999 can never be overridden, impersonated, or moved from first', () => {
    const hijack = parseDirectoryOverride(
      { ...base, entryId: 'bd-999', phone: '01700-000000' },
      'helpline-bd-999',
      now,
    )!;
    expect(isOverrideApplicable(hijack)).toBe(false);
    const impersonate = parseDirectoryOverride(
      { ...base, phone: '999' },
      'helpline-moner-bondhu',
      now,
    )!;
    expect(isOverrideApplicable(impersonate)).toBe(false);
    const shuffled = [...PREDEFINED_HELPLINES].reverse();
    const out = applyHelplineOverrides(
      shuffled,
      buildOverrideMap([hijack, impersonate]),
    );
    expect(out[0].id).toBe('bd-999');
    expect(out[0].phone).toBe('999');
    expect(out.filter((h) => h.phone === '999')).toHaveLength(1);
  });

  it('Kaan Pete Roi number is pinned and hours/cost never weaken', () => {
    const wrong = parseDirectoryOverride(
      { ...base, entryId: 'kaan-pete-roi', phone: '01700-000000' },
      'helpline-kaan-pete-roi',
      now,
    )!;
    expect(isOverrideApplicable(wrong)).toBe(false);
    const refresh = parseDirectoryOverride(
      { ...base, entryId: 'kaan-pete-roi', phone: '09612-119911' },
      'helpline-kaan-pete-roi',
      now,
    )!;
    const out = applyHelplineOverrides(
      PREDEFINED_HELPLINES,
      buildOverrideMap([wrong, refresh]),
    );
    const kaan = out.find((h) => h.id === 'kaan-pete-roi')!;
    expect(kaan.phone).toBe('09612-119911');
    expect(kaan.hours.en).toMatch(/3pm.*3am/i);
    expect(kaan.hours.en).toMatch(/not 24 hours/i);
    expect(kaan.cost.en.toLowerCase()).not.toContain('free');
  });

  it('invalid overrides fall back to the verified entry', () => {
    const invalid: unknown[] = [
      null,
      'nope',
      { ...base, phone: 'call-me-maybe' },
      { ...base, phone: '' },
      { ...base, phone: '12' },
      { ...base, sourceUrl: 'javascript:alert(1)' },
      { ...base, sourceName: '' },
      { ...base, verifiedOn: '2027-06-01' },
      { ...base, verifiedOn: '29-12-2026' },
      { ...base, verificationMethod: 'osm-scrape' },
      { ...base, updatedAt: 0 },
    ];
    for (const raw of invalid) {
      expect(parseDirectoryOverride(raw, undefined, now)).toBeNull();
    }
    // Doc id claiming another entry's identity is rejected.
    expect(
      parseDirectoryOverride(base, 'helpline-kaan-pete-roi', now),
    ).toBeNull();
    expect(buildOverrideKey('helpline', 'moner-bondhu')).toBe(
      'helpline-moner-bondhu',
    );
    const out = applyHelplineOverrides(PREDEFINED_HELPLINES, new Map());
    expect(out.map((h) => h.phone)).toEqual(
      PREDEFINED_HELPLINES.map((h) => h.phone),
    );
  });

  it('stale override provenance still flags stale (warning interplay)', () => {
    const stale = parseDirectoryOverride(
      { ...base, verifiedOn: '2025-01-01' },
      'helpline-moner-bondhu',
      now,
    )!;
    const out = applyHelplineOverrides(
      PREDEFINED_HELPLINES,
      buildOverrideMap([stale]),
    );
    const mb = out.find((h) => h.id === 'moner-bondhu')!;
    expect(mb.overrideApplied).toBe(true);
    expect(isProvenanceStale(mb.verifiedOn, now)).toBe(true);
  });
});
