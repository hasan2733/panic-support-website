import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import DailyCheckIn from './DailyCheckIn';
import { deleteItem, getUserDoc, replaceUserDoc, setUserDoc } from '../lib/db';
import {
  emptyTime,
  localDateKey,
  shiftDateKey,
  type DailyCheckIn as CheckIn,
} from '../lib/checkin';
import { readPendingSync } from '../lib/checkinStorage';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

const state = vi.hoisted(() => ({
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
  deleteItem: vi.fn(async () => {}),
  replaceUserDoc: vi.fn(async () => {}),
  getUserDoc: vi.fn(async () => null),
}));
vi.mock('../i18n/LanguageContext', () => ({
  readStoredLanguage: () => 'en',
  useLanguage: () => ({
    language: 'en',
    setLanguage: () => {},
    t: (k: string) => k,
    tr: (en: string) => en,
  }),
}));

/** Deterministically flush pending effects/microtasks/macrotasks so a
 *  negative assertion cannot false-pass on a slow runner (the old
 *  fixed 50 ms sleep could elapse before the incorrect effect ran). */
const flushEffects = async () => {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 0));
    });
  }
};

const today = localDateKey();
const yesterday = shiftDateKey(today, -1);

const savedCheckin = (
  patch: Partial<CheckIn> = {},
): CheckIn & { id: string } => ({
  id: today,
  date: today,
  sleepHours: 6,
  time: emptyTime(),
  followUps: {},
  egogram: {},
  mood: null,
  anxietyAvg: null,
  anxietyPeak: null,
  anxietyNow: null,
  panic: {
    hadEpisode: true,
    caffeine: '',
    place: 'bus',
    sensation: 'racing heart',
    fearedThought: '',
    beliefPeak: null,
    beliefAfter: null,
    avoidance: '',
    whatHelped: 'breathing',
    intensity: 8,
    minutesToNormal: 12,
  },
  note: 'cloud-note',
  createdAt: 1000,
  updatedAt: 1000,
  ...patch,
});

const linkedEpisode = {
  id: `checkin_${today}`,
  symptoms: ['racing heart'],
  intensity: 8,
  context: 'bus',
  afterwards: 'breathing',
  classification: 'yes',
  minutesToNormal: 12,
  createdAt: 1000,
  updatedAt: 1000,
  source: 'checkin',
  localDate: today,
  linkedCheckinDate: today,
  checkinPanic: savedCheckin().panic,
};

