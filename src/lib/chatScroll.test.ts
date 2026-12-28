import { describe, expect, it, vi } from 'vitest';
import {
  NEAR_BOTTOM_THRESHOLD_PX,
  decideScrollAction,
  distanceFromBottom,
  isNearBottom,
  nextStickToBottom,
  PROGRAMMATIC_SCROLL_GUARD_MS,
  scrollBehavior,
  scrollContainerToBottom,
  crisisReplyScrollTop,
} from './chatScroll';

describe('isNearBottom', () => {
  it('is true exactly at the bottom', () => {
    expect(isNearBottom({ scrollTop: 900, scrollHeight: 1400, clientHeight: 500 })).toBe(true);
  });

  it('is true within the threshold', () => {
    const m = {
      scrollTop: 1400 - 500 - NEAR_BOTTOM_THRESHOLD_PX,
      scrollHeight: 1400,
      clientHeight: 500,
    };
    expect(isNearBottom(m)).toBe(true);
  });

  it('is false when scrolled up reading history', () => {
    expect(isNearBottom({ scrollTop: 0, scrollHeight: 3000, clientHeight: 500 })).toBe(false);
  });

  it('is true when content is shorter than the viewport', () => {
    expect(isNearBottom({ scrollTop: 0, scrollHeight: 300, clientHeight: 500 })).toBe(true);
  });

  it('distanceFromBottom never goes negative', () => {
    expect(distanceFromBottom({ scrollTop: 600, scrollHeight: 1000, clientHeight: 500 })).toBe(0);
  });
});

describe('decideScrollAction', () => {
  it('always scrolls for the user’s own message, even if scrolled up', () => {
    expect(decideScrollAction({ ownMessage: true, wasNearBottom: false })).toBe('scroll');
    expect(decideScrollAction({ ownMessage: true, wasNearBottom: true })).toBe('scroll');
  });

  it('follows a reply only when already near the bottom', () => {
    expect(decideScrollAction({ ownMessage: false, wasNearBottom: true })).toBe('scroll');
  });

  it('shows the pill instead of yanking the reader down', () => {
    expect(decideScrollAction({ ownMessage: false, wasNearBottom: false })).toBe('pill');
  });
});

describe('scrollContainerToBottom', () => {
  it('scrolls only the container, smoothly by default', () => {
    const scrollTo = vi.fn();
    scrollContainerToBottom({ scrollHeight: 2400, scrollTo }, false);
    expect(scrollTo).toHaveBeenCalledWith({ top: 2400, behavior: 'smooth' });
  });

  it('uses instant scroll under prefers-reduced-motion', () => {
    expect(scrollBehavior(true)).toBe('auto');
    const scrollTo = vi.fn();
    scrollContainerToBottom({ scrollHeight: 2400, scrollTo }, true);
    expect(scrollTo).toHaveBeenCalledWith({ top: 2400, behavior: 'auto' });
  });

  it('is a no-op without an element', () => {
    expect(() => scrollContainerToBottom(null, false)).not.toThrow();
  });
});

describe('nextStickToBottom', () => {
  const farFromBottom = { scrollTop: 0, scrollHeight: 3000, clientHeight: 500 };
  const atBottom = { scrollTop: 2500, scrollHeight: 3000, clientHeight: 500 };

  it('keeps sticking during our own smooth-scroll animation', () => {
    expect(
      nextStickToBottom({
        metrics: farFromBottom,
        programmaticUntil: 1000 + PROGRAMMATIC_SCROLL_GUARD_MS,
        now: 1200,
        wasSticking: true,
      }),
    ).toBe(true);
  });

  it('unsticks when the reader scrolls up after the guard window', () => {
    expect(
      nextStickToBottom({
        metrics: farFromBottom,
        programmaticUntil: 1000,
        now: 2000,
        wasSticking: true,
      }),
    ).toBe(false);
  });

  it('unsticks immediately when a user gesture cancelled the guard', () => {
    expect(
      nextStickToBottom({
        metrics: farFromBottom,
        programmaticUntil: 0,
        now: 1200,
        wasSticking: true,
      }),
    ).toBe(false);
  });

  it('does not re-stick during a programmatic scroll away from the bottom', () => {
    expect(
      nextStickToBottom({
        metrics: atBottom,
        programmaticUntil: 2000,
        now: 1200,
        wasSticking: false,
      }),
    ).toBe(false);
  });

  it('re-sticks on reaching the bottom', () => {
    expect(
      nextStickToBottom({
        metrics: atBottom,
        programmaticUntil: 0,
        now: 1200,
        wasSticking: false,
      }),
    ).toBe(true);
  });
});

describe('crisisReplyScrollTop', () => {
  it('anchors a taller-than-viewport crisis bubble to its top', () => {
    expect(
      crisisReplyScrollTop({ bubbleTop: 1200, bubbleHeight: 700, clientHeight: 430 }),
    ).toBe(1192);
  });

  it('keeps bottom behaviour for a short reply', () => {
    expect(
      crisisReplyScrollTop({ bubbleTop: 1200, bubbleHeight: 300, clientHeight: 430 }),
    ).toBeNull();
  });

  it('never returns a negative scroll position', () => {
    expect(
      crisisReplyScrollTop({ bubbleTop: 4, bubbleHeight: 700, clientHeight: 430 }),
    ).toBe(0);
  });
});
