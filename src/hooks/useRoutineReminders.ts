/**
 * Routine reminder firing, like the check-in reminder:
 * checks while the app is open (every 30s and on storage/scope
 * changes), persists fired keys per account scope so reloads,
 * reconnects, and clock jumps never duplicate-fire, detects timezone
 * travel / device clock jumps, and emits one calm missed-reminder
 * catch-up summary instead of a burst.
 *
 * - Tab hidden + Notification permission granted → system notification.
 * - Tab visible → in-app banner via `onDue` (App renders it).
 * - Tab hidden without permission → nothing fires; returning to the
 *   tab inside the due window shows the in-app banner, and the .ics
 *   calendar export is the reliable path when closed.
 */
import { useEffect, useRef } from 'react';
import {
  DATA_SCOPE_CHANGED_EVENT,
  getActiveDataScope,
  scopeName,
} from '../lib/dataStores';
import { isConsentGranted } from '../lib/consent';
import {
  ROUTINE_CHANGED_EVENT,
  dueOccurrences,
  dueState,
  occurrencesForDate,
  readRoutineItems,
  readRoutineLog,
  routineItemsStorageKey,
  routineJobId,
  routineLogStorageKey,
  type RoutineOccurrence,
} from '../lib/routine';
import {
  buildMissedCatchUp,
  currentTimeZone,
  detectClockOrZoneShift,
  hasFiredOccurrence,
  markOccurrenceFired,
  readClockState,
  writeClockState,
  type ClockShiftReport,
  type MissedCatchUpSummary,
} from '../lib/routineSchedule';

export interface RoutineDueEvent {
  occurrence: RoutineOccurrence;
  /** True when a system notification was shown instead of the banner. */
  notified: boolean;
  /** Present when a device clock jump or timezone change was detected. */
  clockShift?: ClockShiftReport;
}

export function useRoutineReminders(
  active: boolean,
  onDue: (event: RoutineDueEvent) => void,
  notify: (occurrence: RoutineOccurrence) => boolean,
  onMissedCatchUp?: (summary: MissedCatchUpSummary) => void,
) {
  const onDueRef = useRef(onDue);
  onDueRef.current = onDue;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const onMissedCatchUpRef = useRef(onMissedCatchUp);
  onMissedCatchUpRef.current = onMissedCatchUp;
  // In-memory guard paired with the persisted dedup ledger so rapid
  // double-ticks in the same render cannot fire twice even if storage fails.
  const firedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!active) return;

    const check = () => {
      // Consent withdrawal (F24): no banner/notification fires;
      // schedules stay saved and due items still show in Routine.
      if (!isConsentGranted('reminders')) return;
      const now = new Date();
      const nowMs = now.getTime();
      const scope = getActiveDataScope();
      const nowTz = currentTimeZone();
      const prevClock = readClockState(scope);
      const clockShift = detectClockOrZoneShift(
        prevClock?.lastCheckedAt,
        nowMs,
        prevClock?.lastTimeZone,
        nowTz,
      );
      writeClockState({ lastCheckedAt: nowMs, lastTimeZone: nowTz }, scope);

      const items = readRoutineItems();
      if (items.length === 0) return;
      const log = readRoutineLog();

      for (const occurrence of dueOccurrences(items, log, now)) {
        const entry = log.find(
          (e) =>
            e.itemId === occurrence.itemId &&
            e.scheduledFor === occurrence.scheduledFor,
        );
        // Scope + job identity (includes scheduleVersion): the same
        // occurrence in another scope is a different person's
        // reminder; editing the schedule retires the old job (F38).
        // Persisted ledger survives reloads/clock jumps.
        const fireKey = `${scopeName(scope)}|${routineJobId(occurrence)}|${entry?.snoozedUntil ?? ''}`;
        if (
          firedRef.current.has(fireKey) ||
          hasFiredOccurrence(fireKey, scope, nowMs)
        ) {
          continue;
        }
        const notified = document.hidden
          ? notifyRef.current(occurrence)
          : false;
        // Hidden without notification permission: nothing fires now,
        // and the occurrence is not marked fired, so returning to the
        // tab inside the due window still shows the banner.
        if (document.hidden && !notified) continue;
        firedRef.current.add(fireKey);
        markOccurrenceFired(fireKey, scope, nowMs);
        onDueRef.current({
          occurrence,
          notified,
          ...(clockShift.clockJumped || clockShift.timeZoneChanged
            ? { clockShift }
            : {}),
        });
      }

      if (onMissedCatchUpRef.current) {
        const catchUp = buildMissedCatchUp(
          items,
          log,
          now,
          { occurrencesForDate, dueState },
          scope,
        );
        if (
          catchUp &&
          !firedRef.current.has(catchUp.catchUpKey) &&
          !hasFiredOccurrence(catchUp.catchUpKey, scope, nowMs)
        ) {
          firedRef.current.add(catchUp.catchUpKey);
          markOccurrenceFired(catchUp.catchUpKey, scope, nowMs);
          onMissedCatchUpRef.current(catchUp);
        }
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
