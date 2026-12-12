import { describe, expect, it } from 'vitest';
import { SMALL_STEPS } from './smallSteps';
import { MOTIVATIONAL_NOTES, MOTIVATIONAL_NOTES_BY_TONE } from './motivationalNotes';

describe('dashboard rotation data', () => {
  it('has 18 unique easy-breath-safe small steps', () => {
    expect(SMALL_STEPS).toHaveLength(18);
    expect(new Set(SMALL_STEPS).size).toBe(18);
    expect(SMALL_STEPS.join(' ')).not.toMatch(/deep breath/i);
  });
  it('every motivational note has a unique id and one valid tone', () => {
    const ids = MOTIVATIONAL_NOTES.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    const pooled = Object.values(MOTIVATIONAL_NOTES_BY_TONE).flat();
    expect(pooled).toHaveLength(MOTIVATIONAL_NOTES.length);
    for (const tone of ['gentle', 'practical', 'hopeful'] as const) {
      expect(MOTIVATIONAL_NOTES_BY_TONE[tone].length).toBeGreaterThan(0);
      expect(MOTIVATIONAL_NOTES_BY_TONE[tone].every((n) => n.tone === tone)).toBe(true);
    }
  });
});
