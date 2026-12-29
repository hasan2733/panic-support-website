import { describe, expect, it } from 'vitest';
import {
  directionForLanguage,
  fromBengaliDigits,
  formatDate,
  formatDateTime,
  formatNumber,
  formatRelativeTime,
  formatTime,
  localeForLanguage,
  toBengaliDigits,
} from './format';

describe('central locale formatters (#385)', () => {
  it('maps app languages to BCP-47 locales and text direction', () => {
    expect(localeForLanguage('en')).toBe('en-GB');
    expect(localeForLanguage('bn')).toBe('bn-BD');
    expect(directionForLanguage('en')).toBe('ltr');
    expect(directionForLanguage('bn')).toBe('ltr');
  });

  it('formats numbers with ASCII digits in EN and Bengali digits in BN', () => {
    expect(formatNumber(1234.5, 'en')).toBe('1,234.5');
    expect(formatNumber(1234.5, 'bn')).toBe('১,২৩৪.৫');
    expect(formatNumber(Number.NaN, 'en')).toBe('–');
    expect(toBengaliDigits('2026-12-27')).toBe('২০২৬-১২-২৭');
  });

  it('normalizes Bengali digits to ASCII, mixed input included (#481)', () => {
    expect(fromBengaliDigits('০১২৩৪৫৬৭৮৯')).toBe('0123456789');
    expect(fromBengaliDigits('০১7-১২3')).toBe('017-123');
    expect(fromBengaliDigits('01712345678')).toBe('01712345678');
    expect(fromBengaliDigits('')).toBe('');
    expect(fromBengaliDigits(toBengaliDigits('999'))).toBe('999');
  });

  it('formats dates, times, and datetimes consistently in en-GB and bn-BD', () => {
    const sample = new Date('2026-12-27T14:30:00Z');
    const enDate = formatDate(sample, 'en', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    });
    const bnDate = formatDate(sample, 'bn', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    });
    expect(enDate).toContain('2026');
    expect(enDate).toContain('December');
    expect(bnDate).toContain('২০২৬');
    expect(bnDate).toContain('ডিসেম্বর');

    expect(formatTime(sample, 'en', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })).toContain('30');
    expect(formatTime(sample, 'bn', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })).toContain('৩০');
    expect(formatDateTime(sample, 'en', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })).toContain('2026');
    expect(formatDate('not-a-date', 'en')).toBe('');
  });

  it('formats relative time in EN and BN', () => {
    const now = Date.parse('2026-12-27T12:00:00Z');
    expect(formatRelativeTime(now - 2 * 86_400_000, 'en', now)).toBe('2 days ago');
    expect(formatRelativeTime(now - 2 * 86_400_000, 'bn', now)).toBe('গত পরশু');
    expect(formatRelativeTime(now - 5 * 60_000, 'en', now)).toBe('5 minutes ago');
    expect(formatRelativeTime(now - 5 * 60_000, 'bn', now)).toContain('৫');
    expect(formatRelativeTime('invalid', 'bn', now)).toBe('');
  });
});
