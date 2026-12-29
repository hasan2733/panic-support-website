import { describe, expect, it } from 'vitest';
import {
  dropPreWipeCopingEntries,
  mergeCopingEntries,
  mergeLegacyCounts,
  parseCopingEntries,
  parseCopingFeedbackState,
  rankTechniquesByFeedback,
  sanitizeCopingEntry,
  sanitizeLegacyCounts,
  summarizeCopingFeedback,
  type CopingEntry,
  filterCopingEntriesByWindow,
} from './copingEffectiveness';

let seq = 0;
const entry = (over: Partial<CopingEntry> = {}): CopingEntry => {
  seq += 1;
  return {
    id: `e${seq}`,
    techniqueId: 'box-breathing',
    kind: 'technique',
    distressBefore: 8,
    distressAfter: 5,
    helpful: 'yes',
    source: 'practice',
    createdAt: 1_700_000_000_000 + seq * 1000,
    updatedAt: 1_700_000_000_000 + seq * 1000,
    ...over,
  };
};

describe('summarizeCopingFeedback', () => {
  it('aggregates paired ratings, helpful share and counts', () => {
    const [s] = summarizeCopingFeedback([
      entry({ distressBefore: 8, distressAfter: 5, helpful: 'yes' }),
      entry({ distressBefore: 6, distressAfter: 6, helpful: 'somewhat' }),
      entry({ distressBefore: 9, distressAfter: 4, helpful: 'no' }),
      // Unpaired + unanswered: counts in nTotal only.
      entry({ distressBefore: null, distressAfter: 3, helpful: null }),
    ]);
    expect(s.nTotal).toBe(4);
    expect(s.nRated).toBe(3);
    expect(s.meanBefore).toBeCloseTo(23 / 3);
    expect(s.meanAfter).toBeCloseTo(5);
    expect(s.meanDelta).toBeCloseTo(8 / 3);
    expect(s.improvedShare).toBeCloseTo(2 / 3);
    // yes=1, somewhat=0.5, no=0 → 1.5/3
    expect(s.helpfulShare).toBeCloseTo(0.5);
    expect(s.helpfulAnswered).toBe(3);
    expect(s.sufficient).toBe(true);
  });

  it('keeps technique and meditation with related ids separate', () => {
    const summaries = summarizeCopingFeedback([
      entry({ techniqueId: 'grounding-meditation', kind: 'meditation' }),
      entry({ techniqueId: 'five-senses', kind: 'technique' }),
    ]);
    expect(summaries).toHaveLength(2);
  });

  it('returns null means when nothing is paired', () => {
    const [s] = summarizeCopingFeedback([
      entry({ distressBefore: null, distressAfter: null, helpful: 'yes' }),
    ]);
    expect(s.nRated).toBe(0);
    expect(s.meanBefore).toBeNull();
    expect(s.meanDelta).toBeNull();
    expect(s.improvedShare).toBeNull();
    expect(s.helpfulShare).toBe(1);
    expect(s.sufficient).toBe(false);
  });

  it('empty input gives no summaries', () => {
    expect(summarizeCopingFeedback([])).toEqual([]);
    expect(rankTechniquesByFeedback([])).toEqual({
      ranked: [],
      insufficient: [],
    });
  });
});

