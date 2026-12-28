/**
 * Routine reminder reliability helpers (#389):
 * - Wall-clock vs elapsed scheduling across timezone changes, DST gaps/folds,
 *   and device travel (pure `Intl.DateTimeFormat` math, zero external APIs).
 * - Persisted dedup ledger so reloads, reconnects, and backward clock jumps
 *   never double-fire an occurrence.
 * - Device clock-jump and timezone-shift detection.
 * - Calm single missed-reminder catch-up summary (no guilt/streak/scoring).
 * - Browser-specific EN/BN notification-permission recovery guidance.
 */
import {
  alwaysScopedKey,
  getActiveDataScope,
  scopeName,
  type DataScope,
} from './dataStores';
import type {
  RoutineItem,
  RoutineLogEntry,
  RoutineOccurrence,
  RoutineType,
} from './routine';

export type ScheduleMode = 'wall-clock' | 'elapsed';
export type BrowserFamily = 'chrome' | 'edge' | 'firefox' | 'safari' | 'other';

export const CLOCK_JUMP_THRESHOLD_MS = 10 * 60_000;
export const FIRED_TTL_MS = 48 * 60 * 60_000;
export const MAX_FIRED_KEYS = 200;
export const ROUTINE_FIRED_STORAGE_BASE = 'psw_routine_fired_v1';
export const ROUTINE_CLOCK_STORAGE_BASE = 'psw_routine_clock_v1';

const routineFiredKey = (scope: DataScope) =>
  alwaysScopedKey(ROUTINE_FIRED_STORAGE_BASE, scope);
const routineClockKey = (scope: DataScope) =>
  alwaysScopedKey(ROUTINE_CLOCK_STORAGE_BASE, scope);

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Default scheduling mode per reminder type.
 * All four types default to `'wall-clock'` so morning/evening routines
 * stay anchored to the user's local day across travel unless a user
 * explicitly marks an item as `'elapsed'` (anchored to its home zone).
 */
export function defaultScheduleMode(type: RoutineType): ScheduleMode {
  switch (type) {
    case 'medicine':
    case 'exercise':
    case 'breathing':
    case 'routine':
      return 'wall-clock';
  }
}

export function isValidScheduleMode(value: unknown): value is ScheduleMode {
  return value === 'wall-clock' || value === 'elapsed';
}

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz.trim() || tz.length > 80) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz.trim() }).format(0);
    return true;
  } catch {
    return false;
  }
}

export function currentTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && isValidTimeZone(tz) ? tz : 'UTC';
  } catch {
    return 'UTC';
  }
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function partsInZone(instantMs: number, timeZone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const map: Record<string, number> = {};
  for (const part of formatter.formatToParts(new Date(instantMs))) {
    if (part.type !== 'literal') map[part.type] = Number(part.value);
  }
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
    second: map.second,
  };
}

/** Offset (local wall-clock − UTC) in milliseconds at `instantMs`. */
export function getTimeZoneOffsetMs(
  instantMs: number,
  timeZone: string,
): number {
  const p = partsInZone(instantMs, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const rounded = Math.floor(instantMs / 1000) * 1000;
  return asUtc - rounded;
}

/**
 * Resolve a local wall-clock `(dateKey, time)` inside an arbitrary IANA
 * timezone deterministically:
 * - Normal time: returns the exact matching UTC instant.
 * - DST spring-forward gap (e.g. `2026-03-08 02:30` in `America/New_York`):
 *   shifts cleanly forward past the gap so the reminder fires once, never
 *   producing an invalid date.
 * - DST fall-back fold (e.g. `2026-11-01 01:30` in `America/New_York`):
 *   selects the FIRST occurrence deterministically so it fires once, never
 *   twice.
 */
export function resolveWallClockInZone(
  dateKey: string,
  time: string,
  timeZone: string,
): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const targetAsUtc = Date.UTC(y, m - 1, d, hh, mm, 0, 0);

  // Sample offsets around the target to handle DST transitions cleanly.
  const offsetBefore = getTimeZoneOffsetMs(targetAsUtc - 86_400_000, timeZone);
  const offsetAfter = getTimeZoneOffsetMs(targetAsUtc + 86_400_000, timeZone);

  const candidateA = targetAsUtc - offsetBefore;
  const candidateB = targetAsUtc - offsetAfter;

  const matchesTarget = (instantMs: number): boolean => {
    const p = partsInZone(instantMs, timeZone);
    return (
      p.year === y &&
      p.month === m &&
      p.day === d &&
      p.hour === hh &&
      p.minute === mm
    );
  };

  const ordered =
    candidateA <= candidateB
      ? [candidateA, candidateB]
      : [candidateB, candidateA];
  for (const candidate of ordered) {
    if (matchesTarget(candidate)) return new Date(candidate);
  }

  // Spring-forward gap: neither offset hits the exact non-existent wall time.
  // Shift forward past the gap by the transition delta (using the smaller
  // pre-spring-forward offset produces the later UTC instant, e.g. 02:30 → 03:30 EDT).
  return new Date(targetAsUtc - Math.min(offsetBefore, offsetAfter));
}

