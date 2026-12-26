/**
 * Routine reminder firing. Local-only, like the check-in reminder:
 * checks while the app is open (every 30s and on storage/scope
 * changes), fires each due occurrence once per tab session.
 *
 * - Tab hidden + Notification permission granted → system notification.
 * - Tab visible → in-app banner via `onDue` (App renders it).
 * - Tab hidden without permission → nothing fires; the occurrence
 *   still shows as due/missed in the Routine screen, and the .ics
 *   calendar export is the reliable path (copy says so plainly).
 */
import { useEffect, useRef } from 'react';
import { DATA_SCOPE_CHANGED_EVENT } from '../lib/dataStores';
import {
  ROUTINE_CHANGED_EVENT,
  dueOccurrences,
  readRoutineItems,
  readRoutineLog,
  routineItemsStorageKey,
  routineLogStorageKey,
  type RoutineOccurrence,
} from '../lib/routine';

export interface RoutineDueEvent {
  occurrence: RoutineOccurrence;
  /** True when a system notification was shown instead of the banner. */
  notified: boolean;
}

export function useRoutineReminders(
  active: boolean,
  onDue: (event: RoutineDueEvent) => void,
  notify: (occurrence: RoutineOccurrence) => boolean,
) {
  const onDueRef = useRef(onDue);
  onDueRef.current = onDue;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  // Occurrences already fired in this tab, keyed with their snooze
  // end so a snoozed occurrence can fire again when it comes due.
  const firedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!active) return;

    const check = () => {
      const now = new Date();
      const items = readRoutineItems();
      if (items.length === 0) return;
      const log = readRoutineLog();
      for (const occurrence of dueOccurrences(items, log, now)) {
        const entry = log.find(
          (e) =>
            e.itemId === occurrence.itemId &&
            e.scheduledFor === occurrence.scheduledFor,
        );
        const fireKey = `${occurrence.itemId}|${occurrence.scheduledFor}|${entry?.snoozedUntil ?? ''}`;
        if (firedRef.current.has(fireKey)) continue;
        const notified = document.hidden
          ? notifyRef.current(occurrence)
          : false;
        // Hidden without notification permission: nothing fires now,
        // and the occurrence is not marked fired, so returning to the
        // tab inside the due window still shows the banner.
        if (document.hidden && !notified) continue;
        firedRef.current.add(fireKey);
        onDueRef.current({ occurrence, notified });
      }
    };

    check();
    const interval = window.setInterval(check, 30_000);
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === routineItemsStorageKey() ||
        event.key === routineLogStorageKey()
      ) {
        check();
      }
    };
    const onVisible = () => {
      if (!document.hidden) check();
    };
    window.addEventListener(ROUTINE_CHANGED_EVENT, check);
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, check);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener(ROUTINE_CHANGED_EVENT, check);
      window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, check);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [active]);
}
