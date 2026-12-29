import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { User } from 'firebase/auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ThoughtJournal from './ThoughtJournal';
import { addItem } from '../lib/db';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { uid: 'user-1', email: 'test@example.com' } as User,
  }),
}));

const state = vi.hoisted(() => ({ items: [] as unknown[] }));

vi.mock('../hooks/useCollection', () => ({
  useCollection: () => ({ items: state.items, loading: false, error: '' }),
}));

vi.mock('../lib/db', () => ({
  addItem: vi.fn(),
  updateItem: vi.fn(),
  deleteItem: vi.fn(),
}));

describe('ThoughtJournal quick check-in & CBT validation', () => {
  beforeEach(() => {
    window.localStorage.removeItem('psw_journal_draft');
    state.items = [];
    vi.mocked(addItem).mockReset();
    vi.mocked(addItem).mockResolvedValue({} as never);
  });

  it('shows validation if quick check-in is empty and saves via checkboxes alone', async () => {
    render(<ThoughtJournal />);

    fireEvent.click(screen.getByRole('button', { name: 'Save quick check-in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Check at least one feeling, thought, behavior, or type a quick line before saving.',
    );
    expect(addItem).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText('Anxious / on edge'));
    fireEvent.click(screen.getByRole('button', { name: /\+ This feeling will never end/ }));
    fireEvent.click(screen.getByLabelText('Used slow 4–6 breathing'));
    fireEvent.click(screen.getByRole('button', { name: 'Save quick check-in' }));

    await waitFor(() => expect(addItem).toHaveBeenCalledTimes(1));
    expect(addItem).toHaveBeenCalledWith(
      'user-1',
      'thoughtRecords',
      expect.objectContaining({
        entryMode: 'quick',
        feelings: ['Anxious / on edge'],
        thoughtTags: ['This feeling will never end'],
        behaviors: ['Used slow 4–6 breathing'],
      }),
    );
  });

  it('wraps long unbroken text in journal entries (#191)', () => {
    const long = 'x'.repeat(200);
    const url = `https://example.com/${'y'.repeat(180)}`;
    state.items = [
      {
        id: 'r1',
        createdAt: Date.now(),
        entryMode: 'cbt',
        situation: long,
        automaticThought: url,
        balancedResponse: `${long}z`,
        nextAction: `${url}w`,
      },
    ];
    const { container } = render(<ThoughtJournal />);
    const wrapped = [...container.querySelectorAll('p.wrap-anywhere')];
    for (const text of [long, url, `${long}z`, `${url}w`]) {
      expect(
        wrapped.some((el) => el.textContent?.includes(text)),
        text.slice(0, 30),
      ).toBe(true);
    }
  });

  it('shows validation in Full CBT mode when required fields are blank', async () => {
    render(<ThoughtJournal />);

    fireEvent.click(screen.getByRole('button', { name: 'Full CBT' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save CBT record' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Please fill in both Situation and Automatic thought',
    );
    expect(addItem).not.toHaveBeenCalled();
  });
});

describe('quick-note character count (#316)', () => {
  it('updates while typing, announces politely, and imposes no limit', async () => {
    render(<ThoughtJournal />);
    expect(
      screen.getAllByText('0 characters in this quick note').length,
    ).toBeGreaterThan(0);
    const field = screen.getByPlaceholderText(
      'Write one honest sentence if you want…',
    );
    fireEvent.change(field, { target: { value: 'hello' } });
    // Visual count is immediate (aria-hidden copy + live region).
    expect(
      screen.getAllByText('5 characters in this quick note').length,
    ).toBeGreaterThan(0);
    const live = document.querySelector('[aria-live="polite"].sr-only');
    expect(live).not.toBeNull();
    // No hard limit: a very long note is accepted as-is.
    fireEvent.change(field, { target: { value: 'x'.repeat(5000) } });
    expect(field).toHaveValue('x'.repeat(5000));
    expect(
      screen.getAllByText('5,000 characters in this quick note').length,
    ).toBeGreaterThan(0);
  });
});
