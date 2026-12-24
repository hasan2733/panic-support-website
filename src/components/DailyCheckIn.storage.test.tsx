import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DailyCheckIn from './DailyCheckIn';
import { useAuth } from '../context/AuthContext';
import { useCollection } from '../hooks/useCollection';
import { deleteItem, setUserDoc } from '../lib/db';
import {
  clearLocalFeatureData,
  emptyTime,
  localDateKey,
  shiftDateKey,
  type DailyCheckIn as CheckIn,
} from '../lib/checkin';

vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../hooks/useCollection', () => ({ useCollection: vi.fn() }));
vi.mock('../lib/db', () => ({ setUserDoc: vi.fn(), deleteItem: vi.fn() }));
vi.mock('../i18n/LanguageContext', () => ({
  useLanguage: () => ({
    language: 'en',
    setLanguage: () => {},
    t: (k: string) => k,
  }),
}));

type CloudCheckIn = CheckIn & { id: string };

const today = localDateKey();
const yesterday = shiftDateKey(today, -1);

const checkIn = (date: string, note: string): CheckIn => ({
  date,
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
  },
  note,
  createdAt: 1,
  updatedAt: 1,
});

const setUser = (uid: string | null) =>
  vi
    .mocked(useAuth)
    .mockReturnValue({ user: uid ? { uid } : null } as ReturnType<
      typeof useAuth
    >);

// Synced (Firestore) check-ins per account. Like the real hook, a guest gets none.
const setCloud = (byUid: Record<string, CloudCheckIn[]>) =>
  vi.mocked(useCollection).mockImplementation(
    (uid, collectionName) =>
      ({
        items:
          collectionName === 'dailyCheckins' && uid ? (byUid[uid] ?? []) : [],
        loading: false,
        error: '',
      }) as unknown as ReturnType<typeof useCollection>,
  );

describe('DailyCheckIn account-scoped storage', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(setUserDoc).mockClear();
    vi.mocked(deleteItem).mockClear();
    setUser(null);
    setCloud({});
  });

  it('a signed-in account does not see guest check-ins', () => {
    localStorage.setItem(
      'psw_daily_checkins_guest',
      JSON.stringify([checkIn(today, 'guest-note')]),
    );
    localStorage.setItem('psw_checkin_learned_user-a', '1');
    setUser('user-a');
    render(<DailyCheckIn />);
    expect(screen.getByLabelText(/One line about today/)).toHaveValue('');
    expect(
      screen.queryByRole('button', { name: /Delete this day/ }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /My patterns/ }));
    expect(screen.getByText(/No check-ins yet/)).toBeInTheDocument();
  });

  it("a guest does not see a signed-in account's local or synced check-ins", () => {
    localStorage.setItem(
      'psw_daily_checkins_user-a',
      JSON.stringify([checkIn(today, 'account-note')]),
    );
    setCloud({
      'user-a': [{ ...checkIn(today, 'account-cloud-note'), id: today }],
    });
    localStorage.setItem('psw_checkin_learned_guest', '1');
    render(<DailyCheckIn />);
    expect(screen.getByLabelText(/One line about today/)).toHaveValue('');
    expect(
      screen.queryByRole('button', { name: /Delete this day/ }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /My patterns/ }));
    expect(screen.getByText(/No check-ins yet/)).toBeInTheDocument();
  });

  it('two accounts stay separate: switching shows only the selected scope', () => {
    localStorage.setItem(
      'psw_daily_checkins_user-a',
      JSON.stringify([checkIn(today, 'a-note')]),
    );
    setCloud({ 'user-b': [{ ...checkIn(today, 'b-cloud-note'), id: today }] });
    localStorage.setItem('psw_checkin_learned_user-a', '1');
    localStorage.setItem('psw_checkin_learned_user-b', '1');
    localStorage.setItem('psw_checkin_learned_guest', '1');
    setUser('user-a');
    const { rerender } = render(<DailyCheckIn />);
    expect(screen.getByLabelText(/One line about today/)).toHaveValue('a-note');

    setUser('user-b');
    rerender(<DailyCheckIn />);
    expect(screen.getByLabelText(/One line about today/)).toHaveValue(
      'b-cloud-note',
    );

    setUser(null);
    rerender(<DailyCheckIn />);
    expect(screen.getByLabelText(/One line about today/)).toHaveValue('');
  });

  it("saving writes only to the current account's key", async () => {
    const bBefore = JSON.stringify([checkIn(yesterday, 'b-note')]);
    const guestBefore = JSON.stringify([checkIn(yesterday, 'guest-note')]);
    localStorage.setItem('psw_daily_checkins_user-b', bBefore);
    localStorage.setItem('psw_daily_checkins_guest', guestBefore);
    localStorage.setItem('psw_checkin_learned_user-a', '1');
    setUser('user-a');
    render(<DailyCheckIn />);
    fireEvent.change(screen.getByLabelText(/One line about today/), {
      target: { value: 'a-new' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save check-in/ }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      /Saved\. Thank you/,
    );

    const saved = JSON.parse(
      localStorage.getItem('psw_daily_checkins_user-a') ?? '[]',
    );
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ date: today, note: 'a-new' });
    expect(localStorage.getItem('psw_daily_checkins_user-b')).toBe(bBefore);
    expect(localStorage.getItem('psw_daily_checkins_guest')).toBe(guestBefore);
    expect(setUserDoc).toHaveBeenCalledTimes(1);
    expect(setUserDoc).toHaveBeenCalledWith(
      'user-a',
      'dailyCheckins',
      today,
      expect.objectContaining({ date: today, note: 'a-new' }),
    );
  });

  it("deleting a day removes it only from the current account's key", async () => {
    const guestBefore = JSON.stringify([checkIn(today, 'guest-note')]);
    localStorage.setItem('psw_daily_checkins_guest', guestBefore);
    localStorage.setItem(
      'psw_daily_checkins_user-a',
      JSON.stringify([checkIn(today, 'a-note')]),
    );
    localStorage.setItem('psw_checkin_learned_user-a', '1');
    setUser('user-a');
    render(<DailyCheckIn />);
    fireEvent.click(screen.getByRole('button', { name: /Delete this day/ }));
    expect(localStorage.getItem('psw_daily_checkins_user-a')).toBe('[]');
    expect(localStorage.getItem('psw_daily_checkins_guest')).toBe(guestBefore);
    await waitFor(() =>
      expect(deleteItem).toHaveBeenCalledWith('user-a', 'dailyCheckins', today),
    );
  });

  it('legacy unscoped check-ins and learned flag are removed, never shown or merged', () => {
    localStorage.setItem(
      'psw_daily_checkins',
      JSON.stringify([checkIn(today, 'legacy-note')]),
    );
    localStorage.setItem('psw_checkin_learned', '1');
    const { rerender } = render(<DailyCheckIn />);
    // Guest: the legacy learned flag is ignored, so the Learn tab comes first.
    expect(screen.getByText('Why am I doing this?')).toBeInTheDocument();
    expect(localStorage.getItem('psw_daily_checkins')).toBeNull();
    expect(localStorage.getItem('psw_checkin_learned')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Check-in' }));
    expect(screen.getByLabelText(/One line about today/)).toHaveValue('');
    fireEvent.change(screen.getByLabelText(/One line about today/), {
      target: { value: 'guest-new' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save check-in/ }));
    const guest = JSON.parse(
      localStorage.getItem('psw_daily_checkins_guest') ?? '[]',
    );
    expect(guest).toHaveLength(1);
    expect(guest[0]).toMatchObject({ date: today, note: 'guest-new' });

    // Signed-in account: neither the legacy entry nor the guest entry is merged in.
    setUser('user-a');
    rerender(<DailyCheckIn />);
    fireEvent.click(screen.getByRole('tab', { name: 'Check-in' }));
    expect(screen.getByLabelText(/One line about today/)).toHaveValue('');
    expect(localStorage.getItem('psw_daily_checkins_user-a')).toBeNull();
    expect(localStorage.getItem('psw_daily_checkins')).toBeNull();
  });
});

