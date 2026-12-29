/**
 * Pure progress, unlock, reflection, merge, and scoped localStorage
 * helpers for the 14-day Calm Skills Path.
 *
 * Unlock rules:
 * - Day 1 is always unlocked.
 * - Day N unlocks as soon as Day N-1 is completed (completion-based,
 *   never calendar-locked).
 * - Users can redo any finished day without resetting progress or
 *   losing unlock state.
 * - Missed days never punish, expire, or reset streaks.
 */
import { alwaysScopedKey, type DataScope } from '../../lib/dataStores';

export const CALM_SKILLS_STORAGE_KEY_BASE = 'psw_calm_skills_path';
export const CALM_SKILLS_SETTINGS_DOC = 'calmSkillsPath';
export const CALM_SKILLS_TOTAL_DAYS = 14;
export const MAX_REFLECTION_LENGTH = 1200;

export interface SkillDayProgress {
  completedAt: number;
  reflection: string;
  redoCount: number;
}

export interface CalmSkillsState {
  v: 1;
  completedDays: Record<string, SkillDayProgress>;
  reflections: Record<string, string>;
  updatedAt: number;
  lastOpenedDay: number | null;
}

export type DayStatus = 'done' | 'current' | 'locked';

export const calmSkillsStorageKey = (scope: DataScope): string =>
  alwaysScopedKey(CALM_SKILLS_STORAGE_KEY_BASE, scope);

