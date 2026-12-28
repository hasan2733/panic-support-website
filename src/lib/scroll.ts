/**
 * Shared scroll helpers honoring prefers-reduced-motion.
 * CSS `scroll-behavior: auto !important` does not override explicit JS
 * `behavior: 'smooth'`, so JS scroll calls use these helpers instead.
 */

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Smooth unless the user prefers reduced motion. */
export function scrollBehavior(reducedMotion: boolean): ScrollBehavior {
  return reducedMotion ? 'auto' : 'smooth';
}

/** Runtime scroll behavior derived from prefers-reduced-motion. */
export function preferredScrollBehavior(): ScrollBehavior {
  return scrollBehavior(prefersReducedMotion());
}
