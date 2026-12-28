/**
 * Lazy host shell for the companion overlay: focus trap + dialog
 * chrome + panel. Lives in the companion lazy chunk so entry stays
 * light; App keeps only the flag, open state, PIN gate, deep-link
 * branch (with tel:999 fallback) and rollback purge.
 */
import { useEffect, useRef } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import CompanionPrototype from './CompanionPrototype';

export default function CompanionHost({
  onClose,
  overlay = true,
}: {
  onClose?: () => void;
  overlay?: boolean;
}) {
  const { tr } = useLanguage();
  const rootRef = useRef<HTMLDivElement | null>(null);

  // Focus trap: Tab stays inside so keyboard/screen-reader users
  // cannot reach the covered shell (or its duplicate emergency
  // actions). Escape is deliberately NOT a close here — in the
  // panel Escape stops speech/mic first.
  useEffect(() => {
    if (!overlay) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const root = rootRef.current;
      if (!root) return;
      const focusables = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.tabIndex >= 0);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !root.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (active === last || !root.contains(active))
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [overlay]);

  if (!overlay) return <CompanionPrototype onClose={onClose} />;
  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={tr('AI companion', 'এআই সঙ্গী')}
      className="fixed inset-0 z-50 overflow-y-auto bg-night-950"
    >
      <CompanionPrototype onClose={onClose} />
    </div>
  );
}
