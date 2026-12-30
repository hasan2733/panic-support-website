/**
 * Opt-in calm check-in reminder (blueprint F29). Local-only: settings
 * live in localStorage (account-scoped; guest scope keeps the
 * historical key), the notification fires from an open tab, and
 * nothing is sent to a server. Chosen days, quiet hours (skip
 * silently), pause-until, discreet lock-screen text (F37) and a
 * stored IANA timezone are honoured. An invalid stored time never
 * silently re-arms the 19:30 default. Missing a reminder does
 * nothing — no streak, guilt or catch-up language anywhere.
 */
import { useEffect, useRef } from 'react';
import {
  DATA_SCOPE_CHANGED_EVENT,
  getActiveDataScope,
  scopedKey,
  type DataScope,
} from '../lib/dataStores';
import { CONSENT_CHANGED_EVENT, isConsentGranted } from '../lib/consent';
import {
  DEFAULT_CHECKIN_REMINDER,
  isValidReminderTime,
  nextCheckInFire,
  sanitizeCheckInReminder,
  type CheckInReminderSettings,
} from '../lib/reminderSettings';

export type { CheckInReminderSettings } from '../lib/reminderSettings';
export { isValidReminderTime } from '../lib/reminderSettings';

export const REMINDER_STORAGE_KEY = 'psw_checkin_reminder';

/** Account-scoped key; the guest scope keeps the historical key. */
export const reminderStorageKey = (scope: DataScope = getActiveDataScope()) =>
  scopedKey(REMINDER_STORAGE_KEY, scope);
export const REMINDER_CHANGED_EVENT = 'psw-checkin-reminder-changed';
export const DEFAULT_REMINDER: CheckInReminderSettings = {
  ...DEFAULT_CHECKIN_REMINDER,
};

export function readCheckInReminder(
  scope: DataScope = getActiveDataScope(),
): CheckInReminderSettings {
  try {
    const saved = localStorage.getItem(reminderStorageKey(scope));
    if (saved) return sanitizeCheckInReminder(JSON.parse(saved) as unknown);
  } catch {
    /* fall through to defaults */
  }
  return sanitizeCheckInReminder(null);
}

export function saveCheckInReminder(
  settings: CheckInReminderSettings,
  scope: DataScope = getActiveDataScope(),
): void {
  const safe = isValidReminderTime(settings.time)
    ? sanitizeCheckInReminder(settings)
    : sanitizeCheckInReminder(null);
  try {
    localStorage.setItem(reminderStorageKey(scope), JSON.stringify(safe));
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(REMINDER_CHANGED_EVENT));
}

/** Milliseconds until the next daily slot (legacy helper, device zone). */
export function msUntilNext(hhmm: string, now = new Date()): number {
  if (!isValidReminderTime(hhmm)) return 0;
  const [h, m] = hhmm.split(':').map(Number);
  const next = new Date(now);
  next.setHours(h, m, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next.getTime() - now.getTime();
}

/**
 * Arm the reminder while `active` (signed in or guest). Fires only
 * when the page is hidden; the callback receives the settings so
 * the notification can honour discreet mode.
 */
export function useCheckInReminder(
  active: boolean,
  onRemind: (settings: CheckInReminderSettings) => void,
) {
  const onRemindRef = useRef(onRemind);
  onRemindRef.current = onRemind;

  useEffect(() => {
    if (!active) return;
    let timer: number | undefined;
    const clear = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = undefined;
    };
    const schedule = () => {
      clear();
      const settings = readCheckInReminder();
      // Consent withdrawal (F24) stops reminder notifications;
      // the schedule itself stays saved.
      if (!isConsentGranted('reminders')) return;
      const fireAt = nextCheckInFire(settings);
      if (!fireAt) return;
      // Cap the timer and re-arm: setTimeout overflows past ~24.8
      // days, and a paused/weekly schedule can legitimately be
      // further out than one timer should span.
      const delay = Math.min(fireAt.getTime() - Date.now(), 6 * 60 * 60_000);
      timer = window.setTimeout(
        () => {
          if (Date.now() >= fireAt.getTime() - 1000) {
            if (document.hidden) onRemindRef.current(readCheckInReminder());
          }
          schedule();
        },
        Math.max(delay, 0),
      );
    };
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === REMINDER_STORAGE_KEY ||
        event.key === reminderStorageKey()
      ) {
        schedule();
      }
    };
    schedule();
    window.addEventListener(REMINDER_CHANGED_EVENT, schedule);
    window.addEventListener(CONSENT_CHANGED_EVENT, schedule);
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, schedule);
    window.addEventListener('storage', onStorage);
    return () => {
      clear();
      window.removeEventListener(REMINDER_CHANGED_EVENT, schedule);
      window.removeEventListener(CONSENT_CHANGED_EVENT, schedule);
      window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, schedule);
      window.removeEventListener('storage', onStorage);
    };
  }, [active]);
}