export function resolveOccurrenceInstant(
  dateKey: string,
  time: string,
  opts: {
    scheduleMode?: ScheduleMode;
    anchorTimeZone?: string;
    deviceTimeZone?: string;
  } = {},
): Date {
  const mode = opts.scheduleMode ?? 'wall-clock';
  const targetZone =
    mode === 'elapsed' && opts.anchorTimeZone && isValidTimeZone(opts.anchorTimeZone)
      ? opts.anchorTimeZone
      : opts.deviceTimeZone && isValidTimeZone(opts.deviceTimeZone)
        ? opts.deviceTimeZone
        : currentTimeZone();
  return resolveWallClockInZone(dateKey, time, targetZone);
}

/** Migrate legacy items missing `scheduleMode` / `timeZone` cleanly. */
export function migrateRoutineItemSchedule(
  item: RoutineItem,
  fallbackTimeZone: string = currentTimeZone(),
): RoutineItem {
  const scheduleMode = isValidScheduleMode(item.scheduleMode)
    ? item.scheduleMode
    : defaultScheduleMode(item.type);
  const timeZone =
    item.timeZone && isValidTimeZone(item.timeZone)
      ? item.timeZone
      : fallbackTimeZone;
  return { ...item, scheduleMode, timeZone };
}

/* ------------------------------------------------------------------ */
/* Clock-change and timezone-travel detection                          */
/* ------------------------------------------------------------------ */

export interface ClockState {
  lastCheckedAt: number;
  lastTimeZone: string;
}

export interface ClockShiftReport {
  clockJumped: boolean;
  direction: 'forward' | 'backward' | null;
  deltaMs: number;
  timeZoneChanged: boolean;
  fromTimeZone: string;
  toTimeZone: string;
}

export function detectClockOrZoneShift(
  prevMs: number | null | undefined,
  nowMs: number,
  prevTz: string | null | undefined,
  nowTz: string,
  thresholdMs: number = CLOCK_JUMP_THRESHOLD_MS,
): ClockShiftReport {
  const fromTz = prevTz || nowTz;
  const timeZoneChanged = Boolean(prevTz && prevTz !== nowTz);
  if (typeof prevMs !== 'number' || !Number.isFinite(prevMs)) {
    return {
      clockJumped: false,
      direction: null,
      deltaMs: 0,
      timeZoneChanged,
      fromTimeZone: fromTz,
      toTimeZone: nowTz,
    };
  }
  const deltaMs = nowMs - prevMs;
  const clockJumped = Math.abs(deltaMs) >= thresholdMs;
  const direction = clockJumped
    ? deltaMs > 0
      ? 'forward'
      : 'backward'
    : null;
  return {
    clockJumped,
    direction,
    deltaMs,
    timeZoneChanged,
    fromTimeZone: fromTz,
    toTimeZone: nowTz,
  };
}

/* ------------------------------------------------------------------ */
/* Persisted dedup ledger (no health content stored — opaque keys)     */
/* ------------------------------------------------------------------ */

const memoryLedgers = new Map<string, Record<string, number>>();
const memoryClockStates = new Map<string, ClockState>();

function pruneLedger(
  raw: Record<string, number>,
  nowMs: number,
): Record<string, number> {
  const cutoff = nowMs - FIRED_TTL_MS;
  const kept = Object.entries(raw)
    .filter(([, at]) => typeof at === 'number' && Number.isFinite(at) && at >= cutoff)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_FIRED_KEYS);
  return Object.fromEntries(kept);
}

