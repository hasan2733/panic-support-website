import type { Lang, ReportPeriod } from './types';

/**
 * Shared report-export filename (#326).
 *
 * One base name drives both exports so a saved PDF and its CSV are easy
 * to tell apart later:
 *   panic-support-report-week-2026-12-18-to-2026-12-24.pdf
 *   panic-support-report-week-2026-12-18-to-2026-12-24.csv
 *
 * The name is deliberately plain ASCII in both EN and BN modes: dates
 * stay ISO (YYYY-MM-DD) and no localized words are used, so the file
 * is filesystem-safe on every OS and sorts chronologically. The
 * language is accepted (and ignored for the name itself) so callers
 * pass it explicitly and a future localized variant has one place to
 * change without breaking existing downloads.
 */
const SAFE_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Keep a YYYY-MM-DD date as-is; strip anything filesystem-unsafe. */
export function safeFilenameDate(value: string): string {
  if (SAFE_DATE.test(value)) return value;
  const cleaned = value.replace(/[^0-9A-Za-z-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'undated';
}

export interface ReportFilenameParts {
  period: ReportPeriod;
  start: string; // YYYY-MM-DD, inclusive
  end: string; // YYYY-MM-DD, inclusive
  lang?: Lang;
}

export function reportExportBaseName({ period, start, end }: ReportFilenameParts): string {
  return `panic-support-report-${period}-${safeFilenameDate(start)}-to-${safeFilenameDate(end)}`;
}

export function reportExportFilename(parts: ReportFilenameParts, ext: 'pdf' | 'csv'): string {
  return `${reportExportBaseName(parts)}.${ext}`;
}

/**
 * Print / Save-as-PDF with the dated filename (#326).
 *
 * Browsers derive the suggested PDF filename from document.title, so
 * set it to the export base name just before printing and restore the
 * original title on afterprint (covers both save and cancel). If
 * print() itself throws, restore immediately and rethrow.
 */
export function printReportWithFilename(baseName: string): void {
  const originalTitle = document.title;
  const restore = () => {
    document.title = originalTitle;
    window.removeEventListener('afterprint', restore);
  };
  document.title = baseName;
  window.addEventListener('afterprint', restore);
  try {
    window.print();
  } catch (err) {
    restore();
    throw err;
  }
}
