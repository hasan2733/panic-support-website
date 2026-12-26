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
  it('Calm Dot only moves on tap, completes a round, and reports the session', () => {
    const onSessionComplete = vi.fn();
    render(
      <CalmGames initialTab="dot" onSessionComplete={onSessionComplete} />,
    );

    expect(screen.getByText('0/8 taps')).toBeInTheDocument();
    for (let tap = 1; tap <= 8; tap += 1) {
      fireEvent.click(
        screen.getByRole('button', { name: `Calm dot, tap ${tap} of 8` }),
      );
    }
    expect(screen.getByText(/Round complete\. Rest here/)).toBeInTheDocument();
    expect(onSessionComplete).toHaveBeenCalledTimes(1);
    expect(onSessionComplete).toHaveBeenCalledWith({
      game: 'dot',
      roundsCompleted: 1,
      actions: 8,
    });
    // Tapping again starts a fresh round instead of dead-ending.
    fireEvent.click(
      screen.getByRole('button', { name: /round complete, tap to play again/ }),
    );
    expect(screen.getByText('1/8 taps')).toBeInTheDocument();
  });

  it('Color Match is gentle on a wrong pick and completes after 5 matches', () => {
    const onSessionComplete = vi.fn();
    render(
      <CalmGames initialTab="colour" onSessionComplete={onSessionComplete} />,
    );

    const targetLabel = () => {
      const status = screen.getByRole('status').textContent ?? '';
      const match = status.match(/(?:Tap the|Find the) ([a-z ]+)\./);
      if (!match) throw new Error(`No target in status: ${status}`);
      return match[1].replace(/^./, (c) => c.toUpperCase());
    };

    // Wrong pick: same target stays, no penalty, tried tile dims.
    const firstTarget = targetLabel();
    const wrongTile = screen
      .getAllByRole('button')
      .find(
        (b) =>
          /^(Green circle|Blue square|Warm triangle|Rose diamond|Pale moon|Soft cross)$/.test(
            b.getAttribute('aria-label') ?? '',
          ) && b.getAttribute('aria-label') !== firstTarget,
      )!;
    fireEvent.click(wrongTile);
    expect(screen.getByText(/Not that one — no rush/)).toBeInTheDocument();
    expect(targetLabel()).toBe(firstTarget);
    expect(screen.getByText(/\(0\/5 matched\)/)).toBeInTheDocument();

    for (let match = 1; match <= 5; match += 1) {
      fireEvent.click(screen.getByRole('button', { name: targetLabel() }));
    }
    expect(
      screen.getByText(/All matched\. Take one slow breath/),
    ).toBeInTheDocument();
    expect(onSessionComplete).toHaveBeenCalledWith({
      game: 'colour',
      roundsCompleted: 1,
      actions: 6, // 1 gentle wrong pick + 5 matches
    });
    fireEvent.click(screen.getByRole('button', { name: 'Keep going' }));
    expect(screen.getByText(/\(0\/5 matched\)/)).toBeInTheDocument();
  });

  it('Count Back walks 30 to 0 by 3s, gently, and reports the session', () => {
    const onSessionComplete = vi.fn();
    render(
      <CalmGames
        initialTab="countback"
        onSessionComplete={onSessionComplete}
      />,
    );

    expect(screen.getByText('30')).toBeInTheDocument();
    // Wrong pick first: current number does not move.
    const wrong = [26, 28].find((v) =>
      screen.queryByRole('button', { name: `Next number ${v}` }),
    )!;
    fireEvent.click(
      screen.getByRole('button', { name: `Next number ${wrong}` }),
    );
    expect(screen.getByText(/Not that one — try another/)).toBeInTheDocument();
    expect(screen.getByText('30')).toBeInTheDocument();

    for (let next = 27; next >= 0; next -= 3) {
      fireEvent.click(
        screen.getByRole('button', { name: `Next number ${next}` }),
      );
    }
    expect(screen.getByText(/You reached zero/)).toBeInTheDocument();
    expect(onSessionComplete).toHaveBeenCalledWith({
      game: 'countback',
      roundsCompleted: 1,
      actions: 11, // 1 gentle wrong pick + 10 correct steps
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Start again from 30' }),
    );
    expect(screen.getByText('30')).toBeInTheDocument();
  });

  it('exposes the three new games as tabs alongside the existing ones', () => {
    render(<CalmGames />);
    for (const name of ['Calm dot', 'Color match', 'Count back']) {
      expect(screen.getByRole('tab', { name })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('tab', { name: 'Calm dot' }));
    expect(
      screen.getByRole('button', { name: 'Calm dot, tap 1 of 8' }),
    ).toBeInTheDocument();
  });
});
