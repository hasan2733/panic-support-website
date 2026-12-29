import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import DailyCheckIn from './DailyCheckIn';
import { useAuth } from '../context/AuthContext';
import { useCollection } from '../hooks/useCollection';
import { deleteItem, replaceUserDoc, setUserDoc } from '../lib/db';
import {
  clearLocalFeatureData,
  emptyTime,
  localDateKey,
  shiftDateKey,
  type DailyCheckIn as CheckIn,
} from '../lib/checkin';
import { readLocalCheckIns } from '../lib/checkinStorage';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../hooks/useCollection', () => ({ useCollection: vi.fn() }));
vi.mock('../lib/db', () => ({
  setUserDoc: vi.fn(),
  replaceUserDoc: vi.fn(),
  deleteItem: vi.fn(),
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

// Seeds fake check-in fixtures into localStorage and returns the raw value,
// so tests can assert another scope's stored value stayed byte-identical.
// The suppression below is justified: this is test-only fixture data built by
// checkIn() above ('guest-note', 'a-note', ...), never real user data, so no
// sensitive information is stored in clear text here.
const seedCheckIns = (key: string, entries: CheckIn[]): string => {
  const raw = JSON.stringify(entries);
  // codeql[js/clear-text-storage-of-sensitive-data]
  localStorage.setItem(key, raw);
  return raw;
};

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
  beforeAll(() => {
    installFakeIndexedDb();
  });

  beforeEach(() => {
    localStorage.clear();
    vi.mocked(setUserDoc).mockClear();
    vi.mocked(replaceUserDoc).mockClear();
    vi.mocked(deleteItem).mockClear();
    setUser(null);
    setCloud({});
  });

  it('a signed-in account does not see guest check-ins', () => {
    seedCheckIns('psw_daily_checkins_guest', [checkIn(today, 'guest-note')]);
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
    seedCheckIns('psw_daily_checkins_user-a', [checkIn(today, 'account-note')]);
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

  it('two accounts stay separate: switching shows only the selected scope', async () => {
    seedCheckIns('psw_daily_checkins_user-a', [checkIn(today, 'a-note')]);
    setCloud({ 'user-b': [{ ...checkIn(today, 'b-cloud-note'), id: today }] });
    localStorage.setItem('psw_checkin_learned_user-a', '1');
    localStorage.setItem('psw_checkin_learned_user-b', '1');
    localStorage.setItem('psw_checkin_learned_guest', '1');
    setUser('user-a');
    const { rerender } = render(<DailyCheckIn />);
    // Local entries are encrypted at rest and load asynchronously; the
    // seeded clear-text entry migrates and then shows in the draft.
    await waitFor(() =>
      expect(screen.getByLabelText(/One line about today/)).toHaveValue(
        'a-note',
      ),
    );
    expect(localStorage.getItem('psw_daily_checkins_user-a')).not.toContain(
      'a-note',
    );

    setUser('user-b');
    rerender(<DailyCheckIn />);
    await waitFor(() =>
      expect(screen.getByLabelText(/One line about today/)).toHaveValue(
        'b-cloud-note',
      ),
    );

    setUser(null);
    rerender(<DailyCheckIn />);
    await waitFor(() =>
      expect(screen.getByLabelText(/One line about today/)).toHaveValue(''),
    );
  });

  it("saving writes only to the current account's key", async () => {
    const bBefore = seedCheckIns('psw_daily_checkins_user-b', [
      checkIn(yesterday, 'b-note'),
    ]);
    const guestBefore = seedCheckIns('psw_daily_checkins_guest', [
      checkIn(yesterday, 'guest-note'),
    ]);
    localStorage.setItem('psw_checkin_learned_user-a', '1');
    setUser('user-a');
    render(<DailyCheckIn />);
    fireEvent.change(screen.getByLabelText(/One line about today/), {
      target: { value: 'a-new' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save check-in/ }));
    expect(
      await screen.findByRole('status', {}, { timeout: 5000 }),
    ).toHaveTextContent(/Saved\. Thank you/);

    const saved = await readLocalCheckIns('user-a');
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ date: today, note: 'a-new' });
    // Encrypted at rest: the note never appears in the stored value.
    expect(localStorage.getItem('psw_daily_checkins_user-a')).not.toContain(
      'a-new',
    );
    expect(localStorage.getItem('psw_daily_checkins_user-b')).toBe(bBefore);
    expect(localStorage.getItem('psw_daily_checkins_guest')).toBe(guestBefore);
    // Check-in save is a replace write to the current account only.
    expect(replaceUserDoc).toHaveBeenCalledTimes(1);
    expect(replaceUserDoc).toHaveBeenCalledWith(
      'user-a',
      'dailyCheckins',
      today,
      expect.objectContaining({ date: today, note: 'a-new' }),
    );
  });

  it("deleting a day removes it only from the current account's key", async () => {
    const guestBefore = seedCheckIns('psw_daily_checkins_guest', [
      checkIn(today, 'guest-note'),
    ]);
    seedCheckIns('psw_daily_checkins_user-a', [checkIn(today, 'a-note')]);
    localStorage.setItem('psw_checkin_learned_user-a', '1');
    setUser('user-a');
    render(<DailyCheckIn />);
    fireEvent.click(
      await screen.findByRole('button', { name: /Delete this day/ }),
    );
    // #317: deleting a saved day asks first — confirm the dialog.
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(async () =>
      expect(await readLocalCheckIns('user-a')).toEqual([]),
    );
    expect(localStorage.getItem('psw_daily_checkins_user-a')).not.toContain(
      'a-note',
    );
    expect(localStorage.getItem('psw_daily_checkins_guest')).toBe(guestBefore);
    await waitFor(() =>
      expect(deleteItem).toHaveBeenCalledWith('user-a', 'dailyCheckins', today),
    );
  });

  it('legacy unscoped check-ins and learned flag are removed, never shown or merged', async () => {
    seedCheckIns('psw_daily_checkins', [checkIn(today, 'legacy-note')]);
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
    expect(
      await screen.findByRole('status', {}, { timeout: 5000 }),
    ).toHaveTextContent(/Saved/);
    const guest = await readLocalCheckIns(null);
    expect(guest).toHaveLength(1);
    expect(guest[0]).toMatchObject({ date: today, note: 'guest-new' });
    expect(localStorage.getItem('psw_daily_checkins_guest')).not.toContain(
      'guest-new',
    );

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
