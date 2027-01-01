import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetActiveDataScopeForTests,
  activateDataScope,
  alwaysScopedKey,
} from './dataStores';
import {
  CALM_REHEARSAL_KEY_BASE,
  readCalmRehearsals,
  recordCalmRehearsal,
} from './calmRehearsal';

describe('calm rehearsal storage', () => {
  beforeEach(() => {
    localStorage.clear();
    __resetActiveDataScopeForTests();
  });

  it.each([
    '{"practice":false,"count":1,"lastAt":1}',
    '{"practice":true,"count":-1,"lastAt":1}',
    '{"practice":true,"count":1.5,"lastAt":1}',
    '{"practice":true,"count":1,"lastAt":-1}',
    '{"practice":true,"count":1,"lastAt":null}',
    'not json',
  ])('falls back to an empty record for corrupt storage %s', (raw) => {
    localStorage.setItem(alwaysScopedKey(CALM_REHEARSAL_KEY_BASE, null), raw);
    expect(readCalmRehearsals()).toEqual({ practice: true, count: 0, lastAt: 0 });
  });

  it('increments the count, stamps the time and survives storage errors', () => {
    localStorage.setItem(
      alwaysScopedKey(CALM_REHEARSAL_KEY_BASE, null),
      JSON.stringify({ practice: true, count: 2, lastAt: 10 }),
    );
    expect(recordCalmRehearsal(42)).toEqual({ practice: true, count: 3, lastAt: 42 });

    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage unavailable');
    });
    expect(recordCalmRehearsal(43)).toEqual({ practice: true, count: 4, lastAt: 43 });
    setItem.mockRestore();
  });

  it('keeps practice counts isolated per guest and account scope', () => {
    activateDataScope('account-a');
    recordCalmRehearsal(10);
    activateDataScope('account-b');
    expect(readCalmRehearsals().count).toBe(0);
    recordCalmRehearsal(20);
    expect(localStorage.getItem(alwaysScopedKey(CALM_REHEARSAL_KEY_BASE, 'account-a'))).toContain(
      '"count":1',
    );
    expect(localStorage.getItem(alwaysScopedKey(CALM_REHEARSAL_KEY_BASE, 'account-b'))).toContain(
      '"count":1',
    );
  });
});
