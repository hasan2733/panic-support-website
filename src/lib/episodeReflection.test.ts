import { describe, expect, it } from 'vitest';
import {
  completeReflection,
  emptyReflectionAnswers,
  evaluateReflection,
  sanitizeReflection,
  type ReflectionAnswers,
} from './episodeReflection';

const answers = (patch: Partial<ReflectionAnswers>): ReflectionAnswers => ({
  ...emptyReflectionAnswers(),
  ...patch,
});

describe('evaluateReflection', () => {
  it('red flag overrides an otherwise panic-like pattern', () => {
    const result = evaluateReflection(
      answers({
        onset: 'sudden',
        peak: 'minutes',
        duration: '10-30',
        thoughts: ['dying'],
        similarBefore: 'yes',
        ending: 'faded',
        redFlags: ['chest-spread'],
      }),
      5,
    );
    expect(result.result).toBe('medical-first');
    expect(result.reasons).toEqual(['red-flag']);
  });

  it('clear sudden/peak/passed pattern with fearful thought is panic-like', () => {
    const result = evaluateReflection(
      answers({
        onset: 'sudden',
        peak: 'minutes',
        duration: '10-30',
        thoughts: ['control'],
        similarBefore: 'yes',
        ending: 'faded',
        redFlags: ['none'],
      }),
      4,
    );
    expect(result.result).toBe('panic-like');
    expect(result.reasons).toContain('sudden-onset');
    expect(result.reasons.length).toBeLessThanOrEqual(4);
  });

  it('gradual, long, first-time stays unclear', () => {
    const result = evaluateReflection(
      answers({
        onset: 'gradual',
        peak: 'hour-plus',
        duration: 'over-60',
        thoughts: ['none'],
        similarBefore: 'no',
        ending: 'still-going',
      }),
      1,
    );
    expect(result.result).toBe('unclear');
  });

  it('all not-sure answers stay honestly unclear', () => {
    const result = evaluateReflection(
      answers({ thoughts: ['unsure'], redFlags: ['unsure'] }),
      0,
    );
    expect(result.result).toBe('unclear');
    expect(result.reasons).toEqual(['not-enough-detail']);
  });

  it('a single matching answer is not enough for panic-like', () => {
    const result = evaluateReflection(answers({ onset: 'sudden' }), 0);
    expect(result.result).toBe('unclear');
  });

  it('exposes no numeric score', () => {
    const reflection = completeReflection(
      answers({ onset: 'sudden', peak: 'minutes' }),
      3,
      123,
    );
    expect(Object.values(reflection)).not.toContainEqual(
      expect.objectContaining({ score: expect.any(Number) }),
    );
    expect(reflection).not.toHaveProperty('score');
    expect(reflection).not.toHaveProperty('probability');
  });
});

describe('sanitizeReflection', () => {
  it('corrupt values degrade to undefined', () => {
    expect(sanitizeReflection(null)).toBeUndefined();
    expect(sanitizeReflection('panic')).toBeUndefined();
    expect(sanitizeReflection([1, 2])).toBeUndefined();
  });

  it('unknown enums/chips drop and a stored panic-like with a red flag is re-derived medical-first', () => {
    const clean = sanitizeReflection({
      onset: 'teleported',
      peak: 'minutes',
      duration: '10-30',
      thoughts: ['dying', 'bogus-chip', 42],
      thoughtText: 'x'.repeat(5000),
      triggers: ['crowd'],
      actions: [],
      ending: 'faded',
      similarBefore: 'yes',
      redFlags: ['fainted'],
      result: 'panic-like',
      reasons: ['sudden-onset'],
      completedAt: 99,
    });
    expect(clean?.onset).toBe('unsure');
    expect(clean?.thoughts).toEqual(['dying']);
    expect(clean?.thoughtText).toHaveLength(2000);
    expect(clean?.result).toBe('medical-first');
    expect(clean?.reasons).toEqual(['red-flag']);
  });
});
