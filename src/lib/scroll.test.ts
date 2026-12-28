import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  preferredScrollBehavior,
  prefersReducedMotion,
  scrollBehavior,
} from './scroll';

describe('scroll helpers', () => {
  const originalMatchMedia = window.matchMedia;

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  function stubReducedMotion(matches: boolean) {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' ? matches : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  }

  it('returns smooth when reduced motion is off', () => {
    stubReducedMotion(false);
    expect(prefersReducedMotion()).toBe(false);
    expect(scrollBehavior(false)).toBe('smooth');
    expect(preferredScrollBehavior()).toBe('smooth');
  });

  it('returns auto when prefers-reduced-motion is reduce', () => {
    stubReducedMotion(true);
    expect(prefersReducedMotion()).toBe(true);
    expect(scrollBehavior(true)).toBe('auto');
    expect(preferredScrollBehavior()).toBe('auto');
  });

  it('defaults to smooth when matchMedia is unavailable', () => {
    // @ts-expect-error testing missing API environment
    window.matchMedia = undefined;
    expect(prefersReducedMotion()).toBe(false);
    expect(preferredScrollBehavior()).toBe('smooth');
  });
});
