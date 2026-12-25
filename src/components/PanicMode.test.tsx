import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PanicMode from './PanicMode';

const mocks = vi.hoisted(() => ({
  user: null as { uid: string } | null,
  getUserDoc: vi.fn(),
  setUserDoc: vi.fn(),
}));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock('../lib/db', () => ({ getUserDoc: mocks.getUserDoc, setUserDoc: mocks.setUserDoc }));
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
  beforeEach(() => {
    mocks.user = null;
    mocks.getUserDoc.mockReset();
    mocks.setUserDoc.mockReset();
  });
  it('traps focus, closes on Escape, restores focus and scroll', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open calm space' }));
    expect(screen.getByRole('dialog', { name: 'One moment at a time.' })).toBeInTheDocument();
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
  it('gives guests a reach-out path without sign-in, and no absolute reassurance', () => {
    render(<PanicMode guest onClose={() => {}} />);
    const call = screen.getByRole('link', { name: /Call 999/ });
    expect(call).toHaveAttribute('href', 'tel:999');
    expect(screen.getByText(/do not need an account to reach out/i)).toBeInTheDocument();
    expect(screen.queryByText(/not dangerous/i)).not.toBeInTheDocument();
    expect(screen.getByText(/cannot tell whether symptoms need medical care/i)).toBeInTheDocument();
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

describe('PanicMode personal coping card privacy (P0-2)', () => {
  const personal = {
    title: 'My coping card',
    steps: 'PERSONAL-SECRET-STEP call my sister',
    updatedAt: 1,
  };
  beforeEach(() => {
    // Signed-in owner exists (PIN-lock / verify-email context), card saved.
    mocks.user = { uid: 'owner-1' };
    mocks.getUserDoc.mockReset().mockResolvedValue(personal);
    mocks.setUserDoc.mockReset();
  });

  it('guest mode with a signed-in user never loads or shows the personal card', async () => {
    render(<PanicMode guest onClose={() => {}} />);
    expect(screen.getByText(/Panic waves usually pass/)).toBeInTheDocument();
    expect(screen.queryByText(/PERSONAL-SECRET-STEP/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.getUserDoc).not.toHaveBeenCalled());
  });

  it('guest wins even if allowPersonalCard is mistakenly passed', async () => {
    render(<PanicMode guest allowPersonalCard onClose={() => {}} />);
    expect(screen.queryByText(/PERSONAL-SECRET-STEP/)).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.getUserDoc).not.toHaveBeenCalled());
  });

  it('non-guest without the explicit opt-in defaults safe (no load)', async () => {
    render(<PanicMode onClose={() => {}} />);
    expect(screen.getByText(/Panic waves usually pass/)).toBeInTheDocument();
    expect(screen.queryByText(/PERSONAL-SECRET-STEP/)).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.getUserDoc).not.toHaveBeenCalled());
  });

  it('authenticated non-guest with opt-in loads the personal card', async () => {
    render(<PanicMode allowPersonalCard onClose={() => {}} />);
    expect(await screen.findByText(/PERSONAL-SECRET-STEP/)).toBeInTheDocument();
    expect(mocks.getUserDoc).toHaveBeenCalledWith('owner-1', 'copingCards', 'default');
  });

  it('switching to guest after load immediately hides the personal card', async () => {
    const { rerender } = render(<PanicMode allowPersonalCard onClose={() => {}} />);
    expect(await screen.findByText(/PERSONAL-SECRET-STEP/)).toBeInTheDocument();
    rerender(<PanicMode guest onClose={() => {}} />);
    expect(screen.queryByText(/PERSONAL-SECRET-STEP/)).not.toBeInTheDocument();
    expect(screen.getByText(/Panic waves usually pass/)).toBeInTheDocument();
  });
});
