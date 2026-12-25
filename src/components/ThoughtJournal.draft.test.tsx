import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ThoughtJournal from './ThoughtJournal';

const journalDraftKey = (uid: string | null) =>
  `psw_journal_draft_${uid ?? 'guest'}`;

const auth = vi.hoisted(() => ({ uid: 'user-a' as string | null }));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: auth.uid ? { uid: auth.uid } : null }),
}));
vi.mock('../hooks/useCollection', () => ({
  useCollection: () => ({ items: [], loading: false, error: '' }),
}));
vi.mock('../lib/db', () => ({
  addItem: vi.fn(async () => {}),
  updateItem: vi.fn(async () => {}),
  deleteItem: vi.fn(async () => {}),
}));

describe('ThoughtJournal draft scoping', () => {
  beforeEach(() => {
    localStorage.clear();
    auth.uid = 'user-a';
  });

  it('legacy unscoped and other-account drafts are never shown', () => {
    localStorage.setItem(
      'psw_journal_draft',
      JSON.stringify({ situation: 'legacy secret' }),
    );
    localStorage.setItem(
      journalDraftKey('user-b'),
      JSON.stringify({ situation: 'b secret' }),
    );
    render(<ThoughtJournal />);
    fireEvent.click(screen.getByRole('button', { name: 'Full CBT' }));
    expect(screen.getByLabelText(/Situation/)).toHaveValue('');
    expect(localStorage.getItem('psw_journal_draft')).toBeNull();
    // Other account's draft is untouched, just not shown.
    expect(localStorage.getItem(journalDraftKey('user-b'))).toContain(
      'b secret',
    );
  });

  it('draft autosaves only under the current account key', async () => {
    const { rerender } = render(<ThoughtJournal />);
    fireEvent.click(screen.getByRole('button', { name: 'Full CBT' }));
    fireEvent.change(screen.getByLabelText(/Situation/), {
      target: { value: 'a draft' },
    });
    await waitFor(() =>
      expect(localStorage.getItem(journalDraftKey('user-a'))).toContain(
        'a draft',
      ),
    );
    expect(localStorage.getItem('psw_journal_draft')).toBeNull();
    expect(localStorage.getItem(journalDraftKey(null))).toBeNull();

    // Switching account remounts with that account's (empty) draft.
    auth.uid = 'user-b';
    rerender(<ThoughtJournal />);
    fireEvent.click(screen.getByRole('button', { name: 'Full CBT' }));
    expect(screen.getByLabelText(/Situation/)).toHaveValue('');
  });
});
