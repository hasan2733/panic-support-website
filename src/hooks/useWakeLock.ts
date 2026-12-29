/**
 * Opt-in Screen Wake Lock for guided calm sessions (#507).
 *
 * The caller decides when a session is active; this hook only holds
 * the lock while `active` is true. It never requests a lock on its
 * own — surfaces render an off-by-default toggle and pass
 * `keepOn && sessionActive` here, so the screen is kept awake only
 * after an explicit user choice.
 *
 * Behaviour:
 * - Acquires `navigator.wakeLock.request('screen')` when active and
 *   the page is visible; releases on deactivate/unmount.
 * - The browser auto-releases the lock when the page is hidden, so
 *   it is re-acquired when visibility returns to visible.
 * - A sane cap (30 minutes by default) auto-releases the lock so a
 *   forgotten session cannot drain the battery indefinitely; the
 *   caller can surface `capped` and let the user opt in again.
 * - Unsupported browsers and rejected requests (for example a
 *   battery-saver policy) are calm states, never errors: callers
 *   show an honest note and the session continues as usual.
 */
import { useEffect, useState } from 'react';

/** Auto-release cap for one continuous opt-in session. */
export const WAKE_LOCK_CAP_MS = 30 * 60 * 1000;

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener: (type: 'release', listener: () => void) => void;
  removeEventListener: (type: 'release', listener: () => void) => void;
}

interface WakeLockLike {
  request: (type: 'screen') => Promise<WakeLockSentinelLike>;
}

function wakeLockApi(): WakeLockLike | null {
  if (typeof navigator === 'undefined') return null;
  const api = (navigator as Navigator & { wakeLock?: WakeLockLike })
    .wakeLock;
  return api && typeof api.request === 'function' ? api : null;
}

/** True when this browser exposes the Screen Wake Lock API. */
export function isWakeLockSupported(): boolean {
  return wakeLockApi() !== null;
}

export interface WakeLockState {
  /** The browser exposes the Screen Wake Lock API at all. */
  supported: boolean;
  /** A lock is currently held. */
  held: boolean;
  /** The cap auto-released the lock during this activation. */
  capped: boolean;
  /** The browser refused the most recent request (calm fallback). */
  failed: boolean;
}

export function useWakeLock(
  active: boolean,
  capMs: number = WAKE_LOCK_CAP_MS,
): WakeLockState {
  const [supported] = useState(isWakeLockSupported);
  const [held, setHeld] = useState(false);
  const [capped, setCapped] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!active || !supported) return;
    const api = wakeLockApi();
    if (!api) return;

    let stopped = false;
    let capReached = false;
    let sentinel: WakeLockSentinelLike | null = null;
    let requesting = false;

    setCapped(false);
    setFailed(false);

    const onSentinelRelease = () => {
      // The browser releases the lock itself when the page hides;
      // clear our reference so returning to visible re-acquires.
      sentinel = null;
      if (!stopped) setHeld(false);
    };

    const releaseCurrent = () => {
      const current = sentinel;
      sentinel = null;
      if (current && !current.released) {
        current.removeEventListener('release', onSentinelRelease);
        void current.release().catch(() => undefined);
      }
      if (!stopped) setHeld(false);
    };

    const acquire = () => {
      if (stopped || capReached || requesting) return;
      if (sentinel && !sentinel.released) return;
      if (
        typeof document !== 'undefined' &&
        document.visibilityState !== 'visible'
      ) {
        return;
      }
      requesting = true;
      api
        .request('screen')
        .then((next) => {
          requesting = false;
          if (stopped || capReached) {
            // Deactivated (or capped) while the request was in
            // flight: never leave a lock held behind the user.
            void next.release().catch(() => undefined);
            return;
          }
          sentinel = next;
          next.addEventListener('release', onSentinelRelease);
          setFailed(false);
          setHeld(true);
        })
        .catch(() => {
          requesting = false;
          if (!stopped) {
            setHeld(false);
            setFailed(true);
          }
        });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') acquire();
    };

    const capTimer = window.setTimeout(() => {
      capReached = true;
      releaseCurrent();
      if (!stopped) setCapped(true);
    }, capMs);

    document.addEventListener('visibilitychange', onVisibilityChange);
    acquire();

    return () => {
      stopped = true;
      window.clearTimeout(capTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      releaseCurrent();
      setHeld(false);
    };
  }, [active, capMs, supported]);

  return { supported, held, capped, failed };
}
