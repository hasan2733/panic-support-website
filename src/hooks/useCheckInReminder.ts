import { useEffect, useRef } from 'react';

/**
 * Opt-in daily check-in reminder. The setting lives only in this browser —
 * no server or tracking is involved.
 */

export interface CheckInReminderSettings {
  enabled: boolean;
  /** Reminder time in 24-hour "HH:MM" format. */
  time: string;
}

const STORAGE_KEY = 'psw_checkin_reminder';
export const DEFAULT_REMINDER: CheckInReminderSettings = {
  enabled: false,
  time: '19:30',
};

/** Event fired whenever the reminder settings change (also across tabs). */
export const REMINDER_CHANGED_EVENT = 'checkin-reminder-changed';

export function readCheckInReminder(): CheckInReminderSettings {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const value = JSON.parse(saved) as Partial<CheckInReminderSettings>;
      const time = /^\d{2}:\d{2}$/.test(value.time ?? '') ? (value.time as string) : DEFAULT_REMINDER.time;
      return { enabled: value.enabled === true, time };
    }
  } catch {
    // Invalid or unavailable local storage falls back to the defaults.
  }
  return { ...DEFAULT_REMINDER };
}

export function saveCheckInReminder(settings: CheckInReminderSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage unavailable (e.g. private mode) — the reminder just won't persist.
  }
  window.dispatchEvent(new Event(REMINDER_CHANGED_EVENT));
}

/** Milliseconds until the next occurrence of "HH:MM" (today or tomorrow). */
export function msUntilNext(hhmm: string, now: Date = new Date()): number {
  const [hours, minutes] = hhmm.split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 0;
  const target = new Date(now);
  target.setHours(hours, minutes, 0, 0);
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }
  return target.getTime() - now.getTime();
}

/**
 * Schedules the reminder while it is enabled and re-arms for the next day
 * after each fire. `onRemind` is only called while the page is hidden —
 * someone actively using the app does not get interrupted.
 */
export function useCheckInReminder(onRemind: () => void): void {
  const onRemindRef = useRef(onRemind);
  onRemindRef.current = onRemind;

  useEffect(() => {
    let timer: number | null = null;

    const clear = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
    };

    const schedule = () => {
      clear();
      const settings = readCheckInReminder();
      if (!settings.enabled) return;
      const delay = msUntilNext(settings.time);
      if (delay <= 0) return;
      timer = window.setTimeout(() => {
        if (document.hidden) {
          onRemindRef.current();
        }
        schedule(); // re-arm for the next scheduled time
      }, delay);
    };

    schedule();
    window.addEventListener(REMINDER_CHANGED_EVENT, schedule);
    return () => {
      clear();
      window.removeEventListener(REMINDER_CHANGED_EVENT, schedule);
    };
  }, []);
}
