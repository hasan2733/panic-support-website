/**
 * Central locale-aware date, number, relative-time, and direction
 * formatting helpers (#385). Uses native `Intl` APIs only ($0, zero deps).
 *
 * Kept separate from `LanguageContext.tsx` so screens that do not format
 * dates/numbers pay zero entry-bundle cost.
 */
import type { Language } from './LanguageContext';
export { directionForLanguage } from './LanguageContext';

export type AppLocale = 'en-GB' | 'bn-BD';

export const localeForLanguage = (language: Language): AppLocale =>
  language === 'bn' ? 'bn-BD' : 'en-GB';

export { fromBengaliDigits, toBengaliDigits } from './digits';

export function formatNumber(
  value: number,
  language: Language,
  options?: Intl.NumberFormatOptions,
): string {
  if (!Number.isFinite(value)) return '–';
  const locale = localeForLanguage(language);
  const opts =
    language === 'bn'
      ? { numberingSystem: 'beng', ...options }
      : options;
  return new Intl.NumberFormat(locale, opts).format(value);
}

export function formatScaleValue(
  value: number,
  max: number,
  language: Language,
): string {
  const current = formatNumber(value, language);
  const upper = formatNumber(max, language);
  return language === 'bn'
    ? `${upper}-এর মধ্যে ${current}`
    : `${current} out of ${upper}`;
}

function toValidDate(value: Date | number | string): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(
  value: Date | number | string,
  language: Language,
  options: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  },
): string {
  const date = toValidDate(value);
  if (!date) return '';
  return new Intl.DateTimeFormat(localeForLanguage(language), options).format(
    date,
  );
}

export function formatTime(
  value: Date | number | string,
  language: Language,
  options: Intl.DateTimeFormatOptions = {
    hour: 'numeric',
    minute: '2-digit',
  },
): string {
  const date = toValidDate(value);
  if (!date) return '';
  return new Intl.DateTimeFormat(localeForLanguage(language), options).format(
    date,
  );
}

export function formatDateTime(
  value: Date | number | string,
  language: Language,
  options: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  },
): string {
  const date = toValidDate(value);
  if (!date) return '';
  return new Intl.DateTimeFormat(localeForLanguage(language), options).format(
    date,
  );
}

const RELATIVE_UNITS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 60 * 60],
  ['month', 30 * 24 * 60 * 60],
  ['week', 7 * 24 * 60 * 60],
  ['day', 24 * 60 * 60],
  ['hour', 60 * 60],
  ['minute', 60],
  ['second', 1],
];

export function formatRelativeTime(
  target: Date | number | string,
  language: Language,
  nowMs: number = Date.now(),
): string {
  const date = toValidDate(target);
  if (!date) return '';
  const diffSec = Math.round((date.getTime() - nowMs) / 1000);
  const absSec = Math.abs(diffSec);
  const rtf = new Intl.RelativeTimeFormat(localeForLanguage(language), {
    numeric: 'auto',
  });
  for (const [unit, unitSec] of RELATIVE_UNITS) {
    if (absSec >= unitSec || unit === 'second') {
      return rtf.format(Math.round(diffSec / unitSec), unit);
    }
  }
  return '';
}
