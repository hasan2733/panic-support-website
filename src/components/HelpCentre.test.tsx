import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import HelpCentre from './HelpCentre';

describe('HelpCentre', () => {
  it('offers client-side search and crisis links without login', () => {
    render(<HelpCentre onExit={vi.fn()} />);
    const search = screen.getByRole('searchbox', { name: /search help/i });
    expect(
      screen.getByRole('heading', { name: /clear answers/i }),
    ).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'Kaan Pete Roi' } });
    expect(screen.getByText(/09612-119911/)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /call 999 first/i }),
    ).toHaveAttribute('href', 'tel:999');
    expect(
      screen.getByRole('link', { name: /call kaan pete roi/i }),
    ).toHaveAttribute('href', 'tel:09612119911');
  });
});
