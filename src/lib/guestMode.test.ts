import { beforeEach, describe, expect, it } from 'vitest';
import { GUEST_MODE_KEY, readGuestMode, writeGuestMode } from './guestMode';

describe('guestMode flag', () => {
  beforeEach(() => localStorage.clear());

  it('defaults off, persists on, and clears without touching guest data', () => {
    expect(readGuestMode()).toBe(false);
    localStorage.setItem('psw_daily_checkins_guest', 'guest-data');
    writeGuestMode(true);
    expect(readGuestMode()).toBe(true);
    expect(localStorage.getItem(GUEST_MODE_KEY)).toBe('1');
    writeGuestMode(false);
    expect(readGuestMode()).toBe(false);
    // Clearing the flag (e.g. on sign-in) never wipes guest-scope data.
    expect(localStorage.getItem('psw_daily_checkins_guest')).toBe('guest-data');
  });
});
