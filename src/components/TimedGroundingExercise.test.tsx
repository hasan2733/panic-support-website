import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TimedGroundingExercise from './TimedGroundingExercise';

describe('TimedGroundingExercise', () => {
  afterEach(() => vi.useRealTimers());
  it('counts down with valid mm:ss and announces steps', () => {
    vi.useFakeTimers();
    render(<TimedGroundingExercise onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start 60-second exercise' }));
    expect(screen.getByText('1:00')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(5000); });
    expect(screen.getByText('0:55')).toBeInTheDocument();
    expect(screen.getAllByText(/5 things you can see/).length).toBeGreaterThan(0);
  });
  it('rotates to a new prompt wording on each repeat run', () => {
    vi.useFakeTimers();
    render(<TimedGroundingExercise onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start 60-second exercise' }));
    expect(screen.getAllByText(/Notice 5 things you can see\./).length).toBeGreaterThan(0);
    act(() => { vi.advanceTimersByTime(60_000); });
    fireEvent.click(screen.getByRole('button', { name: 'Do it again' }));
    expect(screen.getAllByText(/colours of 5 things/).length).toBeGreaterThan(0);
    act(() => { vi.advanceTimersByTime(60_000); });
    fireEvent.click(screen.getByRole('button', { name: 'Do it again' }));
    expect(screen.getAllByText(/near and far/).length).toBeGreaterThan(0);
    act(() => { vi.advanceTimersByTime(60_000); });
    fireEvent.click(screen.getByRole('button', { name: 'Do it again' }));
    // Rotation wraps back to the original wording.
    expect(screen.getAllByText(/Notice 5 things you can see\./).length).toBeGreaterThan(0);
  });
  it('pauses, resumes, finishes, and exits', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<TimedGroundingExercise onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start 60-second exercise' }));
    act(() => { vi.advanceTimersByTime(10_000); });
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    act(() => { vi.advanceTimersByTime(30_000); });
    expect(screen.getByText('0:50')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    act(() => { vi.advanceTimersByTime(50_000); });
    expect(screen.getByText('Well done.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Exit timed exercise' }));
    expect(onClose).toHaveBeenCalled();
  });
});
