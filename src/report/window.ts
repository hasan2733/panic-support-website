/**
 * Calendar window for a report period. Works only on YYYY-MM-DD strings:
 * no local-midnight Date parsing and no toISOString, so the window is the
 * same in every timezone and across DST changes (#253).
 */
import { localDateKey, shiftDateKey } from '../lib/checkin';
import type { ReportPeriod } from './types';

export const PERIOD_DAYS: Record<ReportPeriod, number> = {
  week: 7,
  month: 30,
  year: 365,
};

export interface ReportWindow {
  start: string; // first day, inclusive (YYYY-MM-DD)
  end: string; // last day, inclusive (YYYY-MM-DD)
  daysInPeriod: number;
}

/** Window ending on `end`, default today's local date. Both ends inclusive. */
export function reportWindow(
  period: ReportPeriod,
  end: string = localDateKey(),
): ReportWindow {
  const daysInPeriod = PERIOD_DAYS[period];
  return { start: shiftDateKey(end, -(daysInPeriod - 1)), end, daysInPeriod };
}

/** Same-length window immediately before `current` (#482). */
export function previousReportWindow(current: ReportWindow): ReportWindow {
  return {
    start: shiftDateKey(current.start, -current.daysInPeriod),
    end: shiftDateKey(current.start, -1),
    daysInPeriod: current.daysInPeriod,
  };
}

/** True when a YYYY-MM-DD date falls inside the window, both ends included. */
export function inReportWindow(date: string, w: ReportWindow): boolean {
  return date >= w.start && date <= w.end;
}
