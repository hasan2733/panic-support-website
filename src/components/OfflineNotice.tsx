/**
 * In-flow offline notice (held PR #98): pushes content down instead of
 * covering the tab bar, composer, or overlays, and promises only what the
 * precached shell actually provides offline.
 */
import { useEffect, useState } from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useLanguage } from '../i18n/LanguageContext';

export default function OfflineNotice() {
  const { t } = useLanguage();
  const offline = !useOnlineStatus();
  const [dismissed, setDismissed] = useState(false);

  // A fresh offline spell re-shows the notice even if the last was dismissed.
  useEffect(() => { if (offline) setDismissed(false); }, [offline]);

  if (!offline || dismissed) return null;
  return (
    <div
      role="status"
      className="mx-4 mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-glow-400/30 bg-night-900/80 px-4 py-2 text-sm leading-relaxed text-mist-300 sm:mx-6 lg:mx-8"
    >
      <p className="min-w-0 flex-1 basis-full sm:basis-56">{t('offline.body')}</p>
      <a
        href="tel:999"
        className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-red-600 px-4 font-semibold text-white"
      >
        {t('error.call999')}
      </a>
      <button
        type="button"
        aria-label={t('offline.dismiss')}
        onClick={() => setDismissed(true)}
        className="min-h-11 min-w-11 shrink-0 px-2 text-mist-500 hover:text-mist-100"
      >
        ×
      </button>
    </div>
  );
}
