/**
 * Medicine / routine reminders.
 *
 * A medicine list is sensitive health data. Signed in, items and the
 * taken/skip/snooze log sync to the user's own Firestore tree
 * (users/{uid}/routineItems + routineLog, verified-owner rules only —
 * admin/moderator cannot read them) so reminders follow the account
 * across devices. Guests stay on this device only. Either way the
 * local copy is AES-GCM encrypted at rest (same pattern as
 * emergencyContacts/checkinStorage; plain-JSON records from the first
 * local-only version migrate on read, never a clear-text fallback),
 * account-scoped, and registered in lib/dataStores so export, import,
 * delete-all and logout all cover it. Cloud writes go through the
 * encrypted pending-sync queue (coalesced per document, delete wins
 * via tombstones), so offline / rules-not-published never loses data:
 * the local copy keeps working and sync retries later. Reminders
 * still fire from an open tab / installed PWA only; the .ics export
 * hands reliable phone reminders to the calendar app.
 *
 * Schedule math keeps the shipped #389 semantics: wall-clock items
 * (the default) follow the device zone when travelling, `elapsed`
 * items stay anchored to their stored IANA timezone (F38). Every
 * item records its stored zone; legacy items adopt the device zone
 * on read. `scheduleVersion` increments on every schedule-affecting
 * edit so
 * reminder job identity changes with the schedule: an old job can
 * never fire for a new schedule, and delete removes the item (and
 * its log) so no pending job remains.
 */
import {
  encryptionAad,
  getOrCreateEncryptionKey,
  registerEncryptionKeyReset,
} from './encryptionKeys';
import {
  DATA_SCOPE_CHANGED_EVENT,
  alwaysScopedKey,
  getActiveDataScope,
  scopeName,
  type DataScope,
} from './dataStores';
import type { PendingSyncOp } from './checkinStorage';
import {
  clearFiredLedger,
  isValidScheduleMode,
  isValidTimeZone,
  resolveOccurrenceInstant,
  type ScheduleMode,
} from './routineSchedule';
import { isConsentGranted } from './consent';
import {
  addDaysToDateKey,
  dateKeyInZone,
  deviceTimeZone,
  weekdayOfDateKey,
} from './reminderSettings';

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
  /** Optional explicit schedule semantics (#389). Defaults to wall-clock. */
  scheduleMode?: ScheduleMode;
  /**
   * Pause window (#499): inclusive local dates "YYYY-MM-DD" during
   * which occurrences do not fire and do not count as missed. The
   * reminder resumes automatically the day after `pausedUntil`.
   * Both absent = not paused (old items behave as before).
   */
  pausedFrom?: string;
  pausedUntil?: string;
  enabled: boolean;
  /**
   * Stored IANA timezone (F38): the anchor zone for `elapsed` items
   * (#389) and the creation zone for wall-clock items, whose times
   * follow the device zone when travelling. Legacy rows adopt the
   * device zone in the sanitizer.
   */
  timeZone: string;
  /** Increments on schedule-affecting edits; part of job identity. */
  scheduleVersion: number;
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

function occurrenceDate(
  dateKey: string,
  time: string,
  item?: Pick<RoutineItem, 'scheduleMode' | 'timeZone'>,
): Date {
  if (item?.scheduleMode === 'elapsed' && item.timeZone) {
    return resolveOccurrenceInstant(dateKey, time, {
      scheduleMode: 'elapsed',
      anchorTimeZone: item.timeZone,
    });
  }
  const [y, m, d] = dateKey.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0);
}

/** Device IANA timezone (for new items + change detection). */
export const routineDeviceTimeZone = deviceTimeZone;

/** True when the item's stored zone differs from this device's. */
export function routineZoneDiffersFromDevice(item: RoutineItem): boolean {
  return item.timeZone !== deviceTimeZone();
}

/**
 * Stable identity of one reminder job. Includes scheduleVersion, so
 * editing the schedule retires every old job id and delete leaves
 * no job that can still fire (F38 duplicate/cancel integrity).
 */
export function routineJobId(
  occurrence: Pick<RoutineOccurrence, 'item' | 'itemId' | 'scheduledFor'>,
): string {
  return `${occurrence.itemId}|${occurrence.scheduledFor}|v${occurrence.item.scheduleVersion}`;
}

/** Zone an item's calendar day is read in (#389 + F38). */
export function routineEffectiveTimeZone(item: RoutineItem): string {
  return item.scheduleMode === 'elapsed' && item.timeZone
    ? item.timeZone
    : deviceTimeZone();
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

  // Pause window (#499): a malformed/reversed window is dropped
  // (reminder stays active) rather than rejecting the whole item.
  // A lone pausedUntil (imported) pauses only that one day, so it
  // cannot retroactively erase earlier history.
  let pausedFrom = isValidDateKey(raw.pausedFrom) ? raw.pausedFrom : undefined;
  let pausedUntil = isValidDateKey(raw.pausedUntil)
    ? raw.pausedUntil
    : undefined;
  if (pausedUntil && !pausedFrom) pausedFrom = pausedUntil;
  if (!pausedUntil || (pausedFrom && pausedFrom > pausedUntil)) {
    pausedFrom = undefined;
    pausedUntil = undefined;
  }

  const scheduleMode = isValidScheduleMode(raw.scheduleMode)
    ? raw.scheduleMode
    : undefined;
  // F38: every item carries a stored zone + schedule version.
  // Legacy/invalid zones adopt the device zone; a bad version
  // repairs to 1 rather than rejecting the whole item.
  const timeZone = isValidTimeZone(raw.timeZone)
    ? raw.timeZone.trim()
    : deviceTimeZone();
  const scheduleVersion =
    typeof raw.scheduleVersion === 'number' &&
    Number.isInteger(raw.scheduleVersion) &&
    raw.scheduleVersion >= 1
      ? raw.scheduleVersion
      : 1;

  // Firestore rules require both stamps > 0; a <= 0 stamp (legacy /
  // imported row) would be permanently rejected and wedge the sync
  // queue, so repair it here instead of passing it through.
  const createdAt =
    typeof raw.createdAt === 'number' &&
    Number.isFinite(raw.createdAt) &&
    raw.createdAt > 0
      ? raw.createdAt
      : now;
  const updatedAt =
    typeof raw.updatedAt === 'number' &&
    Number.isFinite(raw.updatedAt) &&
    raw.updatedAt > 0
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
    ...(scheduleMode ? { scheduleMode } : {}),
    ...(pausedFrom && pausedUntil ? { pausedFrom, pausedUntil } : {}),
    enabled: raw.enabled !== false,
    timeZone,
    scheduleVersion,
    createdAt,
    updatedAt,
  };
}

