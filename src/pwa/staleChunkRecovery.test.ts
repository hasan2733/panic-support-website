import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  installStaleChunkRecovery,
  isChunkLoadError,
  STALE_CHUNK_RELOAD_GUARD_MS,
  STALE_CHUNK_RELOAD_KEY,
} from './staleChunkRecovery';

let dispose: (() => void) | null = null;
afterEach(() => {
  dispose?.();
  dispose = null;
  document.body.innerHTML = '';
  sessionStorage.clear();
});

function setup(startAt = 1_000_000) {
  const reload = vi.fn();
  let clock = startAt;
  dispose = installStaleChunkRecovery({ reload, now: () => clock });
  return { reload, advance: (ms: number) => { clock += ms; } };
}

describe('stale-chunk recovery (#332)', () => {
  it('recognises chunk-load errors only', () => {
    expect(isChunkLoadError(new Error('Failed to fetch dynamically imported module: /assets/x.js'))).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed'))).toBe(true);
    expect(isChunkLoadError(new Error('Network request failed'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it('vite:preloadError reloads once and suppresses the throw', () => {
    const { reload } = setup();
    const event = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(event);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    expect(sessionStorage.getItem(STALE_CHUNK_RELOAD_KEY)).toBe('1000000');
  });

  it('cannot loop: a second failure inside the guard window does not reload', () => {
    const { reload, advance } = setup();
    window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
    advance(5_000);
    const second = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(second);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(second.defaultPrevented).toBe(false); // error boundary takes it
    advance(STALE_CHUNK_RELOAD_GUARD_MS);
    window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('never reloads while a dialog (Panic Mode / crisis) is open', () => {
    const { reload } = setup();
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(dialog);
    const event = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(event);
    expect(reload).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('recovers from a dynamic-import unhandled rejection, ignores others', () => {
    const { reload } = setup();
    const other = new Event('unhandledrejection', { cancelable: true }) as PromiseRejectionEvent;
    Object.defineProperty(other, 'reason', { value: new Error('boom') });
    window.dispatchEvent(other);
    expect(reload).not.toHaveBeenCalled();
    const chunk = new Event('unhandledrejection', { cancelable: true }) as PromiseRejectionEvent;
    Object.defineProperty(chunk, 'reason', {
      value: new Error('Failed to fetch dynamically imported module'),
    });
    window.dispatchEvent(chunk);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(chunk.defaultPrevented).toBe(true);
  });
});
