import { describe, expect, it } from 'vitest';
import {
  MAX_RENDERED_MESSAGES,
  anchoredScrollTop,
  buildOffsets,
  estimateMessageHeight,
  firstVisibleIndex,
  shiftWindowForAnchor,
  tailWindow,
  windowForScroll,
} from './chatVirtualization';

const heights500 = Array.from({ length: 500 }, (_, i) =>
  estimateMessageHeight(
    i % 3 === 0
      ? 'আমার বুক ধড়ফড় করছে, একটু ধীরে শ্বাস নিতে সাহায্য করুন। '.repeat(4)
      : `message ${i} ${'calm '.repeat(i % 7)}`,
  ),
);
const offsets500 = buildOffsets(heights500);
const total500 = offsets500[offsets500.length - 1];

describe('chat virtualization math (#335)', () => {
  it('estimates taller bubbles for longer and multi-line content', () => {
    expect(estimateMessageHeight('hi')).toBeLessThan(
      estimateMessageHeight('word '.repeat(200)),
    );
    expect(estimateMessageHeight('a\nb\nc')).toBeGreaterThan(
      estimateMessageHeight('abc'),
    );
    expect(estimateMessageHeight('আমি ঠিক আছি')).toBeGreaterThan(0);
  });

  it('builds prefix offsets and finds the first visible message', () => {
    const offsets = buildOffsets([100, 50, 200]);
    expect(offsets).toEqual([0, 100, 150, 350]);
    expect(firstVisibleIndex(offsets, 0)).toBe(0);
    expect(firstVisibleIndex(offsets, 99)).toBe(0);
    expect(firstVisibleIndex(offsets, 100)).toBe(1);
    expect(firstVisibleIndex(offsets, 10000)).toBe(2);
    expect(firstVisibleIndex([0], 0)).toBe(0);
  });

  it('keeps the DOM bounded at 40 bubbles for a 500-message history', () => {
    for (const scrollTop of [0, total500 / 4, total500 / 2, total500]) {
      const win = windowForScroll({
        offsets: offsets500,
        scrollTop,
        viewportHeight: 800,
      });
      expect(win.end - win.start).toBeLessThanOrEqual(MAX_RENDERED_MESSAGES);
      expect(win.start).toBeGreaterThanOrEqual(0);
      expect(win.end).toBeLessThanOrEqual(500);
    }
    // Top of history renders the first message; bottom renders the last.
    expect(
      windowForScroll({ offsets: offsets500, scrollTop: 0, viewportHeight: 800 })
        .start,
    ).toBe(0);
    const bottom = windowForScroll({
      offsets: offsets500,
      scrollTop: total500,
      viewportHeight: 800,
    });
    expect(bottom.end).toBe(500);
    expect(tailWindow(500)).toEqual({ start: 460, end: 500 });
  });

  it('window always contains the first visible message', () => {
    for (let scrollTop = 0; scrollTop < total500; scrollTop += 977) {
      const win = windowForScroll({
        offsets: offsets500,
        scrollTop,
        viewportHeight: 640,
      });
      const first = firstVisibleIndex(offsets500, scrollTop);
      expect(win.start).toBeLessThanOrEqual(first);
      expect(win.end).toBeGreaterThan(first);
    }
  });

  it('renders everything when history fits inside the bound', () => {
    const offsets = buildOffsets(Array.from({ length: 12 }, () => 100));
    expect(windowForScroll({ offsets, scrollTop: 0, viewportHeight: 800 })).toEqual({
      start: 0,
      end: 12,
    });
  });

  it('anchors scroll when heights above the viewport change', () => {
    // Reading history: a bubble above grows by 60px → scrollTop follows.
    expect(
      anchoredScrollTop({
        scrollTop: 2000,
        heightDeltaAboveViewport: 60,
        stickToBottom: false,
      }),
    ).toBe(2060);
    expect(
      anchoredScrollTop({
        scrollTop: 2000,
        heightDeltaAboveViewport: -30,
        stickToBottom: false,
      }),
    ).toBe(1970);
    // Pinned to bottom: caller re-sticks, no anchor shift (streaming
    // growth below must not move a history reader either — delta 0).
    expect(
      anchoredScrollTop({
        scrollTop: 2000,
        heightDeltaAboveViewport: 60,
        stickToBottom: true,
      }),
    ).toBe(2000);
    expect(
      anchoredScrollTop({
        scrollTop: 2000,
        heightDeltaAboveViewport: 0,
        stickToBottom: false,
      }),
    ).toBe(2000);
  });

  it('shifts the window when older history is prepended', () => {
    // Anchor was index 100, 50 older turns load above it → now 150.
    expect(shiftWindowForAnchor({ start: 90, end: 130 }, 100, 150, 550)).toEqual({
      start: 140,
      end: 180,
    });
    // Clamped at both ends.
    expect(shiftWindowForAnchor({ start: 0, end: 40 }, 0, 0, 500)).toEqual({
      start: 0,
      end: 40,
    });
  });
});
