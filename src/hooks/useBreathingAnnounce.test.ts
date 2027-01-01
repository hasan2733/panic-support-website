import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BREATHING_ANNOUNCE_KEY,
  COMFORT_PREFS_CHANGED_EVENT,
} from '../lib/comfortPrefs';
import { useBreathingAnnounce } from './useBreathingAnnounce';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('useBreathingAnnounce (#827)', () => {
  it.each([
    ['no stored preference', undefined, false],
    ['stored off', '0', false],
    ['stored on', '1', true],
  ] as const)(
    'starts %s with the expected opt-in value',
    (_label, stored, expected) => {
      if (stored) localStorage.setItem(BREATHING_ANNOUNCE_KEY, stored);
      const { result } = renderHook(() => useBreathingAnnounce());
      expect(result.current).toBe(expected);
    },
  );

  it('syncs when the same tab changes comfort preferences', () => {
    const { result } = renderHook(() => useBreathingAnnounce());
    expect(result.current).toBe(false);

    act(() => {
      localStorage.setItem(BREATHING_ANNOUNCE_KEY, '1');
      window.dispatchEvent(new Event(COMFORT_PREFS_CHANGED_EVENT));
    });
    expect(result.current).toBe(true);

    act(() => {
      localStorage.setItem(BREATHING_ANNOUNCE_KEY, '0');
      window.dispatchEvent(new Event(COMFORT_PREFS_CHANGED_EVENT));
    });
    expect(result.current).toBe(false);
  });

  it('syncs when another tab updates localStorage', () => {
    const { result } = renderHook(() => useBreathingAnnounce());
    expect(result.current).toBe(false);

    act(() => {
      localStorage.setItem(BREATHING_ANNOUNCE_KEY, '1');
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
