import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MotivationalNotes from './MotivationalNotes';
import { getUserDoc, setUserDoc } from '../lib/db';

vi.mock('../lib/db', () => ({
  getUserDoc: vi.fn(),
  setUserDoc: vi.fn(),
}));

describe('MotivationalNotes', () => {
  beforeEach(() => {
    vi.mocked(getUserDoc).mockResolvedValue(null);
    vi.mocked(setUserDoc).mockResolvedValue(undefined);
  });

  it('offers tone choices and saves a selected tone', async () => {
    render(<MotivationalNotes uid="user-1" />);

    const practical = await screen.findByRole('button', { name: 'Practical' });
    fireEvent.click(practical);

    await waitFor(() => {
      expect(setUserDoc).toHaveBeenCalledWith(
        'user-1',
        'settings',
        'motivational-notes',
        expect.objectContaining({ tone: 'practical' }),
      );
    });
    expect(practical).toHaveAttribute('aria-pressed', 'true');
  });

  it('saves and displays a favourite note', async () => {
    render(<MotivationalNotes uid="user-1" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Save favourite' }));

    await waitFor(() => {
      expect(setUserDoc).toHaveBeenCalledWith(
        'user-1',
        'settings',
        'motivational-notes',
        expect.objectContaining({ favoriteIds: ['one-minute'] }),
      );
    });
    expect(await screen.findByText('Your saved notes')).toBeInTheDocument();
    expect(screen.getAllByText(/This moment is hard/)).toHaveLength(2);
  });

  it('can be hidden and shown again', async () => {
    render(<MotivationalNotes uid="user-1" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Hide motivational notes' }));
    expect(await screen.findByText('Motivational notes are hidden.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show encouragement' }));
    expect(await screen.findByText('A little encouragement')).toBeInTheDocument();
  });

  it("restores saved preferences from the user settings document", async () => {
    vi.mocked(getUserDoc).mockResolvedValue({
      tone: "hopeful",
      hidden: false,
      favoriteIds: ["not-a-verdict"],
    });

    render(<MotivationalNotes uid="user-1" />);

    const hopeful = await screen.findByRole("button", {
      name: "Hopeful",
    });

    expect(hopeful).toHaveAttribute("aria-pressed", "true");

    const savedFavourite = await screen.findByRole("button", {
      name: "Saved favourite",
    });

    expect(savedFavourite).toHaveAttribute("aria-pressed", "true");
  });
});
