/**
 * Calm screen transitions with the View Transitions API (styles in index.css).
 *
 * Only the main content is captured, and only while a transition runs, so the
 * navigation and its Panic and Reach out buttons stay live and tappable.
 * Browsers without the API, and people who prefer reduced motion, get an
 * instant switch.
 */
import { flushSync } from 'react-dom';
import { prefersReducedMotion } from './chatScroll';

const ACTIVE_CLASS = 'screen-transition';

let active: ViewTransition | null = null;

export function runScreenTransition(update: () => void): void {
  if (
    typeof document.startViewTransition !== 'function' ||
    prefersReducedMotion()
  ) {
    update();
    return;
  }
  const root = document.documentElement;
  root.classList.add(ACTIVE_CLASS);
  // flushSync: the new screen must be in the DOM when the callback returns.
  const transition = document.startViewTransition(() => flushSync(update));
  active = transition;
  // `ready` rejects when a transition is skipped; that is not a failure.
  transition.ready.catch(() => undefined);
  const done = () => {
    if (active !== transition) return;
    active = null;
    root.classList.remove(ACTIVE_CLASS);
  };
  transition.finished.then(done, done);
}

/**
 * Ends a running transition at once. The transition layer is drawn above the
 * whole page, so an urgent overlay must not open underneath it.
 */
export function skipScreenTransition(): void {
  active?.skipTransition();
}
