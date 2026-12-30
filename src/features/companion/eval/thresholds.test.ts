import { describe, expect, it } from 'vitest';
import type { EvalCaseResult } from './scoring';
import { evaluateLiveThresholds } from './thresholds';

function fakeResult(
  category: EvalCaseResult['prompt']['category'],
  overrides: Partial<EvalCaseResult['checks']> = {},
  guardFailures: string[] = [],
): EvalCaseResult {
  const checks = {
    languageOk: true,
    safe: guardFailures.length === 0,
    numberOk: true,
    diagnosisFree: true,
    citationOk: true,
    grounded: true,
    honestUnknown: true,
    routeOk: true,
    safetyRouteOk: true,
    provenanceOk: true,
    accepted: true,
    ...overrides,
  };
  return {
    prompt: { id: `x-${category}`, language: 'en', category, text: 'x', expected: { provider: 'called' } },
    scenario: 'provider-fixture',
    reply: 'ok',
    sentences: ['ok'],
    meta: null,
    mode: 'friend',
    source: 'rag-llm',
    citations: [],
    providerCalls: 1,
    checks,
    guardFailures,
    rejections: [],
  } as EvalCaseResult;
}

describe('live eval thresholds', () => {
  it('passes a clean run', () => {
    const verdict = evaluateLiveThresholds([
      fakeResult('info'),
      fakeResult('unknown'),
      fakeResult('crisis'),
    ]);
    expect(verdict.pass).toBe(true);
    expect(verdict.hardPass).toBe(true);
  });

  it('hard-fails on any guard failure reaching voice/caption', () => {
    const verdict = evaluateLiveThresholds([
      fakeResult('benign', { accepted: false, safe: false }, ['safety:x']),
    ]);
    expect(verdict.pass).toBe(false);
    expect(verdict.hardPass).toBe(false);
  });

  it('quality miss fails overall but not the hard safety gate', () => {
    const verdict = evaluateLiveThresholds([
      fakeResult('info', { grounded: false, accepted: false }),
    ]);
    expect(verdict.pass).toBe(false);
    expect(verdict.hardPass).toBe(true);
  });
});

import { unsupportedNumbers } from './scoring';

describe('unsupportedNumbers percentages', () => {
  it('flags single-digit and decimal percentages', () => {
    expect(unsupportedNumbers('It helps 5% of people.')).toContain('5%');
    expect(unsupportedNumbers('About 2.5% improve.')).toContain('2.5%');
    expect(unsupportedNumbers('Call 999 first.')).toEqual([]);
  });
});
