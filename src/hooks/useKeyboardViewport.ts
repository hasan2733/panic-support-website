import { useEffect } from 'react';

/**
 * Shared mobile-keyboard viewport handling (#338).
 *
 * Decision: `interactive-widget=resizes-content` in index.html makes
 * Android Chrome shrink the layout viewport (so `dvh` already excludes
 * the keyboard), while iOS Safari ignores it and overlays the keyboard
 * on an unchanged layout viewport. This hook covers the iOS case — and
 * detects the Android shrink — without double-counting either:
 *
 * - `--keyboard-height`: overlay height only
 *   (`innerHeight - visualViewport.height - offsetTop`). ~0 on Android
 *   with resizes-content, the real keyboard height on iOS. CSS subtracts
 *   it from the chat shell / adds it as page bottom padding.
 * - `--visual-viewport-height`: current visual viewport height.
 * - `html[data-keyboard-open="true"]`: an editable field is focused AND
 *   the keyboard is up (overlay height, or layout viewport shrunk from
 *   its unfocused baseline). CSS hides the mobile tab bar while typing
 *   on every screen and restores it on close/blur.
 *
 * Desktop: no editable-focus + shrink, so nothing changes. PWA
 * standalone behaves like the browser case above.
 */
export const KEYBOARD_OPEN_THRESHOLD_PX = 80;

export function computeOverlayKeyboardHeight(
  innerHeight: number,
  visualHeight: number,
  visualOffsetTop: number,
): number {
  return Math.max(0, Math.round(innerHeight - visualHeight - visualOffsetTop));
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag !== 'INPUT') return false;
  const type = (target as HTMLInputElement).type;
  return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'file', 'hidden', 'image', 'color'].includes(type);
}

export function installKeyboardViewport(win: Window = window): () => void {
  const doc = win.document;
  const root = doc.documentElement;
  const vv = win.visualViewport ?? null;
  let baselineHeight = win.innerHeight;
  let baselineWidth = win.innerWidth;
  let wasOpen = false;
  // Height right after rotating with the keyboard open (#558). Android
  // resizes the layout viewport, so the pre-rotation baseline is
  // meaningless in the new orientation and the shrink test alone would
  // report "closed" while the keyboard is still up. Stay open until
  // the viewport grows back (keyboard closed) or focus leaves.
  let rotatedOpenHeight: number | null = null;
  let scrollTimer: number | undefined;

  const update = () => {
    const editable = isEditableTarget(doc.activeElement);
    if (win.innerWidth !== baselineWidth) {
      baselineWidth = win.innerWidth;
      baselineHeight = win.innerHeight;
      rotatedOpenHeight = editable && wasOpen ? win.innerHeight : null;
    } else if (!editable) {
      rotatedOpenHeight = null;
      if (win.innerHeight > baselineHeight) {
        baselineHeight = win.innerHeight;
      }
    } else if (
      rotatedOpenHeight !== null &&
      win.innerHeight >= rotatedOpenHeight + KEYBOARD_OPEN_THRESHOLD_PX
    ) {
      // Keyboard closed after rotation: viewport grew back.
      rotatedOpenHeight = null;
      baselineHeight = win.innerHeight;
    }
    const visualHeight = vv?.height ?? win.innerHeight;
    const overlay = computeOverlayKeyboardHeight(
      win.innerHeight,
      visualHeight,
      vv?.offsetTop ?? 0,
    );
    const layoutShrink = Math.max(0, baselineHeight - win.innerHeight);
    const open =
      editable &&
      (overlay >= KEYBOARD_OPEN_THRESHOLD_PX ||
        layoutShrink >= KEYBOARD_OPEN_THRESHOLD_PX ||
        rotatedOpenHeight !== null);
    root.style.setProperty('--keyboard-height', `${overlay}px`);
    root.style.setProperty('--visual-viewport-height', `${Math.round(visualHeight)}px`);
    root.dataset.keyboardOpen = open ? 'true' : 'false';

    if (open && !wasOpen) {
      const el = doc.activeElement;
      // Keep the focused form field (journal/check-in/safety/settings)
      // reachable above the keyboard. The chat composer lives in the
      // resized shell, so scrolling the page for it would only yank.
      if (
        el instanceof HTMLElement &&
        !el.closest('.chat-shell') &&
        typeof el.scrollIntoView === 'function'
      ) {
        win.clearTimeout(scrollTimer);
        scrollTimer = win.setTimeout(() => {
          if (doc.activeElement === el) {
            el.scrollIntoView({ block: 'center', behavior: 'auto' });
          }
        }, 60);
      }
    }
    wasOpen = open;
  };

  const onFocusChange = () => win.setTimeout(update, 0);
  update();
  vv?.addEventListener('resize', update);
  vv?.addEventListener('scroll', update);
  win.addEventListener('resize', update);
  win.addEventListener('orientationchange', update);
  doc.addEventListener('focusin', onFocusChange);
  doc.addEventListener('focusout', onFocusChange);
  return () => {
    win.clearTimeout(scrollTimer);
    vv?.removeEventListener('resize', update);
    vv?.removeEventListener('scroll', update);
    win.removeEventListener('resize', update);
    win.removeEventListener('orientationchange', update);
    doc.removeEventListener('focusin', onFocusChange);
    doc.removeEventListener('focusout', onFocusChange);
    root.style.removeProperty('--keyboard-height');
    root.style.removeProperty('--visual-viewport-height');
    delete root.dataset.keyboardOpen;
  };
}

export function useKeyboardViewport(): void {
  useEffect(() => installKeyboardViewport(), []);
}
