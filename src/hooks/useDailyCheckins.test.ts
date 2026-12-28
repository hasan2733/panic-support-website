import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDailyCheckins } from './useDailyCheckins';
import { emptyTime, type DailyCheckIn } from '../lib/checkin';

const state = vi.hoisted(() => ({
  cloud: [] as DailyCheckIn[],
  local: [] as DailyCheckIn[],
  cloudLoading: false,
  deletedDates: {} as Record<string, number>,
  wipedAt: 0,
}));

vi.mock('./useCollection', () => ({
  useCollection: () => ({
    items: state.cloud,
    loading: state.cloudLoading,
    error: '',
  }),
}));
vi.mock('../lib/checkinStorage', () => ({
  readLocalCheckIns: vi.fn(async () => state.local),
  readCheckinTombstones: vi.fn(async () => ({
    deletedDates: state.deletedDates,
    wipedAt: state.wipedAt,
  })),
}));

const entry = (
  date: string,
  updatedAt: number,
  note: string,
): DailyCheckIn => ({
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
  createdAt: updatedAt,
  updatedAt,
});

describe('useDailyCheckins', () => {
  beforeEach(() => {
    state.cloud = [];
    state.local = [];
    state.cloudLoading = false;
    state.deletedDates = {};
    state.wipedAt = 0;
  });

  it('merges local and cloud by date, latest updatedAt wins', async () => {
    state.local = [
      entry('2026-12-24', 100, 'local-old'),
      entry('2026-12-25', 300, 'local-new'),
    ];
    state.cloud = [
      entry('2026-12-24', 200, 'cloud-new'),
      entry('2026-12-25', 200, 'cloud-old'),
    ];
    const { result } = renderHook(() => useDailyCheckins('u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.checkins.map((c) => c.note)).toEqual([
      'cloud-new',
      'local-new',
    ]);
  });

  it('deleted and pre-wipe days do not resurrect on the dashboard', async () => {
    state.local = [
      entry('2026-12-23', 100, 'pre-wipe'),
      entry('2026-12-24', 500, 'deleted'),
      entry('2026-12-25', 500, 'kept'),
    ];
    state.wipedAt = 200;
    state.deletedDates = { '2026-12-24': 600 };
    const { result } = renderHook(() => useDailyCheckins('u1'));
    await waitFor(() =>
      expect(result.current.checkins.map((c) => c.note)).toEqual(['kept']),
    );
  });

  it('guest reads the local copy only and does not wait on cloud', async () => {
    state.local = [entry('2026-12-25', 100, 'guest')];
    state.cloudLoading = true;
    const { result } = renderHook(() => useDailyCheckins(null));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.checkins.map((c) => c.note)).toEqual(['guest']);
  });
});