export function sanitizeRoutineLogEntry(
  input: unknown,
): RoutineLogEntry | null {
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
/* Storage (AES-GCM encrypted at rest, synchronous cache API)          */
/* ------------------------------------------------------------------ */

type RoutineKind = 'items' | 'log';
type RoutineRow = RoutineItem | RoutineLogEntry;

const KEY_ID = 'routine-aes-gcm';

interface CacheEntry {
  rows: RoutineRow[];
  rawSnapshot: string | null;
  persisted: boolean;
  pending?: boolean;
  /** False while an encrypted envelope exists but has not decrypted
   *  yet: rows are unknown, so writes must not diff-delete cloud
   *  rows or overwrite the stored list from an empty guess. */
  known: boolean;
}

const memoryCache = new Map<string, CacheEntry>();
const hydrationInFlight = new Map<
  string,
  { raw: string; job: Promise<void> }
>();
const persistChains = new Map<string, Promise<void>>();
const generations = new Map<string, number>();

const cacheKeyOf = (scope: DataScope, kind: RoutineKind) =>
  `${scopeName(scope)}:${kind}`;
const generationOf = (cacheKey: string) => generations.get(cacheKey) ?? 0;
const storageKeyOf = (scope: DataScope, kind: RoutineKind) =>
  kind === 'items'
    ? routineItemsStorageKey(scope)
    : routineLogStorageKey(scope);
const sanitizeRows = (kind: RoutineKind, rows: unknown[]): RoutineRow[] =>
  kind === 'items'
    ? rows
        .map((row) => sanitizeRoutineItem(row))
        .filter((i): i is RoutineItem => i !== null)
    : rows
        .map(sanitizeRoutineLogEntry)
        .filter((e): e is RoutineLogEntry => e !== null);

/** Forget in-memory copies so wiped/logged-out data cannot resurrect. */
export function clearRoutineCache(scope: DataScope): void {
  for (const kind of ['items', 'log'] as const) {
    const cacheKey = cacheKeyOf(scope, kind);
    memoryCache.delete(cacheKey);
    hydrationInFlight.delete(cacheKey);
    generations.set(cacheKey, generationOf(cacheKey) + 1);
  }
  syncInFlight.delete(scopeName(scope));
  clearFiredLedger(scope);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

let keyPromise: Promise<CryptoKey> | null = null;
registerEncryptionKeyReset(KEY_ID, () => {
  keyPromise = null;
});

function getEncryptionKey(): Promise<CryptoKey> {
  if (!keyPromise) {
    keyPromise = getOrCreateEncryptionKey(KEY_ID);
    // Allow a later retry if IndexedDB/WebCrypto was temporarily unavailable.
    keyPromise.catch(() => {
      keyPromise = null;
    });
  }
  return keyPromise;
}

async function encryptRows(rows: RoutineRow[]): Promise<string> {
  const key = await getEncryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encryptionAad(KEY_ID) },
    key,
    new TextEncoder().encode(JSON.stringify(rows)),
  );
  return JSON.stringify({
    v: 2,
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(ciphertext)),
  });
}

export async function decryptRows(
  kind: RoutineKind,
  raw: string,
): Promise<RoutineRow[]> {
  const parsed = JSON.parse(raw) as { v?: number; iv?: string; data?: string };
  if ((parsed.v !== 1 && parsed.v !== 2) || !parsed.iv || !parsed.data) {
    throw new Error('unrecognised routine cache format');
  }
  const key = await getEncryptionKey();
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(parsed.iv), ...(parsed.v === 2 ? { additionalData: encryptionAad(KEY_ID) } : {}) },
    key,
    base64ToBytes(parsed.data),
  );
  const rows = JSON.parse(new TextDecoder().decode(plaintext)) as unknown;
  if (!Array.isArray(rows)) throw new Error('routine cache is not a list');
  return sanitizeRows(kind, rows);
}

const isEncryptedEnvelope = (value: unknown): boolean => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    (record.v === 1 || record.v === 2) &&
    typeof record.iv === 'string' &&
    typeof record.data === 'string'
  );
};

function dispatchChanged(): void {
  try {
    window.dispatchEvent(new Event(ROUTINE_CHANGED_EVENT));
  } catch {
    /* non-DOM */
  }
}

function readRaw(scope: DataScope, kind: RoutineKind): string | null {
  try {
    return localStorage.getItem(storageKeyOf(scope, kind));
  } catch {
    return null;
  }
}

function schedulePersist(
  scope: DataScope,
  kind: RoutineKind,
  rows: RoutineRow[],
): Promise<void> {
  const cacheKey = cacheKeyOf(scope, kind);
  const generation = generationOf(cacheKey);
  const queued = memoryCache.get(cacheKey);
  if (queued && queued.rows === rows) queued.pending = true;
  const job = async (): Promise<void> => {
    try {
      const encrypted = await encryptRows(rows);
      if (generationOf(cacheKey) !== generation) return;
      localStorage.setItem(storageKeyOf(scope, kind), encrypted);
      const entry = memoryCache.get(cacheKey);
      if (entry && entry.rows === rows) {
        entry.rawSnapshot = encrypted;
        entry.persisted = true;
      }
    } catch {
      /* memory-only for this session; never clear-text */
    } finally {
      const entry = memoryCache.get(cacheKey);
      if (entry && entry.rows === rows) entry.pending = false;
    }
  };
  const chain = (persistChains.get(cacheKey) ?? Promise.resolve()).then(job);
  persistChains.set(cacheKey, chain);
  return chain;
}

