/**
 * F14 — Calm Rehearsal record. Practice runs are marked `practice: true`
 * and stored separately from episodes/practiceSessions, so they are
 * never counted as a real episode in reports. Only a count and the
 * last practice time are kept — no narrative, no score, no streak.
 * Registered in dataStores (export/delete/logout covered), scoped so
 * guest practice is never adopted into an account.
 */
import { alwaysScopedKey, getActiveDataScope } from './dataStores';

export interface CalmRehearsalRecord {
  practice: true;
  count: number;
  lastAt: number;
}

export const CALM_REHEARSAL_KEY_BASE = 'psw_calm_rehearsals';

export function readCalmRehearsals(): CalmRehearsalRecord {
  try {
    const raw = localStorage.getItem(
      alwaysScopedKey(CALM_REHEARSAL_KEY_BASE, getActiveDataScope()),
    );
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CalmRehearsalRecord>;
      if (
        parsed.practice === true &&
        typeof parsed.count === 'number' &&
        Number.isFinite(parsed.count) &&
        Number.isInteger(parsed.count) &&
        parsed.count >= 0 &&
        typeof parsed.lastAt === 'number' &&
        Number.isFinite(parsed.lastAt) &&
        parsed.lastAt >= 0
      ) {
        return { practice: true, count: parsed.count, lastAt: parsed.lastAt };
      }
    }
  } catch {
    /* fall through to empty record */
  }
  return { practice: true, count: 0, lastAt: 0 };
}

export function recordCalmRehearsal(now = Date.now()): CalmRehearsalRecord {
  const next: CalmRehearsalRecord = {
    practice: true,
    count: readCalmRehearsals().count + 1,
    lastAt: now,
  };
  try {
    localStorage.setItem(
      alwaysScopedKey(CALM_REHEARSAL_KEY_BASE, getActiveDataScope()),
      JSON.stringify(next),
    );
  } catch {
    /* practice still counts for this session's UI */
  }
  return next;
}
