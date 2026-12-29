/**
 * Stale-chunk recovery after a deploy (#332).
 *
 * The service-worker update prompt (registerServiceWorker.ts) handles
 * the "new version waiting" path, but an already-open page can still
 * lazy-load a hashed chunk that no longer exists on the server after
 * a deploy. Without recovery that is a dead screen / error boundary,
 * potentially mid-flow.
 *
 * On a chunk-load failure we reload exactly once, which fetches the
 * fresh shell and chunk names. Guards:
 * - Loop protection: a sessionStorage timestamp; a second failure
 *   within RELOAD_GUARD_MS is left to the error boundary (which
 *   always shows 999) instead of reloading forever.
 * - Never interrupt Panic Mode / crisis / any open dialog: if a
 *   dialog or alertdialog is open, no reload — the error boundary
 *   handles the failed screen and the dialog stays put.
 * - Only chunk-load errors trigger this; other errors are untouched.
 */

export const STALE_CHUNK_RELOAD_KEY = 'psw_stale_chunk_reload_at';
export const STALE_CHUNK_RELOAD_GUARD_MS = 60_000;

const CHUNK_ERROR_PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /importing a module script failed/i,
  /chunkloaderror/i,
  /loading chunk [\w-]+ failed/i,
];

export function isChunkLoadError(value: unknown): boolean {
  const message =
    value instanceof Error
      ? `${value.name}: ${value.message}`
      : typeof value === 'string'
        ? value
        : '';
  return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}

export interface StaleChunkRecoveryDeps {
  target?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  document?: Pick<Document, 'querySelector'>;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  reload?: () => void;
  now?: () => number;
}

export function installStaleChunkRecovery(
  deps: StaleChunkRecoveryDeps = {},
): () => void {
  const target = deps.target ?? window;
  const doc = deps.document ?? document;
  const reload = deps.reload ?? (() => window.location.reload());
  const now = deps.now ?? (() => Date.now());
  let memoryGuardAt = 0;

  const storage = (): Pick<Storage, 'getItem' | 'setItem'> | null => {
    if (deps.storage !== undefined) return deps.storage;
    try {
      return window.sessionStorage;
    } catch {
      return null;
    }
  };

  /** True when we take over recovery (caller may suppress the error). */
  const recover = (): boolean => {
    // Never reload away from Panic Mode, crisis, or any open dialog.
    if (doc.querySelector('[role="dialog"], [role="alertdialog"]')) {
      return false;
    }
    const at = now();
    let last = memoryGuardAt;
    try {
      const stored = Number(storage()?.getItem(STALE_CHUNK_RELOAD_KEY));
      if (Number.isFinite(stored) && stored > last) last = stored;
    } catch {
      /* storage unavailable: in-memory guard still applies */
    }
    if (last > 0 && at - last < STALE_CHUNK_RELOAD_GUARD_MS) {
      return false; // already tried: error boundary, never a loop
    }
    memoryGuardAt = at;
    try {
      storage()?.setItem(STALE_CHUNK_RELOAD_KEY, String(at));
    } catch {
      /* in-memory guard above still prevents a same-page loop */
    }
    reload();
    return true;
  };

  const onPreloadError = (event: Event) => {
    // Vite fires this when a lazy chunk preload fails. Suppress the
    // throw only when we are actually reloading to recover.
    if (recover()) event.preventDefault();
  };

  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    if (!isChunkLoadError(event.reason)) return;
    if (recover()) event.preventDefault();
  };

  target.addEventListener('vite:preloadError', onPreloadError);
  target.addEventListener('unhandledrejection', onUnhandledRejection);
  return () => {
    target.removeEventListener('vite:preloadError', onPreloadError);
    target.removeEventListener('unhandledrejection', onUnhandledRejection);
  };
}
