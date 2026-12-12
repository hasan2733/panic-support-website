/**
 * In-flow offline notice (held PR #98): pushes content down instead of
 * covering the tab bar, composer, or overlays, and promises only what the
 * precached shell actually provides offline.
 */
import { useEffect, useState } from 'react';

export default function OfflineNotice() {
  const [offline, setOffline] = useState(
    () => typeof navigator !== 'undefined' && !navigator.onLine,
  );
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const goOffline = () => { setOffline(true); setDismissed(false); };
    const goOnline = () => setOffline(false);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  if (!offline || dismissed) return null;
  return (
    <div
      role="status"
      className="mx-4 mt-3 flex items-start gap-3 rounded-2xl border border-glow-400/30 bg-night-900/80 px-4 py-3 text-sm leading-relaxed text-mist-300 sm:mx-6 lg:mx-8"
    >
      <p className="flex-1">
        You&apos;re offline right now. Calm space — breathing, grounding, and
        calm games — still works. Notes, your safety plan, and sync need a
        connection, so anything you type may not save until you&apos;re back
        online.
      </p>
      <button
        type="button"
        aria-label="Dismiss offline notice"
        onClick={() => setDismissed(true)}
        className="min-h-10 shrink-0 px-2 text-mist-500 hover:text-mist-100"
      >
        ×
      </button>
    </div>
  );
}
