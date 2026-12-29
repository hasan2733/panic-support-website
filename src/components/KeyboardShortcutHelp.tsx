import { useEffect, useRef, useState } from 'react';
import { useModalDialog } from '../hooks/useModalDialog';
import { useLanguage } from '../i18n/LanguageContext';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.closest(
      'input, textarea, select, [contenteditable="true"], ' +
        '[contenteditable=""], [contenteditable="plaintext-only"]',
    ) !== null
  );
}

/**
 * App-wide keyboard shortcut help (#220). Pressing ? outside a text
 * field opens a small modal; useModalDialog supplies Escape-to-close,
 * the Tab trap, scroll lock, and focus restore to the opener.
 */
export default function KeyboardShortcutHelp({
  onOpenCheckIn,
}: {
  /** Opens Daily Check-in; bound to the C key (#294). */
  onOpenCheckIn?: () => void;
} = {}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const wantsHelp = event.key === '?';
      const wantsCheckIn =
        (event.key === 'c' || event.key === 'C') && Boolean(onOpenCheckIn);
      if (
        (!wantsHelp && !wantsCheckIn) ||
        event.repeat ||
        event.isComposing ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isTypingTarget(event.target)
      ) {
        return;
      }
      // Never stack over Panic Mode, crisis, companion, or another
      // modal: ? is a help affordance, not an interruption, and C
      // must never navigate away from an open dialog either.
      if (
        document.querySelector(
          '[role="dialog"], [role="alertdialog"]',
        )
      ) {
        return;
      }
      event.preventDefault();
      if (wantsCheckIn) onOpenCheckIn?.();
      else setOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onOpenCheckIn]);

  if (!open) return null;
  return <ShortcutHelpDialog onClose={() => setOpen(false)} />;
}

function ShortcutHelpDialog({ onClose }: { onClose: () => void }) {
  const { t } = useLanguage();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useModalDialog(dialogRef, onClose, closeRef);

  const shortcuts: Array<[string, string]> = [
    ['?', t('shortcuts.openHelp')],
    ['C', t('shortcuts.openCheckIn')],
    ['Esc', t('shortcuts.closeDialog')],
    ['Tab / Shift+Tab', t('shortcuts.moveFocus')],
    ['1–7', t('shortcuts.soundGarden')],
    ['Enter', t('shortcuts.sendChat')],
    ['Shift+Enter', t('shortcuts.newLineChat')],
  ];

  return (
    <div className="fixed inset-0 z-[65] grid place-items-center bg-night-950/80 px-4 py-6">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={t('shortcuts.title')}
        className="card-surface max-h-full w-full max-w-md overflow-y-auto rounded-3xl p-5 outline-none sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <h2 className="font-display text-xl text-mist-50">
            {t('shortcuts.title')}
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t('shortcuts.close')}
            className="min-h-11 shrink-0 rounded-full border border-night-700/70 px-4 text-sm font-medium text-mist-100 hover:bg-night-850"
          >
            {t('shortcuts.close')}
          </button>
        </div>
        <p className="mt-2 text-sm leading-6 text-mist-300">
          {t('shortcuts.intro')}
        </p>
        <dl className="mt-4 space-y-3">
          {shortcuts.map(([keys, label]) => (
            <div
              key={keys}
              className="flex items-center justify-between gap-4"
            >
              <dt>
                <kbd className="rounded-lg border border-night-700/70 bg-night-850 px-2 py-1 font-mono text-sm text-mist-50">
                  {keys}
                </kbd>
              </dt>
              <dd className="text-right text-sm text-mist-200">{label}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
