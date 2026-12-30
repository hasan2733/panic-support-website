/**
 * Open/closed status for helplines (#475), computed in Asia/Dhaka
 * time regardless of the device timezone. Only verified structured
 * hours produce a status; unknown hours return null so the UI shows
 * no badge instead of guessing. A closed line stays visible and
 * callable — this only informs, it never blocks dialling.
 */
import type { HelplineHours } from '../data/helplines';

export type HelplineStatus =
  | { state: 'open' }
  | { state: 'closed'; opensAt: string };

const DHAKA_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dhaka',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Minutes since midnight in Asia/Dhaka for the given instant. */
export function dhakaMinutes(now: Date): number {
  const parts = DHAKA_TIME.formatToParts(now);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return (hour % 24) * 60 + minute;
}

function parseHhMm(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Status at `now`. Open minute is inclusive, close minute exclusive
 * (a 15:00–03:00 line is open at 15:00 and 02:59, closed at 03:00).
 * Overnight windows (close <= open) wrap past midnight. Invalid or
 * absent hours return null (no badge).
 */
export function helplineStatus(
  hours: HelplineHours | undefined,
  now: Date,
): HelplineStatus | null {
  if (!hours) return null;
  if (hours.kind === '24h') return { state: 'open' };
  const open = parseHhMm(hours.open);
  const close = parseHhMm(hours.close);
  if (open === null || close === null || open === close) return null;
  const t = dhakaMinutes(now);
  const isOpen =
    close > open ? t >= open && t < close : t >= open || t < close;
  return isOpen ? { state: 'open' } : { state: 'closed', opensAt: hours.open };
}
