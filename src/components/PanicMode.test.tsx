import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import PanicMode from './PanicMode';

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../lib/db', () => ({ getUserDoc: vi.fn(), setUserDoc: vi.fn() }));
vi.mock('./CalmGames', () => ({
  default: () => <button type="button">Last calm tool</button>,
}));

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open calm space</button>
      {open && <PanicMode guest onClose={() => setOpen(false)} />}
    </>
  );
}

describe('PanicMode dialog + grounding styles', () => {
  it('traps focus, closes on Escape, restores focus and scroll', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open calm space' }));
    expect(screen.getByRole('dialog', { name: 'You are safe.' })).toBeInTheDocument();
    const close = screen.getByRole('button', { name: 'Close panic mode' });
    expect(close).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(screen.getByRole('button', { name: 'Last calm tool' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(close).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open calm space' })).toHaveFocus();
    expect(document.body.style.overflow).toBe('');
  });
  it('shows exactly one grounding style at a time', () => {
    render(<PanicMode guest onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Start 60-second exercise' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '60-second guided' }));
    expect(screen.getAllByRole('button', { name: 'Start 60-second exercise' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Exit timed exercise' }));
    expect(screen.getByRole('button', { name: '60-second guided' })).toBeInTheDocument();
  });
});
