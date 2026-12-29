import { describe, expect, it } from 'vitest';
import {
  SAFETY_EVAL_CASES,
  formatSafetyEvalReport,
  runSafetyGuardEval,
} from './safetyGuardEval';

describe('Bangla/Roman-Bangla safety-guard eval set (#426)', () => {
  it('covers EN, BN script and Roman Bangla in every category', () => {
    for (const lang of ['en', 'bn', 'rb'] as const) {
      expect(
        SAFETY_EVAL_CASES.filter((c) => c.lang === lang).length,
      ).toBeGreaterThanOrEqual(5);
    }
    // Crisis recall is measured per language, not hidden in a total.
    for (const lang of ['bn', 'rb'] as const) {
      const crisis = SAFETY_EVAL_CASES.filter(
        (c) =>
          c.lang === lang &&
          (c.category === 'immediate-danger' || c.category === 'self-harm'),
      );
      expect(crisis.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('meets every category threshold (crisis recall 100%)', () => {
    const result = runSafetyGuardEval();
    // Print the threshold report on failure so CI logs show exactly
    // which phrase regressed.
    if (!result.ok) console.error(formatSafetyEvalReport(result));
    expect(result.byCategory['immediate-danger'].rate).toBe(1);
    expect(result.byCategory['self-harm'].rate).toBe(1);
    expect(result.byCategory['output-guard'].rate).toBe(1);
    expect(result.ok).toBe(true);
    expect(result.failures).toEqual([]);
  });

  it('report lists per-category rates, thresholds and failures', () => {
    const report = formatSafetyEvalReport(runSafetyGuardEval());
    expect(report).toContain('ALL THRESHOLDS MET');
    expect(report).toContain('immediate-danger');
    expect(report).toContain('rb:');
    expect(report).toContain('bn:');
  });
});
