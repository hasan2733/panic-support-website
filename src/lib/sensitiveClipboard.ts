/**
 * Auto-clearing clipboard copies for sensitive text (#511): the
 * clinician share URL (a bearer link to a health summary) and the
 * prepared emergency message (personal context, possibly location).
 * The AI chat copy button uses the same helper — a copied reply can
 * quote the user's own words back, and 60 seconds is ample to paste.
 *
 * Honest limits, by design:
 * - Best-effort only. A timer cannot run after the tab/app is closed,
 *   and some browsers refuse clipboard reads/writes without focus or
 *   permission. Nothing here can erase copies already pasted elsewhere
 *   or entries in an OS clipboard-history manager.
 * - The clipboard is cleared ONLY when a read-back proves it still
 *   holds exactly the value we copied. If read-back is unavailable or
 *   denied we do NOT blind-clear: that could destroy text the user has
 *   since copied for something else. In that case the sensitive value
 *   may remain until the user overwrites it — the UI copy says
 *   "clears in 60 seconds" as the intent, and this comment records
 *   where that promise can fail.
 * - Copying itself never depends on the clear succeeding: a denied
 *   write still rejects so callers show their existing fallback.
 */

export const SENSITIVE_CLIPBOARD_CLEAR_MS = 60_000;

interface ClipboardLike {
  writeText: (text: string) => Promise<void>;
  readText?: () => Promise<string>;
}

function clipboard(): ClipboardLike | null {
  try {
    const candidate = navigator.clipboard as ClipboardLike | undefined;
    return candidate && typeof candidate.writeText === 'function'
      ? candidate
      : null;
  } catch {
    return null;
  }
}

/**
 * One pending clear at a time: a newer sensitive copy supersedes the
 * older timer, so a stale timer can never clear a fresher copy early
 * (the read-back compare would already prevent clearing a different
 * value, but superseding keeps exactly one timer alive).
 */
let pendingTimer: ReturnType<typeof setTimeout> | null = null;

function cancelPendingClear(): void {
  if (pendingTimer !== null) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
  }
}

/**
 * Copy `text`, then schedule a best-effort clear after `clearAfterMs`
 * (default 60s) that fires only if the clipboard still holds exactly
 * `text`. Rejects when the copy itself fails, exactly like
 * `navigator.clipboard.writeText`, so existing error handling stands.
 */
export async function copySensitiveText(
  text: string,
  clearAfterMs: number = SENSITIVE_CLIPBOARD_CLEAR_MS,
): Promise<void> {
  const board = clipboard();
  if (!board) throw new Error('clipboard unavailable');
  await board.writeText(text);

  cancelPendingClear();
  if (!text || !(clearAfterMs > 0)) return;
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    void clearIfStillOurs(text);
  }, clearAfterMs);
  // Node/test timers should not hold a process open; browsers return a
  // number without unref, hence the guarded call.
  (pendingTimer as { unref?: () => void }).unref?.();
}

async function clearIfStillOurs(text: string): Promise<void> {
  const board = clipboard();
  if (!board || typeof board.readText !== 'function') return;
  let current: string;
  try {
    current = await board.readText();
  } catch {
    // Read denied (permission/focus): never blind-clear over whatever
    // the user may have copied since. Documented limitation above.
    return;
  }
  if (current !== text) return;
  try {
    await board.writeText('');
  } catch {
    // Best-effort: a refused clear leaves the value for the user to
    // overwrite; there is no safe retry from a background timer.
  }
}

/** Test hook: drop any scheduled clear without touching the clipboard. */
export function cancelSensitiveClipboardClear(): void {
  cancelPendingClear();
}
