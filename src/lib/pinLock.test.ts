import { beforeEach, describe, expect, it } from 'vitest';
import {
  PIN_ATTEMPTS_KEY,
  PIN_BASE_LOCKOUT_MS,
  PIN_MAX_FREE_ATTEMPTS,
  PIN_PBKDF2_ITERATIONS,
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

const toHex = (bytes: Uint8Array): string =>
  [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Seed a legacy v1 record exactly as the old single-round code wrote it. */
async function seedV1Pin(pin: string): Promise<void> {
  const salt = '00112233445566778899aabbccddeeff';
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${salt}:${pin}`),
  );
  localStorage.setItem(
    PIN_STORAGE_KEY,
    JSON.stringify({ v: 1, salt, hash: toHex(new Uint8Array(digest)) }),
  );
}

/**
 * Seed a v2 record with a low iteration count so lockout/session tests
 * do not each pay the full 600k work factor. The stored-iterations
 * format is part of the record contract; a successful verify upgrades
 * it to PIN_PBKDF2_ITERATIONS (asserted separately).
 */
async function seedV2Pin(pin: string, iterations = 1_000): Promise<void> {
  const saltBytes = new Uint8Array([
    0, 17, 34, 51, 68, 85, 102, 119, 136, 153, 170, 187, 204, 221, 238, 255,
  ]);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    key,
    256,
  );
  localStorage.setItem(
    PIN_STORAGE_KEY,
    JSON.stringify({
      v: 2,
      kdf: 'PBKDF2-SHA256',
      iterations,
      salt: toHex(saltBytes),
      hash: toHex(new Uint8Array(bits)),
    }),
  );
}

const storedRecord = (): Record<string, unknown> =>
  JSON.parse(localStorage.getItem(PIN_STORAGE_KEY) ?? '{}') as Record<
    string,
    unknown
  >;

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

  it('stores a PBKDF2 v2 hash (never the PIN) and verifies it', async () => {
    await setPin('2468');
    expect(hasPin()).toBe(true);
    expect(isUnlockedForSession()).toBe(true);
    const parsed = storedRecord();
    expect(Object.keys(parsed).sort()).toEqual([
      'hash',
      'iterations',
      'kdf',
      'salt',
      'v',
    ]);
    expect(parsed.v).toBe(2);
    expect(parsed.kdf).toBe('PBKDF2-SHA256');
    expect(parsed.iterations).toBe(PIN_PBKDF2_ITERATIONS);
    expect(PIN_PBKDF2_ITERATIONS).toBeGreaterThanOrEqual(310_000);
    expect(parsed.salt).not.toBe('2468');
    expect(parsed.hash).not.toBe('2468');
    expect(String(parsed.salt)).toMatch(/^[0-9a-f]{32}$/);
    expect(String(parsed.hash)).toMatch(/^[0-9a-f]{64}$/);

    await expect(verifyPin('2468')).resolves.toBe(true);
    // Already at the current work factor: no rehash churn.
    expect(storedRecord().salt).toBe(parsed.salt);
  }, 30_000);

  it('rejects wrong and malformed PINs against a v2 record', async () => {
    await seedV2Pin('2468');
    await expect(verifyPin('2469')).resolves.toBe(false);
    await expect(verifyPin('246')).resolves.toBe(false);
    await expect(verifyPin('2468')).resolves.toBe(true);
  }, 30_000);

  it('migrates a legacy v1 record to PBKDF2 on first correct verify', async () => {
    await seedV1Pin('1357');
    expect(hasPin()).toBe(true);
    // A wrong PIN must not migrate (or destroy) the legacy record.
    await expect(verifyPin('0000')).resolves.toBe(false);
    expect(storedRecord().v).toBe(1);

    await expect(verifyPin('1357')).resolves.toBe(true);
    const migrated = storedRecord();
    expect(migrated.v).toBe(2);
    expect(migrated.kdf).toBe('PBKDF2-SHA256');
    expect(migrated.iterations).toBe(PIN_PBKDF2_ITERATIONS);
    expect(migrated.salt).not.toBe('00112233445566778899aabbccddeeff');
    // The migrated record verifies the same PIN, and the earlier
    // failed attempt was cleared by the successful unlock.
    await expect(verifyPin('1357')).resolves.toBe(true);
    expect(pinLockoutSeconds()).toBe(0);
  }, 30_000);

  it('upgrades a low-iteration v2 record on successful verify', async () => {
    await seedV2Pin('9753', 1_000);
    await expect(verifyPin('9753')).resolves.toBe(true);
    expect(storedRecord().iterations).toBe(PIN_PBKDF2_ITERATIONS);
  }, 30_000);

  it('ignores tampered records instead of hanging or unlocking', async () => {
    // Absurd iteration count: rejected up front, verify returns fast.
    localStorage.setItem(
      PIN_STORAGE_KEY,
      JSON.stringify({
        v: 2,
        kdf: 'PBKDF2-SHA256',
        iterations: 999_999_999,
        salt: '00112233445566778899aabbccddeeff',
        hash: '0'.repeat(64),
      }),
    );
    expect(hasPin()).toBe(false);
    await expect(verifyPin('2468')).resolves.toBe(false);

    localStorage.setItem(
      PIN_STORAGE_KEY,
      JSON.stringify({ v: 3, salt: 'aa', hash: '0'.repeat(64) }),
    );
    expect(hasPin()).toBe(false);
    await expect(verifyPin('2468')).resolves.toBe(false);
  });

  it('session unlock, lock now, and clear behave as expected', async () => {
    await seedV2Pin('1357');
    markUnlocked();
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
    await seedV2Pin('2468');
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

  it('fails closed on corrupt, non-numeric, or negative attempt records (#509)', async () => {
    await seedV2Pin('2468');
    const now = 1_700_000_000_000;
    const badValues = [
      '',
      'not-json',
      'null',
      '[]',
      '"hello"',
      JSON.stringify({ fails: '0', lockedUntil: 0 }),
      JSON.stringify({ fails: 0, lockedUntil: '0' }),
      JSON.stringify({ fails: -1, lockedUntil: 0 }),
      JSON.stringify({ fails: 0, lockedUntil: -100 }),
      JSON.stringify({ fails: 1.5, lockedUntil: 0 }),
      JSON.stringify({ fails: 0 }),
      JSON.stringify({ lockedUntil: 0 }),
    ];

    for (const bad of badValues) {
      localStorage.setItem(PIN_ATTEMPTS_KEY, bad);
      expect(pinLockoutSeconds(now)).toBe(PIN_BASE_LOCKOUT_MS / 1000);
      const rewritten = JSON.parse(
        localStorage.getItem(PIN_ATTEMPTS_KEY) ?? '{}',
      ) as { fails: number; lockedUntil: number };
      expect(rewritten).toEqual({
        fails: PIN_MAX_FREE_ATTEMPTS,
        lockedUntil: now + PIN_BASE_LOCKOUT_MS,
      });
    }

    // Even the correct PIN is blocked while the fail-closed lockout is active.
    localStorage.setItem(PIN_ATTEMPTS_KEY, '{corrupt');
    await expect(verifyPin('2468')).resolves.toBe(false);
    expect(pinLockoutSeconds()).toBeGreaterThan(0);

    // An absent record still starts at zero (no lockout).
    localStorage.removeItem(PIN_ATTEMPTS_KEY);
    expect(pinLockoutSeconds(now)).toBe(0);
    await expect(verifyPin('2468')).resolves.toBe(true);
  });

  it('keeps valid attempt records unchanged (#509)', () => {
    const now = 1_700_000_000_000;
    const valid = { fails: 2, lockedUntil: 0 };
    localStorage.setItem(PIN_ATTEMPTS_KEY, JSON.stringify(valid));
    expect(pinLockoutSeconds(now)).toBe(0);
    expect(JSON.parse(localStorage.getItem(PIN_ATTEMPTS_KEY) ?? '{}')).toEqual(
      valid,
    );

    const active = { fails: 5, lockedUntil: now + 12_000 };
    localStorage.setItem(PIN_ATTEMPTS_KEY, JSON.stringify(active));
    expect(pinLockoutSeconds(now)).toBe(12);
    expect(JSON.parse(localStorage.getItem(PIN_ATTEMPTS_KEY) ?? '{}')).toEqual(
      active,
    );
  });
});

