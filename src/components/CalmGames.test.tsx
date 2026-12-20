import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CalmGames from './CalmGames';

describe('CalmGames', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('supports Calm Ripples orb interaction and sound toggle', () => {
    render(<CalmGames />);

    expect(screen.getByText('0 ripples')).toBeInTheDocument();
    const soundBtn = screen.getByRole('button', { name: 'Sound on' });
    expect(soundBtn).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(soundBtn);
    expect(screen.getByRole('button', { name: 'Sound muted' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    const orb = screen.getAllByRole('button', { name: /Tap calm orb / })[0];
    fireEvent.click(orb);
    expect(screen.getByText('1 ripple')).toBeInTheDocument();
  });

  it('supports interactive Breath Orb hold and auto-pace', () => {
    render(<CalmGames />);
    fireEvent.click(screen.getByRole('tab', { name: 'Breath orb' }));

    const holdBtn = screen.getByRole('button', { name: 'Press and hold to breathe in' });
    fireEvent.pointerDown(holdBtn);
    expect(screen.getByText('Breathe in slowly while holding…')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Inhaling, release to breathe out' }),
    ).toBeInTheDocument();
    fireEvent.pointerUp(holdBtn);
    expect(screen.getByText('1 breath completed')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Start guided auto-pace' }));
    expect(screen.getByText(/Breathe in \(4s\)/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Breathing orb active: breathe in' }),
    ).toBeInTheDocument();
  });

  it('supports Nature Memory Match and Harmonic Zen Grid', () => {
    render(<CalmGames />);
    fireEvent.click(screen.getByRole('tab', { name: 'Memory match' }));
    const fourPairsBtn = screen.getByRole('button', { name: '4 pairs' });
    const sixPairsBtn = screen.getByRole('button', { name: '6 pairs' });
    expect(fourPairsBtn).toHaveAttribute('aria-pressed', 'true');
    expect(sixPairsBtn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getAllByRole('button', { name: /Hidden card / })).toHaveLength(8);
    fireEvent.click(sixPairsBtn);
    expect(sixPairsBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('button', { name: /Hidden card / })).toHaveLength(12);

    fireEvent.click(screen.getByRole('tab', { name: 'Zen grid' }));
    const tile = screen.getByRole('button', { name: 'Zen tile 1' });
    fireEvent.click(tile);
    expect(screen.getByRole('button', { name: 'Zen tile 1 lit' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('updates Memory Match aria-label when a pair is matched', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    render(<CalmGames />);
    fireEvent.click(screen.getByRole('tab', { name: 'Memory match' }));

    const hidden = screen.getAllByRole('button', { name: /Hidden card / });
    expect(hidden).toHaveLength(8);
    // With Math.random mocked high, shuffledDeck preserves order: Leaf is at index 0 and 4.
    fireEvent.click(hidden[0]);
    expect(screen.getByRole('button', { name: 'Leaf card' })).toBeInTheDocument();
    fireEvent.click(hidden[4]);

    const matchedLeafCards = screen.getAllByRole('button', { name: 'Leaf card, matched' });
    expect(matchedLeafCards).toHaveLength(2);
    expect(matchedLeafCards[0]).toBeDisabled();
    expect(matchedLeafCards[1]).toBeDisabled();
  });
});
