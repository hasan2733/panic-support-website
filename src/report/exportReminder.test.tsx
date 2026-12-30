import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildAllData, emptyAllData } from './allData';
import { ReportView } from './ReportView';
import type { DailyCheckin } from './types';

const printMock = vi.fn();
const csvMock = vi.fn();
vi.mock('./filename', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./filename')>();
  return { ...actual, printReportWithFilename: (...a: unknown[]) => printMock(...a) };
});
vi.mock('./csv', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./csv')>();
  return { ...actual, downloadAllCsv: (...a: unknown[]) => csvMock(...a) };
});

const ms = (day: string) => Date.parse(`${day}T12:00:00`);
const END = '2026-12-24';

const checkin = (over: Partial<DailyCheckin> = {}): DailyCheckin => ({
  schemaVersion: 1, date: '2026-12-22', timezone: 'Asia/Dhaka',
  sleepHours: 7, sleepQuality: null, mood: 6, anxietyAvg: 4,
  anxietyPeak: null, anxietyNow: null, panicCount: 0, episodes: [],
  caffeine: null, avoidance: null, approach: null, rumination: null,
  stress: null, timeStructuring: null, egogram: null, ...over,
});

const withNotes = buildAllData({
  thoughtRecords: [{
    situation: 'Exam hall', automaticThought: 'Breathing feels wrong',
    evidenceFor: '', evidenceAgainst: '', alternativeThought: '',
    balancedResponse: '', nextAction: '', entryMode: 'quick',
    createdAt: ms('2026-12-21'),
  }],
});

beforeEach(() => { printMock.mockClear(); csvMock.mockClear(); });

describe('export privacy reminder (#321)', () => {
  it('export with notes shows the reminder first; confirm exports', () => {
    render(<ReportView checkins={[checkin()]} period="week" lang="en" endDate={END} extra={withNotes} />);
    fireEvent.click(screen.getByRole('button', { name: /Print \/ Save as PDF/ }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain('1 of your private notes');
    expect(printMock).not.toHaveBeenCalled();
    // Cancel is focused first so an accidental Enter cannot export.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Not now' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export with notes' }));
    expect(printMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('cancel and Escape stop the export', () => {
    render(<ReportView checkins={[checkin()]} period="week" lang="en" endDate={END} extra={withNotes} />);
    fireEvent.click(screen.getByRole('button', { name: /Download CSV/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(csvMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Download CSV/ }));
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(csvMock).not.toHaveBeenCalled();
  });

  it('check-in notes count too, and Bangla copy uses আপনি', () => {
    render(<ReportView checkins={[checkin({ note: 'বাসে ভিড় ছিল' })]} period="week" lang="bn" endDate={END} extra={emptyAllData()} />);
    fireEvent.click(screen.getByRole('button', { name: /প্রিন্ট/ }));
    expect(screen.getByRole('alertdialog').textContent).toContain('আপনার 1টি ব্যক্তিগত নোট');
    expect(printMock).not.toHaveBeenCalled();
  });

  it('summary-only export (no notes in period) shows no reminder', () => {
    render(<ReportView checkins={[checkin()]} period="week" lang="en" endDate={END} extra={emptyAllData()} />);
    fireEvent.click(screen.getByRole('button', { name: /Print \/ Save as PDF/ }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(printMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /Download CSV/ }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(csvMock).toHaveBeenCalledTimes(1);
  });

  it('notes outside the period do not trigger the reminder', () => {
    const old = buildAllData({
      thoughtRecords: [{
        situation: 'Old', automaticThought: 'Old note', evidenceFor: '',
        evidenceAgainst: '', alternativeThought: '', balancedResponse: '',
        nextAction: '', entryMode: 'quick', createdAt: ms('2026-11-01'),
      }],
    });
    render(<ReportView checkins={[checkin()]} period="week" lang="en" endDate={END} extra={old} />);
    fireEvent.click(screen.getByRole('button', { name: /Download CSV/ }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(csvMock).toHaveBeenCalledTimes(1);
  });
});
