import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  printReportWithFilename,
  reportExportBaseName,
  reportExportFilename,
  safeFilenameDate,
} from './filename';

const parts = { period: 'week', start: '2026-12-18', end: '2026-12-24' } as const;

describe('report export filename (#326)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.title = '';
  });

  it('includes period start and end dates for PDF and CSV', () => {
    expect(reportExportFilename(parts, 'pdf')).toBe(
      'panic-support-report-week-2026-12-18-to-2026-12-24.pdf',
    );
    expect(reportExportFilename(parts, 'csv')).toBe(
      'panic-support-report-week-2026-12-18-to-2026-12-24.csv',
    );
    expect(reportExportBaseName({ period: 'month', start: '2026-11-25', end: '2026-12-24' }))
      .toBe('panic-support-report-month-2026-11-25-to-2026-12-24');
    expect(reportExportBaseName({ period: 'year', start: '2025-12-25', end: '2026-12-24' }))
      .toBe('panic-support-report-year-2025-12-25-to-2026-12-24');
  });

  it('is identical and filesystem-safe in EN and BN modes', () => {
    const en = reportExportFilename({ ...parts, lang: 'en' }, 'pdf');
    const bn = reportExportFilename({ ...parts, lang: 'bn' }, 'pdf');
    expect(bn).toBe(en);
    // No path separators, Windows-reserved chars, spaces or non-ASCII.
    expect(bn).toMatch(/^[0-9A-Za-z.-]+$/);
    expect(bn).not.toMatch(/[\\/:*?"<>|\s]/);
  });

  it('sanitizes malformed dates instead of emitting unsafe names', () => {
    expect(safeFilenameDate('2026-12-24')).toBe('2026-12-24');
    expect(safeFilenameDate('2026/12/24')).toBe('2026-12-24');
    expect(safeFilenameDate('../../etc/passwd')).not.toContain('/');
    expect(safeFilenameDate('')).toBe('undated');
    expect(reportExportBaseName({ period: 'week', start: 'x y', end: 'z:1' }))
      .toMatch(/^[0-9A-Za-z-]+$/);
  });

  it('sets document.title before print and restores it on afterprint', () => {
    document.title = 'Panic Support — Report';
    const seen: string[] = [];
    vi.spyOn(window, 'print').mockImplementation(() => {
      seen.push(document.title);
    });
    printReportWithFilename(reportExportBaseName({ ...parts, lang: 'bn' }));
    expect(seen).toEqual(['panic-support-report-week-2026-12-18-to-2026-12-24']);
    // Still set until the print dialog finishes (save or cancel).
    expect(document.title).toBe('panic-support-report-week-2026-12-18-to-2026-12-24');
    window.dispatchEvent(new Event('afterprint'));
    expect(document.title).toBe('Panic Support — Report');
  });

  it('restores the title immediately if print throws', () => {
    document.title = 'Original';
    vi.spyOn(window, 'print').mockImplementation(() => {
      throw new Error('no printer');
    });
    expect(() => printReportWithFilename('panic-support-report-week-x-to-y')).toThrow('no printer');
    expect(document.title).toBe('Original');
  });
});
