import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import DailyCheckIn from './DailyCheckIn';
import { deleteItem } from '../lib/db';
import {
  emptyTime,
  localDateKey,
  type DailyCheckIn as CheckIn,
} from '../lib/checkin';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

const state = vi.hoisted(() => ({
  language: 'en' as 'en' | 'bn',
  collections: {} as Record<string, unknown[]>,
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'user-a' } }),
}));
vi.mock('../hooks/useCollection', () => ({
  useCollection: (_uid: string | null, name: string) => ({
    items: state.collections[name] ?? [],
    loading: false,
    error: '',
  }),
}));
vi.mock('../lib/db', () => ({
  setUserDoc: vi.fn(async () => {}),
  replaceUserDoc: vi.fn(async () => {}),
  deleteItem: vi.fn(async () => {}),
  getUserDoc: vi.fn(async () => null),
}));
vi.mock('../i18n/LanguageContext', () => ({
  readStoredLanguage: () => state.language,
  useLanguage: () => ({
    language: state.language,
    setLanguage: () => {},
    t: (k: string) => k,
    tr: (en: string, bn: string) => (state.language === 'bn' ? bn : en),
  }),
}));

const today = localDateKey();

const savedCheckin = (
  patch: Partial<CheckIn> = {},
): CheckIn & { id: string } => ({
  id: today,
  date: today,
  sleepHours: 7,
  time: emptyTime(),
  followUps: {},
  egogram: {},
  mood: null,
  anxietyAvg: null,
  anxietyPeak: null,
  anxietyNow: null,
  panic: {
    hadEpisode: false,
    caffeine: '',
    place: '',
    sensation: '',
    fearedThought: '',
    beliefPeak: null,
    beliefAfter: null,
    avoidance: '',
    whatHelped: '',
    intensity: null,
    minutesToNormal: null,
  },
  note: 'saved-note',
  createdAt: 1000,
  updatedAt: 1000,
  ...patch,
});

const noteField = () => screen.getByLabelText(/One line about today/);