describe('rankTechniquesByFeedback', () => {
  it('only ranks n>=3 paired ratings; smaller n is insufficient', () => {
    const entries = [
      entry({
        techniqueId: 'box-breathing',
        distressBefore: 9,
        distressAfter: 3,
      }),
      entry({
        techniqueId: 'box-breathing',
        distressBefore: 9,
        distressAfter: 3,
      }),
      // Huge drop but only 2 ratings: must not outrank / be ranked.
      entry({
        techniqueId: 'cold-water',
        distressBefore: 10,
        distressAfter: 0,
      }),
      entry({
        techniqueId: 'cold-water',
        distressBefore: 10,
        distressAfter: 0,
      }),
      entry({
        techniqueId: 'five-senses',
        distressBefore: 7,
        distressAfter: 5,
      }),
      entry({
        techniqueId: 'five-senses',
        distressBefore: 7,
        distressAfter: 5,
      }),
      entry({
        techniqueId: 'five-senses',
        distressBefore: 7,
        distressAfter: 5,
      }),
    ];
    const { ranked, insufficient } = rankTechniquesByFeedback(entries);
    expect(ranked.map((s) => s.techniqueId)).toEqual(['five-senses']);
    expect(insufficient.map((s) => s.techniqueId)).toContain('cold-water');
    expect(insufficient.map((s) => s.techniqueId)).toContain('box-breathing');
  });

  it('does not rank on distress drop alone without 3 helpful answers', () => {
    const entries = Array.from({ length: 4 }, () =>
      entry({ distressBefore: 10, distressAfter: 0, helpful: null }),
    );
    const { ranked, insufficient } = rankTechniquesByFeedback(entries);
    expect(ranked).toEqual([]);
    expect(insufficient[0].nRated).toBe(4);
    expect(insufficient[0].helpfulAnswered).toBe(0);
    expect(insufficient[0].sufficient).toBe(false);
  });

  it('panic-adaptive taps (null ratings) never inflate means or the gate', () => {
    // 3 paired ratings with NO helpful answer + 3 adaptive helped
    // taps for the same technique: old gate (paired>=3 and
    // answered>=3 from different entries) would rank this; the
    // paired+answered gate must not.
    const entries = [
      ...Array.from({ length: 3 }, () =>
        entry({ distressBefore: 10, distressAfter: 0, helpful: null }),
      ),
      ...Array.from({ length: 3 }, () =>
        entry({
          distressBefore: null,
          distressAfter: null,
          helpful: 'yes',
          source: 'panic-adaptive' as const,
        }),
      ),
    ];
    const { ranked, insufficient } = rankTechniquesByFeedback(entries);
    expect(ranked).toEqual([]);
    expect(insufficient[0].nRated).toBe(3);
    expect(insufficient[0].helpfulAnswered).toBe(3);
    expect(insufficient[0].nRatedAnswered).toBe(0);
    expect(insufficient[0].sufficient).toBe(false);
    // Means come from the paired entries only.
    expect(insufficient[0].meanDelta).toBe(10);
  });

  it('adaptive-only entries give no means and stay insufficient', () => {
    const entries = Array.from({ length: 5 }, () =>
      entry({
        techniqueId: 'grounding-54321',
        distressBefore: null,
        distressAfter: null,
        helpful: 'yes',
        source: 'panic-adaptive' as const,
      }),
    );
    const [s] = summarizeCopingFeedback(entries);
    expect(s.nTotal).toBe(5);
    expect(s.nRated).toBe(0);
    expect(s.meanBefore).toBeNull();
    expect(s.meanDelta).toBeNull();
    expect(s.sufficient).toBe(false);
  });

  it('orders by meanDelta, then higher n, then recency', () => {
    const mk = (
      id: string,
      before: number,
      after: number,
      n: number,
      at: number,
    ) =>
      Array.from({ length: n }, (_, i) =>
        entry({
          techniqueId: id,
          distressBefore: before,
          distressAfter: after,
          createdAt: at + i,
          updatedAt: at + i,
        }),
      );
    const { ranked } = rankTechniquesByFeedback([
      ...mk('pmr', 8, 6, 3, 1000), // delta 2, n=3, older
      ...mk('body-scan', 8, 6, 4, 500), // delta 2, n=4 → before pmr
      ...mk('cold-water', 9, 4, 3, 100), // delta 5 → first
      ...mk('worry-time', 8, 6, 3, 9000), // delta 2, n=3, newest
    ]);
    expect(ranked.map((s) => s.techniqueId)).toEqual([
      'cold-water',
      'body-scan',
      'worry-time',
      'pmr',
    ]);
  });
});

