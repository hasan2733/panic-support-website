import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CalmGames from './CalmGames';
import { LANGUAGE_STORAGE_KEY } from '../i18n/LanguageContext';

describe('CalmGames', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.removeItem(LANGUAGE_STORAGE_KEY);
  });

  it('renders Bangla tab labels, breath instruction and match feedback (#347)', () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'bn');
    render(<CalmGames />);
    expect(screen.getByRole('tab', { name: 'শান্ত ঢেউ' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'শ্বাসের গোলক' }));
    expect(
      screen.getByText('শ্বাস নিতে গোলকটি চেপে ধরে রাখুন, শ্বাস ছাড়তে ছেড়ে দিন'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'স্মৃতি মেলানো' }));
    // The feedback line also carries the pair counter, so match a substring.
    expect(
      screen.getByText(/শুরু করতে যেকোনো কার্ডে ট্যাপ করুন।/),
    ).toBeInTheDocument();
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

  it('Count Back step choice restarts gently: by 2 from 20, by 5 from 50 (#506)', () => {
    render(<CalmGames initialTab="countback" />);
    // Default stays by 3 from 30.
    expect(
      screen.getByRole('button', { name: 'By 3 · from 30' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('30')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'By 2 · from 20' }));
    expect(
      screen.getByRole('button', { name: 'By 2 · from 20' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('20')).toBeInTheDocument();
    expect(
      screen.getByText('Count back by 2. Which number comes next?'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next number 18' }));
    expect(screen.getByText('18')).toBeInTheDocument();

    // Switching mid-round restarts at the new start, no penalty copy.
    fireEvent.click(screen.getByRole('button', { name: 'By 5 · from 50' }));
    expect(screen.getByText('50')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Start again from 50' }),
    ).toBeInTheDocument();
  });

  it('Count Back uses Bangla digits and labels in Bangla (#506)', () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'bn');
    render(<CalmGames initialTab="countback" />);
    expect(
      screen.getByRole('button', { name: '২ করে · ২০ থেকে' }),
    ).toBeInTheDocument();
    expect(screen.getByText('৩০')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '২ করে · ২০ থেকে' }));
    expect(screen.getByText('২০')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'পরের সংখ্যা ১৮' }),
    ).toBeInTheDocument();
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

  it('tabs expose tabpanel semantics and arrow-key navigation (#148)', () => {
    render(<CalmGames />);
    const ripples = screen.getByRole('tab', { name: 'Calm ripples' });
    expect(ripples).toHaveAttribute('aria-selected', 'true');
    expect(ripples).toHaveAttribute('tabindex', '0');
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveAttribute('id', ripples.getAttribute('aria-controls'));
    expect(panel).toHaveAttribute('aria-labelledby', ripples.id);
    const breath = screen.getByRole('tab', { name: 'Breath orb' });
    expect(breath).toHaveAttribute('tabindex', '-1');
    ripples.focus();
    fireEvent.keyDown(ripples, { key: 'ArrowRight' });
    expect(breath).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(breath);
    fireEvent.keyDown(breath, { key: 'End' });
    expect(screen.getByRole('tab', { name: 'Count back' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Count back' }), {
      key: 'Home',
    });
    expect(screen.getByRole('tab', { name: /reset/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('Breath Orb announces phase only, never the countdown (#148, opt-in #308)', () => {
    localStorage.setItem('psw_breathing_announce', '1');
    vi.useFakeTimers();
    try {
      render(<CalmGames initialTab="breath" />);
      fireEvent.click(screen.getByRole('button', { name: 'Start guided auto-pace' }));
      const live = screen
        .getAllByRole('status')
        .find((el) => el.className.includes('sr-only'));
      expect(live?.textContent).toBe('Breathe in');
      expect(screen.getByText(/Breathe in \(4s\)/)).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      // Visible countdown ticked, live region unchanged (no per-second spam).
      expect(screen.getByText(/Breathe in \(3s\)/)).toBeInTheDocument();
      expect(live?.textContent).toBe('Breathe in');
      expect(live?.textContent).not.toMatch(/\d/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Breath Orb phase announcements are off by default (#308)', () => {
    localStorage.removeItem('psw_breathing_announce');
    render(<CalmGames initialTab="breath" />);
    fireEvent.click(screen.getByRole('button', { name: 'Start guided auto-pace' }));
    const live = screen
      .queryAllByRole('status')
      .find((el) => el.className.includes('sr-only'));
    expect(live).toBeUndefined();
  });

  it('reports ripples, breath, and zen grid once per threshold (#345)', () => {
    const onSessionComplete = vi.fn();
    render(<CalmGames onSessionComplete={onSessionComplete} />);
    for (let tap = 1; tap <= 9; tap += 1) {
      fireEvent.click(screen.getAllByRole('button', { name: /Tap calm orb / })[0]);
    }
    expect(onSessionComplete).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: /Tap calm orb / })[0]);
    expect(onSessionComplete).toHaveBeenCalledTimes(1);
    expect(onSessionComplete).toHaveBeenLastCalledWith({
      game: 'ripples',
      roundsCompleted: 1,
      actions: 10,
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Breath orb' }));
    for (let cycle = 1; cycle <= 4; cycle += 1) {
      const holdBtn = screen.getByRole('button', {
        name: 'Press and hold to breathe in',
      });
      fireEvent.pointerDown(holdBtn);
      fireEvent.pointerUp(
        screen.getByRole('button', { name: 'Inhaling, release to breathe out' }),
      );
    }
    expect(onSessionComplete).toHaveBeenCalledTimes(2);
    expect(onSessionComplete).toHaveBeenLastCalledWith({
      game: 'breath',
      roundsCompleted: 1,
      actions: 4,
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Zen grid' }));
    for (let tap = 1; tap <= 16; tap += 1) {
      fireEvent.click(
        screen.getByRole('button', { name: new RegExp(`^Zen tile ${tap}( lit)?$`) }),
      );
    }
    expect(onSessionComplete).toHaveBeenCalledTimes(3);
    expect(onSessionComplete).toHaveBeenLastCalledWith({
      game: 'grid',
      roundsCompleted: 1,
      actions: 16,
    });
  });

  it('short pill controls are at least 44px wide (#148)', () => {
    render(<CalmGames initialTab="match" />);
    for (const name of ['4 pairs', '6 pairs', 'Shuffle']) {
      expect(screen.getByRole('button', { name }).className).toContain('min-w-11');
      expect(screen.getByRole('button', { name }).className).toContain('min-h-11');
    }
  });
});
