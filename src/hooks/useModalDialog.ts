/**
 * Shared modal-dialog behaviour: initial focus, Escape to close, Tab /
 * Shift+Tab focus trap, body scroll lock, and focus restore to the opener.
 * Wrap rule: whenever focus is not in the tabbable list (heading, container,
 * body, or behind the overlay) it is a boundary in both directions — this
 * fixes the Shift+Tab escape in held PR #96 and the missing trap in #135.
 * Dialogs using this hook only mount while open and never stack.
 */
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

// Remember the element that triggered the dialog. Some browsers (and
// synthetic clicks) do not focus a button on click, so activeElement alone
// is not a reliable opener. Capture-phase listeners run before React's
// root click handler mounts the dialog.
let lastTrigger: HTMLElement | null = null;
if (typeof document !== 'undefined') {
  const remember = (event: Event) => {
    if (event.target instanceof HTMLElement) lastTrigger = event.target;
  };
  document.addEventListener('pointerdown', remember, true);
  document.addEventListener('click', remember, true);
  document.addEventListener('focusin', remember, true);
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), ' +
  'select:not([disabled]), textarea:not([disabled]), ' +
  '[tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

export function useModalDialog(
  dialogRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  initialFocusRef?: RefObject<HTMLElement | null>,
) {
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });
  // Capture the opener during the first render, before the dialog takes
  // focus; the layout effect below re-checks in case focus settled later.
  const openerRef = useRef<HTMLElement | null>(
    typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
      ? document.activeElement
      : null,
  );

  useLayoutEffect(() => {
    if (!openerRef.current &&
        document.activeElement instanceof HTMLElement &&
        document.activeElement !== document.body) {
      openerRef.current = document.activeElement;
    }
    if (!openerRef.current && lastTrigger?.isConnected &&
        !dialogRef.current?.contains(lastTrigger)) {
      openerRef.current = lastTrigger;
    }
    const opener = openerRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    (initialFocusRef?.current ?? dialogRef.current)?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!event.defaultPrevented) {
          event.preventDefault();
          onCloseRef.current();
        }
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>(FOCUSABLE),
      ).filter((el) => el.tabIndex >= 0 && !el.closest('[hidden]'));
      if (focusables.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const index = focusables.indexOf(document.activeElement as HTMLElement);
      if (event.shiftKey && index <= 0) {
        event.preventDefault();
        focusables[focusables.length - 1].focus();
      } else if (!event.shiftKey && (index === -1 || index === focusables.length - 1)) {
        event.preventDefault();
        focusables[0].focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
    // Mount-only: dialogs using this hook only mount while open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
