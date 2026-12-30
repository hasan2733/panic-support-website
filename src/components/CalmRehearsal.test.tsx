import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import CalmRehearsal from './CalmRehearsal';
import { readCalmRehearsals } from '../lib/calmRehearsal';

describe('F14 Calm Rehearsal', () => {
  beforeEach(() => localStorage.clear());

  it('walks through all steps labelled practice, logs no episode', () => {
    render(<CalmRehearsal />);
    expect(screen.getByText(/nobody is contacted/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start practice' }));
    expect(
      screen.getByText(/Practice mode — this is not an emergency/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Step 1 · Breathing/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    expect(screen.getByText(/Grounding 5-4-3-2-1/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    expect(
      screen.getByText(/nobody is being contacted now/i),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    expect(screen.getByText(/call 999/i)).toBeInTheDocument();
    expect(screen.getByText(/09612-119911/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Finish practice' }));
    expect(screen.getByText(/no score/i)).toBeInTheDocument();
    const record = readCalmRehearsals();
    expect(record).toMatchObject({ practice: true, count: 1 });
    // Practice marker only — no episode-shaped data anywhere.
    expect(localStorage.getItem('psw_calm_rehearsals_guest')).not.toMatch(
      /intensity|symptoms|episode/i,
    );
  });

  it('exit anytime without recording', () => {
    render(<CalmRehearsal />);
    fireEvent.click(screen.getByRole('button', { name: 'Start practice' }));
    fireEvent.click(screen.getByRole('button', { name: 'Exit practice' }));
    expect(
      screen.getByRole('button', { name: 'Start practice' }),
    ).toBeInTheDocument();
    expect(readCalmRehearsals().count).toBe(0);
  });
});
