/**
 * Hand-rolled measured-height windowing for the chat transcript (#335).
 *
 * No dependency: the transcript renders at most
 * {@link MAX_RENDERED_MESSAGES} bubbles no matter how long the saved
 * history is. Unrendered turns are represented by top/bottom spacers
 * whose heights come from measured bubble heights where available and
 * a content-length estimate otherwise, so the scrollbar still spans
 * the whole conversation and scroll position stays meaningful.
 */

/** Hard DOM bound: never render more bubbles than this. */
export const MAX_RENDERED_MESSAGES = 40;
/** Extra bubbles rendered above/below the first visible one. */
export const OVERSCAN_MESSAGES = 10;
/** Vertical gap between bubbles (`space-y-3`). */
export const MESSAGE_GAP_PX = 12;

/**
 * Estimate a bubble's height before it has been measured. Deliberately
 * rough — it only sizes the spacers for turns that have never been on
 * screen; once a bubble renders, its measured height replaces this.
 * Bangla and English wrap at roughly the same character count here.
 */
export function estimateMessageHeight(content: string): number {
  const text = content.trim();
  const charsPerLine = 42;
  const lines = text
    .split('\n')
    .reduce(
      (sum, line) => sum + Math.max(1, Math.ceil(line.length / charsPerLine)),
      0,
    );
  // Header row + action row + padding ≈ 92px, body lines ≈ 26px each.
  return 92 + Math.max(1, lines) * 26 + MESSAGE_GAP_PX;
}

/** Prefix sums: offsets[i] is the top of message i; last entry is total. */
export function buildOffsets(heights: readonly number[]): number[] {
  const offsets = new Array<number>(heights.length + 1);
  offsets[0] = 0;
  for (let i = 0; i < heights.length; i += 1) {
    offsets[i + 1] = offsets[i] + Math.max(0, heights[i]);
  }
  return offsets;
}

/** Index of the first message whose bottom edge is below `scrollTop`. */
export function firstVisibleIndex(
  offsets: readonly number[],
  scrollTop: number,
): number {
  const count = offsets.length - 1;
  if (count <= 0) return 0;
  let lo = 0;
  let hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid + 1] <= scrollTop) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export interface MessageWindow {
  start: number;
  end: number; // exclusive
}

/**
 * Window to render for a scroll position: the first visible message,
 * {@link OVERSCAN_MESSAGES} of look-behind, and enough look-ahead to
 * fill the viewport — always capped at {@link MAX_RENDERED_MESSAGES}
 * so the DOM bound holds even for 500+ message histories. Forty
 * bubbles at their minimum height cover far more than any phone or
 * desktop viewport, so the cap never leaves a visible gap.
 */
export function windowForScroll(args: {
  offsets: readonly number[];
  scrollTop: number;
  viewportHeight: number;
  maxRendered?: number;
  overscan?: number;
}): MessageWindow {
  const count = args.offsets.length - 1;
  if (count <= 0) return { start: 0, end: 0 };
  const maxRendered = args.maxRendered ?? MAX_RENDERED_MESSAGES;
  const overscan = args.overscan ?? OVERSCAN_MESSAGES;
  if (count <= maxRendered) return { start: 0, end: count };

  const first = firstVisibleIndex(args.offsets, Math.max(0, args.scrollTop));
  const viewBottom = Math.max(0, args.scrollTop) + Math.max(0, args.viewportHeight);
  // Last message that starts above the viewport bottom (+ overscan px).
  let last = first;
  while (last + 1 < count && args.offsets[last + 1] < viewBottom + 600) {
    last += 1;
  }
  let start = Math.max(0, first - overscan);
  let end = Math.min(count, Math.max(last + 1 + overscan, start + maxRendered));
  if (end - start > maxRendered) {
    // Keep the visible range inside the bound: trim look-behind first,
    // then look-ahead, but never the first visible message itself.
    start = Math.max(start, Math.min(first, end - maxRendered));
    end = start + maxRendered;
    if (end > count) {
      end = count;
      start = end - maxRendered;
    }
  }
  return { start, end };
}

/** Window pinned to the newest messages (initial load / following). */
export function tailWindow(
  count: number,
  maxRendered: number = MAX_RENDERED_MESSAGES,
): MessageWindow {
  return { start: Math.max(0, count - maxRendered), end: count };
}

/**
 * Scroll anchoring: when a bubble above the viewport changes height
 * (measured height replacing an estimate, font load, rotation), shift
 * scrollTop by the same delta so the text being read does not jump.
 * A reader pinned to the bottom is re-stuck by the caller instead.
 */
export function anchoredScrollTop(args: {
  scrollTop: number;
  heightDeltaAboveViewport: number;
  stickToBottom: boolean;
}): number {
  if (args.stickToBottom) return args.scrollTop;
  return Math.max(0, args.scrollTop + args.heightDeltaAboveViewport);
}

/**
 * Keep the same messages rendered when history is prepended (older
 * turns loading in above): shift the window by the anchor's index
 * movement so the reader's place does not change.
 */
export function shiftWindowForAnchor(
  window: MessageWindow,
  anchorIndexBefore: number,
  anchorIndexAfter: number,
  count: number,
): MessageWindow {
  const delta = anchorIndexAfter - anchorIndexBefore;
  const size = window.end - window.start;
  const start = Math.min(
    Math.max(0, window.start + delta),
    Math.max(0, count - size),
  );
  return { start, end: Math.min(count, start + size) };
}
