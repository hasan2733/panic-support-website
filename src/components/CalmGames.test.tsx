import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import CalmGames from './CalmGames';

describe('CalmGames', () => {
  it('increments calm tap count when popping an orb and switches game tabs', () => {
    render(<CalmGames />);

    expect(screen.getByText('0 calm taps')).toBeInTheDocument();
    const orb = screen.getAllByRole('button', { name: /Tap calm orb:/ })[0];
    fireEvent.click(orb);
    expect(screen.getByText('1 calm taps')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Trace breath' }));
    expect(screen.getByText(/Drag slowly around the ring/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Calm match' }));
    expect(screen.getByText(/Matched 0 of 6 calm pairs/)).toBeInTheDocument();
  });
});
