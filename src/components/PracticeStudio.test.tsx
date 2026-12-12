import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MEDITATIONS } from '../data/meditations';
import { SyncedMeditationCard, Timer } from './PracticeStudio';

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../hooks/useCollection', () => ({
  useCollection: () => ({ items: [], loading: false, error: '' }),
}));
vi.mock('../lib/db', () => ({ addItem: vi.fn() }));
vi.mock('./CalmGames', () => ({ default: () => null }));

describe('practice Timer', () => {
  afterEach(() => vi.useRealTimers());
  it('completes again after reset (held PR #95 regression)', () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();
    render(<Timer minutes={1} onComplete={onComplete} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Done ✓' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(onComplete).toHaveBeenCalledTimes(2);
  });
  it('pause freezes remaining time and resume finishes it', () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();
    render(<Timer minutes={1} onComplete={onComplete} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    act(() => { vi.advanceTimersByTime(10_000); });
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.getByText('00:50')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(600_000); });
    expect(onComplete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    act(() => { vi.advanceTimersByTime(50_000); });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});

describe('SyncedMeditationCard transcript visibility', () => {
  it('hides the transcript until audio plays or the user toggles Show transcript', () => {
    const m = MEDITATIONS[0];
    const { container } = render(
      <SyncedMeditationCard
        meditation={m}
        todayCount={0}
        totalCount={0}
        history={[]}
        onSavePractice={vi.fn()}
      />,
    );

    expect(screen.queryByText(/Now speaking/)).not.toBeInTheDocument();
    expect(screen.queryByText(m.transcript[0])).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show transcript' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    const audio = container.querySelector('audio')!;
    fireEvent.play(audio);
    expect(screen.getByText(/Now speaking · Part 1/)).toBeInTheDocument();
    expect(screen.getAllByText(m.transcript[0]).length).toBeGreaterThanOrEqual(1);

    fireEvent.ended(audio);
    expect(screen.queryByText(/Now speaking/)).not.toBeInTheDocument();
  });
});
