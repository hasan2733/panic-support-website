import { act, renderHook } from '@testing-library/react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import { useRoutineReminders } from './useRoutineReminders';
import { useRoutineDueCount } from './useRoutineDueCount';
import { clearRoutineCache, logOccurrence, upsertRoutineItem } from '../lib/routine';
import { __resetActiveDataScopeForTests } from '../lib/dataStores';

const setHidden = (hidden: boolean) =>
  Object.defineProperty(document, 'hidden', {
    value: hidden,
    configurable: true,
  });

describe('useRoutineReminders', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    clearRoutineCache(null);
    __resetActiveDataScopeForTests();
    vi.useFakeTimers();
    // Monday 2026-12-28 08:05 local — 08:00 dose is due.
    vi.setSystemTime(new Date('2026-12-28T08:05:00'));
    setHidden(false);
  });
  afterEach(() => {
    vi.useRealTimers();
    setHidden(false);
  });

  it('fires the in-app banner once when visible and due', () => {
    upsertRoutineItem({ name: 'Tablet', type: 'medicine', times: ['08:00'] });
    const onDue = vi.fn();
    const notify = vi.fn(() => true);
    renderHook(() => useRoutineReminders(true, onDue, notify));
    expect(onDue).toHaveBeenCalledTimes(1);
    expect(onDue.mock.calls[0][0].notified).toBe(false);
    expect(notify).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(90_000);
    });
    expect(onDue).toHaveBeenCalledTimes(1); // no duplicate firing
  });

  it('uses a system notification when hidden; silent without permission until visible', () => {
    upsertRoutineItem({ name: 'Tablet', type: 'medicine', times: ['08:00'] });
    setHidden(true);
    const onDue = vi.fn();
    const notify = vi.fn(() => false); // permission not granted
    renderHook(() => useRoutineReminders(true, onDue, notify));
    expect(notify).toHaveBeenCalled();
    expect(onDue).not.toHaveBeenCalled();

    // Returning to the tab inside the due window shows the banner.
    setHidden(false);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(onDue).toHaveBeenCalledTimes(1);
  });

  it('does not fire for taken or disabled items', () => {
    const item = upsertRoutineItem({
      name: 'Tablet',
      type: 'medicine',
      times: ['08:00'],
    })!;
    logOccurrence(item.id, '2026-12-28T08:00', 'taken');
    upsertRoutineItem({
      name: 'Off',
      type: 'routine',
      times: ['08:00'],
      enabled: false,
    });
    const onDue = vi.fn();
    renderHook(() =>
      useRoutineReminders(
        true,
        onDue,
        vi.fn(() => true),
      ),
    );
    expect(onDue).not.toHaveBeenCalled();
  });

  it('useRoutineDueCount tracks due state for a future header bell', () => {
    const item = upsertRoutineItem({
      name: 'Tablet',
      type: 'medicine',
      times: ['08:00'],
    })!;
    const { result } = renderHook(() => useRoutineDueCount(true));
    expect(result.current).toBe(1);
    act(() => {
      logOccurrence(item.id, '2026-12-28T08:00', 'taken');
    });
    expect(result.current).toBe(0);
  });
});