describe('DailyCheckIn clear draft / delete confirmation (#317)', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('psw_checkin_learned_user-a', '1');
    state.language = 'en';
    state.collections = {};
    vi.mocked(deleteItem).mockClear();
    vi.mocked(deleteItem).mockResolvedValue(undefined as never);
  });

  it('non-empty unsaved draft: Cancel and Escape preserve it, confirm clears to blank', async () => {
    render(<DailyCheckIn />);
    fireEvent.change(noteField(), { target: { value: 'unsaved draft' } });

    fireEvent.click(screen.getByRole('button', { name: 'Clear draft' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(/Clear this unsaved check-in draft\?/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
    );
    expect(noteField()).toHaveValue('unsaved draft');

    fireEvent.click(screen.getByRole('button', { name: 'Clear draft' }));
    await screen.findByRole('alertdialog');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
    );
    expect(noteField()).toHaveValue('unsaved draft');

    fireEvent.click(screen.getByRole('button', { name: 'Clear draft' }));
    const confirmDialogEl = await screen.findByRole('alertdialog');
    fireEvent.click(
      within(confirmDialogEl).getByRole('button', { name: 'Clear draft' }),
    );
    await waitFor(() => expect(noteField()).toHaveValue(''));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(deleteItem).not.toHaveBeenCalled();
  });

  it('empty / whitespace-only draft clears immediately with no dialog', async () => {
    render(<DailyCheckIn />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear draft' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(noteField()).toHaveValue('');

    fireEvent.change(noteField(), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear draft' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await waitFor(() => expect(noteField()).toHaveValue(''));
  });

  it('explicit mood 0 is non-empty and asks before clearing', async () => {
    render(<DailyCheckIn />);
    // Slider displays 0 while mood is null, so move it and back to
    // record an explicit 0.
    fireEvent.change(screen.getByLabelText('Mood today'), {
      target: { value: '1' },
    });
    fireEvent.change(screen.getByLabelText('Mood today'), {
      target: { value: '0' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Clear draft' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
    );
    expect(screen.getByLabelText('Mood today')).toHaveValue('0');
  });

  it('clearing unsaved edits reverts to the saved entry and never deletes it', async () => {
    state.collections = { dailyCheckins: [savedCheckin()] };
    render(<DailyCheckIn />);
    await waitFor(() => expect(noteField()).toHaveValue('saved-note'));
    fireEvent.change(noteField(), { target: { value: 'edited but unsaved' } });

    fireEvent.click(screen.getByRole('button', { name: 'Clear draft' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Clear draft' }),
    );

    await waitFor(() => expect(noteField()).toHaveValue('saved-note'));
    // Saved record untouched: Delete is still offered, nothing deleted.
    expect(
      screen.getByRole('button', { name: /Delete this day/ }),
    ).toBeInTheDocument();
    expect(deleteItem).not.toHaveBeenCalled();
  });

  it('clearing preserves newer canonical mood/sleep overlays over the saved entry', async () => {
    // Saved entry is older (updatedAt 1000, mood 3, 7h/poor); the
    // dashboard mood and sleep card were updated later, so the
    // loaded draft overlays mood 9 and 5.5h/great on top of it.
    state.collections = {
      dailyCheckins: [
        savedCheckin({ mood: 3, sleepHours: 7, sleepQuality: 'poor' }),
      ],
      moodLogs: [
        {
          id: 'mood-dashboard',
          mood: 'calm',
          score: 9,
          source: 'dashboard',
          localDate: today,
          createdAt: 2000,
          updatedAt: 2000,
        },
      ],
      sleepLogs: [
        {
          id: 'sleep-manual',
          date: today,
          hours: 5.5,
          quality: 'great',
          source: 'sleep-log',
          createdAt: 2000,
          updatedAt: 2000,
        },
      ],
    };
    render(<DailyCheckIn />);
    await waitFor(() => expect(noteField()).toHaveValue('saved-note'));
    await waitFor(() =>
      expect(screen.getByLabelText('Mood today')).toHaveValue('9'),
    );
    expect(screen.getByText('5.5h')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Great' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Unsaved edits on top of the overlay, then confirm clear.
    fireEvent.change(noteField(), { target: { value: 'edited but unsaved' } });
    fireEvent.change(screen.getByLabelText('Mood today'), {
      target: { value: '1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Clear draft' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Clear draft' }),
    );

    // Reverts to saved note, but the newer mood/sleep overlay is
    // preserved — not the raw saved mood 3 / 7h / poor.
    await waitFor(() => expect(noteField()).toHaveValue('saved-note'));
    expect(screen.getByLabelText('Mood today')).toHaveValue('9');
    expect(screen.getByText('5.5h')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Great' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(deleteItem).not.toHaveBeenCalled();
  });

  it('Delete this day always asks: Cancel preserves, confirm deletes', async () => {
    state.collections = { dailyCheckins: [savedCheckin()] };
    render(<DailyCheckIn />);
    await waitFor(() => expect(noteField()).toHaveValue('saved-note'));

    fireEvent.click(screen.getByRole('button', { name: /Delete this day/ }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(/Delete the saved check-in/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
    );
    expect(noteField()).toHaveValue('saved-note');
    expect(deleteItem).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Delete this day/ }));
    const dialog2 = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog2).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(deleteItem).toHaveBeenCalledWith('user-a', 'dailyCheckins', today),
    );
    await waitFor(() => expect(noteField()).toHaveValue(''));
  });

  it('Bangla labels for Clear draft and its confirmation', async () => {
    state.language = 'bn';
    localStorage.setItem('psw_language', 'bn');
    render(<DailyCheckIn />);
    const bnNote = screen.getByLabelText(/আজকের বিষয়ে এক লাইন/);
    fireEvent.change(bnNote, { target: { value: 'খসড়া লেখা' } });
    fireEvent.click(screen.getByRole('button', { name: 'খসড়া মুছুন' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(/অসংরক্ষিত চেক-ইন খসড়াটি মুছে ফেলবেন/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'বাতিল' }));
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
    );
    expect(bnNote).toHaveValue('খসড়া লেখা');
  });
});