describe('sanitize / parse', () => {
  it('clamps ratings to 0–10 and rounds', () => {
    const e = sanitizeCopingEntry(
      entry({ distressBefore: 14, distressAfter: -3 }),
    );
    expect(e?.distressBefore).toBe(10);
    expect(e?.distressAfter).toBe(0);
    expect(
      sanitizeCopingEntry(entry({ distressBefore: 6.6 }))?.distressBefore,
    ).toBe(7);
  });

  it('drops invalid rows and unknown fields', () => {
    expect(sanitizeCopingEntry(null)).toBeNull();
    expect(sanitizeCopingEntry({ ...entry(), kind: 'game' })).toBeNull();
    expect(
      sanitizeCopingEntry({ ...entry(), techniqueId: 'Bad Id!' }),
    ).toBeNull();
    expect(sanitizeCopingEntry({ ...entry(), createdAt: 0 })).toBeNull();
    const parsed = parseCopingEntries([
      {
        ...entry(),
        note: 'free text must not survive',
        distressBefore: 'high',
      },
      'garbage',
      42,
    ]);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].distressBefore).toBeNull();
    expect(parsed[0]).not.toHaveProperty('note');
  });

  it('dedupes by id keeping newer updatedAt, newest first, capped', () => {
    const older = entry({ id: 'same', distressAfter: 9, updatedAt: 100 });
    const newer = entry({ id: 'same', distressAfter: 2, updatedAt: 200 });
    const parsed = parseCopingEntries([older, newer]);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].distressAfter).toBe(2);

    const many = Array.from({ length: 1005 }, (_, i) =>
      entry({ id: `m${i}`, createdAt: 1000 + i, updatedAt: 1000 + i }),
    );
    const capped = parseCopingEntries(many);
    expect(capped).toHaveLength(1000);
    expect(capped[0].id).toBe('m1004');
  });

  it('non-array stored value parses as empty', () => {
    expect(parseCopingEntries({})).toEqual([]);
    expect(parseCopingEntries('x')).toEqual([]);
    expect(parseCopingEntries(null)).toEqual([]);
  });

  it('source defaults to practice and only known sources survive', () => {
    const { source: _dropped, ...withoutSource } = entry();
    expect(sanitizeCopingEntry(withoutSource)?.source).toBe('practice');
    expect(
      sanitizeCopingEntry({ ...entry(), source: 'panic-adaptive' })?.source,
    ).toBe('panic-adaptive');
    expect(sanitizeCopingEntry({ ...entry(), source: 'spy' })?.source).toBe(
      'practice',
    );
  });

  it('legacy counts keep unmapped ids, cap counts, max-merge idempotently', () => {
    expect(
      sanitizeLegacyCounts({
        'orient-here': { helped: 999, notHelped: -1 },
        'retired-technique': { helped: 2, notHelped: 1 },
        'Bad Id!': { helped: 5, notHelped: 0 },
        'zero-counts': { helped: 0, notHelped: 0 },
      }),
    ).toEqual({
      'orient-here': { helped: 50, notHelped: 0 },
      'retired-technique': { helped: 2, notHelped: 1 },
    });
    const merged = mergeLegacyCounts(
      { 'orient-here': { helped: 3, notHelped: 1 } },
      { 'orient-here': { helped: 2, notHelped: 4 } },
    );
    expect(merged).toEqual({ 'orient-here': { helped: 3, notHelped: 4 } });
    // Merging the same counts again changes nothing.
    expect(mergeLegacyCounts(merged, merged)).toEqual(merged);
  });

  it('parses v1 bare array and v2 state object', () => {
    const e = entry();
    expect(parseCopingFeedbackState([e])).toEqual({
      version: 2,
      entries: [e],
      legacyCounts: {},
    });
    expect(
      parseCopingFeedbackState({
        version: 2,
        entries: [e],
        legacyCounts: { 'orient-here': { helped: 2, notHelped: 0 } },
        note: 'dropped',
      }),
    ).toEqual({
      version: 2,
      entries: [e],
      legacyCounts: { 'orient-here': { helped: 2, notHelped: 0 } },
    });
    expect(parseCopingFeedbackState('garbage')).toEqual({
      version: 2,
      entries: [],
      legacyCounts: {},
    });
  });
});

