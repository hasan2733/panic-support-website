import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeOverlayKeyboardHeight,
  installKeyboardViewport,
  isEditableTarget,
} from './useKeyboardViewport';

describe('computeOverlayKeyboardHeight', () => {
  it('is the iOS overlay height', () => {
    expect(computeOverlayKeyboardHeight(800, 460, 0)).toBe(340);
    expect(computeOverlayKeyboardHeight(800, 460, 40)).toBe(300);
  });
  it('is ~0 when the layout viewport already resized (Android)', () => {
    expect(computeOverlayKeyboardHeight(460, 460, 0)).toBe(0);
    expect(computeOverlayKeyboardHeight(460, 470, 0)).toBe(0);
  });
});

describe('isEditableTarget', () => {
  it('accepts text fields, rejects buttons/checkboxes', () => {
    const input = document.createElement('input');
    const area = document.createElement('textarea');
    const check = document.createElement('input');
    check.type = 'checkbox';
    expect(isEditableTarget(input)).toBe(true);
    expect(isEditableTarget(area)).toBe(true);
    expect(isEditableTarget(check)).toBe(false);
    expect(isEditableTarget(document.createElement('button'))).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});

describe('installKeyboardViewport', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    document.documentElement.removeAttribute('data-keyboard-open');
    document.documentElement.style.removeProperty('--keyboard-height');
    vi.restoreAllMocks();
  });

  function mockViewport(height: { value: number }) {
    const listeners = new Map<string, () => void>();
    const vv = {
      get height() { return height.value; },
      offsetTop: 0,
      addEventListener: (t: string, fn: () => void) => listeners.set(t, fn),
      removeEventListener: (t: string) => listeners.delete(t),
    };
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
    return () => listeners.get('resize')?.();
  }

  it('sets vars + data attr while typing and restores on close', async () => {
    vi.useFakeTimers();
    const height = { value: 800 };
    const fireResize = mockViewport(height);
    const area = document.createElement('textarea');
    area.scrollIntoView = vi.fn();
    document.body.appendChild(area);
    const cleanup = installKeyboardViewport();
    expect(document.documentElement.dataset.keyboardOpen).toBe('false');

    area.focus();
    height.value = 460; // iOS keyboard overlays 340px
    fireResize();
    expect(document.documentElement.dataset.keyboardOpen).toBe('true');
    expect(document.documentElement.style.getPropertyValue('--keyboard-height')).toBe('340px');
    expect(document.documentElement.style.getPropertyValue('--visual-viewport-height')).toBe('460px');
    vi.advanceTimersByTime(100);
    expect(area.scrollIntoView).toHaveBeenCalled();

    height.value = 800; // keyboard closes
    fireResize();
    expect(document.documentElement.dataset.keyboardOpen).toBe('false');
    expect(document.documentElement.style.getPropertyValue('--keyboard-height')).toBe('0px');

    cleanup();
    expect(document.documentElement.dataset.keyboardOpen).toBeUndefined();
    vi.useRealTimers();
  });

  it('re-baselines after rotation so a closed keyboard never stays sticky', () => {
    const height = { value: 800 };
    mockViewport(height);
    const input = document.createElement('input');
    document.body.appendChild(input);
    const cleanup = installKeyboardViewport();
    input.focus();
    // Android: both viewports shrink while the keyboard is open.
    Object.defineProperty(window, 'innerHeight', { value: 460, configurable: true });
    height.value = 460;
    window.dispatchEvent(new Event('resize'));
    expect(document.documentElement.dataset.keyboardOpen).toBe('true');
    // Keyboard closes first (viewport grows back), then rotate.
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    height.value = 800;
    window.dispatchEvent(new Event('resize'));
    expect(document.documentElement.dataset.keyboardOpen).toBe('false');
    Object.defineProperty(window, 'innerWidth', { value: 844, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 390, configurable: true });
    height.value = 390;
    window.dispatchEvent(new Event('orientationchange'));
    window.dispatchEvent(new Event('resize'));
    expect(document.documentElement.dataset.keyboardOpen).toBe('false');
    expect(document.documentElement.style.getPropertyValue('--visual-viewport-height')).toBe('390px');
    cleanup();
  });

  it('stays open when rotating with the Android keyboard up (#558)', () => {
    const height = { value: 800 };
    mockViewport(height);
    const input = document.createElement('input');
    document.body.appendChild(input);
    const cleanup = installKeyboardViewport();
    input.focus();
    // Portrait, keyboard open: layout viewport shrinks to 460.
    Object.defineProperty(window, 'innerHeight', { value: 460, configurable: true });
    height.value = 460;
    window.dispatchEvent(new Event('resize'));
    expect(document.documentElement.dataset.keyboardOpen).toBe('true');
    // Rotate to landscape, keyboard still open: 844x200. The old
    // portrait baseline must not make this read as "closed".
    Object.defineProperty(window, 'innerWidth', { value: 844, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 200, configurable: true });
    height.value = 200;
    window.dispatchEvent(new Event('orientationchange'));
    window.dispatchEvent(new Event('resize'));
    expect(document.documentElement.dataset.keyboardOpen).toBe('true');
    expect(document.documentElement.style.getPropertyValue('--keyboard-height')).toBe('0px');
    // Keyboard closes in landscape: viewport grows back to 390.
    Object.defineProperty(window, 'innerHeight', { value: 390, configurable: true });
    height.value = 390;
    window.dispatchEvent(new Event('resize'));
    expect(document.documentElement.dataset.keyboardOpen).toBe('false');
    cleanup();
  });

  it('detects Android layout-viewport shrink without overlay height', () => {
    const height = { value: 800 };
    mockViewport(height);
    const input = document.createElement('input');
    document.body.appendChild(input);
    const cleanup = installKeyboardViewport();
    input.focus();
    // resizes-content: layout + visual viewport both shrink to 460.
    Object.defineProperty(window, 'innerHeight', { value: 460, configurable: true });
    height.value = 460;
    window.dispatchEvent(new Event('resize'));
    expect(document.documentElement.dataset.keyboardOpen).toBe('true');
    expect(document.documentElement.style.getPropertyValue('--keyboard-height')).toBe('0px');
    cleanup();
  });
});
