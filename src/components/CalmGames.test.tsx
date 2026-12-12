import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import CalmGames from './CalmGames';

describe('CalmGames', () => {
  it('uses one large highlighted tap target and clear progress', () => {
    render(<CalmGames />);

    expect(screen.getByText('Tap the bright circle')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Calm taps' })).toHaveAttribute(
      'aria-valuenow',
      '0',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Tap the bright circle' }));
    expect(screen.getByRole('progressbar', { name: 'Calm taps' })).toHaveAttribute(
      'aria-valuenow',
      '1',
    );
    expect(screen.getByText('1 / 8')).toBeInTheDocument();
  });

  it('lets breathing be followed with a large tap button instead of dragging', () => {
    render(<CalmGames />);
    fireEvent.click(screen.getByRole('tab', { name: /Breathe/ }));

    expect(screen.getByText('Breathe in')).toBeInTheDocument();
    const move = screen.getByRole('button', { name: 'Tap to move slowly' });
    for (let i = 0; i < 5; i += 1) fireEvent.click(move);
    expect(screen.getByText('Breathe out')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'This round' })).toHaveAttribute(
      'aria-valuenow',
      '5',
    );
  });

  it('keeps matching to four pairs with plain step-by-step feedback', () => {
    render(<CalmGames />);
    fireEvent.click(screen.getByRole('tab', { name: /Match/ }));

    expect(screen.getByText('Tap one card.')).toBeInTheDocument();
    expect(screen.getByText('0 / 4')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Hidden card/ })).toHaveLength(8);
    fireEvent.click(screen.getByRole('button', { name: 'Hidden card 1' }));
    expect(screen.getByText('Now tap one more card.')).toBeInTheDocument();
  });
});
