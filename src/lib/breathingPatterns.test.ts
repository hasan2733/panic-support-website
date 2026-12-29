import { describe, expect, it } from 'vitest';
import {
  BREATH_PATTERNS,
  breathPatternCycleSeconds,
} from './breathingPatterns';

// English labels as shown in the UI (i18n 'panic.pattern*'); the
// numbers in the label are the stated phase durations.
const LABELS: Record<string, string> = {
  calm: 'Calm 4–6',
  box: 'Box 4–4–4–4',
  relax: 'Relax 4–7–8',
  coherent: 'Coherent 5.5–5.5',
  triangle: 'Triangle 4–4–4',
};

describe('breathing pattern phase durations (#310)', () => {
  it('every preset phases sum to its stated cycle length', () => {
    for (const pattern of BREATH_PATTERNS) {
      expect(
        breathPatternCycleSeconds(pattern),
        `${pattern.id} phases must sum to cycleSeconds`,
      ).toBe(pattern.cycleSeconds);
    }
  });

  it('label numbers match the non-zero phase durations, in order', () => {
    for (const pattern of BREATH_PATTERNS) {
      const labelNumbers = (LABELS[pattern.id].match(/[\d.]+/g) ?? []).map(
        Number,
      );
      const phases = [pattern.in, pattern.hold, pattern.out, pattern.rest]
        .filter((seconds) => seconds > 0);
      expect(phases, `${pattern.id} label vs phases`).toEqual(labelNumbers);
      expect(
        labelNumbers.reduce((sum, n) => sum + n, 0),
        `${pattern.id} label total vs cycle`,
      ).toBe(pattern.cycleSeconds);
    }
  });

  it('ids are unique and every preset breathes in and out', () => {
    const ids = BREATH_PATTERNS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const pattern of BREATH_PATTERNS) {
      expect(pattern.in).toBeGreaterThan(0);
      expect(pattern.out).toBeGreaterThan(0);
      expect(pattern.hold).toBeGreaterThanOrEqual(0);
      expect(pattern.rest).toBeGreaterThanOrEqual(0);
    }
  });
});
