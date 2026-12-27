import { beforeEach, describe, expect, it } from 'vitest';
import {
  addToolFeedback,
  clearToolFeedback,
  copingInsights,
  readToolFeedback,
  sanitizeToolFeedback,
} from './toolFeedback';

describe('toolFeedback', () => {
  beforeEach(() => localStorage.clear());

  it('sanitizes junk entries', () => {
    expect(
      sanitizeToolFeedback([
        { tool: 'grounding', rating: 'helpful', at: 1 },
        { tool: 'nope', rating: 'helpful', at: 2 },
        { tool: 'card', rating: 'great', at: 3 },
        null,
        'x',
      ]),
    ).toEqual([{ tool: 'grounding', rating: 'helpful', at: 1 }]);
    expect(sanitizeToolFeedback('nope')).toEqual([]);
  });

  it('stores, reads and clears ratings', () => {
    addToolFeedback('grounding', 'helpful', undefined, 10);
    addToolFeedback('card', 'neutral', undefined, 20);
    expect(readToolFeedback()).toHaveLength(2);
    clearToolFeedback();
    expect(readToolFeedback()).toEqual([]);
  });

  it('needs enough data before calling anything an insight', () => {
    expect(
      copingInsights([
        { tool: 'grounding', rating: 'helpful', at: 1 },
        { tool: 'grounding', rating: 'helpful', at: 2 },
      ]),
    ).toEqual([]);
    const insights = copingInsights([
      { tool: 'grounding', rating: 'helpful', at: 1 },
      { tool: 'grounding', rating: 'helpful', at: 2 },
      { tool: 'breathing', rating: 'not-helpful', at: 3 },
      { tool: 'card', rating: 'helpful', at: 4 },
    ]);
    expect(insights).toEqual([{ tool: 'grounding', helpful: 2, total: 2 }]);
  });
});
