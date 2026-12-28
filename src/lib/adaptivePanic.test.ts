import { describe, expect, it } from 'vitest';
import {
  deriveAdaptiveFeedback,
  recommend,
  recordFeedback,
  sanitizeFeedback,
} from './adaptivePanic';
import type { CopingEntry } from './copingEffectiveness';

const ids = (input: Parameters<typeof recommend>[0], feedback = {}) =>
  recommend(input, feedback).recommendations.map((r) => r.technique.id);

describe('adaptive panic rule engine', () => {
  it('ranks grounding first for panicky + unreal, with reasons', () => {
    const result = recommend({ feeling: 'panicky', symptoms: ['unreal'] });
    expect(result.recommendations[0].technique.id).toBe('grounding-54321');
    expect(result.recommendations[0].reasons).toContain('feeling-match');
    expect(result.recommendations[0].reasons).toContain('symptom-match');
    expect(result.urgent).toBe(false);
  });

  it('excludes breathing outright for non-breathing preference, style, or short breath', () => {
    for (const input of [
      { feeling: 'anxious' as const, preferNonBreathing: true },
      { feeling: 'anxious' as const, style: 'non-breathing' as const },
      { feeling: 'anxious' as const, symptoms: ['short-breath' as const] },
    ]) {
      const all = recommend(input, {}, 8).recommendations;
      expect(all.some((r) => r.technique.category === 'breathing')).toBe(false);
    }
  });

  it('flags chest pain / hard to breathe as urgent', () => {
    expect(recommend({ symptoms: ['chest-pain'] }).urgent).toBe(true);
    expect(recommend({ symptoms: ['hard-to-breathe'] }).urgent).toBe(true);
    expect(recommend({ symptoms: ['shaky'] }).urgent).toBe(false);
  });

  it('medical-first: red flags suppress every suggestion, breathing included', () => {
    for (const symptoms of [['chest-pain'], ['hard-to-breathe']] as const) {
      const result = recommend(
        { feeling: 'anxious', symptoms: [...symptoms] },
        {},
        8,
      );
      expect(result.urgent).toBe(true);
      expect(result.recommendations).toEqual([]);
    }
  });

  it('high intensity favours simple tools; public favours discreet ones', () => {
    const high = recommend({ feeling: 'overwhelmed', intensity: 'high' });
    expect(high.recommendations.every((r) => r.technique.simple)).toBe(true);
    const pub = recommend(
      { feeling: 'restless', environment: 'transport' },
      {},
      8,
    );
    const game = pub.recommendations.find(
      (r) => r.technique.id === 'calm-game',
    );
    expect(pub.recommendations[0].technique.discreet).toBe(true);
    expect(game!.score).toBeLessThan(pub.recommendations[0].score);
  });

  it('noisy place down-ranks quiet mindfulness; style match leads', () => {
    const noisy = recommend({ feeling: 'low', environment: 'noisy' }, {}, 8);
    const mindful = noisy.recommendations.find(
      (r) => r.technique.id === 'mindful-noticing',
    );
    expect(noisy.recommendations[0].technique.id).not.toBe('mindful-noticing');
    expect(mindful!.score).toBeLessThan(noisy.recommendations[0].score);
    expect(ids({ style: 'distraction' })[0]).toMatch(/colour-hunt|calm-game/);
  });

  it('feedback adjusts future ranking within its cap', () => {
    const before = ids({ feeling: 'anxious' });
    let feedback = {};
    for (let i = 0; i < 5; i += 1)
      feedback = recordFeedback(feedback, 'colour-hunt', true);
    const after = recommend({ feeling: 'anxious' }, feedback);
    expect(after.recommendations[0].technique.id).toBe('colour-hunt');
    expect(after.recommendations[0].reasons).toContain('helped-before');
    expect(before[0]).not.toBe('colour-hunt');
    // Cap: 50 helped taps move the score no more than 3 helped taps do.
    const capped = recommend(
      {},
      { 'colour-hunt': { helped: 50, notHelped: 0 } },
      8,
    );
    const three = recommend(
      {},
      { 'colour-hunt': { helped: 3, notHelped: 0 } },
      8,
    );
    const scoreOf = (r: typeof capped) =>
      r.recommendations.find((x) => x.technique.id === 'colour-hunt')!.score;
    expect(scoreOf(capped)).toBe(scoreOf(three));
    // Didn't-help lowers ranking and says so.
    const lowered = recommend(
      { feeling: 'panicky' },
      { 'grounding-54321': { helped: 0, notHelped: 4 } },
    );
    const grounding = lowered.recommendations.find(
      (r) => r.technique.id === 'grounding-54321',
    );
    if (grounding) expect(grounding.reasons).toContain('helped-less-before');
  });

  it('is deterministic and covers every category', () => {
    expect(ids({ feeling: 'low', intensity: 'low' })).toEqual(
      ids({ feeling: 'low', intensity: 'low' }),
    );
    const categories = new Set(
      recommend({}, {}, 8).recommendations.map((r) => r.technique.category),
    );
    expect(categories).toEqual(
      new Set([
        'breathing',
        'grounding',
        'mindfulness',
        'distraction',
        'non-breathing',
      ]),
    );
  });
});

