import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BREATHING_ANNOUNCE_KEY,
  COMFORT_PREFS_CHANGED_EVENT,
  setBreathingAnnounce,
} from '../lib/comfortPrefs';
import { useBreathingAnnounce } from './useBreathingAnnounce';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useBreathingAnnounce (#827)', () => {
  it('defaults to opt-in off and reads stored on/off values', () => {
    const first = renderHook(() => useBreathingAnnounce());
    expect(first.result.current).toBe(false);
    first.unmount();

    localStorage.setItem(BREATHING_ANNOUNCE_KEY, '1');
    const on = renderHook(() => useBreathingAnnounce());
    expect(on.result.current).toBe(true);
    on.unmount();

    localStorage.setItem(BREATHING_ANNOUNCE_KEY, '0');
    const off = renderHook(() => useBreathingAnnounce());
    expect(off.result.current).toBe(false);
  });

  it('syncs a same-tab comfort preference event', () => {
    const { result } = renderHook(() => useBreathingAnnounce());
    expect(result.current).toBe(false);
    act(() => setBreathingAnnounce(true));
    expect(result.current).toBe(true);
    act(() => setBreathingAnnounce(false));
    expect(result.current).toBe(false);
  });

  it('syncs a cross-tab storage event', () => {
    const { result } = renderHook(() => useBreathingAnnounce());
    localStorage.setItem(BREATHING_ANNOUNCE_KEY, '1');
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: BREATHING_ANNOUNCE_KEY,
          newValue: '1',
        }),
      );
    });
    expect(result.current).toBe(true);
  });

  it('removes both listeners on unmount', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const { unmount } = renderHook(() => useBreathingAnnounce());
    const added = add.mock.calls.filter(
      ([type]) => type === COMFORT_PREFS_CHANGED_EVENT || type === 'storage',
    );
    expect(added.map(([type]) => type).sort()).toEqual(
      [COMFORT_PREFS_CHANGED_EVENT, 'storage'].sort(),
    );
    unmount();
    for (const [type, handler] of added) {
      expect(remove).toHaveBeenCalledWith(type, handler);
    }
  });
});
