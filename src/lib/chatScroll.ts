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

import { scrollBehavior, prefersReducedMotion } from './scroll';

export { scrollBehavior, prefersReducedMotion };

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
  // Guard first: a programmatic scroll AWAY from the bottom (crisis
  // reply top-anchor) starts near the bottom, and those first events
  // must not re-stick. A genuine gesture cancels the guard, so a
  // reader scrolling to the bottom themselves still re-sticks.
  if (opts.now < opts.programmaticUntil) return opts.wasSticking;
  if (isNearBottom(opts.metrics)) return true;
  return false;
}

/**
 * Where to scroll when a crisis reply lands. The 999 / Kaan Pete Roi
 * lead sits at the TOP of a tall crisis bubble, so bottom-anchoring
 * (normal chat behaviour) scrolls exactly that part off a phone
 * screen. If the bubble is taller than the visible transcript, anchor
 * to its top instead; short replies keep bottom behaviour (null).
 * `bubbleTop` is the bubble's offset within the scrollable content.
 */
export function crisisReplyScrollTop(opts: {
  bubbleTop: number;
  bubbleHeight: number;
  clientHeight: number;
}): number | null {
  if (opts.bubbleHeight <= opts.clientHeight) return null;
  return Math.max(0, opts.bubbleTop - 8);
}
