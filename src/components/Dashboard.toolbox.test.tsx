import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Dashboard from './Dashboard';
import { TOOLBOX_STORAGE_KEY } from '../lib/toolbox';
import { LANGUAGE_STORAGE_KEY } from '../i18n/LanguageContext';
import { localDateKey } from '../lib/streak';
import { emptyTime, type DailyCheckIn } from '../lib/checkin';

const state = vi.hoisted(() => ({
  user: { uid: 'u1', displayName: 'Sam', email: 'sam@example.com' } as {
    uid: string;
    displayName: string;
    email: string;
  } | null,
  logOut: vi.fn(),
  collections: {} as Record<string, unknown[]>,
  loading: false,
  checkins: [] as DailyCheckIn[],
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: state.user, logOut: state.logOut }),
}));
vi.mock('../hooks/useCollection', () => ({
  useCollection: (_uid: string | null, name: string) => ({
    items: state.collections[name] ?? [],
    loading: state.loading,
    error: '',
  }),
}));
vi.mock('../hooks/useDailyCheckins', () => ({
  useDailyCheckins: () => ({
    checkins: state.checkins,
    loading: state.loading,
    error: '',
  }),
}));
vi.mock('../hooks/useSiteContent', () => ({
  useSiteContent: () => ({ items: [], loading: false }),
}));
vi.mock('../lib/db', () => ({ addItem: vi.fn(), updateItem: vi.fn() }));
vi.mock('../lib/timedQuotes', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/timedQuotes')>();
  return { ...actual, fetchTimedQuranAyah: vi.fn().mockResolvedValue(null) };
});

const todayCheckin = (): DailyCheckIn => ({
  date: localDateKey(),
  sleepHours: 8,
  time: emptyTime(),
  followUps: {},
  egogram: {},
  mood: 7,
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
  },
  note: '',
  createdAt: Date.now() - 60_000,
  updatedAt: Date.now() - 60_000,
});

const renderDashboard = (props = {}) =>
  render(
    <Dashboard
      onTab={() => undefined}
      onMore={() => undefined}
      onPanic={() => undefined}
      onEmergency={() => undefined}
      {...props}
    />,
  );