export function readFiredLedger(
  scope: DataScope = getActiveDataScope(),
  nowMs: number = Date.now(),
): Record<string, number> {
  const sKey = scopeName(scope);
  try {
    const raw = localStorage.getItem(routineFiredKey(scope));
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const pruned = pruneLedger(parsed as Record<string, number>, nowMs);
        memoryLedgers.set(sKey, pruned);
        return pruned;
      }
    }
  } catch {
    /* fall back to in-memory ledger */
  }
  const mem = pruneLedger(memoryLedgers.get(sKey) ?? {}, nowMs);
  memoryLedgers.set(sKey, mem);
  return mem;
}

export function hasFiredOccurrence(
  fireKey: string,
  scope: DataScope = getActiveDataScope(),
  nowMs: number = Date.now(),
): boolean {
  return Object.prototype.hasOwnProperty.call(
    readFiredLedger(scope, nowMs),
    fireKey,
  );
}

export function markOccurrenceFired(
  fireKey: string,
  scope: DataScope = getActiveDataScope(),
  nowMs: number = Date.now(),
): void {
  const sKey = scopeName(scope);
  const next = pruneLedger(
    { ...readFiredLedger(scope, nowMs), [fireKey]: nowMs },
    nowMs,
  );
  memoryLedgers.set(sKey, next);
  try {
    localStorage.setItem(routineFiredKey(scope), JSON.stringify(next));
  } catch {
    /* ignore storage quota/privacy errors */
  }
}

export function clearFiredLedger(scope: DataScope = getActiveDataScope()): void {
  const sKey = scopeName(scope);
  memoryLedgers.delete(sKey);
  memoryClockStates.delete(sKey);
  try {
    localStorage.removeItem(routineFiredKey(scope));
    localStorage.removeItem(routineClockKey(scope));
  } catch {
    /* ignore storage errors */
  }
}

export function readClockState(
  scope: DataScope = getActiveDataScope(),
): ClockState | null {
  const sKey = scopeName(scope);
  try {
    const raw = localStorage.getItem(routineClockKey(scope));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ClockState>;
      if (
        typeof parsed.lastCheckedAt === 'number' &&
        Number.isFinite(parsed.lastCheckedAt) &&
        typeof parsed.lastTimeZone === 'string'
      ) {
        return {
          lastCheckedAt: parsed.lastCheckedAt,
          lastTimeZone: parsed.lastTimeZone,
        };
      }
    }
  } catch {
    /* fall back to memory */
  }
  return memoryClockStates.get(sKey) ?? null;
}

export function writeClockState(
  state: ClockState,
  scope: DataScope = getActiveDataScope(),
): void {
  const sKey = scopeName(scope);
  memoryClockStates.set(sKey, state);
  try {
    localStorage.setItem(routineClockKey(scope), JSON.stringify(state));
  } catch {
    /* ignore storage errors */
  }
}

/* ------------------------------------------------------------------ */
/* Calm missed-reminder catch-up (never a burst, no guilt/scoring)     */
/* ------------------------------------------------------------------ */

export interface MissedCatchUpSummary {
  count: number;
  occurrences: RoutineOccurrence[];
  catchUpKey: string;
  title: { en: string; bn: string };
  body: { en: string; bn: string };
}

function localKeyForDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const toBnDigits = (n: number): string =>
  String(n).replace(/\d/g, (digit) => BN_DIGITS[Number(digit)]);