/** Wait until queued encrypted writes for a scope have landed. */
export async function flushRoutineWrites(
  scope: DataScope = getActiveDataScope(),
): Promise<void> {
  await Promise.all([
    persistChains.get(cacheKeyOf(scope, 'items')),
    persistChains.get(cacheKeyOf(scope, 'log')),
  ]);
}

function scheduleHydration(
  scope: DataScope,
  kind: RoutineKind,
  raw: string,
): Promise<void> {
  const cacheKey = cacheKeyOf(scope, kind);
  const existing = hydrationInFlight.get(cacheKey);
  if (existing && existing.raw === raw) return existing.job;
  if (existing)
    return existing.job.then(() => scheduleHydration(scope, kind, raw));
  const generation = generationOf(cacheKey);
  const job = (async (): Promise<void> => {
    let rows: RoutineRow[] = [];
    try {
      rows = await decryptRows(kind, raw);
    } catch {
      /* corrupt/undecryptable: empty, stored bytes left untouched */
    }
    if (generationOf(cacheKey) !== generation) return;
    if (readRaw(scope, kind) !== raw) return;
    const entry = memoryCache.get(cacheKey);
    if (entry?.pending) return;
    memoryCache.set(cacheKey, {
      rows,
      rawSnapshot: raw,
      persisted: true,
      known: true,
    });
    dispatchChanged();
  })();
  hydrationInFlight.set(cacheKey, { raw, job });
  void job.finally(() => {
    if (hydrationInFlight.get(cacheKey)?.job === job) {
      hydrationInFlight.delete(cacheKey);
    }
  });
  return job;
}

function readRows(scope: DataScope, kind: RoutineKind): RoutineRow[] {
  const cacheKey = cacheKeyOf(scope, kind);
  const raw = readRaw(scope, kind);
  const entry = memoryCache.get(cacheKey);
  if (entry && entry.rawSnapshot === raw) return entry.rows;
  if (raw === null) {
    memoryCache.delete(cacheKey);
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    const empty: RoutineRow[] = [];
    memoryCache.set(cacheKey, {
      rows: empty,
      rawSnapshot: raw,
      persisted: true,
      known: true,
    });
    return empty;
  }
  if (isEncryptedEnvelope(parsed)) {
    void scheduleHydration(scope, kind, raw);
    if (entry) return entry.rows;
    const empty: RoutineRow[] = [];
    memoryCache.set(cacheKey, {
      rows: empty,
      rawSnapshot: raw,
      persisted: true,
      known: false,
    });
    return empty;
  }
  // Legacy plain-JSON record (first local-only version): serve it
  // now, re-save encrypted in place.
  const rows = sanitizeRows(kind, Array.isArray(parsed) ? parsed : []);
  memoryCache.set(cacheKey, {
    rows,
    rawSnapshot: raw,
    persisted: false,
    known: true,
  });
  void schedulePersist(scope, kind, rows);
  return rows;
}

const isHydrated = (scope: DataScope, kind: RoutineKind): boolean => {
  readRows(scope, kind);
  return memoryCache.get(cacheKeyOf(scope, kind))?.known !== false;
};

/**
 * Mutations during cold-load decryption would act on an empty guess
 * and overwrite the real list. Defer them until hydration lands,
 * then re-run against the real rows.
 */
function deferUntilHydrated(
  scope: DataScope,
  kinds: RoutineKind[],
  fn: () => void,
): boolean {
  if (kinds.every((kind) => isHydrated(scope, kind))) return false;
  const generation = generationOf(cacheKeyOf(scope, 'items'));
  void (async () => {
    await Promise.all(kinds.map((kind) => readRowsAsync(scope, kind)));
    if (generationOf(cacheKeyOf(scope, 'items')) !== generation) return;
    fn();
  })();
  return true;
}

async function readRowsAsync(
  scope: DataScope,
  kind: RoutineKind,
): Promise<RoutineRow[]> {
  const rows = readRows(scope, kind);
  const raw = readRaw(scope, kind);
  if (raw !== null) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      /* corrupt: sync read already returned empty */
    }
    if (isEncryptedEnvelope(parsed)) {
      await scheduleHydration(scope, kind, raw);
      return readRows(scope, kind);
    }
  }
  await flushRoutineWrites(scope);
  return rows;
}

export function readRoutineItems(
  scope: DataScope = getActiveDataScope(),
): RoutineItem[] {
  return readRows(scope, 'items') as RoutineItem[];
}

export function readRoutineLog(
  scope: DataScope = getActiveDataScope(),
): RoutineLogEntry[] {
  return readRows(scope, 'log') as RoutineLogEntry[];
}

/** Async reads that wait for decryption — export/import/sync paths. */
export async function readRoutineItemsAsync(
  scope: DataScope = getActiveDataScope(),
): Promise<RoutineItem[]> {
  return (await readRowsAsync(scope, 'items')) as RoutineItem[];
}

export async function readRoutineLogAsync(
  scope: DataScope = getActiveDataScope(),
): Promise<RoutineLogEntry[]> {
  return (await readRowsAsync(scope, 'log')) as RoutineLogEntry[];
}

export interface WriteRoutineOptions {
  /** Queue cloud sync ops for the diff (default true when signed in). */
  sync?: boolean;
}

