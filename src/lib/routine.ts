/**
 * Medicine / routine reminders — local-only, on purpose.
 *
 * A medicine list is sensitive health data, so (like the check-in
 * reminder) it never leaves this device: no Firestore collection, no
 * rules change, nothing sent to a server. It is account-scoped in
 * localStorage and registered in lib/dataStores, so export, import,
 * delete-all and logout all cover it. The trade-off is honest in the
 * UI: reminders fire from an open tab / installed PWA only, and the
 * .ics export hands reliable phone reminders to the calendar app.
 *
 * All schedule math is local-time based. Occurrences are built with
 * `new Date(y, m, d, hh, mm)`, so a wall-clock time that falls in a
 * DST gap is shifted by the engine instead of producing an invalid
 * instant (Asia/Dhaka has no DST; this keeps other zones sane).
 */
import {
  DATA_SCOPE_CHANGED_EVENT,
  alwaysScopedKey,
  getActiveDataScope,
  type DataScope,
} from './dataStores';

export type RoutineType = 'medicine' | 'exercise' | 'breathing' | 'routine';
export type RoutineFood = 'before' | 'after' | 'with';

export interface RoutineItem {
  id: string;
  name: string;
  type: RoutineType;
  /** Local wall-clock times, "HH:MM", sorted, de-duplicated. */
  times: string[];
  /** Medicine only; null for other types / unspecified. */
  food: RoutineFood | null;
  /** Weekdays 0 (Sun) – 6 (Sat). Empty = every day. */
  days: number[];
  /** Inclusive local dates "YYYY-MM-DD". */
  startDate?: string;
  endDate?: string;
  note?: string;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface RoutineLogEntry {
  id: string;
  itemId: string;
  /** Local occurrence key "YYYY-MM-DDTHH:MM" (no timezone suffix). */
  scheduledFor: string;
  status: 'taken' | 'skipped';
  /** ISO timestamp of the action. */
  at: string;
  /**
   * Set only on a snooze marker: the occurrence is not resolved yet,
   * it becomes due again at this ISO instant. Marking taken/skipped
   * replaces the marker and clears this field.
   */
  snoozedUntil?: string;
}

export interface RoutineOccurrence {
  item: RoutineItem;
  itemId: string;
  /** Local date "YYYY-MM-DD". */
  date: string;
  /** "HH:MM". */
  time: string;
  scheduledFor: string;
  at: Date;
}

export type DueState = 'upcoming' | 'due' | 'missed' | 'taken' | 'skipped';

/** How long after its time (or snooze end) an occurrence stays "due". */
export const DUE_WINDOW_MINUTES = 60;
export const SNOOZE_MINUTES = 10;
export const MAX_NAME_LENGTH = 80;
export const MAX_NOTE_LENGTH = 200;
export const MAX_TIMES = 6;

export const ROUTINE_ITEMS_KEY = 'psw_routine_items';
export const ROUTINE_LOG_KEY = 'psw_routine_log';
export const ROUTINE_CHANGED_EVENT = 'psw-routine-changed';

export const routineItemsStorageKey = (
  scope: DataScope = getActiveDataScope(),
) => alwaysScopedKey(ROUTINE_ITEMS_KEY, scope);
export const routineLogStorageKey = (scope: DataScope = getActiveDataScope()) =>
  alwaysScopedKey(ROUTINE_LOG_KEY, scope);

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isValidRoutineTime = (t: unknown): t is string =>
  typeof t === 'string' && TIME_RE.test(t);

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return (
    date.getFullYear() === y &&
    date.getMonth() === m - 1 &&
    date.getDate() === d
  );
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Local "YYYY-MM-DD" for a Date (never UTC-shifted). */
export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function occurrenceDate(dateKey: string, time: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0);
}

const TYPES: RoutineType[] = ['medicine', 'exercise', 'breathing', 'routine'];
const FOODS: RoutineFood[] = ['before', 'after', 'with'];

function newId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

/**
 * Validate + normalise an item from the form, storage or an import.
 * Returns null for anything unusable (blank/overlong name, no valid
 * time, bad dates, end before start) instead of guessing.
 */