export function buildMissedCatchUp(
  items: RoutineItem[],
  log: RoutineLogEntry[],
  now: Date,
  helpers: {
    occurrencesForDate: (items: RoutineItem[], date: string) => RoutineOccurrence[];
    dueState: (
      occurrence: RoutineOccurrence,
      log: RoutineLogEntry[],
      now: Date,
    ) => string;
  },
  scope: DataScope = getActiveDataScope(),
): MissedCatchUpSummary | null {
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const candidates = [
    ...helpers.occurrencesForDate(items, localKeyForDate(yesterday)),
    ...helpers.occurrencesForDate(items, localKeyForDate(now)),
  ].filter((occurrence) => {
    // Never treat an occurrence prior to item creation as missed.
    if (occurrence.at.getTime() < occurrence.item.createdAt) {
      return false;
    }
    return helpers.dueState(occurrence, log, now) === 'missed';
  });

  if (candidates.length === 0) return null;

  const signature = candidates
    .map((c) => `${c.itemId}:${c.scheduledFor}`)
    .sort()
    .join(',');
  const catchUpKey = `catchup|${scopeName(scope)}|${signature}`;
  const count = candidates.length;

  return {
    count,
    occurrences: candidates,
    catchUpKey,
    title: {
      en:
        count === 1
          ? '1 earlier reminder passed'
          : `${count} earlier reminders passed`,
      bn:
        count === 1
          ? 'আগের ১টি রিমাইন্ডারের সময় পার হয়েছে'
          : `আগের ${toBnDigits(count)}টি রিমাইন্ডারের সময় পার হয়েছে`,
    },
    body: {
      en: 'You can mark each one done or skipped whenever you are ready — no rush. Follow your doctor’s guidance if unsure about a medicine.',
      bn: 'সুবিধা মতো যেকোনোটি সম্পন্ন বা বাদ হিসেবে চিহ্নিত করুন — কোনো তাড়া নেই। কোনো ওষুধ নিয়ে সন্দেহ থাকলে চিকিৎসকের পরামর্শ মেনে চলুন।',
    },
  };
}

/* ------------------------------------------------------------------ */
/* Notification permission recovery guidance (EN/BN per browser)       */
/* ------------------------------------------------------------------ */

export function detectBrowserFamily(userAgent: string): BrowserFamily {
  const ua = userAgent.toLowerCase();
  if (ua.includes('edg/')) return 'edge';
  if (ua.includes('firefox/')) return 'firefox';
  if (ua.includes('chrome/') && !ua.includes('edg/')) return 'chrome';
  if (ua.includes('safari/') && !ua.includes('chrome/')) return 'safari';
  return 'other';
}

export function notificationRecoveryGuidance(browser: BrowserFamily): {
  en: string;
  bn: string;
} {
  switch (browser) {
    case 'chrome':
      return {
        en: 'Chrome: tap the tune/lock icon beside the address bar → Permissions → Notifications → Allow, then reload. While blocked, in-app banners still show when this tab is open.',
        bn: 'Chrome: ঠিকানা বারের পাশে টিউন/তালা আইকন → Permissions → Notifications → Allow দিয়ে পেজ রিলোড করুন। বন্ধ থাকলেও ট্যাব খোলা থাকলে অ্যাপের ভেতরে রিমাইন্ডার দেখাবে।',
      };
    case 'edge':
      return {
        en: 'Edge: click the lock icon in the address bar → Permissions for this site → Notifications → Allow, then reload. In-app banners still work while open.',
        bn: 'Edge: ঠিকানা বারের তালা আইকন → Permissions for this site → Notifications → Allow দিয়ে রিলোড করুন। খোলা থাকলে অ্যাপের ভেতরে ব্যানার কাজ করবে।',
      };
    case 'firefox':
      return {
        en: 'Firefox: click the lock/shield icon beside the address bar → Permissions → remove the Block next to Notifications, then reload. In-app banners still work while open.',
        bn: 'Firefox: ঠিকানা বারের তালা আইকন → Permissions → Notifications-এর Block সরিয়ে রিলোড করুন। খোলা থাকলে অ্যাপের ভেতরে ব্যানার কাজ করবে।',
      };
    case 'safari':
      return {
        en: 'Safari: open Settings / Websites → Notifications → set this site to Allow (on iPhone/iPad, install to Home Screen first). In-app banners still work while open.',
        bn: 'Safari: Settings / Websites → Notifications → এই সাইটটি Allow করুন (iPhone/iPad-এ আগে Home Screen-এ যুক্ত করুন)। খোলা থাকলে অ্যাপের ভেতরে ব্যানার কাজ করবে।',
      };
    default:
      return {
        en: 'Open your browser site settings and allow Notifications for this site, then reload. While blocked, in-app reminders still appear whenever this tab is open.',
        bn: 'ব্রাউজারের সাইট সেটিংসে গিয়ে এই সাইটের জন্য Notifications চালু করে রিলোড করুন। বন্ধ থাকলেও ট্যাব খোলা থাকলে অ্যাপের ভেতরে রিমাইন্ডার দেখাবে।',
      };
  }
}