function writeRows(
  scope: DataScope,
  kind: RoutineKind,
  rows: RoutineRow[],
  opts: WriteRoutineOptions = {},
): void {
  const cacheKey = cacheKeyOf(scope, kind);
  const previous = memoryCache.get(cacheKey);
  const clean = sanitizeRows(kind, rows);
  memoryCache.set(cacheKey, {
    rows: clean,
    rawSnapshot: readRaw(scope, kind),
    persisted: false,
    known: true,
  });
  void schedulePersist(scope, kind, clean);
  dispatchChanged();
  if (scope && opts.sync !== false) {
    const ops = diffSyncOps(
      kind,
      previous?.known ? previous.rows : null,
      clean,
    );
    if (ops.length) void queueRoutineOps(scope, ops);
  }
}

export function writeRoutineItems(
  items: RoutineItem[],
  scope: DataScope = getActiveDataScope(),
  opts: WriteRoutineOptions = {},
): void {
  writeRows(scope, 'items', items, opts);
}

export function writeRoutineLog(
  log: RoutineLogEntry[],
  scope: DataScope = getActiveDataScope(),
  opts: WriteRoutineOptions = {},
): void {
  writeRows(scope, 'log', log, opts);
}

/** Insert or replace an item; returns the stored item, or null if invalid. */
export function upsertRoutineItem(
  input: Partial<RoutineItem> & { name: string },
  scope: DataScope = getActiveDataScope(),
  now: number = Date.now(),
): RoutineItem | null {
  if (
    deferUntilHydrated(scope, ['items'], () =>
      upsertRoutineItem(input, scope, now),
    )
  ) {
    return sanitizeRoutineItem({ ...input, updatedAt: now }, now);
  }
  const items = readRoutineItems(scope);
  const existing = input.id ? items.find((i) => i.id === input.id) : undefined;
  const candidate = sanitizeRoutineItem(
    {
      ...existing,
      ...input,
      createdAt: existing?.createdAt ?? input.createdAt ?? now,
      updatedAt: now,
    },
    now,
  );
  const scheduleChanged =
    existing !== undefined &&
    candidate !== null &&
    (JSON.stringify(existing.times) !== JSON.stringify(candidate.times) ||
      JSON.stringify(existing.days) !== JSON.stringify(candidate.days) ||
      existing.startDate !== candidate.startDate ||
      existing.endDate !== candidate.endDate ||
      existing.timeZone !== candidate.timeZone ||
      existing.scheduleMode !== candidate.scheduleMode ||
      existing.pausedFrom !== candidate.pausedFrom ||
      existing.pausedUntil !== candidate.pausedUntil ||
      existing.enabled !== candidate.enabled);
  const item = candidate
    ? {
        ...candidate,
        scheduleVersion: existing
          ? existing.scheduleVersion + (scheduleChanged ? 1 : 0)
          : candidate.scheduleVersion,
      }
    : null;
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
  if (
    deferUntilHydrated(scope, ['items', 'log'], () =>
      deleteRoutineItem(id, scope),
    )
  ) {
    return;
  }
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
  if (deferUntilHydrated(scope, ['log'], () => upsertLogEntry(entry, scope))) {
    return entry;
  }
  const log = readRoutineLog(scope).filter(
    (e) =>
      !(e.itemId === entry.itemId && e.scheduledFor === entry.scheduledFor),
  );
  writeRoutineLog([...log, entry], scope);
  return entry;
}

/** True when `dateKey` falls inside the item's pause window (#499). */
export function isPausedOn(
  item: Pick<RoutineItem, 'pausedFrom' | 'pausedUntil'>,
  dateKey: string,
): boolean {
  return Boolean(
    item.pausedFrom &&
    item.pausedUntil &&
    dateKey >= item.pausedFrom &&
    dateKey <= item.pausedUntil,
  );
}

/** True when the item is paused today (auto-resumes after pausedUntil). */
export function isCurrentlyPaused(
  item: Pick<RoutineItem, 'pausedFrom' | 'pausedUntil'>,
  now: Date = new Date(),
): boolean {
  return isPausedOn(item, localDateKey(now));
}

/**
 * Pause a reminder from today through `pausedUntil` (inclusive);
 * it resumes automatically the next day. Extending an active pause
 * keeps the original start so already-paused days stay excluded
 * from history. A past/invalid date is a no-op (null). Goes through
 * upsert, so the encrypted store + pending-sync queue apply.
 */
export function pauseRoutineItem(
  id: string,
  pausedUntil: string,
  scope: DataScope = getActiveDataScope(),
  now: Date = new Date(),
): RoutineItem | null {
  const today = localDateKey(now);
  if (!isValidDateKey(pausedUntil) || pausedUntil < today) return null;
  const item = readRoutineItems(scope).find((i) => i.id === id);
  if (!item) return null;
  const pausedFrom = isCurrentlyPaused(item, now) ? item.pausedFrom : today;
  return upsertRoutineItem({ ...item, pausedFrom, pausedUntil }, scope);
}

/** Cancel a pause; the reminder is active again immediately. */
export function resumeRoutineItem(
  id: string,
  scope: DataScope = getActiveDataScope(),
): RoutineItem | null {
  const item = readRoutineItems(scope).find((i) => i.id === id);
  if (!item) return null;
  return upsertRoutineItem(
    { ...item, pausedFrom: undefined, pausedUntil: undefined },
    scope,
  );
}

/**
 * Undo a taken/skipped mark (#496): restore the exact previous log
 * state — a prior snooze marker comes back, or the entry is removed
 * when there was none. Uses the same encrypted store + pending-sync
 * queue as mark/snooze (replace/delete ops), so it works offline.
 * A restored marker gets a fresh `at` so sync merge (newer wins)
 * cannot resurrect the undone mark from the cloud copy.
 */
