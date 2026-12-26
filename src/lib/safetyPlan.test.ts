import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildSafetyPlanPrintHtml, buildSafetyPlanText, copyTextToClipboard,
  formatPlanLines, formatPlanSteps, isSafetyPlanEmpty,
  parsePlanLines, parsePlanSteps,
} from './safetyPlan';

const plan = { steps: 'Breathe slowly', contacts: '', emergency: '999' };

describe('safety plan helpers', () => {
  afterEach(() => vi.restoreAllMocks());
  it('builds labelled text and detects empty plans', () => {
    const text = buildSafetyPlanText(plan);
    expect(text).toContain('Trusted contacts notes');
    expect(text).toContain('(none)');
    expect(isSafetyPlanEmpty({ steps: ' ', contacts: '', emergency: '' })).toBe(true);
    expect(isSafetyPlanEmpty(plan)).toBe(false);
  });
  it('builds Bangla chrome for copy and print when lang is bn', () => {
    const text = buildSafetyPlanText(plan, 'bn');
    expect(text).toContain('আমার নিরাপত্তা পরিকল্পনা');
    expect(text).toContain('আমার সামলানোর ধাপ');
    expect(text).toContain('বিশ্বস্ত যোগাযোগের নোট');
    expect(text).toContain('জরুরি নোট');
    expect(text).toContain('(নেই)');
    expect(text).toContain('Breathe slowly');
    const html = buildSafetyPlanPrintHtml(plan, '২৬ ডিসেম্বর', 'bn');
    expect(html).toContain('<html lang="bn">');
    expect(html).toContain('আমার নিরাপত্তা পরিকল্পনা');
    expect(html).toContain('ছাপা হয়েছে');
    // English default unchanged
    expect(buildSafetyPlanText(plan)).toContain('My safety plan');
    expect(buildSafetyPlanPrintHtml(plan, 'x')).toContain('<html lang="en">');
  });

  it('escapes user text in print HTML', () => {
    const html = buildSafetyPlanPrintHtml(
      { ...plan, steps: '<script>alert("x")</script>' }, '12 Dec <b>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('12 Dec &lt;b&gt;');
  });
  it('reports clipboard success honestly and cleans up fallback', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) }, configurable: true,
    });
    await expect(copyTextToClipboard('hi')).resolves.toBe(true);

    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      configurable: true,
    });
    Object.defineProperty(document, 'execCommand', {
      value: vi.fn().mockReturnValue(false), configurable: true,
    });
    await expect(copyTextToClipboard('secret plan')).resolves.toBe(false);
    expect(document.querySelector('textarea')).toBeNull();

    Object.defineProperty(document, 'execCommand', {
      value: vi.fn(() => { throw new Error('nope'); }), configurable: true,
    });
    await expect(copyTextToClipboard('secret plan')).resolves.toBe(false);
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('parses and formats coping steps and emergency notes cleanly', () => {
    const rawSteps = '1. Slow breathing\n\nAllow sensations to pass\n- Drink water';
    const steps = parsePlanSteps(rawSteps);
    expect(steps).toEqual([
      'Slow breathing',
      'Allow sensations to pass',
      'Drink water',
    ]);
    const formatted = formatPlanSteps(steps);
    expect(formatted).toBe('1. Slow breathing\n\n2. Allow sensations to pass\n\n3. Drink water');
    expect(parsePlanSteps(formatted)).toEqual(steps);

    const lines = parsePlanLines('- National emergency: 999\nDr. Sara: 017...');
    expect(lines).toEqual(['National emergency: 999', 'Dr. Sara: 017...']);
    expect(formatPlanLines(lines)).toBe('National emergency: 999\nDr. Sara: 017...');
  });
});
