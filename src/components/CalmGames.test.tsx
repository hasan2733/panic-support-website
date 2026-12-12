import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import CalmGames from './CalmGames';

describe('CalmGames', () => {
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
    fireEvent.pointerUp(holdBtn);
    expect(screen.getByText('1 breath completed')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Start guided auto-pace' }));
    expect(screen.getByText(/Breathe in \(4s\)/)).toBeInTheDocument();
  });

  it('supports Nature Memory Match and Harmonic Zen Grid', () => {
    render(<CalmGames />);
    fireEvent.click(screen.getByRole('tab', { name: 'Memory match' }));
    expect(screen.getAllByRole('button', { name: /Hidden card / })).toHaveLength(8);
    fireEvent.click(screen.getByRole('button', { name: '6 pairs' }));
    expect(screen.getAllByRole('button', { name: /Hidden card / })).toHaveLength(12);

    fireEvent.click(screen.getByRole('tab', { name: 'Zen grid' }));
    const tile = screen.getByRole('button', { name: 'Zen tile 1' });
    fireEvent.click(tile);
    expect(screen.getByRole('button', { name: 'Zen tile 1 lit' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
