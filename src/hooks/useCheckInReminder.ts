/**
 * Opt-in daily check-in reminder (held PR #94). Local-only: settings live in
 * localStorage, the notification fires from an open tab, and nothing is sent
 * to a server. Cross-tab changes propagate via the storage event; an invalid
 * or cleared time never silently re-arms the 19:30 default.
 */
import { useEffect, useRef } from 'react';
import {
  DATA_SCOPE_CHANGED_EVENT,
  getActiveDataScope,
  scopedKey,
  type DataScope,
} from '../lib/dataStores';

export interface CheckInReminderSettings {
  enabled: boolean;
  time: string;
}

export const REMINDER_STORAGE_KEY = 'psw_checkin_reminder';

/** Account-scoped key; the guest scope keeps the historical key. */
export const reminderStorageKey = (scope: DataScope = getActiveDataScope()) =>
  scopedKey(REMINDER_STORAGE_KEY, scope);
export const REMINDER_CHANGED_EVENT = 'psw-checkin-reminder-changed';
export const DEFAULT_REMINDER: CheckInReminderSettings = {
  enabled: false,
  time: '19:30',
};

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isValidReminderTime = (t: string) => TIME_RE.test(t);

export function readCheckInReminder(
  scope: DataScope = getActiveDataScope(),
): CheckInReminderSettings {
  try {
    const saved = localStorage.getItem(reminderStorageKey(scope));
    if (saved) {
      const value = JSON.parse(saved) as Partial<CheckInReminderSettings>;
      if (typeof value.time === 'string' && isValidReminderTime(value.time)) {
        return { enabled: value.enabled === true, time: value.time };
      }
      // Invalid stored time: fall back to OFF, never invent an armed 19:30.
      return { ...DEFAULT_REMINDER };
    }
  } catch {
    /* fall through to defaults */
  }
  return { ...DEFAULT_REMINDER };
}

export function saveCheckInReminder(
  settings: CheckInReminderSettings,
  scope: DataScope = getActiveDataScope(),
): void {
  const safe = isValidReminderTime(settings.time)
    ? settings
    : { ...DEFAULT_REMINDER };
  try {
    localStorage.setItem(reminderStorageKey(scope), JSON.stringify(safe));
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(REMINDER_CHANGED_EVENT));
}

export function msUntilNext(hhmm: string, now = new Date()): number {
  if (!isValidReminderTime(hhmm)) return 0;
  const [h, m] = hhmm.split(':').map(Number);
  const next = new Date(now);
  next.setHours(h, m, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next.getTime() - now.getTime();
}

/** Arm the reminder while `active` (signed in). Fires only when page hidden. */
export function useCheckInReminder(active: boolean, onRemind: () => void) {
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
      if (!settings.enabled) return;
      timer = window.setTimeout(() => {
        if (document.hidden) onRemindRef.current();
        schedule();
      }, msUntilNext(settings.time));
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
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, schedule);
    window.addEventListener('storage', onStorage);
    return () => {
      clear();
      window.removeEventListener(REMINDER_CHANGED_EVENT, schedule);
      window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, schedule);
      window.removeEventListener('storage', onStorage);
    };
  }, [active]);
}
