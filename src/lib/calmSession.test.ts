import { beforeEach, describe, expect, it } from 'vitest';
import {
  CALM_SESSION_KEY,
  CALM_SESSION_TTL_MS,
  clearCalmSession,
  isResumable,
  readCalmSession,
  saveCalmSession,
} from './calmSession';
import { clearLocalData } from './dataStores';

const base = {
  owner: 'guest',
  tool: 'ground' as const,
  step: 2,
  groundingMode: 'pace' as const,
  breathPattern: 'calm' as const,
};

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

describe('calmSession checkpoint (#375)', () => {
  it('round-trips non-sensitive UI state only, in sessionStorage', () => {
    saveCalmSession(base, 1_000);
    const read = readCalmSession('guest', 2_000);
    expect(read).toMatchObject({ ...base, version: 1, savedAt: 1_000 });
    expect(Object.keys(read ?? {}).sort()).toEqual(
      [
        'breathPattern',
        'groundingMode',
        'owner',
        'savedAt',
        'step',
        'tool',
        'version',
      ].sort(),
    );
    expect(localStorage.getItem(CALM_SESSION_KEY)).toBeNull();
  });

  it('expires after the two-hour TTL and removes the stale value', () => {
    saveCalmSession(base, 1_000);
    expect(readCalmSession('guest', 1_000 + CALM_SESSION_TTL_MS)).not.toBeNull();
    saveCalmSession(base, 1_000);
    expect(
      readCalmSession('guest', 1_000 + CALM_SESSION_TTL_MS + 1),
    ).toBeNull();
    expect(sessionStorage.getItem(CALM_SESSION_KEY)).toBeNull();
  });

  it('never offers another owner\'s checkpoint (guest vs account)', () => {
    saveCalmSession({ ...base, owner: 'uid-1' }, 1_000);
    expect(readCalmSession('guest', 2_000)).toBeNull();
    expect(sessionStorage.getItem(CALM_SESSION_KEY)).toBeNull();
    saveCalmSession(base, 1_000);
    expect(readCalmSession('uid-1', 2_000)).toBeNull();
  });

  it('corrupt or wrong-version values reset safely', () => {
    sessionStorage.setItem(CALM_SESSION_KEY, '{not json');
    expect(readCalmSession('guest')).toBeNull();
    sessionStorage.setItem(
      CALM_SESSION_KEY,
      JSON.stringify({ ...base, version: 99, savedAt: Date.now() }),
    );
    expect(readCalmSession('guest')).toBeNull();
    expect(sessionStorage.getItem(CALM_SESSION_KEY)).toBeNull();
  });

  it('clamps the step and clears on demand', () => {
    saveCalmSession({ ...base, step: 99 }, 1_000);
    expect(readCalmSession('guest', 2_000)?.step).toBe(4);
    clearCalmSession();
    expect(readCalmSession('guest', 2_000)).toBeNull();
  });

  it('only non-default sessions count as resumable', () => {
    expect(isResumable({ ...base, version: 1, savedAt: 0 })).toBe(true);
    expect(
      isResumable({
        version: 1,
        owner: 'guest',
        tool: 'all',
        step: 0,
        groundingMode: 'pace',
        breathPattern: 'calm',
        savedAt: 0,
      }),
    ).toBe(false);
    expect(
      isResumable({
        version: 1,
        owner: 'guest',
        tool: 'all',
        step: 2,
        groundingMode: 'pace',
        breathPattern: 'calm',
        savedAt: 0,
      }),
    ).toBe(true);
  });

  it('logout and delete-all clear it via dataStores', async () => {
    saveCalmSession({ ...base, owner: 'uid-1' });
    await clearLocalData('uid-1', { reason: 'logout' });
    expect(sessionStorage.getItem(CALM_SESSION_KEY)).toBeNull();
    saveCalmSession(base);
    await clearLocalData(null, { reason: 'wipe' });
    expect(sessionStorage.getItem(CALM_SESSION_KEY)).toBeNull();
  });
});
