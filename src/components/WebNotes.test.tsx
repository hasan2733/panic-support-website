import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebNotes from './WebNotes';
import { LanguageProvider } from '../i18n/LanguageContext';
import type { WebNote } from '../data/webNotes';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}));

const notes: WebNote[] = Array.from({ length: 6 }, (_, i) => ({
  id: `note-${i + 1}`,
  speaker: `Speaker ${i + 1}`,
  label: `Theme ${i + 1}`,
  labelBn: `বিষয় ${i + 1}`,
  summary: `Summary: note ${i + 1}.`,
  summaryBn: `সংক্ষেপ: নোট ${i + 1}।`,
  sourceName: `Source ${i + 1}`,
  sourceUrl: `https://example.com/note-${i + 1}`,
}));

function stubMatchMedia(reducedMotion: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: reducedMotion && query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

function renderNotes(ariaLabel = 'motivational speaker notes') {
  return render(
    <LanguageProvider>
      <WebNotes notes={notes} ariaLabel={ariaLabel} />
    </LanguageProvider>,
  );
}

describe('WebNotes (#130)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    // Start in hour slot 0 so the first three notes are shown.
    vi.setSystemTime(new Date('2026-01-01T00:59:30Z'));
    stubMatchMedia(false);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('labels the notes grid and shows the recorded sources-checked date (EN)', () => {
    renderNotes();

    expect(
      screen.getByRole('group', { name: 'motivational speaker notes' }),
    ).toBeTruthy();
    expect(screen.getByText(/Sources checked 14 December 2026\./)).toBeTruthy();
    expect(screen.getByText('Theme 1')).toBeTruthy();
  });

  it('announces the new notes politely on Next and on hourly rotation (EN)', () => {
    renderNotes();
    const live = document.querySelector('[aria-live="polite"]');
    expect(live?.textContent).toBe('');

    fireEvent.click(screen.getByRole('button', { name: /Show other/ }));
    expect(screen.getByText('Theme 4')).toBeTruthy();
    expect(live?.textContent).toContain(
      'Showing motivational speaker notes: Theme 4, Theme 5, Theme 6',
    );

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText('Theme 5')).toBeTruthy();
    expect(live?.textContent).toContain('Theme 5, Theme 6, Theme 1');
  });

  it('pauses hourly auto-rotation under reduced motion but keeps Next', () => {
    stubMatchMedia(true);
    renderNotes();

    expect(screen.getByText(/Auto-updates paused for reduced motion/)).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(2 * 60 * 60_000);
    });
    expect(screen.getByText('Theme 1')).toBeTruthy();
    expect(screen.queryByText('Theme 4')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Show other/ }));
    expect(screen.getByText('Theme 4')).toBeTruthy();
  });

  it('shows Bangla grid label, checked date, paused copy, and announcement', () => {
    localStorage.setItem('psw_language', 'bn');
    stubMatchMedia(true);
    renderNotes('অনুপ্রেরণাদায়ী বক্তাদের নোট');

    expect(
      screen.getByRole('group', { name: 'অনুপ্রেরণাদায়ী বক্তাদের নোট' }),
    ).toBeTruthy();
    expect(screen.getByText(/উৎস যাচাই করা হয়েছে ১৪ ডিসেম্বর,? ২০২৬।/)).toBeTruthy();
    expect(screen.getByText(/নিজে থেকে হালনাগাদ বন্ধ আছে/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /অন্যান্য/ }));
    const live = document.querySelector('[aria-live="polite"]');
    expect(live?.textContent).toContain(
      'দেখানো হচ্ছে অনুপ্রেরণাদায়ী বক্তাদের নোট: বিষয় 4, বিষয় 5, বিষয় 6',
    );
  });
});
