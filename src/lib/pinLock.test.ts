import { beforeEach, describe, expect, it } from 'vitest';
import {
  PIN_STORAGE_KEY,
  clearPin,
  hasPin,
  isUnlockedForSession,
  isValidPinFormat,
  lockNow,
  markUnlocked,
  pinLockoutSeconds,
  setPin,
  verifyPin,
} from './pinLock';

describe('device PIN lock (#80)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('is off by default and validates PIN format', () => {
    expect(hasPin()).toBe(false);
    expect(isValidPinFormat('1234')).toBe(true);
    expect(isValidPinFormat('123456')).toBe(true);
    expect(isValidPinFormat('123')).toBe(false);
    expect(isValidPinFormat('1234567')).toBe(false);
    expect(isValidPinFormat('12a4')).toBe(false);
  });

  it('stores only a salted hash, verifies the right PIN, and rejects others', async () => {
    await setPin('2468');
    expect(hasPin()).toBe(true);
    const stored = localStorage.getItem(PIN_STORAGE_KEY) ?? '';
    const parsed = JSON.parse(stored) as { salt: string; hash: string };
    // Only version + salt + hash are stored, none is the PIN itself.
    // (A substring check for '2468' would flake: the hex hash
    // contains that digit sequence by chance occasionally.)
    expect(Object.keys(parsed).sort()).toEqual(['hash', 'salt', 'v']);
    expect(parsed.salt).not.toBe('2468');
    expect(parsed.hash).not.toBe('2468');
    expect(parsed.salt.length).toBeGreaterThan(0);
    expect(parsed.hash).toMatch(/^[0-9a-f]{64}$/);

    await expect(verifyPin('2468')).resolves.toBe(true);
    await expect(verifyPin('2469')).resolves.toBe(false);
    await expect(verifyPin('246')).resolves.toBe(false);
  });

  it('session unlock, lock now, and clear behave as expected', async () => {
    await setPin('1357');
    expect(isUnlockedForSession()).toBe(true);
    lockNow();
    expect(isUnlockedForSession()).toBe(false);
    markUnlocked();
    expect(isUnlockedForSession()).toBe(true);
    clearPin();
    expect(hasPin()).toBe(false);
    expect(isUnlockedForSession()).toBe(false);
    await expect(verifyPin('1357')).resolves.toBe(false);
  });

  it('backs off after 5 wrong PINs, even for the right PIN', async () => {
    await setPin('2468');
    for (let i = 0; i < 5; i += 1) {
      await expect(verifyPin('0000')).resolves.toBe(false);
    }
    expect(pinLockoutSeconds()).toBeGreaterThan(0);
    expect(pinLockoutSeconds()).toBeLessThanOrEqual(30);
    await expect(verifyPin('2468')).resolves.toBe(false);
    clearPin();
    expect(pinLockoutSeconds()).toBe(0);
  });

  it('rejects invalid PINs when setting', async () => {
    await expect(setPin('12')).rejects.toThrow(/4 to 6 digits/);
    expect(hasPin()).toBe(false);
  });
});
