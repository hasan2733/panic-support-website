
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import TimedGroundingExercise from './TimedGroundingExercise';

describe('TimedGroundingExercise', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('shows the optional exercise and disclaimer', () => {
    render(<TimedGroundingExercise onClose={vi.fn()} />);

    expect(screen.getByText('60-second grounding')).toBeTruthy();
    expect(screen.getByText(/not medical care/i)).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /start 60-second exercise/i })
    ).toBeTruthy();
  });

  it('starts with the first grounding step', () => {
    render(<TimedGroundingExercise onClose={vi.fn()} />);

    fireEvent.click(
      screen.getByRole('button', { name: /start 60-second exercise/i })
    );

    expect(screen.getByText('Things you can see')).toBeTruthy();
    expect(screen.getByText('00:60')).toBeTruthy();
  });

  it('announces the current grounding step politely without making the countdown a live region', () => {
    render(<TimedGroundingExercise onClose={vi.fn()} />);

    fireEvent.click(
      screen.getByRole('button', { name: /start 60-second exercise/i })
    );

    const stepAnnouncement = screen.getByText(
      /Step 1 of 5: Things you can see/i
    );

    expect(stepAnnouncement.getAttribute('aria-live')).toBe('polite');
    expect(stepAnnouncement.className).toContain('sr-only');

    const countdown = screen.getByText('00:60');
    expect(countdown.closest('[aria-live]')).toBeNull();
  });

  it('pauses and resumes the countdown', () => {
    render(<TimedGroundingExercise onClose={vi.fn()} />);

    fireEvent.click(
      screen.getByRole('button', { name: /start 60-second exercise/i })
    );

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(screen.getByText('00:55')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(screen.getByText('00:55')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.getByText('00:54')).toBeTruthy();
  });

  it('exits and calls the onClose callback', () => {
    const onClose = vi.fn();

    render(<TimedGroundingExercise onClose={onClose} />);

    fireEvent.click(
      screen.getByRole('button', { name: /start 60-second exercise/i })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Exit' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('completes after 60 seconds and announces completion politely', () => {
    render(<TimedGroundingExercise onClose={vi.fn()} />);

    fireEvent.click(
      screen.getByRole('button', { name: /start 60-second exercise/i })
    );

    act(() => {
      vi.advanceTimersByTime(60000);
    });

    expect(screen.getByText('Exercise complete')).toBeTruthy();

    const completionMessage = screen.getByText('Exercise complete').closest('[aria-live]');
    expect(completionMessage?.getAttribute('aria-live')).toBe('polite');
  });
});
