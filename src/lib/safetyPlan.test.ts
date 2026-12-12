import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildSafetyPlanPrintHtml, buildSafetyPlanText, copyTextToClipboard,
  isSafetyPlanEmpty,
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
});