describe('DailyCheckIn canonical sync', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('psw_checkin_learned_user-a', '1');
    state.collections = {};
    vi.mocked(setUserDoc).mockClear();
    vi.mocked(setUserDoc).mockResolvedValue(undefined as never);
    vi.mocked(replaceUserDoc).mockClear();
    vi.mocked(replaceUserDoc).mockResolvedValue(undefined as never);
    vi.mocked(deleteItem).mockClear();
    vi.mocked(deleteItem).mockResolvedValue(undefined as never);
    vi.mocked(getUserDoc).mockClear();
    vi.mocked(getUserDoc).mockResolvedValue(null as never);
  });

  it('saving panic auto-logs deterministic episode + sleep + mood', async () => {
    render(<DailyCheckIn />);
    fireEvent.click(screen.getByRole('button', { name: 'more sleep' }));
    fireEvent.change(screen.getByLabelText('Mood today'), {
      target: { value: '4' },
    });
    // Panic Yes is the second Yes/No toggle in section 3.
    const yesButtons = screen.getAllByRole('button', { name: 'Yes' });
    fireEvent.click(yesButtons[yesButtons.length - 1]);
    fireEvent.click(screen.getByRole('button', { name: /Save check-in/ }));
    expect(await screen.findByRole('status')).toHaveTextContent(/Saved/);

    const calls = [
      ...vi.mocked(setUserDoc).mock.calls,
      ...vi.mocked(replaceUserDoc).mock.calls,
    ];
    const byCollection = (name: string) => calls.filter((c) => c[1] === name);
    // Check-in itself is a replace write (removed fields must not linger).
    expect(
      vi
        .mocked(replaceUserDoc)
        .mock.calls.filter((c) => c[1] === 'dailyCheckins'),
    ).toHaveLength(1);
    expect(byCollection('episodes')).toHaveLength(1);
    expect(byCollection('episodes')[0][2]).toBe(`checkin_${today}`);
    expect(byCollection('episodes')[0][3]).toMatchObject({
      source: 'checkin',
      linkedCheckinDate: today,
      classification: 'yes',
    });
    expect(byCollection('sleepLogs')[0][2]).toBe(`sleep_${today}`);
    expect(byCollection('moodLogs')[0][2]).toBe(`mood_${today}`);
    expect(byCollection('moodLogs')[0][3]).toMatchObject({
      score: 4,
      mood: 'tense',
    });
  });

  it('removing panic in the check-in deletes the linked episode', async () => {
    state.collections = {
      dailyCheckins: [savedCheckin()],
      episodes: [linkedEpisode],
      sleepLogs: [
        {
          id: `sleep_${today}`,
          date: today,
          hours: 6,
          quality: 'okay',
          createdAt: 1000,
          updatedAt: 1000,
          source: 'checkin',
        },
      ],
    };
    render(<DailyCheckIn />);
    await waitFor(() =>
      expect(screen.getByLabelText(/One line about today/)).toHaveValue(
        'cloud-note',
      ),
    );
    expect(
      screen.getByText(/1 panic episode logged for this day/),
    ).toBeInTheDocument();
    const noButtons = screen.getAllByRole('button', { name: 'No' });
    fireEvent.click(noButtons[noButtons.length - 1]);
    fireEvent.click(screen.getByRole('button', { name: /Save check-in/ }));
    await waitFor(() =>
      expect(deleteItem).toHaveBeenCalledWith(
        'user-a',
        'episodes',
        `checkin_${today}`,
      ),
    );
  });

  it('tracker-only panic shows derived summary and pre-fills without a check-in', async () => {
    state.collections = {
      episodes: [
        {
          ...linkedEpisode,
          id: 'manual-1',
          source: 'tracker',
        },
      ],
    };
    render(<DailyCheckIn />);
    expect(
      await screen.findByText(/1 panic episode logged for this day/),
    ).toBeInTheDocument();
    // No check-in record exists, so no Delete button and note is blank.
    expect(
      screen.queryByRole('button', { name: /Delete this day/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText(/One line about today/)).toHaveValue('');
  });

  it('dirty draft is preserved across date switch', async () => {
    render(<DailyCheckIn />);
    fireEvent.change(screen.getByLabelText(/One line about today/), {
      target: { value: 'today draft' },
    });
    fireEvent.click(
      screen.getByRole('button', {
        name: new RegExp(`Yesterday · ${yesterday.slice(5)}`),
      }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText(/One line about today/)).toHaveValue(''),
    );
    fireEvent.change(screen.getByLabelText(/One line about today/), {
      target: { value: 'yesterday draft' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: new RegExp(`Today · ${today.slice(5)}`) }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText(/One line about today/)).toHaveValue(
        'today draft',
      ),
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: new RegExp(`Yesterday · ${yesterday.slice(5)}`),
      }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText(/One line about today/)).toHaveValue(
        'yesterday draft',
      ),
    );
  });

  it('cloud arriving late fills a clean draft but never overwrites a dirty one', async () => {
    const { rerender } = render(<DailyCheckIn />);
    expect(screen.getByLabelText(/One line about today/)).toHaveValue('');
    state.collections = { dailyCheckins: [savedCheckin()] };
    rerender(<DailyCheckIn />);
    await waitFor(() =>
      expect(screen.getByLabelText(/One line about today/)).toHaveValue(
        'cloud-note',
      ),
    );
    fireEvent.change(screen.getByLabelText(/One line about today/), {
      target: { value: 'my edit' },
    });
    state.collections = {
      dailyCheckins: [savedCheckin({ note: 'newer cloud', updatedAt: 999999 })],
    };
    rerender(<DailyCheckIn />);
    // Give effects every chance to (incorrectly) overwrite.
    await flushEffects();
    expect(screen.getByLabelText(/One line about today/)).toHaveValue(
      'my edit',
    );
  });

  it('delete does not resurrect from a stale cloud copy', async () => {
    state.collections = {
      dailyCheckins: [savedCheckin()],
      episodes: [linkedEpisode],
    };
    const { rerender } = render(<DailyCheckIn />);
    fireEvent.click(
      await screen.findByRole('button', { name: /Delete this day/ }),
    );
    // #317: deleting a saved day asks first — confirm the dialog.
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(deleteItem).toHaveBeenCalledWith('user-a', 'dailyCheckins', today),
    );
    // Cloud snapshot still contains the stale copy (delete in flight).
    rerender(<DailyCheckIn />);
    await flushEffects();
    expect(screen.getByLabelText(/One line about today/)).toHaveValue('');
    expect(
      screen.queryByRole('button', { name: /Delete this day/ }),
    ).not.toBeInTheDocument();
  });

  it('failed cloud save is queued and retries on reconnect', async () => {
    vi.mocked(setUserDoc).mockRejectedValue(new Error('offline'));
    vi.mocked(replaceUserDoc).mockRejectedValue(new Error('offline'));
    render(<DailyCheckIn />);
    fireEvent.change(screen.getByLabelText(/One line about today/), {
      target: { value: 'offline note' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save check-in/ }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      /retry automatically/,
    );
    const pending = await readPendingSync('user-a');
    expect(pending.queue.map((q) => q.id)).toContain(`dailyCheckins/${today}`);

    vi.mocked(setUserDoc).mockClear();
    vi.mocked(setUserDoc).mockResolvedValue(undefined as never);
    vi.mocked(replaceUserDoc).mockClear();
    vi.mocked(replaceUserDoc).mockResolvedValue(undefined as never);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(async () => {
      expect((await readPendingSync('user-a')).queue).toEqual([]);
    });
    expect(replaceUserDoc).toHaveBeenCalledWith(
      'user-a',
      'dailyCheckins',
      today,
      expect.objectContaining({ note: 'offline note' }),
    );
  });
});
