import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import EpisodeTracker from './EpisodeTracker';
import { addItem, updateItem } from '../lib/db';
import { localDateKey } from '../lib/checkin';
import { translate } from '../i18n/LanguageContext';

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
  addItem: vi.fn(async () => {}),
  updateItem: vi.fn(async () => {}),
  deleteItem: vi.fn(async () => {}),
  setUserDoc: vi.fn(async () => {}),
}));
vi.mock('../i18n/LanguageContext', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../i18n/LanguageContext')>();
  return {
    ...actual,
    useLanguage: () => ({
      language: 'en',
      setLanguage: () => {},
      t: (
        k: Parameters<typeof actual.translate>[1],
        vars?: Record<string, string | number>,
      ) => actual.translate('en', k, vars),
      tr: (en: string) => en,
    }),
  };
});

const today = localDateKey();
const ep = (patch: Record<string, unknown>) => ({
  id: 'e1',
  symptoms: ['Racing heart'],
  intensity: 7,
  context: 'bus',
  afterwards: 'sat down',
  classification: 'yes',
  minutesToNormal: 10,
  createdAt: Date.now(),
  localDate: today,
  source: 'tracker',
  ...patch,
});

describe('EpisodeTracker canonical counting', () => {
  beforeEach(() => {
    localStorage.clear();
    state.collections = {};
    vi.mocked(addItem).mockClear();
    vi.mocked(updateItem).mockClear();
  });

  it('counts only classification yes as panic; no/unsure shown but not counted', () => {
    state.collections = {
      episodes: [
        ep({ id: 'a', classification: 'yes' }),
        ep({ id: 'b', classification: 'no' }),
        ep({ id: 'c', classification: 'unsure' }),
      ],
    };
    render(<EpisodeTracker />);
    expect(screen.getByText('panic episodes logged')).toBeInTheDocument();
    expect(
      screen.getByText(/2 marked “not panic \/ unsure” — not counted as panic/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/This week: 1 panic episode logged on 1 day \(n=1\)/),
    ).toBeInTheDocument();
    // Small-n honesty: one episode is not called a pattern.
    expect(
      screen.getAllByText(
        /Not enough logged episodes to call this a pattern yet/,
      ).length,
    ).toBeGreaterThan(0);
    // History still shows all three with honest badges.
    expect(screen.getAllByText('Was panic').length).toBeGreaterThan(1);
    expect(screen.getAllByText('Not panic').length).toBeGreaterThan(1);
    expect(screen.getAllByText('Unsure').length).toBeGreaterThan(1);
  });

  it('check-in episode shows source badge and today summary, no double count', () => {
    state.collections = {
      episodes: [
        ep({
          id: `checkin_${today}`,
          source: 'checkin',
          linkedCheckinDate: today,
        }),
        ep({ id: 'manual-linked', linkedCheckinDate: today }),
      ],
      dailyCheckins: [
        { date: today, sleepHours: 7, panic: { hadEpisode: true } },
      ],
    };
    render(<EpisodeTracker />);
    // checkin doc + linked manual collapse to one panic episode.
    expect(screen.getByText(/Today: 1 panic episode/)).toBeInTheDocument();
    expect(screen.getByText('Linked to daily check-in')).toBeInTheDocument();
    expect(screen.getByText(/already logged here/)).toBeInTheDocument();
  });

  it('opens a number pad for the duration', () => {
    render(<EpisodeTracker />);
    fireEvent.click(screen.getByRole('button', { name: 'Log an episode' }));
    expect(screen.getByPlaceholderText('e.g. 15')).toHaveAttribute(
      'inputmode',
      'numeric',
    );
  });

  it('new manual episode carries source/localDate/timezone', async () => {
    render(<EpisodeTracker />);
    fireEvent.click(screen.getByRole('button', { name: 'Log an episode' }));
    fireEvent.click(screen.getByLabelText('Racing or pounding heart'));
    fireEvent.click(screen.getByRole('button', { name: 'Save episode' }));
    await waitFor(() => expect(addItem).toHaveBeenCalledTimes(1));
    expect(addItem).toHaveBeenCalledWith(
      'user-a',
      'episodes',
      expect.objectContaining({
        source: 'tracker',
        localDate: today,
        timezone: expect.any(String),
        classification: 'unsure',
      }),
    );
  });

  it('editing a linked episode does not clobber check-in whatHelped with afterwards', async () => {
    state.collections = {
      episodes: [
        ep({
          id: 'linked-1',
          linkedCheckinDate: today,
          afterwards: 'went home and cried',
          checkinPanic: {
            hadEpisode: true,
            caffeine: '',
            place: 'bus',
            sensation: 'Racing heart',
            fearedThought: '',
            beliefPeak: null,
            beliefAfter: null,
            avoidance: '',
            whatHelped: 'cold water',
            intensity: 7,
            minutesToNormal: 10,
          },
        }),
      ],
      dailyCheckins: [
        { date: today, sleepHours: 7, panic: { hadEpisode: true } },
      ],
    };
    render(<EpisodeTracker />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(updateItem).toHaveBeenCalledTimes(1));
    const data = vi.mocked(updateItem).mock.calls[0][3] as {
      afterwards: string;
      checkinPanic: { whatHelped: string };
    };
    expect(data.afterwards).toBe('went home and cried');
    expect(data.checkinPanic.whatHelped).toBe('cold water');
  });

  it('wraps long unbroken context and afterwards text (#191)', () => {
    const long = 'x'.repeat(200);
    const url = `https://example.com/${'y'.repeat(180)}`;
    state.collections = {
      episodes: [ep({ context: long, afterwards: url })],
    };
    const { container } = render(<EpisodeTracker />);
    const wrapped = [...container.querySelectorAll('p.wrap-anywhere')];
    for (const text of [long, url]) {
      expect(
        wrapped.some((el) => el.textContent?.includes(text)),
        text.slice(0, 30),
      ).toBe(true);
    }
  });

  it('new episode strings have Bangla translations', () => {
    for (const key of [
      'episodes.panicLogged',
      'episodes.notCounted',
      'episodes.fromCheckin',
      'episodes.linkedCheckin',
      'episodes.todaySummary',
      'episodes.checkinAlready',
    ] as const) {
      expect(translate('bn', key), key).not.toBe(translate('en', key));
    }
  });
});