export function emptyCalmSkillsState(): CalmSkillsState {
  return {
    v: 1,
    completedDays: {},
    reflections: {},
    updatedAt: 0,
    lastOpenedDay: null,
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function clampDay(day: number): number | null {
  if (!Number.isInteger(day) || day < 1 || day > CALM_SKILLS_TOTAL_DAYS) {
    return null;
  }
  return day;
}

function cleanText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.slice(0, MAX_REFLECTION_LENGTH);
}

/** Validate and normalize any untrusted backup/storage/Firestore payload. */
export function normalizeCalmSkillsState(raw: unknown): CalmSkillsState {
  if (!isPlainObject(raw)) return emptyCalmSkillsState();
  const completedDays: Record<string, SkillDayProgress> = {};
  if (isPlainObject(raw.completedDays)) {
    for (const [key, entry] of Object.entries(raw.completedDays)) {
      const day = clampDay(Number(key));
      if (!day || !isPlainObject(entry)) continue;
      const completedAt =
        typeof entry.completedAt === 'number' &&
        Number.isFinite(entry.completedAt) &&
        entry.completedAt > 0
          ? entry.completedAt
          : 0;
      if (completedAt <= 0) continue;
      const redoCount =
        typeof entry.redoCount === 'number' &&
        Number.isInteger(entry.redoCount) &&
        entry.redoCount >= 0
          ? Math.min(entry.redoCount, 1000)
          : 0;
      completedDays[String(day)] = {
        completedAt,
        reflection: cleanText(entry.reflection),
        redoCount,
      };
    }
  }
  const reflections: Record<string, string> = {};
  if (isPlainObject(raw.reflections)) {
    for (const [key, val] of Object.entries(raw.reflections)) {
      const day = clampDay(Number(key));
      if (!day) continue;
      const text = cleanText(val);
      if (text) reflections[String(day)] = text;
    }
  }
  const updatedAt =
    typeof raw.updatedAt === 'number' &&
    Number.isFinite(raw.updatedAt) &&
    raw.updatedAt >= 0
      ? raw.updatedAt
      : 0;
  const lastOpenedDay =
    typeof raw.lastOpenedDay === 'number' ? clampDay(raw.lastOpenedDay) : null;
  return { v: 1, completedDays, reflections, updatedAt, lastOpenedDay };
}

export function isDayCompleted(state: CalmSkillsState, day: number): boolean {
  const valid = clampDay(day);
  if (!valid) return false;
  return Boolean(state.completedDays[String(valid)]);
}

export function isDayUnlocked(state: CalmSkillsState, day: number): boolean {
  const valid = clampDay(day);
  if (!valid) return false;
  if (valid === 1) return true;
  return isDayCompleted(state, valid - 1);
}

/** First unlocked incomplete day, or null when all 14 days are complete. */
export function getCurrentDay(state: CalmSkillsState): number | null {
  for (let d = 1; d <= CALM_SKILLS_TOTAL_DAYS; d += 1) {
    if (!isDayCompleted(state, d) && isDayUnlocked(state, d)) {
      return d;
    }
  }
  return null;
}

export function getDayStatus(state: CalmSkillsState, day: number): DayStatus {
  if (isDayCompleted(state, day)) return 'done';
  if (getCurrentDay(state) === day) return 'current';
  return 'locked';
}

export function getProgressSummary(state: CalmSkillsState): {
  completedCount: number;
  totalDays: number;
  percent: number;
  allDone: boolean;
  currentDay: number | null;
} {
  let completedCount = 0;
  for (let d = 1; d <= CALM_SKILLS_TOTAL_DAYS; d += 1) {
    if (isDayCompleted(state, d)) completedCount += 1;
  }
  return {
    completedCount,
    totalDays: CALM_SKILLS_TOTAL_DAYS,
    percent: Math.round((completedCount / CALM_SKILLS_TOTAL_DAYS) * 100),
    allDone: completedCount === CALM_SKILLS_TOTAL_DAYS,
    currentDay: getCurrentDay(state),
  };
}

export function getDayReflection(state: CalmSkillsState, day: number): string {
  const key = String(day);
  return state.reflections[key] ?? state.completedDays[key]?.reflection ?? '';
}

export function saveReflection(
  state: CalmSkillsState,
  day: number,
  reflection: string,
  now = Date.now(),
): CalmSkillsState {
  const valid = clampDay(day);
  if (!valid || !isDayUnlocked(state, valid)) return state;
  const key = String(valid);
  const text = cleanText(reflection);
  const nextReflections = { ...state.reflections };
  if (text) nextReflections[key] = text;
  else delete nextReflections[key];
  const existing = state.completedDays[key];
  const nextCompleted = existing
    ? { ...state.completedDays, [key]: { ...existing, reflection: text } }
    : state.completedDays;
  return {
    ...state,
    completedDays: nextCompleted,
    reflections: nextReflections,
    updatedAt: Math.max(now, state.updatedAt + 1),
    lastOpenedDay: valid,
  };
}

export function completeDay(
  state: CalmSkillsState,
  day: number,
  reflection: string,
  now = Date.now(),
): CalmSkillsState {
  const valid = clampDay(day);
  if (!valid || !isDayUnlocked(state, valid)) return state;
  const key = String(valid);
  const existing = state.completedDays[key];
  const text = cleanText(reflection);
  const nextReflections = { ...state.reflections };
  if (text) nextReflections[key] = text;
  else delete nextReflections[key];
  return {
    v: 1,
    completedDays: {
      ...state.completedDays,
      [key]: {
        completedAt: existing ? existing.completedAt : now,
        reflection: text,
        redoCount: existing ? existing.redoCount + 1 : 0,
      },
    },
    reflections: nextReflections,
    updatedAt: Math.max(now, state.updatedAt + 1),
    lastOpenedDay: valid,
  };
}

export function markDayOpened(
  state: CalmSkillsState,
  day: number,
): CalmSkillsState {
  const valid = clampDay(day);
  if (!valid || !isDayUnlocked(state, valid) || state.lastOpenedDay === valid) {
    return state;
  }
  return { ...state, lastOpenedDay: valid };
}

/**
 * Union-merge two states (e.g. local + Firestore or backup import).
 * Never loses a completed day; keeps higher redoCount and newer reflection.
 */
export function mergeCalmSkillsStates(
  a: CalmSkillsState,
  b: CalmSkillsState,
): CalmSkillsState {
  const completedDays: Record<string, SkillDayProgress> = {};
  for (let d = 1; d <= CALM_SKILLS_TOTAL_DAYS; d += 1) {
    const key = String(d);
    const ea = a.completedDays[key];
    const eb = b.completedDays[key];
    if (ea && eb) {
      const preferB = b.updatedAt >= a.updatedAt;
      completedDays[key] = {
        completedAt: Math.min(ea.completedAt, eb.completedAt),
        reflection: (preferB ? eb.reflection : ea.reflection) || ea.reflection || eb.reflection,
        redoCount: Math.max(ea.redoCount, eb.redoCount),
      };
    } else if (ea || eb) {
      completedDays[key] = (ea ?? eb)!;
    }
  }
  const reflections: Record<string, string> = {};
  for (let d = 1; d <= CALM_SKILLS_TOTAL_DAYS; d += 1) {
    const key = String(d);
    const preferB = b.updatedAt >= a.updatedAt;
    const text = preferB
      ? (b.reflections[key] ?? a.reflections[key] ?? completedDays[key]?.reflection ?? '')
      : (a.reflections[key] ?? b.reflections[key] ?? completedDays[key]?.reflection ?? '');
    if (text) reflections[key] = cleanText(text);
  }
  const updatedAt = Math.max(a.updatedAt, b.updatedAt);
  const lastOpenedDay =
    b.updatedAt >= a.updatedAt
      ? (b.lastOpenedDay ?? a.lastOpenedDay)
      : (a.lastOpenedDay ?? b.lastOpenedDay);
  return { v: 1, completedDays, reflections, updatedAt, lastOpenedDay };
}

export function readCalmSkillsState(scope: DataScope): CalmSkillsState {
  try {
    const raw = localStorage.getItem(calmSkillsStorageKey(scope));
    if (!raw) return emptyCalmSkillsState();
    return normalizeCalmSkillsState(JSON.parse(raw));
  } catch {
    return emptyCalmSkillsState();
  }
}

export function writeCalmSkillsState(
  state: CalmSkillsState,
  scope: DataScope,
): void {
  try {
    localStorage.setItem(calmSkillsStorageKey(scope), JSON.stringify(state));
  } catch {
    /* storage unavailable or quota exceeded */
  }
}

export function clearCalmSkillsState(scope: DataScope): void {
  try {
    localStorage.removeItem(calmSkillsStorageKey(scope));
  } catch {
    /* ignore */
  }
}
