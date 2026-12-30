/**
 * Reminder settings + timezone math (blueprint F29/F37/F38).
 *
 * Pure helpers shared by the check-in reminder, routine/medicine
 * reminders and their settings UI. Everything is local: no server,
 * no delivery claims — a browser notification fires only from an
 * open tab / installed app, and the copy says so.
 *
 * Privacy default (F37): notifications are discreet unless the user
 * turns that off — the lock-screen text carries no medicine name,
 * note, episode, location, or the words Panic/Medication/Mental
 * Health. Detail lives inside the app, after sign-in where the
 * data is account-scoped. The device OS still decides lock-screen
 * preview; the settings copy states that limit plainly.
 */

export interface QuietHours {
  /** "HH:MM" local wall-clock in the reminder's timezone. */
  start: string;
  end: string;
}

export interface CheckInReminderSettings {
  enabled: boolean;
  /** "HH:MM" wall-clock in `timeZone`. */
  time: string;
  /** Weekdays 0 (Sun) – 6 (Sat). Empty = every day. */
  days: number[];
  /** Skip silently inside this window; null = no quiet hours. */
  quietHours: QuietHours | null;
  /** ISO instant; reminders pause until then. Null = not paused. */
  pausedUntil: string | null;
  /** Generic lock-screen text (F37). Default on. */
  discreet: boolean;
  /** IANA timezone the wall-clock time is interpreted in. */
  timeZone: string;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isValidReminderTime = (t: unknown): t is string =>
  typeof t === 'string' && TIME_RE.test(t);

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > 64) return false;
  try {
    Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const DEFAULT_CHECKIN_REMINDER: CheckInReminderSettings = {
  enabled: false,
  time: '19:30',
  days: [],
  quietHours: null,
  pausedUntil: null,
  discreet: true,
  timeZone: deviceTimeZone(),
};

/**
 * Validate + migrate stored settings. v1 records were {enabled, time};
 * they gain the v2 defaults (every day, no quiet hours, discreet,
 * device timezone). An invalid time falls back to OFF — never invent
 * an armed 19:30 the user did not choose.
 */
export function sanitizeCheckInReminder(
  input: unknown,
): CheckInReminderSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ...DEFAULT_CHECKIN_REMINDER, timeZone: deviceTimeZone() };
  }
  const raw = input as Record<string, unknown>;
  if (!isValidReminderTime(raw.time)) {
    return { ...DEFAULT_CHECKIN_REMINDER, timeZone: deviceTimeZone() };
  }
  let days: number[] = [];
  if (Array.isArray(raw.days)) {
    days = [
      ...new Set(
        raw.days.filter(
          (d): d is number =>
            typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6,
        ),
      ),
    ].sort((a, b) => a - b);
    if (days.length === 7) days = [];
  }
  let quietHours: QuietHours | null = null;
  const q = raw.quietHours as Record<string, unknown> | null | undefined;
  if (
    q &&
    typeof q === 'object' &&
    isValidReminderTime(q.start) &&
    isValidReminderTime(q.end) &&
    q.start !== q.end
  ) {
    quietHours = { start: q.start, end: q.end };
  }
  const pausedUntil =
    typeof raw.pausedUntil === 'string' &&
    !Number.isNaN(Date.parse(raw.pausedUntil))
      ? raw.pausedUntil
      : null;
  return {
    enabled: raw.enabled === true,
    time: raw.time,
    days,
    quietHours,
    pausedUntil,
    discreet: raw.discreet !== false,
    timeZone: isValidTimeZone(raw.timeZone) ? raw.timeZone : deviceTimeZone(),
  };
}

/* ------------------------------------------------------------------ */
/* Timezone wall-clock math                                            */
/* ------------------------------------------------------------------ */

const pad = (n: number) => String(n).padStart(2, '0');

/** Weekday (0 Sun – 6 Sat) of a "YYYY-MM-DD" calendar date. */
export function weekdayOfDateKey(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days, 12));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** Calendar date ("YYYY-MM-DD") an instant falls on in `timeZone`. */
export function dateKeyInZone(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Offset (zone wall clock minus UTC) in ms at an instant. */
function zoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') % 24,
    get('minute'),
    get('second'),
  );
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * Instant of a wall-clock date+time in an IANA zone. A wall time in
 * a DST spring-forward gap resolves to the first valid instant
 * after the gap (the reminder fires a little late, never invalid);
 * an ambiguous fall-back time resolves to one of its two instants.
 */
