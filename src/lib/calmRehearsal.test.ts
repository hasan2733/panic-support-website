import { beforeEach, describe, expect, it, vi } from 'vitest';
import { alwaysScopedKey, getActiveDataScope } from './dataStores';
import {
  CALM_REHEARSAL_KEY_BASE,
  readCalmRehearsals,
  recordCalmRehearsal,
} from './calmRehearsal';

const key = () =>
  alwaysScopedKey(CALM_REHEARSAL_KEY_BASE, getActiveDataScope());

describe('calm rehearsal records', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('defaults to an empty practice marker', () => {
    expect(readCalmRehearsals()).toEqual({
      practice: true,
      count: 0,
      lastAt: 0,
    });
  });

  it('rejects malformed or non-practice records', () => {
    localStorage.setItem(
      key(),
      JSON.stringify({ practice: false, count: 9, lastAt: 1 }),
    );
    expect(readCalmRehearsals()).toEqual({
      practice: true,
      count: 0,
      lastAt: 0,
    });
    localStorage.setItem(key(), '{not-json');
    expect(readCalmRehearsals()).toEqual({
      practice: true,
      count: 0,
      lastAt: 0,
    });
  });

  it('increments only the count and last practice time', () => {
    expect(recordCalmRehearsal(123)).toEqual({
      practice: true,
      count: 1,
      lastAt: 123,
    });
    expect(recordCalmRehearsal(456)).toEqual({
      practice: true,
      count: 2,
      lastAt: 456,
    });
    expect(JSON.parse(localStorage.getItem(key()) ?? '')).toEqual({
      practice: true,
      count: 2,
      lastAt: 456,
    });
  });

  it('keeps the session result when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(recordCalmRehearsal(789)).toEqual({
      practice: true,
      count: 1,
      lastAt: 789,
    });
  });
});
