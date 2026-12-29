import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LocalSearchPanel from './LocalSearchPanel';
import { LanguageProvider } from '../i18n/LanguageContext';
import { PIN_LOCK_EVENT } from '../lib/pinLock';
import type { DailyCheckIn } from '../lib/checkin';
import type { ThoughtRecord, WithId } from '../types';

const mockUseAuth = vi.fn<() => { user: { uid: string } | null }>(() => ({
  user: null,
}));
const mockReadLocalCheckIns = vi.fn<() => Promise<DailyCheckIn[]>>(
  async () => [],
);
const mockHasPin = vi.fn(() => false);
const mockIsUnlocked = vi.fn(() => true);

vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('../hooks/useCollection', () => ({
  useCollection: (_uid: string | null, col: string) => {
    if (col === 'faithNotes' && _uid) {
      return {
        items: [
          {
            id: 'f1',
            kind: 'gratitude',
            text: 'Grateful for peaceful sleep',
            createdAt: 1_700_000_000_000,
          },
        ],
        loading: false,
        error: '',
      };
    }
    if (col === 'episodes' && _uid) {
      return {
        items: [
          {
            id: 'e1',
            symptoms: ['dizzy'],
            intensity: 6,
            context: 'Bus stand panic wave',
            afterwards: 'Breathing helped',
            classification: 'yes',
            minutesToNormal: 10,
            createdAt: 1_700_000_100_000,
          },
        ],
        loading: false,
        error: '',
      };
    }
    return { items: [], loading: false, error: '' };
  },
}));

vi.mock('../lib/checkinStorage', () => ({
  readLocalCheckIns: () => mockReadLocalCheckIns(),
}));

vi.mock('../lib/pinLock', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/pinLock')>();
  return {
    ...actual,
    hasPin: () => mockHasPin(),
    isUnlockedForSession: () => mockIsUnlocked(),
  };
});

vi.mock('../hooks/useSyncedSettings', () => ({
  getStoredKey: () => '',
}));

const sampleThoughts: WithId<ThoughtRecord>[] = [
  {
    id: 't1',
    situation: 'Night worry',
    automaticThought: 'khub bhoy lagchilo',
    evidenceFor: '',
    evidenceAgainst: '',
    alternativeThought: '',
    balancedResponse: '',
    nextAction: '',
    entryMode: 'quick',
    createdAt: 1_700_000_200_000,
  },
];

function renderPanel(thoughts: readonly WithId<ThoughtRecord>[] = sampleThoughts) {
  return render(
    <LanguageProvider>
      <LocalSearchPanel thoughtRecords={thoughts} />
    </LanguageProvider>,
  );
}

describe('LocalSearchPanel (#386)', () => {
  beforeEach(() => {
    localStorage.clear();
    mockUseAuth.mockReturnValue({ user: null });
    mockReadLocalCheckIns.mockReset();
    mockReadLocalCheckIns.mockResolvedValue([]);
    mockHasPin.mockReturnValue(false);
    mockIsUnlocked.mockReturnValue(true);
  });

  it('works in guest mode over decrypted local check-ins with calm empty state', async () => {
    mockReadLocalCheckIns.mockResolvedValue([
      {
        date: '2026-12-26',
        sleepHours: 7,
        time: { withdrawal: 0, rituals: 0, pastimes: 0, activities: 6, games: 0, intimacy: 1 },
        followUps: {},
        egogram: {},
        mood: 6,
        anxietyAvg: 3,
        anxietyPeak: 5,
        anxietyNow: 2,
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
        },
        note: 'Walking outside calmed my heart',
        createdAt: 1_700_000_300_000,
        updatedAt: 1_700_000_300_000,
      },
    ]);

    renderPanel([]);
    const input = screen.getByRole('searchbox');
    await waitFor(() => expect(mockReadLocalCheckIns).toHaveBeenCalledTimes(1));

    fireEvent.change(input, { target: { value: 'walking' } });
    expect(await screen.findByText('Check-in 2026-12-26')).toBeInTheDocument();
    expect(screen.getByText(/walking/i, { selector: 'mark' })).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'unmatchedtoken' } });
    expect(
      screen.getByText(/No matching entries found/i),
    ).toBeInTheDocument();

    fireEvent.keyDown(input, { key: 'Escape' });
    expect((input as HTMLInputElement).value).toBe('');
  });

  it('searches signed-in notes, faith notes, and episodes with source filter chips', async () => {
    mockUseAuth.mockReturnValue({ user: { uid: 'user-1' } });
    renderPanel(sampleThoughts);

    const input = screen.getByRole('searchbox');
    fireEvent.change(input, { target: { value: 'voy' } });
    expect(await screen.findByText('Night worry')).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'peaceful' } });
    expect(await screen.findByText('Gratitude note')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }));
    expect(screen.getByText(/No matching entries found/i)).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'bus' } });
    expect(await screen.findByText('Bus stand panic wave')).toBeInTheDocument();
  });

  it('exposes nothing when PIN lock is active and clears immediately on lock event', async () => {
    mockHasPin.mockReturnValue(true);
    mockIsUnlocked.mockReturnValue(false);
    renderPanel(sampleThoughts);

    expect(
      screen.getByText(/Search is paused while PIN lock is active/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).toBeNull();

    // Also test locking mid-session clears active query & results immediately.
    mockIsUnlocked.mockReturnValue(true);
    const { rerender } = render(
      <LanguageProvider>
        <LocalSearchPanel thoughtRecords={sampleThoughts} />
      </LanguageProvider>,
    );
    const input = screen.getByRole('searchbox');
    fireEvent.change(input, { target: { value: 'bhoy' } });
    expect(await screen.findByText('Night worry')).toBeInTheDocument();

    mockIsUnlocked.mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event(PIN_LOCK_EVENT));
    });
    expect(screen.queryByText('Night worry')).toBeNull();
    rerender(
      <LanguageProvider>
        <LocalSearchPanel thoughtRecords={sampleThoughts} />
      </LanguageProvider>,
    );
    expect(screen.queryByRole('searchbox')).toBeNull();
  });
  it('announces only the result count, not the whole list (#153)', async () => {
    renderPanel(sampleThoughts);
    const input = screen.getByRole('searchbox');
    fireEvent.change(input, { target: { value: 'bhoy' } });
    expect(await screen.findByText('Night worry')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('1 matching entry.');
    const region = screen.getByRole('region', { name: 'Search results' });
    expect(region).not.toHaveAttribute('aria-live');
  });
});
