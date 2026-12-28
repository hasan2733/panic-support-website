import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OneMinuteReset from './OneMinuteReset';
import { LANGUAGE_STORAGE_KEY } from '../i18n/LanguageContext';

const start = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Start the reset' }));
const next = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));

// The pacer schedules each 1s tick from a useEffect, so one big
// advanceTimersByTime inside a single act() only fires the first tick:
// React does not flush effects (and schedule the next timeout) until
// act() exits, by which time fake time has already jumped past it.
// Advance one second per act() so each tick can schedule the next.
const tickSeconds = (seconds: number) => {
  for (let i = 0; i < seconds; i++) {
    act(() => vi.advanceTimersByTime(1000));
  }
};

describe('OneMinuteReset', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('walks shoulders -> breath -> cold -> feet -> closing, one step at a time', () => {
    render(<OneMinuteReset />);
    start();
    expect(
      screen.getByRole('heading', { name: 'Drop your shoulders' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Step 1 of 5')).toBeInTheDocument();

    next();
    expect(
      screen.getByRole('heading', { name: 'Three slow breaths' }),
    ).toBeInTheDocument();

    next();
    expect(
      screen.getByRole('heading', { name: 'Something cold' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/completely optional/i)).toBeInTheDocument();

    next();
    expect(
      screen.getByRole('heading', { name: 'Feet on the floor' }),
    ).toBeInTheDocument();
    // Body text also appears in the aria-live announcement.
    expect(screen.getAllByText(/name one colour/i).length).toBeGreaterThan(0);

    next();
    expect(
      screen.getByRole('heading', { name: 'You did it' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/this wave usually eases/i).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Step 5 of 5')).toBeInTheDocument();
  });

  it('auto-advances after three 4s-in / 6s-out breaths', () => {
    vi.useFakeTimers();
    render(<OneMinuteReset />);
    start();
    next(); // breath step
    expect(screen.getByText('Breathe in…')).toBeInTheDocument();
    expect(screen.getByText('Breath 1 of 3')).toBeInTheDocument();

    tickSeconds(4); // 4s breathe-in -> breathe-out
    expect(screen.getByText('Breathe out…')).toBeInTheDocument();

    tickSeconds(26); // rest of 3 x (4 + 6)s
    expect(
      screen.getByRole('heading', { name: 'Something cold' }),
    ).toBeInTheDocument();
  });

  it('pauses and resumes the breathing pacer', () => {
    vi.useFakeTimers();
    render(<OneMinuteReset />);
    start();
    next();
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));

    act(() => vi.advanceTimersByTime(30000));
    expect(screen.getByText('Breathe in…')).toBeInTheDocument();
    expect(screen.getByText('Breath 1 of 3')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    tickSeconds(4); // 4s breathe-in -> breathe-out
    expect(screen.getByText('Breathe out…')).toBeInTheDocument();
  });

  it('supports skip, back and exit-to-start with no penalty', () => {
    render(<OneMinuteReset />);
    start();
    fireEvent.click(screen.getByRole('button', { name: 'Skip this step' }));
    expect(
      screen.getByRole('heading', { name: 'Three slow breaths' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(
      screen.getByRole('heading', { name: 'Drop your shoulders' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Exit' }));
    expect(
      screen.getByRole('button', { name: 'Start the reset' }),
    ).toBeInTheDocument();
  });

  it('restarts from the closing step', () => {
    render(<OneMinuteReset />);
    start();
    next();
    next();
    next();
    next();
    fireEvent.click(screen.getByRole('button', { name: 'Do it again' }));
    expect(
      screen.getByRole('heading', { name: 'Drop your shoulders' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Step 1 of 5')).toBeInTheDocument();
  });

  it('persists nothing', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    render(<OneMinuteReset />);
    start();
    next();
    next();
    expect(setItem).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
  });

  it('uses Bangla strings when the language is Bangla', () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'bn');
    render(<OneMinuteReset />);
    fireEvent.click(screen.getByRole('button', { name: 'রিসেট শুরু করুন' }));
    expect(
      screen.getByRole('heading', { name: 'কাঁধ নামিয়ে দিন' }),
    ).toBeInTheDocument();
  });
});