export function restoreOccurrenceLog(
  itemId: string,
  scheduledFor: string,
  previous: RoutineLogEntry | null,
  scope: DataScope = getActiveDataScope(),
  now: Date = new Date(),
): void {
  if (previous) {
    upsertLogEntry(
      {
        ...previous,
        id: routineLogDocId(itemId, scheduledFor),
        itemId,
        scheduledFor,
        at: now.toISOString(),
      },
      scope,
    );
    return;
  }
  if (
    deferUntilHydrated(scope, ['log'], () =>
      restoreOccurrenceLog(itemId, scheduledFor, null, scope, now),
    )
  ) {
    return;
  }
  writeRoutineLog(
    readRoutineLog(scope).filter(
      (e) => !(e.itemId === itemId && e.scheduledFor === scheduledFor),
    ),
    scope,
  );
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
    {
      id: routineLogDocId(itemId, scheduledFor),
      itemId,
      scheduledFor,
      status,
      at: now.toISOString(),
    },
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
      id: routineLogDocId(itemId, scheduledFor),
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
/* Cloud sync (signed-in only; guests never leave the device)          */
/* ------------------------------------------------------------------ */

export const ROUTINE_ITEMS_COLLECTION = 'routineItems';
export const ROUTINE_LOG_COLLECTION = 'routineLog';
const DELETED_ROUTINE_DOC = 'deletedRoutine';

type SyncOp = Omit<PendingSyncOp, 'id' | 'queuedAt' | 'attempts'>;

/** Deterministic log doc id: one doc per occurrence, no orphans. */
export const routineLogDocId = (itemId: string, scheduledFor: string) =>
  `log_${itemId}_${scheduledFor}`;

const occurrenceKey = (e: RoutineLogEntry) => `${e.itemId}|${e.scheduledFor}`;

function diffSyncOps(
  kind: RoutineKind,
  previous: RoutineRow[] | null,
  next: RoutineRow[],
): SyncOp[] {
  const collection =
    kind === 'items' ? ROUTINE_ITEMS_COLLECTION : ROUTINE_LOG_COLLECTION;
  const ops: SyncOp[] = [];
  const prevById = new Map((previous ?? []).map((r) => [r.id, r]));
  for (const row of next) {
    const prev = prevById.get(row.id);
    if (!prev || JSON.stringify(prev) !== JSON.stringify(row)) {
      ops.push({
        collection,
        docId: row.id,
        kind: 'replace',
        data: row as unknown as Record<string, unknown>,
      });
    }
  }
  // Deletes only when the previous state is known (hydrated): a cold
  // write must never delete cloud rows it has not seen yet.
  if (previous) {
    const nextIds = new Set(next.map((r) => r.id));
    for (const row of previous) {
      if (!nextIds.has(row.id)) {
        ops.push({ collection, docId: row.id, kind: 'delete' });
      }
    }
  }
  return ops;
}

async function writeOpToCloud(uid: string, op: PendingSyncOp): Promise<void> {
  const db = await import('./db');
  if (op.kind === 'delete') await db.deleteItem(uid, op.collection, op.docId);
  else if (op.kind === 'replace') {
    await db.replaceUserDoc(uid, op.collection, op.docId, op.data ?? {});
  } else await db.setUserDoc(uid, op.collection, op.docId, op.data ?? {});
}

/**
 * Enqueue ops (coalesced per document by the shared pending-sync
 * queue), maintain delete tombstones, then try to flush immediately.
 * Failures stay queued for mount/reconnect retry — local data is
 * already saved either way.
 */
const queueChains = new Map<string, Promise<number>>();

export function queueRoutineOps(uid: string, ops: SyncOp[]): Promise<number> {
  // Serialize: rapid writes (add → edit → delete) each enqueue
  // fire-and-forget; unserialized read-modify-write of the queue
  // would let an earlier replace overwrite a later delete.
  const chain = (queueChains.get(uid) ?? Promise.resolve(0)).then(() =>
    queueRoutineOpsInner(uid, ops),
  );
  queueChains.set(uid, chain);
  return chain;
}

async function queueRoutineOpsInner(
  uid: string,
  ops: SyncOp[],
): Promise<number> {
  const { enqueuePendingSync, mutatePendingSync, processPendingSync } =
    await import('./checkinStorage');
  // Serialised with every other pending-sync writer (check-in
  // enqueue/tombstones/flush) via mutatePendingSync (P0-1).
  let tombstones: Record<string, number> | null = null;
  await mutatePendingSync(uid, (state) => {
    const next = { ...(state.deletedRoutineIds ?? {}) };
    let changed = false;
    for (const op of ops) {
      if (op.collection !== ROUTINE_ITEMS_COLLECTION) continue;
      if (op.kind === 'delete') {
        next[op.docId] = Date.now();
        changed = true;
      } else {
        const updatedAt =
          typeof op.data?.updatedAt === 'number' ? op.data.updatedAt : 0;
        if (next[op.docId] !== undefined && updatedAt > next[op.docId]) {
          delete next[op.docId];
          changed = true;
        }
      }
    }
    if (changed) {
      state.deletedRoutineIds = next;
      tombstones = next;
    }
  });
  if (tombstones) {
    ops = [
      ...ops,
      {
        collection: 'settings',
        docId: DELETED_ROUTINE_DOC,
        // Replace, not merge: pruned tombstone ids must actually
        // leave the cloud doc, not survive in the nested map (P1-4).
        kind: 'replace',
        data: { ids: tombstones, updatedAt: Date.now() },
      },
    ];
  }
  await enqueuePendingSync(uid, ops);
  return processPendingSync(uid, (op) => writeOpToCloud(uid, op));
}

/** Flush the shared pending-sync queue (routine + check-in ops). */
export async function flushRoutineSync(uid: string): Promise<number> {
  const { processPendingSync } = await import('./checkinStorage');
  return processPendingSync(uid, (op) => writeOpToCloud(uid, op));
}

const syncInFlight = new Map<string, Promise<RoutineSyncResult>>();

export interface RoutineSyncResult {
  /** Cloud fetch succeeded (false = offline / rules not published). */
  ok: boolean;
  /** Ops still queued after the attempt. */
  remaining: number;
  /** Ops parked after permanent cloud rejection (not retrying). */
  quarantined: number;
}

function mergeItems(
  local: RoutineItem[],
  cloud: RoutineItem[],
  tombstones: Record<string, number>,
): RoutineItem[] {
  const byId = new Map<string, RoutineItem>();
  for (const item of cloud) byId.set(item.id, item);
  for (const item of local) {
    const cur = byId.get(item.id);
    if (!cur || item.updatedAt >= cur.updatedAt) byId.set(item.id, item);
  }
  return [...byId.values()].filter(
    (item) => (tombstones[item.id] ?? 0) < item.updatedAt,
  );
}

function mergeLog(
  local: RoutineLogEntry[],
  cloud: RoutineLogEntry[],
  tombstones: Record<string, number>,
): RoutineLogEntry[] {
  const byKey = new Map<string, RoutineLogEntry>();
  for (const entry of [...cloud, ...local]) {
    // Entries logged after the delete belong to a recreated item and
    // stay; only pre-delete entries are dropped with the tombstone.
    const tombstone = tombstones[entry.itemId] ?? 0;
    if (tombstone > 0 && Date.parse(entry.at) <= tombstone) continue;
    const key = occurrenceKey(entry);
    const cur = byKey.get(key);
    if (!cur || entry.at >= cur.at) byKey.set(key, entry);
  }
  return [...byKey.values()].sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * Second-device wipe guard: local rows last touched at/before a
 * delete-all wipe (settings/dataTombstones.wipedAt) that are no
 * longer in the cloud were deleted by that wipe — drop them instead
 * of pushing them back. Rows still in the cloud (recreated /
 * re-imported after the wipe) and rows touched after it are kept.
 */
export function dropPreWipeRoutineRows(
  items: RoutineItem[],
  log: RoutineLogEntry[],
  cloudItemIds: ReadonlySet<string>,
  cloudLogIds: ReadonlySet<string>,
  wipedAt: number,
): { items: RoutineItem[]; log: RoutineLogEntry[] } {
  if (!wipedAt || wipedAt <= 0) return { items, log };
  return {
    items: items.filter((i) => cloudItemIds.has(i.id) || i.updatedAt > wipedAt),
    log: log.filter((e) => cloudLogIds.has(e.id) || Date.parse(e.at) > wipedAt),
  };
}

/**
 * Local truth after a cloud pull (P0-4): rows present in the
 * pre-pull snapshot but gone from the fresh local state were
 * deleted while the pull was in flight. Unioning snapshot+fresh
 * (the old race guard) resurrected them locally and pushed them
 * back to the cloud. Fresh state wins; disappearances are
 * reported so the cloud copies can be filtered/deleted too.
 */
export function reconcileRoutineAfterPull(
  snapshotItems: RoutineItem[],
  freshItems: RoutineItem[],
  snapshotLog: RoutineLogEntry[],
  freshLog: RoutineLogEntry[],
): {
  items: RoutineItem[];
  log: RoutineLogEntry[];
  deletedItemIds: Set<string>;
  deletedLogKeys: Set<string>;
} {
  const freshItemIds = new Set(freshItems.map((i) => i.id));
  const freshLogKeys = new Set(freshLog.map((e) => occurrenceKey(e)));
  return {
    items: freshItems,
    log: freshLog,
    deletedItemIds: new Set(
      snapshotItems.filter((i) => !freshItemIds.has(i.id)).map((i) => i.id),
    ),
    deletedLogKeys: new Set(
      snapshotLog
        .filter((e) => !freshLogKeys.has(occurrenceKey(e)))
        .map((e) => occurrenceKey(e)),
    ),
  };
}

/**
 * Full signed-in sync: flush queued writes, pull the account's
 * routineItems/routineLog, merge by id (newer wins, delete
 * tombstones win over stale copies), push anything the cloud is
 * Guest-scope rows are NEVER adopted into an account (shared-device
 * privacy); guest export/restore is the explicit transfer path.
 * missing, and save the merged result to the encrypted local cache.
 * Any failure (offline, permission-denied because new rules are not
 * published yet) leaves local data fully usable and ops queued.
 */
export function syncRoutineWithCloud(uid: string): Promise<RoutineSyncResult> {
  // Cloud-sync consent withdrawal (F24): local medicine data keeps
  // working on this device; nothing is pushed or pulled.
  if (!isConsentGranted('cloud-sync', uid)) {
    return Promise.resolve({ ok: false, remaining: 0, quarantined: 0 });
  }
  const existing = syncInFlight.get(uid);
  if (existing) return existing;
  const job = (async (): Promise<RoutineSyncResult> => {
    const [localItems, localLog] = await Promise.all([
      readRoutineItemsAsync(uid),
      readRoutineLogAsync(uid),
    ]);
    const { readPendingSync } = await import('./checkinStorage');
    const pending = await readPendingSync(uid);
    let tombstones: Record<string, number> = {
      ...(pending.deletedRoutineIds ?? {}),
    };

    let cloudItems: RoutineItem[] | null = null;
    let cloudLog: RoutineLogEntry[] | null = null;
    let wipedAt = 0;
    try {
      const db = await import('./db');
      // Generation first: queued pre-wipe ops must be pruned by the
      // flush below, not pushed back into the wiped account.
      try {
        const pre = await db.getUserDoc<{ wipedAt?: number }>(
          uid,
          'settings',
          'dataTombstones',
        );
        if (typeof pre?.wipedAt === 'number' && pre.wipedAt > 0) {
          wipedAt = pre.wipedAt;
          const { rememberWipedAt } = await import('./checkinStorage');
          rememberWipedAt(uid, wipedAt);
        }
      } catch {
        /* flush + row guard below still apply */
      }
      await flushRoutineSync(uid);
      const [rawItems, rawLog, remoteTombstones, dataTombstones] =
        await Promise.all([
          db.listUserDocs(uid, ROUTINE_ITEMS_COLLECTION),
          db.listUserDocs(uid, ROUTINE_LOG_COLLECTION),
          db.getUserDoc<{ ids?: Record<string, number> }>(
            uid,
            'settings',
            DELETED_ROUTINE_DOC,
          ),
          db.getUserDoc<{ wipedAt?: number }>(
            uid,
            'settings',
            'dataTombstones',
          ),
        ]);
      cloudItems = sanitizeRows('items', rawItems) as RoutineItem[];
      cloudLog = sanitizeRows('log', rawLog) as RoutineLogEntry[];
      if (typeof dataTombstones?.wipedAt === 'number') {
        wipedAt = dataTombstones.wipedAt;
      }
      for (const [id, at] of Object.entries(remoteTombstones?.ids ?? {})) {
        if (typeof at === 'number') {
          tombstones[id] = Math.max(tombstones[id] ?? 0, at);
        }
      }
    } catch {
      /* offline / rules unpublished: local + queue carry on */
    }

    // Race guard: re-read local rows + tombstones after the pull.
    // Anything added/taken/deleted while sync was awaiting must win
    // over the snapshot taken at sync start, not be overwritten by
    // the stale merge (a just-added medicine vanished for the
    // session; a just-deleted one reappeared and could remind).
    const [freshItems, freshLog, pendingNow] = await Promise.all([
      readRoutineItemsAsync(uid),
      readRoutineLogAsync(uid),
      readPendingSync(uid),
    ]);
    for (const [id, at] of Object.entries(pendingNow.deletedRoutineIds ?? {})) {
      tombstones[id] = Math.max(tombstones[id] ?? 0, at);
    }
    const reconciled = reconcileRoutineAfterPull(
      localItems,
      freshItems,
      localLog,
      freshLog,
    );
    const snapshotItems = reconciled.items;
    const snapshotLog = reconciled.log;
    // A delete during the pull tombstones the item even if its
    // queued delete has not landed in pending-sync yet, and the
    // cloud copies of deleted items/log entries are filtered out
    // of the merge so they cannot resurrect (P0-4).
    for (const id of reconciled.deletedItemIds) {
      tombstones[id] = Math.max(tombstones[id] ?? 0, Date.now());
    }
    const cloudItemsAll = cloudItems;
    const cloudLogAll = cloudLog;
    if (cloudItems) {
      cloudItems = cloudItems.filter(
        (i) => !reconciled.deletedItemIds.has(i.id),
      );
    }
    if (cloudLog) {
      cloudLog = cloudLog.filter(
        (e) =>
          !reconciled.deletedLogKeys.has(occurrenceKey(e)) &&
          !reconciled.deletedItemIds.has(e.itemId),
      );
    }
    // Wipe guard only when the pull succeeded: offline, "not in
    // cloud" proves nothing and local rows must carry on.
    const guarded =
      cloudItems !== null && cloudLog !== null
        ? dropPreWipeRoutineRows(
            snapshotItems,
            snapshotLog,
            new Set(cloudItems.map((i) => i.id)),
            new Set(cloudLog.map((e) => e.id)),
            wipedAt,
          )
        : { items: snapshotItems, log: snapshotLog };
    const mergedItems = mergeItems(guarded.items, cloudItems ?? [], tombstones);
    const mergedLog = mergeLog(guarded.log, cloudLog ?? [], tombstones);
    // Recreated-after-delete items clear their tombstone.
    for (const item of mergedItems) delete tombstones[item.id];

    writeRoutineItems(mergedItems, uid, { sync: false });
    writeRoutineLog(mergedLog, uid, { sync: false });

    const ops: SyncOp[] = [];
    const cloudItemById = new Map((cloudItems ?? []).map((i) => [i.id, i]));
    for (const item of mergedItems) {
      const cloud = cloudItemById.get(item.id);
      if (!cloud || JSON.stringify(cloud) !== JSON.stringify(item)) {
        ops.push({
          collection: ROUTINE_ITEMS_COLLECTION,
          docId: item.id,
          kind: 'replace',
          data: item as unknown as Record<string, unknown>,
        });
      }
    }
    if (cloudItemsAll) {
      const mergedIds = new Set(mergedItems.map((i) => i.id));
      for (const item of cloudItemsAll) {
        if (!mergedIds.has(item.id)) {
          ops.push({
            collection: ROUTINE_ITEMS_COLLECTION,
            docId: item.id,
            kind: 'delete',
          });
        }
      }
    }
    const cloudLogById = new Map((cloudLog ?? []).map((e) => [e.id, e]));
    for (const entry of mergedLog) {
      const cloud = cloudLogById.get(entry.id);
      if (!cloud || JSON.stringify(cloud) !== JSON.stringify(entry)) {
        ops.push({
          collection: ROUTINE_LOG_COLLECTION,
          docId: entry.id,
          kind: 'replace',
          data: entry as unknown as Record<string, unknown>,
        });
      }
    }
    if (cloudLogAll) {
      const mergedLogIds = new Set(mergedLog.map((e) => e.id));
      for (const entry of cloudLogAll) {
        if (!mergedLogIds.has(entry.id)) {
          ops.push({
            collection: ROUTINE_LOG_COLLECTION,
            docId: entry.id,
            kind: 'delete',
          });
        }
      }
    }
    const { mutatePendingSync } = await import('./checkinStorage');
    await mutatePendingSync(uid, (state) => {
      // Merge with tombstones recorded during the sync instead of
      // overwriting them with this sync's snapshot.
      const merged = { ...tombstones };
      for (const [id, at] of Object.entries(state.deletedRoutineIds ?? {})) {
        merged[id] = Math.max(merged[id] ?? 0, at);
      }
      for (const item of mergedItems) {
        if ((merged[item.id] ?? 0) < item.updatedAt) delete merged[item.id];
      }
      state.deletedRoutineIds = merged;
      tombstones = merged;
    });
    ops.push({
      collection: 'settings',
      docId: DELETED_ROUTINE_DOC,
      kind: 'replace',
      data: { ids: tombstones, updatedAt: Date.now() },
    });
    const remaining = await queueRoutineOps(uid, ops);
    const quarantined = (await readPendingSync(uid)).deadLetter?.length ?? 0;
    return { ok: cloudItems !== null, remaining, quarantined };
  })();
  syncInFlight.set(uid, job);
  void job.finally(() => {
    if (syncInFlight.get(uid) === job) syncInFlight.delete(uid);
  });
  return job;
}

/* ------------------------------------------------------------------ */
/* Schedule                                                            */
/* ------------------------------------------------------------------ */

export function itemActiveOn(item: RoutineItem, dateKey: string): boolean {
  if (item.startDate && dateKey < item.startDate) return false;
  if (item.endDate && dateKey > item.endDate) return false;
  if (item.days.length === 0) return true;
  return item.days.includes(weekdayOfDateKey(dateKey));
}

/** Occurrences of enabled items on one local date, earliest first. */
export function occurrencesForDate(
  items: RoutineItem[],
  date: Date | string,
  opts: { includeDisabled?: boolean; includePaused?: boolean } = {},
): RoutineOccurrence[] {
  const dateKey = typeof date === 'string' ? date : localDateKey(date);
  if (!isValidDateKey(dateKey)) return [];
  const out: RoutineOccurrence[] = [];
  for (const item of items) {
    if (!item.enabled && !opts.includeDisabled) continue;
    // Paused occurrences never fire / show as due (#499); history
    // opts in so resolved marks inside a pause still count.
    if (!opts.includePaused && isPausedOn(item, dateKey)) continue;
    if (!itemActiveOn(item, dateKey)) continue;
    for (const time of item.times) {
      out.push({
        item,
        itemId: item.id,
        date: dateKey,
        time,
        scheduledFor: `${dateKey}T${time}`,
        at: occurrenceDate(dateKey, time, item),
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
  const startKey = dateKeyInZone(now, routineEffectiveTimeZone(item));
  // A weekly schedule repeats within 7 days; the wider bound only
  // covers a future startDate.
  for (let offset = 0; offset <= 370; offset += 1) {
    const dateKey = addDaysToDateKey(startKey, offset);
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
      includePaused: true,
    })) {
      // Nothing was missed before the reminder existed.
      if (dateKey < localDateKey(new Date(occurrence.item.createdAt))) continue;
      const state = dueState(occurrence, log, now);
      // Paused occurrences are not missed (#499); a mark actually
      // recorded inside the pause still counts as taken/skipped.
      if (
        isPausedOn(occurrence.item, dateKey) &&
        state !== 'taken' &&
        state !== 'skipped'
      ) {
        continue;
      }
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
 * One VEVENT per enabled item × time. `elapsed` items carry their
 * stored IANA zone (TZID) so the calendar keeps them anchored;
 * wall-clock items use floating local time, matching the in-app
 * device-zone schedule (#389). RRULE repeats weekly on the chosen
 * days, and a VALARM fires at the event time. The UID includes
 * scheduleVersion:
 * re-importing after an edit replaces the old event instead of
 * duplicating it. This is the reliable-reminder path: the phone
 * calendar notifies even when this app is closed.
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
    // Paused items export from their resume day, so the calendar
    // stays silent during the pause and resumes after it (#499).
    const resumeKey =
      item.pausedUntil && item.pausedUntil >= todayKey
        ? (() => {
            const resume = parseDateKey(item.pausedUntil);
            resume.setDate(resume.getDate() + 1);
            return localDateKey(resume);
          })()
        : todayKey;
    const from =
      item.startDate && item.startDate > resumeKey ? item.startDate : resumeKey;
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
      const anchored = item.scheduleMode === 'elapsed';
      const zone = routineEffectiveTimeZone(item);
      const start = occurrenceDate(firstKey, time, item);
      const end = new Date(start.getTime() + 15 * 60_000);
      const endKey = dateKeyInZone(end, zone);
      const endParts = new Intl.DateTimeFormat('en-GB', {
        timeZone: zone,
        hourCycle: 'h23',
        hour: '2-digit',
        minute: '2-digit',
      }).formatToParts(end);
      const endTime = `${endParts.find((p) => p.type === 'hour')?.value ?? '00'}:${endParts.find((p) => p.type === 'minute')?.value ?? '00'}`;
      lines.push(
        'BEGIN:VEVENT',
        `UID:${item.id}-${time.replace(':', '')}-v${item.scheduleVersion}@panic-support`,
        `DTSTAMP:${icsUtcStamp(now)}`,
        anchored
          ? `DTSTART;TZID=${item.timeZone}:${icsLocal(firstKey, time)}`
          : `DTSTART:${icsLocal(firstKey, time)}`,
        anchored
          ? `DTEND;TZID=${item.timeZone}:${icsLocal(endKey, endTime)}`
          : `DTEND:${icsLocal(endKey, endTime)}`,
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

/**
 * Occurrences due right now. Each item's "today" is read in its
 * effective zone (anchor zone for elapsed, device zone for
 * wall-clock); yesterday covers late snoozes across midnight.
 */
export function dueOccurrences(
  items: RoutineItem[],
  log: RoutineLogEntry[],
  now: Date = new Date(),
): RoutineOccurrence[] {
  const out: RoutineOccurrence[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const todayKey = dateKeyInZone(now, routineEffectiveTimeZone(item));
    for (const dateKey of [addDaysToDateKey(todayKey, -1), todayKey]) {
      for (const occurrence of occurrencesForDate([item], dateKey)) {
        const key = routineJobId(occurrence);
        if (seen.has(key)) continue;
        seen.add(key);
        if (dueState(occurrence, log, now) === 'due') out.push(occurrence);
      }
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** Each item's occurrences on its effective zone's current day. */
export function todayOccurrences(
  items: RoutineItem[],
  now: Date = new Date(),
): RoutineOccurrence[] {
  return items
    .flatMap((item) =>
      occurrencesForDate([item], dateKeyInZone(now, routineEffectiveTimeZone(item))),
    )
    .sort(
      (a, b) =>
        a.at.getTime() - b.at.getTime() ||
        a.item.name.localeCompare(b.item.name),
    );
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
