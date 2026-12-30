import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_REMINDER,
  msUntilNext,
  readCheckInReminder,
  saveCheckInReminder,
  useCheckInReminder,
  REMINDER_STORAGE_KEY,
} from './useCheckInReminder';

describe('check-in reminder settings', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.useRealTimers());

  it('never arms the default time from an invalid stored value', () => {
    localStorage.setItem(
      REMINDER_STORAGE_KEY,
      JSON.stringify({ enabled: true, time: '' }),
    );
    expect(readCheckInReminder()).toEqual({
      ...DEFAULT_REMINDER,
      enabled: false,
      time: '19:30',
    });
    saveCheckInReminder({ ...DEFAULT_REMINDER, enabled: true, time: '99:99' });
    expect(readCheckInReminder().enabled).toBe(false);
  });
  it('round-trips a valid time and computes the next slot', () => {
    saveCheckInReminder({ ...DEFAULT_REMINDER, enabled: true, time: '07:15' });
    expect(readCheckInReminder()).toEqual({
      ...DEFAULT_REMINDER,
      enabled: true,
      time: '07:15',
    });
    const now = new Date('2026-12-12T07:00:00');
    expect(msUntilNext('07:15', now)).toBe(15 * 60_000);
    expect(msUntilNext('06:00', now)).toBe(23 * 3_600_000);
    expect(msUntilNext('', now)).toBe(0);
    expect(msUntilNext('99:99', now)).toBe(0);
  });
  it('cross-tab off disarms the timer (held PR #94 regression)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T19:29:00'));
    Object.defineProperty(document, 'hidden', {
      value: true,
      configurable: true,
    });
    saveCheckInReminder({ ...DEFAULT_REMINDER, enabled: true, time: '19:30' });
    const onRemind = vi.fn();
    renderHook(() => useCheckInReminder(true, onRemind));
    // Other tab turns it off: storage updates first, then the event arrives.
    localStorage.setItem(
      REMINDER_STORAGE_KEY,
      JSON.stringify({ enabled: false, time: '19:30' }),
    );
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: REMINDER_STORAGE_KEY }),
      );
    });
    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    expect(onRemind).not.toHaveBeenCalled();
  });
  it('fires once when hidden at the set time', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T19:29:00'));
    Object.defineProperty(document, 'hidden', {
      value: true,
      configurable: true,
    });
    saveCheckInReminder({ ...DEFAULT_REMINDER, enabled: true, time: '19:30' });
    const onRemind = vi.fn();
    renderHook(() => useCheckInReminder(true, onRemind));
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(onRemind).toHaveBeenCalledTimes(1);
  });
});
