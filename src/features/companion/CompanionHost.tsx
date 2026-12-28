/**
 * Lazy host shell for the companion overlay: focus trap + dialog
 * chrome + panel. Lives in the companion lazy chunk so entry stays
 * light; App keeps only the flag, open state, PIN gate, deep-link
 * branch (with tel:999 fallback) and rollback purge.
 */
import { useEffect, useRef, useState } from 'react';
import {
  DATA_SCOPE_CHANGED_EVENT,
  getActiveDataScope,
} from '../../lib/dataStores';
import type { CompanionExitKind } from './companionTypes';
import { useLanguage } from '../../i18n/LanguageContext';
import CompanionPrototype from './CompanionPrototype';
import { configureVoiceProviders } from './voice';

// Online-voice feature enable: the Google Translate TTS bridge
// (unofficial translate_tts endpoint, not Google Cloud) exists
// only behind the user's per-device "Online voice" opt-in, and
// never for crisis/medical/faith/low-data turns (voice.ts
// onlineOk). Setting this false is a permanent kill switch —
// user opt-in can never override it.
configureVoiceProviders({ allowGoogleTranslate: true });

export default function CompanionHost({
  onClose,
  overlay = true,
  exitKind = 'back',
}: {
  onClose?: () => void;
  overlay?: boolean;
  exitKind?: CompanionExitKind;
}) {
  const { tr } = useLanguage();
  const rootRef = useRef<HTMLDivElement | null>(null);
  // Remount on scope change while mounted: choice/prefs/beta/mic are
  // read once at mount, else previous scope shows while writes land
  // in the new scope. Transcript loss on identity change intended.
  const [scope, setScope] = useState(getActiveDataScope);
  useEffect(() => {
    const sync = () => setScope(getActiveDataScope());
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, sync);
    return () => window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, sync);
  }, []);

  // Focus trap: Tab stays inside so keyboard/screen-reader users
  // cannot reach the covered shell (or its duplicate emergency
  // actions). Escape is deliberately NOT a close here — in the
  // panel Escape stops speech/mic first.
  useEffect(() => {
    if (!overlay) return;
    // Inert + hide the covered shell so SR/keyboard cannot reach it
    // (including any duplicate emergency action behind the overlay).
    const root = rootRef.current;
    const siblings = root?.parentElement
      ? Array.from(root.parentElement.children).filter((el) => el !== root)
      : [];
    const prev = siblings.map((el) => ({
      el: el as HTMLElement,
      inert: (el as HTMLElement & { inert?: boolean }).inert,
      ariaHidden: el.getAttribute('aria-hidden'),
    }));
    for (const { el } of prev) {
      (el as HTMLElement & { inert?: boolean }).inert = true;
      el.setAttribute('aria-hidden', 'true');
    }
    const restoreShell = () => {
      for (const { el, inert, ariaHidden } of prev) {
        (el as HTMLElement & { inert?: boolean }).inert = Boolean(inert);
        if (ariaHidden === null) el.removeAttribute('aria-hidden');
        else el.setAttribute('aria-hidden', ariaHidden);
      }
    };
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
    // Initial focus inside dialog; restore to opener on close.
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const firstFocusable = root?.querySelector<HTMLElement>(
      'a[href], button:not([disabled]), textarea:not([disabled])',
    );
    firstFocusable?.focus();
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      restoreShell();
      previouslyFocused?.focus();
    };
  }, [overlay]);

  if (!overlay)
    return (
      <CompanionPrototype
        key={scope ?? 'guest'}
        onClose={onClose}
        exitKind={exitKind}
      />
    );
  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={tr('AI companion', 'এআই সঙ্গী')}
      className="fixed inset-0 z-50 overflow-y-auto bg-night-950"
    >
      <CompanionPrototype
        key={scope ?? 'guest'}
        onClose={onClose}
        exitKind={exitKind}
      />
    </div>
  );
}