describe('Dashboard', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    state.user = { uid: 'u1', displayName: 'Sam', email: 'sam@example.com' };
    state.collections = {};
    state.loading = false;
    state.checkins = [];
    state.logOut.mockReset();
    state.logOut.mockResolvedValue(undefined);
  });

  it('has no nav-duplicate card grid; Toolbox is the sole shortcut block', () => {
    localStorage.setItem(
      TOOLBOX_STORAGE_KEY,
      JSON.stringify(['practice', 'chat']),
    );
    renderDashboard();
    expect(
      screen.queryByRole('heading', { name: 'What do you need?' }),
    ).toBeNull();
    expect(screen.queryByText('Calm space & games')).toBeNull();
    expect(screen.queryByText(/30-second checkboxes/)).toBeNull();
    expect(
      screen.getAllByRole('button', { name: /I need calm now/ }),
    ).toHaveLength(1);
    // Reach-out survives as a hero action, not a card, and is not pinnable.
    expect(
      screen.getByRole('button', { name: /Reach relative or friend/ }),
    ).toBeInTheDocument();
    const toolbox = within(screen.getByTestId('toolbox'));
    expect(
      toolbox.getByRole('button', { name: 'Practice & synced audio' }),
    ).toBeInTheDocument();
    expect(
      toolbox.queryByRole('button', { name: /Calm space|Reach relative/ }),
    ).toBeNull();
  });

  it('orders hero → today → next step → pattern → toolbox', () => {
    renderDashboard();
    const order = [
      screen.getByRole('button', { name: /I need calm now/ }),
      screen.getByRole('heading', { name: 'Today' }),
      screen.getByRole('heading', { name: 'Welcome — start small' }),
      screen.getByRole('heading', { name: 'Your last 7 days' }),
      screen.getByTestId('toolbox'),
    ];
    for (let i = 1; i < order.length; i += 1) {
      expect(
        order[i - 1].compareDocumentPosition(order[i]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it('opens a pinned tool', () => {
    localStorage.setItem(TOOLBOX_STORAGE_KEY, JSON.stringify(['chat']));
    const onTab = vi.fn();
    renderDashboard({ onTab });
    fireEvent.click(
      within(screen.getByTestId('toolbox')).getByRole('button', {
        name: 'Talk to AI companion',
      }),
    );
    expect(onTab).toHaveBeenCalledWith('chat');
  });

  it('today strip shows real state; duplicate sleep latest wins; next step is the small step', () => {
    const now = Date.now();
    state.collections = {
      moodLogs: [{ id: 'm1', mood: 'calm', createdAt: now }],
      sleepLogs: [
        {
          id: 's1',
          date: localDateKey(),
          hours: 5,
          quality: 'poor',
          createdAt: now - 3_600_000,
        },
        {
          id: 's2',
          date: localDateKey(),
          hours: 8,
          quality: 'good',
          createdAt: now,
        },
      ],
      practiceSessions: [
        { id: 'p1', techniqueId: 'box', kind: 'technique', createdAt: now },
      ],
    };
    state.checkins = [todayCheckin()];
    renderDashboard();
    expect(
      screen.getByRole('button', { name: /Mood.*Calm/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Daily check-in.*Done/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Sleep.*8h · Good/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Practice.*1 today/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'One gentle next step' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Mark as done/ }),
    ).toBeInTheDocument();
    expect(screen.getByText('Day streak')).toBeInTheDocument();
  });

  it('new user gets a welcome empty state with a check-in CTA, not zero metrics', () => {
    const onMore = vi.fn();
    renderDashboard({ onMore });
    expect(
      screen.getByText('Your progress will grow here'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Day streak')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: /Do today's check-in/ }),
    );
    expect(onMore).toHaveBeenCalledWith('checkin');
  });

  it('guest empty state routes mood to the local check-in', () => {
    state.user = null;
    const onMore = vi.fn();
    renderDashboard({ onMore });
    expect(screen.getByText(/browsing as a guest/)).toBeInTheDocument();
    expect(
      screen.getByText(/Mood faces save to an account/),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /Do today's check-in/ }),
    );
    expect(onMore).toHaveBeenCalledWith('checkin');
  });

  it('renders the today strip in Bangla when the language is Bangla', () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'bn');
    renderDashboard();
    expect(screen.getByRole('heading', { name: 'আজ' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'আপনার গত ৭ দিন' }),
    ).toBeInTheDocument();
  });

  it('hero has no Sign out (Settings account card owns it)', () => {
    renderDashboard();
    expect(
      screen.queryByRole('button', { name: /Sign out/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Open practice' }),
    ).toBeInTheDocument();
  });

  it('guest hero has no Sign in/out (header sm+ and Settings own it)', () => {
    state.user = null;
    renderDashboard();
    expect(screen.queryByRole('button', { name: /Sign out/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
  });

  it('loading shows a loading state instead of flashing empty tiles', () => {
    state.loading = true;
    renderDashboard();
    expect(screen.getAllByText('Loading today…').length).toBeGreaterThan(0);
    expect(screen.queryByText('Not yet')).toBeNull();
    expect(screen.queryByText('Welcome — start small')).toBeNull();
  });
});

describe('Dashboard My Calm Card entry (#213)', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    state.user = { uid: 'u1', displayName: 'Sam', email: 'sam@example.com' };
    state.collections = {};
    state.loading = false;
    state.checkins = [];
  });

  it('hero My Calm Card is one tap to the calm plan for signed-in and guest', () => {
    const onMore = vi.fn();
    const { unmount } = renderDashboard({ onMore });
    fireEvent.click(screen.getByRole('button', { name: /My Calm Card/ }));
    expect(onMore).toHaveBeenCalledWith('calm-plan');
    unmount();
    state.user = null;
    const onMoreGuest = vi.fn();
    renderDashboard({ onMore: onMoreGuest });
    fireEvent.click(screen.getByRole('button', { name: /My Calm Card/ }));
    expect(onMoreGuest).toHaveBeenCalledWith('calm-plan');
  });

  it('#282 zero check-ins: check-in tile shows warm Start hint, in aria-label too', () => {
    state.checkins = [];
    renderDashboard();
    const hint = 'Start check-in — your first one takes about 2 minutes';
    expect(screen.getByText(hint)).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: /Start check-in — your first one takes about 2 minutes/,
      }),
    ).toBeInTheDocument();
  });

  it('#282 with a check-in saved, the empty-state hint is gone', () => {
    state.checkins = [todayCheckin()];
    renderDashboard();
    expect(screen.queryByText(/Start check-in — your first one/)).toBeNull();
  });
});
