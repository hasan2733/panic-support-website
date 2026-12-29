import { beforeEach, describe, expect, it } from 'vitest';
import { readCompanionEnabled } from './companionEnabled';

describe('companion on/off gate (#209)', () => {
  beforeEach(() => localStorage.clear());

  it('defaults on with no prefs, legacy prefs, or corrupt prefs', () => {
    expect(readCompanionEnabled(null)).toBe(true);
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true }),
    );
    expect(readCompanionEnabled(null)).toBe(true);
    localStorage.setItem('psw_companion_prefs', '{not json');
    expect(readCompanionEnabled(null)).toBe(true);
  });

  it('only explicit enabled:false turns it off, per account scope', () => {
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ enabled: false }),
    );
    expect(readCompanionEnabled(null)).toBe(false);
    // Guest off must not hide the companion for a signed-in account.
    expect(readCompanionEnabled('uid-1')).toBe(true);
    localStorage.setItem(
      'psw_companion_prefs_uid-1',
      JSON.stringify({ enabled: true }),
    );
    expect(readCompanionEnabled('uid-1')).toBe(true);
  });
});