describe('source + v2 state + sync merge helpers', () => {
  it('sanitize defaults missing/unknown source to practice, keeps known sources', () => {
    const base = entry();
    const { source: _s, ...noSource } = base;
    expect(sanitizeCopingEntry(noSource)?.source).toBe('practice');
    expect(sanitizeCopingEntry({ ...base, source: 'bogus' })?.source).toBe(
      'practice',
    );
    for (const source of ['panic-adaptive', 'panic', 'manual'] as const) {
      expect(sanitizeCopingEntry({ ...base, source })?.source).toBe(source);
    }
  });

  it('parses v1 bare array and v2 state, dropping unknown fields', () => {
    const e = entry();
    expect(parseCopingFeedbackState([e])).toEqual({
      version: 2,
      entries: [e],
      legacyCounts: {},
    });
    expect(
      parseCopingFeedbackState({
        version: 2,
        entries: [e],
        legacyCounts: { 'slow-breathing': { helped: 3, notHelped: 1 } },
        extra: 'drop me',
      }),
    ).toEqual({
      version: 2,
      entries: [e],
      legacyCounts: { 'slow-breathing': { helped: 3, notHelped: 1 } },
    });
    expect(parseCopingFeedbackState('junk')).toEqual({
      version: 2,
      entries: [],
      legacyCounts: {},
    });
  });

  it('merge: newer wins, local wins ties, tombstone >= updatedAt drops, capped', () => {
    const local = [
      entry({ id: 'a', distressAfter: 2, updatedAt: 200 }),
      entry({ id: 'b', distressAfter: 4, updatedAt: 100 }),
      entry({ id: 'c', updatedAt: 100 }),
    ];
    const cloud = [
      entry({ id: 'a', distressAfter: 9, updatedAt: 150 }),
      entry({ id: 'b', distressAfter: 7, updatedAt: 100 }),
      entry({ id: 'd', updatedAt: 100 }),
    ];
    const merged = mergeCopingEntries(local, cloud, { c: 100, d: 99 });
    expect(merged.map((e) => e.id).sort()).toEqual(['a', 'b', 'd']);
    expect(merged.find((e) => e.id === 'a')?.distressAfter).toBe(2);
    // Tie: local copy wins.
    expect(merged.find((e) => e.id === 'b')?.distressAfter).toBe(4);
    const many = Array.from({ length: 1005 }, (_, i) =>
      entry({ id: `m${i}`, createdAt: 1000 + i, updatedAt: 1000 + i }),
    );
    expect(mergeCopingEntries(many, [])).toHaveLength(1000);
  });

  it('dropPreWipe keeps cloud-present and post-wipe entries only', () => {
    const entries = [
      entry({ id: 'old-gone', updatedAt: 100 }),
      entry({ id: 'old-in-cloud', updatedAt: 100 }),
      entry({ id: 'new', updatedAt: 300 }),
    ];
    expect(
      dropPreWipeCopingEntries(entries, new Set(['old-in-cloud']), 200).map(
        (e) => e.id,
      ),
    ).toEqual(['old-in-cloud', 'new']);
    expect(dropPreWipeCopingEntries(entries, new Set(), 0)).toHaveLength(3);
  });
});

describe('coping window filter (#479)', () => {
  const now = 1_800_000_000_000;
  const day = 86_400_000;
  it('boundary dates are inclusive; future-dated excluded from windows', () => {
    const entries = [
      entry({ createdAt: now - 30 * day }),
      entry({ createdAt: now - 30 * day - 1 }),
      entry({ createdAt: now - 90 * day }),
      entry({ createdAt: now + day }),
      entry({ createdAt: now }),
    ];
    expect(filterCopingEntriesByWindow(entries, '30d', now)).toHaveLength(2);
    expect(filterCopingEntriesByWindow(entries, '90d', now)).toHaveLength(4);
    expect(filterCopingEntriesByWindow(entries, 'all', now)).toHaveLength(5);
  });

  it('n>=3 gate applies per window: ranked overall, insufficient in 30d', () => {
    const old = [0, 1, 2].map((i) =>
      entry({ createdAt: now - (40 + i) * day }),
    );
    const recent = [entry({ createdAt: now - day })];
    const all = [...old, ...recent];
    expect(rankTechniquesByFeedback(all).ranked).toHaveLength(1);
    const windowed = rankTechniquesByFeedback(all, {
      window: '30d',
      now,
    });
    expect(windowed.ranked).toHaveLength(0);
    expect(windowed.insufficient).toHaveLength(1);
    expect(windowed.insufficient[0].nRatedAnswered).toBe(1);
    expect(windowed.insufficient[0].sufficient).toBe(false);
    const ninety = rankTechniquesByFeedback(all, { window: '90d', now });
    expect(ninety.ranked).toHaveLength(1);
    expect(ninety.ranked[0].nRatedAnswered).toBe(4);
  });
});