export function sanitizeRoutineItem(
  input: unknown,
  now: number = Date.now(),
): RoutineItem | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;

  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name || name.length > MAX_NAME_LENGTH) return null;

  const type = TYPES.includes(raw.type as RoutineType)
    ? (raw.type as RoutineType)
    : null;
  if (!type) return null;

  if (!Array.isArray(raw.times)) return null;
  const times = [...new Set(raw.times.filter(isValidRoutineTime))].sort();
  if (times.length === 0 || times.length > MAX_TIMES) return null;
  // A time that was present but malformed rejects the item: silently
  // dropping "25:00" would arm a different schedule than entered.
  if (raw.times.some((t) => !isValidRoutineTime(t))) return null;

  const food =
    type === 'medicine' && FOODS.includes(raw.food as RoutineFood)
      ? (raw.food as RoutineFood)
      : null;

  let days: number[] = [];
  if (raw.days !== undefined) {
    if (!Array.isArray(raw.days)) return null;
    if (
      raw.days.some(
        (d) => typeof d !== 'number' || !Number.isInteger(d) || d < 0 || d > 6,
      )
    ) {
      return null;
    }
    days = [...new Set(raw.days as number[])].sort((a, b) => a - b);
    if (days.length === 7) days = []; // every day = empty, one canonical form
  }

  const startDate =
    raw.startDate === undefined || raw.startDate === ''
      ? undefined
      : raw.startDate;
  const endDate =
    raw.endDate === undefined || raw.endDate === '' ? undefined : raw.endDate;
  if (startDate !== undefined && !isValidDateKey(startDate)) return null;
  if (endDate !== undefined && !isValidDateKey(endDate)) return null;
  if (startDate && endDate && endDate < startDate) return null;

  const note =
    typeof raw.note === 'string'
      ? raw.note.trim().slice(0, MAX_NOTE_LENGTH)
      : '';

  const createdAt =
    typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
      ? raw.createdAt
      : now;
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
      ? raw.updatedAt
      : createdAt;

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
    name,
    type,
    times,
    food,
    days,
    ...(startDate ? { startDate } : {}),
    ...(endDate ? { endDate } : {}),
    ...(note ? { note } : {}),
    enabled: raw.enabled !== false,
    createdAt,
    updatedAt,
  };
}

