import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { emptyTime, localDateKey, type DailyCheckIn } from './checkin';
import { readLocalCheckIns, writeLocalCheckIns } from './checkinStorage';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

const today = localDateKey();

const checkIn = (note: string): DailyCheckIn => ({
  date: today,
  sleepHours: 7,
  time: emptyTime(),
  followUps: {},
  egogram: {},
  mood: 5,
  anxietyAvg: 6,
  anxietyPeak: 8,
  anxietyNow: 4,
  panic: {
    hadEpisode: true,
    caffeine: 'more',
    place: 'bus',
    sensation: 'racing heart',
    fearedThought: 'something is wrong',
    beliefPeak: 90,
    beliefAfter: 20,
    avoidance: 'skipped the market',
    whatHelped: 'slow breathing',
  },
  note,
  createdAt: 1,
  updatedAt: 1,
});

describe('encrypted local check-in storage', () => {
  beforeAll(() => {
    installFakeIndexedDb();
  });

  beforeEach(() => {
    localStorage.clear();
  });

  it('stores check-ins encrypted at rest and reads them back', async () => {
    const entry = checkIn('my-secret-note');
    await writeLocalCheckIns('enc-user', [entry]);

    const raw = localStorage.getItem('psw_daily_checkins_enc-user') ?? '';
    expect(raw).not.toContain('my-secret-note');
    expect(raw).not.toContain('racing heart');
    expect(raw).not.toContain('something is wrong');
    const envelope = JSON.parse(raw) as {
      v?: number;
      iv?: string;
      data?: string;
    };
    expect(envelope.v).toBe(1);
    expect(envelope.iv).toBeTruthy();
    expect(envelope.data).toBeTruthy();

    await expect(readLocalCheckIns('enc-user')).resolves.toEqual([entry]);
  });

  it('migrates pre-encryption clear-text entries in place, losing nothing', async () => {
    const entry = checkIn('legacy-plain-note');
    // Seed the old clear-text format exactly as the previous version wrote it.
    // Test-only fixture data, never real user data.
    // codeql[js/clear-text-storage-of-sensitive-data]
    localStorage.setItem(
      'psw_daily_checkins_migrate-user',
      JSON.stringify([entry]),
    );

    await expect(readLocalCheckIns('migrate-user')).resolves.toEqual([entry]);

    const raw = localStorage.getItem('psw_daily_checkins_migrate-user') ?? '';
    expect(raw).not.toContain('legacy-plain-note');
    // Second read goes through the encrypted path and still round-trips.
    await expect(readLocalCheckIns('migrate-user')).resolves.toEqual([entry]);
  });

  it('migrates guest clear-text entries too', async () => {
    const entry = checkIn('guest-plain-note');
    // Test-only fixture data, never real user data.
    // codeql[js/clear-text-storage-of-sensitive-data]
    localStorage.setItem('psw_daily_checkins_guest', JSON.stringify([entry]));

    await expect(readLocalCheckIns(null)).resolves.toEqual([entry]);
    expect(localStorage.getItem('psw_daily_checkins_guest')).not.toContain(
      'guest-plain-note',
    );
  });

  it('a corrupt cache does not crash and is not silently wiped', async () => {
    localStorage.setItem(
      'psw_daily_checkins_corrupt-user',
      '{"v":1,"iv":"AAAA","data":"AAAA"}',
    );
    await expect(readLocalCheckIns('corrupt-user')).resolves.toEqual([]);
    expect(localStorage.getItem('psw_daily_checkins_corrupt-user')).toBe(
      '{"v":1,"iv":"AAAA","data":"AAAA"}',
    );

    localStorage.setItem('psw_daily_checkins_corrupt-user', 'not-json{{{');
    await expect(readLocalCheckIns('corrupt-user')).resolves.toEqual([]);
    expect(localStorage.getItem('psw_daily_checkins_corrupt-user')).toBe(
      'not-json{{{',
    );
  });

  it('keeps scopes separate and removes the legacy unscoped key', async () => {
    await writeLocalCheckIns('scope-a', [checkIn('a-note')]);
    await expect(readLocalCheckIns('scope-b')).resolves.toEqual([]);
    await expect(readLocalCheckIns('scope-a')).resolves.toHaveLength(1);

    // Test-only fixture data, never real user data.
    // codeql[js/clear-text-storage-of-sensitive-data]
    localStorage.setItem(
      'psw_daily_checkins',
      JSON.stringify([checkIn('legacy-note')]),
    );
    await readLocalCheckIns('scope-a');
    expect(localStorage.getItem('psw_daily_checkins')).toBeNull();
  });
});