describe('clearLocalFeatureData scopes', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('guest scope (null) removes only guest check-in records', () => {
    localStorage.setItem('psw_daily_checkins_guest', '[]');
    localStorage.setItem('psw_checkin_learned_guest', '1');
    localStorage.setItem('psw_daily_checkins_user-a', '[]');
    localStorage.setItem('psw_checkin_learned_user-a', '1');
    localStorage.setItem('psw_daily_checkins_user-b', '[]');
    localStorage.setItem('unrelated_setting', 'keep');
    clearLocalFeatureData(null);
    expect(localStorage.getItem('psw_daily_checkins_guest')).toBeNull();
    expect(localStorage.getItem('psw_checkin_learned_guest')).toBeNull();
    expect(localStorage.getItem('psw_daily_checkins_user-a')).toBe('[]');
    expect(localStorage.getItem('psw_checkin_learned_user-a')).toBe('1');
    expect(localStorage.getItem('psw_daily_checkins_user-b')).toBe('[]');
    expect(localStorage.getItem('unrelated_setting')).toBe('keep');
  });

  it('no argument (undefined) removes every scope but leaves unrelated keys', () => {
    localStorage.setItem('psw_daily_checkins_guest', '[]');
    localStorage.setItem('psw_checkin_learned_guest', '1');
    localStorage.setItem('psw_daily_checkins_user-a', '[]');
    localStorage.setItem('psw_checkin_learned_user-a', '1');
    localStorage.setItem('psw_daily_checkins_user-b', '[]');
    localStorage.setItem('psw_drama_triangle_reflections_v1', '[]');
    localStorage.setItem('psw_drama_triangle_reflections_v1:user-a', '[]');
    localStorage.setItem('psw_drama_triangle_recent_v1:user-a', '[]');
    localStorage.setItem('psw_daily_checkins', '[]');
    localStorage.setItem('unrelated_setting', 'keep');
    clearLocalFeatureData();
    for (const key of [
      'psw_daily_checkins_guest',
      'psw_checkin_learned_guest',
      'psw_daily_checkins_user-a',
      'psw_checkin_learned_user-a',
      'psw_daily_checkins_user-b',
      'psw_drama_triangle_reflections_v1',
      'psw_drama_triangle_reflections_v1:user-a',
      'psw_drama_triangle_recent_v1:user-a',
      'psw_daily_checkins',
    ]) {
      expect(localStorage.getItem(key)).toBeNull();
    }
    expect(localStorage.getItem('unrelated_setting')).toBe('keep');
  });
});