function sanitizeLogEntry(input: unknown): RoutineLogEntry | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  if (typeof raw.itemId !== 'string' || !raw.itemId) return null;
  if (typeof raw.scheduledFor !== 'string') return null;
  const [date, time] = raw.scheduledFor.split('T');
  if (!isValidDateKey(date) || !isValidRoutineTime(time)) return null;
  if (raw.status !== 'taken' && raw.status !== 'skipped') return null;
  if (typeof raw.at !== 'string' || Number.isNaN(Date.parse(raw.at)))
    return null;
  const snoozedUntil =
    typeof raw.snoozedUntil === 'string' &&
    !Number.isNaN(Date.parse(raw.snoozedUntil))
      ? raw.snoozedUntil
      : undefined;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
    itemId: raw.itemId,
    scheduledFor: raw.scheduledFor,
    status: raw.status,
    at: raw.at,
    ...(snoozedUntil ? { snoozedUntil } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* Storage                                                             */
/* ------------------------------------------------------------------ */

function readArray(key: string): unknown[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeArray(key: string, value: unknown[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
  try {
    window.dispatchEvent(new Event(ROUTINE_CHANGED_EVENT));
  } catch {
    /* non-DOM */
  }
}

export function readRoutineItems(
  scope: DataScope = getActiveDataScope(),
): RoutineItem[] {
  return readArray(routineItemsStorageKey(scope))
    .map((row) => sanitizeRoutineItem(row))
    .filter((item): item is RoutineItem => item !== null);
}

export function writeRoutineItems(
  items: RoutineItem[],
  scope: DataScope = getActiveDataScope(),
): void {
  const clean = items
    .map((item) => sanitizeRoutineItem(item))
    .filter((item): item is RoutineItem => item !== null);
  writeArray(routineItemsStorageKey(scope), clean);
}

export function readRoutineLog(
  scope: DataScope = getActiveDataScope(),
): RoutineLogEntry[] {
  return readArray(routineLogStorageKey(scope))
    .map(sanitizeLogEntry)
    .filter((entry): entry is RoutineLogEntry => entry !== null);
}

export function writeRoutineLog(
  log: RoutineLogEntry[],
  scope: DataScope = getActiveDataScope(),
): void {
  const clean = log
    .map(sanitizeLogEntry)
    .filter((entry): entry is RoutineLogEntry => entry !== null);
  writeArray(routineLogStorageKey(scope), clean);
}

/** Insert or replace an item; returns the stored item, or null if invalid. */
export function upsertRoutineItem(
  input: Partial<RoutineItem> & { name: string },
  scope: DataScope = getActiveDataScope(),
  now: number = Date.now(),
): RoutineItem | null {
  const items = readRoutineItems(scope);
  const existing = input.id ? items.find((i) => i.id === input.id) : undefined;
  const item = sanitizeRoutineItem(
    {
      ...existing,
      ...input,
      createdAt: existing?.createdAt ?? input.createdAt ?? now,
      updatedAt: now,
    },
    now,
  );
  if (!item) return null;
  writeRoutineItems(
    existing
      ? items.map((i) => (i.id === item.id ? item : i))
      : [...items, item],
    scope,
  );
  return item;
}

/** Delete an item and its log entries. */
export function deleteRoutineItem(
  id: string,
  scope: DataScope = getActiveDataScope(),
): void {
  writeRoutineItems(
    readRoutineItems(scope).filter((i) => i.id !== id),
    scope,
  );
  writeRoutineLog(
    readRoutineLog(scope).filter((e) => e.itemId !== id),
    scope,
  );
}

export function setRoutineItemEnabled(
  id: string,
  enabled: boolean,
  scope: DataScope = getActiveDataScope(),
): void {
  const item = readRoutineItems(scope).find((i) => i.id === id);
  if (item) upsertRoutineItem({ ...item, enabled }, scope);
}

function upsertLogEntry(
  entry: RoutineLogEntry,
  scope: DataScope,
): RoutineLogEntry {
  const log = readRoutineLog(scope).filter(
    (e) =>
      !(e.itemId === entry.itemId && e.scheduledFor === entry.scheduledFor),
  );
  writeRoutineLog([...log, entry], scope);
  return entry;
}

/** Mark one occurrence taken/done or skipped (replaces any snooze marker). */
export function logOccurrence(
  itemId: string,
  scheduledFor: string,
  status: 'taken' | 'skipped',
  scope: DataScope = getActiveDataScope(),
  now: Date = new Date(),
): RoutineLogEntry {
  return upsertLogEntry(
    { id: newId(), itemId, scheduledFor, status, at: now.toISOString() },
    scope,
  );
}

/** Snooze one occurrence; it becomes due again after `minutes`. */
export function snoozeOccurrence(
  itemId: string,
  scheduledFor: string,
  minutes: number = SNOOZE_MINUTES,
  scope: DataScope = getActiveDataScope(),
  now: Date = new Date(),
): RoutineLogEntry {
  return upsertLogEntry(
    {
      id: newId(),
      itemId,
      scheduledFor,
      // Placeholder status: a snooze marker is unresolved until the
      // user marks it taken/skipped (see RoutineLogEntry.snoozedUntil).
      status: 'skipped',
      at: now.toISOString(),
      snoozedUntil: new Date(now.getTime() + minutes * 60_000).toISOString(),
    },
    scope,
  );
}

/* ------------------------------------------------------------------ */
/* Schedule                                                            */
/* ------------------------------------------------------------------ */

export function itemActiveOn(item: RoutineItem, dateKey: string): boolean {
  if (item.startDate && dateKey < item.startDate) return false;
  if (item.endDate && dateKey > item.endDate) return false;
  if (item.days.length === 0) return true;
  return item.days.includes(parseDateKey(dateKey).getDay());
}

/** Occurrences of enabled items on one local date, earliest first. */
export function occurrencesForDate(
  items: RoutineItem[],
  date: Date | string,
  opts: { includeDisabled?: boolean } = {},
): RoutineOccurrence[] {
  const dateKey = typeof date === 'string' ? date : localDateKey(date);
  if (!isValidDateKey(dateKey)) return [];
  const out: RoutineOccurrence[] = [];
  for (const item of items) {
    if (!item.enabled && !opts.includeDisabled) continue;
    if (!itemActiveOn(item, dateKey)) continue;
    for (const time of item.times) {
      out.push({
        item,
        itemId: item.id,
        date: dateKey,
        time,
        scheduledFor: `${dateKey}T${time}`,
        at: occurrenceDate(dateKey, time),
      });
    }
  }
  return out.sort(
    (a, b) =>
      a.at.getTime() - b.at.getTime() || a.item.name.localeCompare(b.item.name),
  );
}

function logEntryFor(
  occurrence: RoutineOccurrence,
  log: RoutineLogEntry | RoutineLogEntry[] | null | undefined,
): RoutineLogEntry | undefined {
  if (!log) return undefined;
  if (!Array.isArray(log)) {
    return log.itemId === occurrence.itemId &&
      log.scheduledFor === occurrence.scheduledFor
      ? log
      : undefined;
  }
  return log.find(
    (e) =>
      e.itemId === occurrence.itemId &&
      e.scheduledFor === occurrence.scheduledFor,
  );
}

export function dueState(
  occurrence: RoutineOccurrence,
  log: RoutineLogEntry | RoutineLogEntry[] | null | undefined,
  now: Date = new Date(),
): DueState {
  const entry = logEntryFor(occurrence, log);
  if (entry && !entry.snoozedUntil) return entry.status;
  const effective = entry?.snoozedUntil
    ? new Date(entry.snoozedUntil).getTime()
    : occurrence.at.getTime();
  const t = now.getTime();
  if (t < effective) return 'upcoming';
  if (t <= effective + DUE_WINDOW_MINUTES * 60_000) return 'due';
  return 'missed';
}

/** First occurrence strictly after `now`, or null (disabled / ended). */
export function nextOccurrence(
  item: RoutineItem,
  now: Date = new Date(),
): RoutineOccurrence | null {
  if (!item.enabled) return null;
  const start = parseDateKey(localDateKey(now));
  // A weekly schedule repeats within 7 days; the wider bound only
  // covers a future startDate.
  for (let offset = 0; offset <= 370; offset += 1) {
    const day = new Date(start);
    day.setDate(day.getDate() + offset);
    const dateKey = localDateKey(day);
    if (item.endDate && dateKey > item.endDate) return null;
    for (const occurrence of occurrencesForDate([item], dateKey)) {
      if (occurrence.at.getTime() > now.getTime()) return occurrence;
    }
  }
  return null;
}

export interface HistoryDay {
  date: string;
  taken: number;
  skipped: number;
  missed: number;
  total: number;
}

export interface HistorySummary {
  days: HistoryDay[];
  taken: number;
  skipped: number;
  missed: number;
  total: number;
}

/**
 * Last `dayCount` local days including today. Due/upcoming
 * occurrences today are not counted yet — only taken, skipped and
 * missed (window passed) make up the total.
 */
export function historySummary(
  items: RoutineItem[],
  log: RoutineLogEntry[],
  now: Date = new Date(),
  dayCount = 7,
): HistorySummary {
  const days: HistoryDay[] = [];
  const today = parseDateKey(localDateKey(now));
  for (let offset = dayCount - 1; offset >= 0; offset -= 1) {
    const day = new Date(today);
    day.setDate(day.getDate() - offset);
    const dateKey = localDateKey(day);
    const counts: HistoryDay = {
      date: dateKey,
      taken: 0,
      skipped: 0,
      missed: 0,
      total: 0,
    };
    for (const occurrence of occurrencesForDate(items, dateKey, {
      includeDisabled: true,
    })) {
      // Nothing was missed before the reminder existed.
      if (dateKey < localDateKey(new Date(occurrence.item.createdAt))) continue;
      const state = dueState(occurrence, log, now);
      if (state === 'taken') counts.taken += 1;
      else if (state === 'skipped') counts.skipped += 1;
      else if (state === 'missed') counts.missed += 1;
    }
    counts.total = counts.taken + counts.skipped + counts.missed;
    days.push(counts);
  }
  return {
    days,
    taken: days.reduce((n, d) => n + d.taken, 0),
    skipped: days.reduce((n, d) => n + d.skipped, 0),
    missed: days.reduce((n, d) => n + d.missed, 0),
    total: days.reduce((n, d) => n + d.total, 0),
  };
}

/* ------------------------------------------------------------------ */
/* Calendar export (.ics)                                              */
/* ------------------------------------------------------------------ */

const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

export function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** Fold long lines at 75 octets (RFC 5545), continuation lines start with a space. */
function foldLine(line: string): string[] {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return [line];
  const out: string[] = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74; // + leading space
    if (bytes + size > limit && current) {
      out.push(out.length === 0 ? current : ` ${current}`);
      current = '';
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  if (current) out.push(out.length === 0 ? current : ` ${current}`);
  return out;
}

const icsLocal = (dateKey: string, time: string) =>
  `${dateKey.replace(/-/g, '')}T${time.replace(':', '')}00`;

function icsUtcStamp(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

const FOOD_LABEL: Record<RoutineFood, string> = {
  before: 'Before food',
  after: 'After food',
  with: 'With food',
};

/**
 * One VEVENT per enabled item × time. DTSTART is floating local time
 * (the calendar app interprets it in the phone's timezone, matching
 * the in-app wall-clock schedule), RRULE repeats weekly on the
 * chosen days, and a VALARM fires at the event time. This is the
 * reliable-reminder path: the phone calendar notifies even when this
 * app is closed.
 */
export function buildIcs(
  items: RoutineItem[],
  now: Date = new Date(),
  opts: { descriptionFor?: (item: RoutineItem) => string } = {},
): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Panic Support//Routine reminders//EN',
    'CALSCALE:GREGORIAN',
  ];
  const todayKey = localDateKey(now);
  for (const item of items) {
    if (!item.enabled) continue;
    // First active date on/after today and the item's start date.
    let firstKey: string | null = null;
    const from =
      item.startDate && item.startDate > todayKey ? item.startDate : todayKey;
    const cursor = parseDateKey(from);
    for (let offset = 0; offset < 7; offset += 1) {
      const day = new Date(cursor);
      day.setDate(day.getDate() + offset);
      const key = localDateKey(day);
      if (item.endDate && key > item.endDate) break;
      if (itemActiveOn(item, key)) {
        firstKey = key;
        break;
      }
    }
    if (!firstKey) continue;

    const byDay = (item.days.length ? item.days : [0, 1, 2, 3, 4, 5, 6])
      .map((d) => BYDAY[d])
      .join(',');
    const rrule =
      `RRULE:FREQ=WEEKLY;BYDAY=${byDay}` +
      (item.endDate ? `;UNTIL=${icsLocal(item.endDate, '23:59')}` : '');
    const description =
      opts.descriptionFor?.(item) ??
      [item.food ? FOOD_LABEL[item.food] : '', item.note ?? '']
        .filter(Boolean)
        .join(' · ');

    for (const time of item.times) {
      const start = occurrenceDate(firstKey, time);
      const end = new Date(start.getTime() + 15 * 60_000);
      lines.push(
        'BEGIN:VEVENT',
        `UID:${item.id}-${time.replace(':', '')}@panic-support`,
        `DTSTAMP:${icsUtcStamp(now)}`,
        `DTSTART:${icsLocal(firstKey, time)}`,
        `DTEND:${icsLocal(localDateKey(end), `${pad(end.getHours())}:${pad(end.getMinutes())}`)}`,
        rrule,
        `SUMMARY:${escapeIcsText(item.name)}`,
        ...(description ? [`DESCRIPTION:${escapeIcsText(description)}`] : []),
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeIcsText(item.name)}`,
        'TRIGGER:-PT0M',
        'END:VALARM',
        'END:VEVENT',
      );
    }
  }
  lines.push('END:VCALENDAR');
  return `${lines.flatMap(foldLine).join('\r\n')}\r\n`;
}

/* ------------------------------------------------------------------ */
/* Due state for other surfaces (e.g. a future header bell)           */
/* ------------------------------------------------------------------ */

/** Occurrences due right now (today + yesterday's late snoozes). */
export function dueOccurrences(
  items: RoutineItem[],
  log: RoutineLogEntry[],
  now: Date = new Date(),
): RoutineOccurrence[] {
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  return [
    ...occurrencesForDate(items, localDateKey(yesterday)),
    ...occurrencesForDate(items, localDateKey(now)),
  ].filter((occurrence) => dueState(occurrence, log, now) === 'due');
}

export function routineDueCount(
  items: RoutineItem[],
  log: RoutineLogEntry[],
  now: Date = new Date(),
): number {
  return dueOccurrences(items, log, now).length;
}

/**
 * Subscribe to anything that can change the due set: local writes,
 * cross-tab storage writes, and account-scope switches. Returns an
 * unsubscribe function. Pair with a periodic re-check for the
 * passage of time itself (see hooks/useRoutineDueCount).
 */
export function subscribeRoutineChanges(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (
      event.key === null ||
      event.key === routineItemsStorageKey() ||
      event.key === routineLogStorageKey()
    ) {
      listener();
    }
  };
  window.addEventListener(ROUTINE_CHANGED_EVENT, listener);
  window.addEventListener('storage', onStorage);
  window.addEventListener(DATA_SCOPE_CHANGED_EVENT, listener);
  return () => {
    window.removeEventListener(ROUTINE_CHANGED_EVENT, listener);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, listener);
  };
}
