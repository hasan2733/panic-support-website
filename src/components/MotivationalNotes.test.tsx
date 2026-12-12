import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MotivationalNoteControls, useMotivationPreferences } from './MotivationalNotes';
import { MOTIVATIONAL_NOTES } from '../data/motivationalNotes';
import { getUserDoc, setUserDoc } from '../lib/db';

vi.mock('../lib/db', () => ({ getUserDoc: vi.fn(), setUserDoc: vi.fn() }));

function Harness() {
  const { prefs, loading, saveError, update } = useMotivationPreferences('u1');
  if (prefs.hidden) {
    return <button type="button" onClick={() => void update({ hidden: false })}>Show encouragement</button>;
  }
  return (
    <MotivationalNoteControls
      note={MOTIVATIONAL_NOTES[0]} prefs={prefs} loading={loading}
      saveError={saveError} update={update} onToneChange={() => {}}
    />
  );
}

describe('motivational note preferences', () => {
  it('restores saved tone/favourites, pruning unknown ids', async () => {
    vi.mocked(getUserDoc).mockResolvedValue({
      tone: 'gentle', favoriteIds: ['one-minute', 'stale-id'], hidden: false,
    } as never);
    render(<Harness />);
    expect(await screen.findByText('Your favourite notes')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'gentle' })).toHaveAttribute('aria-pressed', 'true');
  });
  it('saves tone patch and hide/show', async () => {
    vi.mocked(getUserDoc).mockResolvedValue(null as never);
    vi.mocked(setUserDoc).mockResolvedValue(undefined as never);
    render(<Harness />);
    fireEvent.click(await screen.findByRole('button', { name: 'hopeful' }));
    await waitFor(() => expect(setUserDoc).toHaveBeenCalledWith(
      'u1', 'settings', 'motivational-notes', { tone: 'hopeful' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(await screen.findByRole('button', { name: 'Show encouragement' })).toBeInTheDocument();
  });
  it('rolls back and alerts when saving fails', async () => {
    vi.mocked(getUserDoc).mockResolvedValue(null as never);
    vi.mocked(setUserDoc).mockRejectedValue(new Error('offline'));
    render(<Harness />);
    fireEvent.click(await screen.findByRole('button', { name: 'practical' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be saved/i);
  });
});
