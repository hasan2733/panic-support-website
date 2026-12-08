/**
 * Calm offline notice: a quiet banner shown when the device has no
 * network, so network-only features (chat, account sync) failing does
 * not feel alarming. Hidden again as soon as the connection returns.
 */
import { useEffect, useState } from 'react';

export default function OfflineNotice() {
  const [offline, setOffline] = useState(() => !navigator.onLine);

  useEffect(() => {
    const goOffline = () => setOffline(true);
    const goOnline = () => setOffline(false);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  if (!offline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-[calc(5.85rem+env(safe-area-inset-bottom))] left-1/2 z-50 w-[min(92vw,26rem)] -translate-x-1/2 rounded-full border border-glow-400/30 bg-night-950/95 px-4 py-2.5 text-center text-sm text-mist-500 shadow-lg backdrop-blur"
    >
      You're offline right now. Your space is still here — breathing, journaling, and
      practice all work without a connection.
    </div>
  );
}