describe('adaptive feedback counts (derived from canonical store)', () => {
  it('sanitizes unknown ids, negatives and huge counts', () => {
    expect(
      sanitizeFeedback({
        'colour-hunt': { helped: 999, notHelped: -2 },
        bogus: { helped: 3, notHelped: 0 },
        'let-it-be': 'nope',
      }),
    ).toEqual({ 'colour-hunt': { helped: 50, notHelped: 0 } });
    expect(sanitizeFeedback(null)).toEqual({});
    expect(recordFeedback({}, 'bogus', true)).toEqual({});
  });

  const entry = (over: Partial<CopingEntry>): CopingEntry => ({
    id: Math.random().toString(36).slice(2),
    techniqueId: 'orient-here',
    kind: 'technique',
    distressBefore: null,
    distressAfter: null,
    helpful: 'yes',
    source: 'panic-adaptive',
    createdAt: 1000,
    updatedAt: 1000,
    ...over,
  });

  it('derives counts from entries plus legacy counts', () => {
    const derived = deriveAdaptiveFeedback(
      [
        entry({ helpful: 'yes' }),
        entry({ helpful: 'no' }),
        // 'somewhat' counts for neither side.
        entry({ helpful: 'somewhat' }),
        entry({ helpful: null }),
        // Practice rating for a catalogue technique counts too.
        entry({
          techniqueId: 'colour-hunt',
          source: 'practice',
          helpful: 'yes',
          distressBefore: 8,
          distressAfter: 5,
        }),
        // Non-catalogue technique and meditation kind never rank here.
        entry({ techniqueId: 'box-breathing', helpful: 'yes' }),
        entry({
          techniqueId: 'orient-here',
          kind: 'meditation',
          helpful: 'yes',
        }),
      ],
      {
        'orient-here': { helped: 2, notHelped: 1 },
        bogus: { helped: 9, notHelped: 0 },
      },
    );
    expect(derived).toEqual({
      'orient-here': { helped: 3, notHelped: 2 },
      'colour-hunt': { helped: 1, notHelped: 0 },
    });
  });

  it('ranking from migrated counts matches ranking from the old counts', () => {
    const legacy = { 'colour-hunt': { helped: 5, notHelped: 0 } };
    const fromLegacy = recommend(
      { feeling: 'anxious' },
      deriveAdaptiveFeedback([], legacy),
    );
    const fromOldCounts = recommend({ feeling: 'anxious' }, legacy);
    expect(fromLegacy).toEqual(fromOldCounts);
    expect(fromLegacy.recommendations[0].technique.id).toBe('colour-hunt');
  });
});