export function zonedWallToUtc(
  dateKey: string,
  time: string,
  timeZone: string,
): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let utc = guess - zoneOffsetMs(new Date(guess), timeZone);
  const seen = new Set<number>([utc]);
  for (let i = 0; i < 4; i += 1) {
    // Wall clock of the candidate, expressed as a UTC timestamp, so
    // the difference to the desired wall time is a plain subtraction.
    const wallAsUtc = utc + zoneOffsetMs(new Date(utc), timeZone);
    const diff = guess - wallAsUtc;
    if (diff === 0) return new Date(utc);
    const next = utc + diff;
    if (seen.has(next)) {
      // DST spring-forward gap: the desired wall time does not
      // exist and iteration oscillates across the gap. Resolve to
      // the first instant after it (fires a little late, never
      // early and never invalid).
      return new Date(Math.max(utc, next));
    }
    seen.add(next);
    utc = next;
  }
  return new Date(utc);
}

/* ------------------------------------------------------------------ */
/* Check-in schedule (F29)                                             */
/* ------------------------------------------------------------------ */

/** True when "HH:MM" falls inside quiet hours (may wrap midnight). */
export function inQuietHours(time: string, quiet: QuietHours | null): boolean {
  if (!quiet || !isValidReminderTime(time)) return false;
  if (quiet.start < quiet.end) return time >= quiet.start && time < quiet.end;
  return time >= quiet.start || time < quiet.end;
}

/**
 * Next instant the check-in reminder should fire, or null when off.
 * Days, quiet hours (skip that day silently — no guilt, no catch-up
 * nag), pause-until and the stored timezone are all honoured.
 */
export function nextCheckInFire(
  settings: CheckInReminderSettings,
  now: Date = new Date(),
): Date | null {
  if (!settings.enabled || !isValidReminderTime(settings.time)) return null;
  if (inQuietHours(settings.time, settings.quietHours)) {
    // The chosen time itself is inside quiet hours: it can never
    // fire. Return null so the UI can say so instead of arming a
    // timer that silently never rings.
    return null;
  }
  const pausedUntil = settings.pausedUntil
    ? Date.parse(settings.pausedUntil)
    : 0;
  const startKey = dateKeyInZone(now, settings.timeZone);
  for (let offset = 0; offset <= 370; offset += 1) {
    const dateKey = addDaysToDateKey(startKey, offset);
    if (
      settings.days.length > 0 &&
      !settings.days.includes(weekdayOfDateKey(dateKey))
    ) {
      continue;
    }
    const candidate = zonedWallToUtc(dateKey, settings.time, settings.timeZone);
    if (candidate.getTime() <= now.getTime()) continue;
    if (candidate.getTime() <= pausedUntil) continue;
    return candidate;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Notification text (F37)                                             */
/* ------------------------------------------------------------------ */

export type ReminderKind = 'checkin' | 'routine';

export interface ReminderNotificationText {
  title: string;
  body: string;
}

/**
 * Lock-screen text. Discreet mode is fully generic for both kinds.
 * Even non-discreet routine text never carries the item name/note —
 * detail stays inside the app. No streak, guilt or urgency language.
 */
export function buildReminderNotification(
  kind: ReminderKind,
  discreet: boolean,
  language: 'en' | 'bn',
): ReminderNotificationText {
  const bn = language === 'bn';
  if (discreet) {
    return {
      title: bn ? 'রিমাইন্ডার' : 'Reminder',
      body: bn
        ? 'আপনার একটি রিমাইন্ডার আছে। খুলতে ট্যাপ করুন।'
        : 'You have a reminder. Tap to open.',
    };
  }
  if (kind === 'checkin') {
    return {
      title: bn ? 'একটি হালকা চেক-ইন' : 'A gentle check-in',
      body: bn
        ? 'এখন কেমন অনুভব করছেন? আপনার শান্ত জায়গা খুলতে ট্যাপ করুন।'
        : 'How are you feeling right now? Tap to open your calm space.',
    };
  }
  return {
    title: bn ? 'রিমাইন্ডার' : 'Reminder',
    body: bn
      ? 'একটি রুটিন রিমাইন্ডারের সময় হয়েছে। খুলতে ট্যাপ করুন।'
      : 'A routine reminder is due. Tap to open.',
  };
}

/** Words that must never appear in a discreet payload (test/audit). */
export const DISCREET_FORBIDDEN_WORDS = [
  'panic',
  'medication',
  'medicine',
  'mental health',
  'episode',
  'check-in',
  'checkin',
  'ওষুধ',
  'প্যানিক',
  'মানসিক',
  'চেক-ইন',
] as const;

export function isDiscreetPayloadSafe(
  text: ReminderNotificationText,
  sensitiveValues: string[] = [],
): boolean {
  const haystack = `${text.title}\n${text.body}`.toLowerCase();
  if (DISCREET_FORBIDDEN_WORDS.some((w) => haystack.includes(w))) return false;
  return sensitiveValues.every(
    (value) => !value.trim() || !haystack.includes(value.trim().toLowerCase()),
  );
}
