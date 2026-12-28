import { describe, expect, it } from 'vitest';
import { TECHNIQUES, TECHNIQUE_CATEGORIES } from './techniques';

const BANGLA = /[\u0980-\u09FF]/;

describe('techniques Bangla copy', () => {
  it('has 10 techniques with unique ids', () => {
    expect(TECHNIQUES).toHaveLength(10);
    expect(new Set(TECHNIQUES.map((t) => t.id)).size).toBe(10);
  });

  it('every technique has Bangla name, short and steps matching English step count', () => {
    for (const t of TECHNIQUES) {
      expect(t.nameBn, t.id).toMatch(BANGLA);
      expect(t.shortBn, t.id).toMatch(BANGLA);
      expect(t.stepsBn, t.id).toHaveLength(t.steps.length);
      for (const step of t.stepsBn) {
        expect(step.trim(), t.id).not.toBe('');
        expect(step, t.id).toMatch(BANGLA);
      }
    }
  });

  it('every category has a Bangla label', () => {
    for (const c of TECHNIQUE_CATEGORIES) {
      expect(c.labelBn, c.id).toMatch(BANGLA);
    }
  });
});
