/**
 * Chat transcript scroll decisions (pure helpers, unit-tested).
 *
 * Standard chat behaviour:
 * - Sending your own message always brings it into view.
 * - A reply only auto-scrolls when the reader is already at/near the
 *   bottom; if they scrolled up to read history, we never yank them
 *   down — a "new message" pill is shown instead.
 * - Only the transcript container scrolls, never the whole page
 *   (scrollIntoView scrolls every scrollable ancestor, which on mobile
 *   with the keyboard open yanks the page up).
 */

/** Distance from the bottom (px) that still counts as "following along". */
export const NEAR_BOTTOM_THRESHOLD_PX = 140;

export interface ScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

export function distanceFromBottom(m: ScrollMetrics): number {
  return Math.max(0, m.scrollHeight - m.scrollTop - m.clientHeight);
}

export function isNearBottom(
  m: ScrollMetrics,
  thresholdPx: number = NEAR_BOTTOM_THRESHOLD_PX,
): boolean {
  return distanceFromBottom(m) <= thresholdPx;
}

export type ScrollAction = 'scroll' | 'pill' | 'none';

/**
 * Decide what to do when content is added to the transcript.
 * `ownMessage` = the user just sent (always scroll, it's their message).
 * Otherwise scroll only if they were following the bottom.
 */
export function decideScrollAction(opts: {
  ownMessage: boolean;
  wasNearBottom: boolean;
}): ScrollAction {
  if (opts.ownMessage || opts.wasNearBottom) return 'scroll';
  return 'pill';
}

/** Smooth unless the user prefers reduced motion. */
export function scrollBehavior(reducedMotion: boolean): ScrollBehavior {
  return reducedMotion ? 'auto' : 'smooth';
}

/**
 * Scroll ONLY the transcript container to its bottom. Never touches the
 * page/window scroll position.
 */
export function scrollContainerToBottom(
  el: Pick<HTMLElement, 'scrollHeight' | 'scrollTo'> | null,
  reducedMotion: boolean,
): void {
  if (!el) return;
  el.scrollTo({ top: el.scrollHeight, behavior: scrollBehavior(reducedMotion) });
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * How long scroll events are treated as our own smooth-scroll animation
 * rather than the reader scrolling away. A smooth scroll to the bottom
 * passes through positions far from the bottom; without this guard those
 * intermediate events flip stick-to-bottom off mid-animation, so the
 * next reply shows a pill instead of following.
 */
export const PROGRAMMATIC_SCROLL_GUARD_MS = 800;

/**
 * Next stick-to-bottom state for a transcript scroll event. Reaching
 * the bottom always re-sticks; during the programmatic-scroll guard
 * window the previous state is kept; otherwise the reader's position
 * decides. A genuine user gesture cancels the guard (the caller zeroes
 * `programmaticUntil`), so scrolling up mid-animation still unsticks.
 */
export function nextStickToBottom(opts: {
  metrics: ScrollMetrics;
  programmaticUntil: number;
  now: number;
  wasSticking: boolean;
}): boolean {
  if (isNearBottom(opts.metrics)) return true;
  if (opts.now < opts.programmaticUntil) return opts.wasSticking;
  return false;
}
