/**
 * Optional device-local PIN lock (issue #80).
 *
 * This is a privacy screen for a shared/lost device, not account
 * security: the PIN itself is never stored — only a salted, stretched
 * PBKDF2-HMAC-SHA256 hash (v2 records; legacy v1 single-round SHA-256
 * records verify once and are rehashed to v2) in this device's
 * localStorage. Stretching only slows offline guessing if the stored
 * hash is extracted; the PIN does not encrypt any data. It is off by default, never synced,
 * and forgetting it is recoverable by signing out and back in with the
 * account password (which removes the PIN). Calm/emergency tools stay
 * reachable from the lock screen via guest mode, so help is never
 * blocked behind the PIN.
 */

export const PIN_STORAGE_KEY = 'psw_pin_lock';
export const PIN_SESSION_KEY = 'psw_pin_unlocked';
export const PIN_LOCK_EVENT = 'psw-lock-now';
export const PIN_ATTEMPTS_KEY = 'psw_pin_attempts';
export const PIN_ACTIVITY_KEY = 'psw_pin_last_activity';
/**
 * Idle auto-lock (F18): an unlocked PIN session re-locks after this
 * long without interaction. Panic Mode is exempt in App (never
 * interrupted), and guest help stays reachable from the lock screen.
 */
export const PIN_IDLE_TIMEOUT_MS = 15 * 60_000;

/** Wrong PINs allowed before the unlock screen starts backing off. */
export const PIN_MAX_FREE_ATTEMPTS = 5;
/** First lockout after the free attempts; doubles each further miss. */
export const PIN_BASE_LOCKOUT_MS = 30_000;
export const PIN_MAX_LOCKOUT_MS = 15 * 60_000;

interface PinAttempts {
  fails: number;
  lockedUntil: number;
}

function failClosedAttempts(now: number): PinAttempts {
  const locked: PinAttempts = {
    fails: PIN_MAX_FREE_ATTEMPTS,
    lockedUntil: now + PIN_BASE_LOCKOUT_MS,
  };
  writeAttempts(locked);
  return locked;
}

function readAttempts(now: number = Date.now()): PinAttempts {
  let raw: string | null;
  try {
    raw = localStorage.getItem(PIN_ATTEMPTS_KEY);
  } catch {
    return { fails: 0, lockedUntil: 0 };
  }
  if (raw === null) return { fails: 0, lockedUntil: 0 };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return failClosedAttempts(now);
    }
    const { fails, lockedUntil } = parsed as Partial<PinAttempts>;
    if (
      typeof fails !== 'number' ||
      !Number.isInteger(fails) ||
      fails < 0 ||
      typeof lockedUntil !== 'number' ||
      !Number.isFinite(lockedUntil) ||
      lockedUntil < 0
    ) {
      return failClosedAttempts(now);
    }
    return { fails, lockedUntil };
  } catch {
    return failClosedAttempts(now);
  }
}

function writeAttempts(attempts: PinAttempts): void {
  try {
    localStorage.setItem(PIN_ATTEMPTS_KEY, JSON.stringify(attempts));
  } catch {
    // Best effort only; the PIN hash itself still guards the screen.
  }
}

/** Seconds the unlock screen must wait before another try (0 = now). */
export function pinLockoutSeconds(now: number = Date.now()): number {
  const { lockedUntil } = readAttempts(now);
  return lockedUntil <= now
    ? 0
    : Math.max(1, Math.ceil((lockedUntil - now) / 1000));
}

function recordFailedAttempt(now: number = Date.now()): void {
  const attempts = readAttempts(now);
  attempts.fails += 1;
  if (attempts.fails >= PIN_MAX_FREE_ATTEMPTS) {
    const over = attempts.fails - PIN_MAX_FREE_ATTEMPTS;
    const lockMs = Math.min(
      PIN_BASE_LOCKOUT_MS * 2 ** over,
      PIN_MAX_LOCKOUT_MS,
    );
    attempts.lockedUntil = now + lockMs;
  }
  writeAttempts(attempts);
}

function clearAttempts(): void {
  try {
    localStorage.removeItem(PIN_ATTEMPTS_KEY);
  } catch {
    // Ignore; a stale counter only adds a short wait.
  }
}

interface StoredPinV1 {
  v: 1;
  salt: string;
  hash: string;
}

interface StoredPinV2 {
  v: 2;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  hash: string;
}

type StoredPin = StoredPinV1 | StoredPinV2;

/** OWASP-recommended PBKDF2-HMAC-SHA256 work factor for new hashes. */
export const PIN_PBKDF2_ITERATIONS = 600_000;
/**
 * Upper bound accepted from a stored record. A tampered record with an
 * absurd iteration count must not hang the lock screen forever.
 */
const PIN_MAX_ACCEPTED_ITERATIONS = 2_000_000;

export function isValidPinFormat(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function requireSubtle(): SubtleCrypto {
  if (!globalThis.crypto?.subtle) {
    throw new Error(
      'PIN lock needs a secure browser context (HTTPS or localhost).',
    );
  }
  return globalThis.crypto.subtle;
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/** Legacy v1 hash: one SHA-256 round over `saltHex:pin`. Verify-only. */
async function hashPinV1(pin: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  const digest = await requireSubtle().digest('SHA-256', data);
  return toHex(new Uint8Array(digest));
}

async function hashPinV2(
  pin: string,
  salt: string,
  iterations: number,
): Promise<string> {
  const subtle = requireSubtle();
  const key = await subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: fromHex(salt),
      iterations,
      hash: 'SHA-256',
    },
    key,
    256,
  );
  return toHex(new Uint8Array(bits));
}

async function buildStoredPin(pin: string): Promise<StoredPinV2> {
  const saltBytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(saltBytes);
  const salt = toHex(saltBytes);
  const hash = await hashPinV2(pin, salt, PIN_PBKDF2_ITERATIONS);
  return {
    v: 2,
    kdf: 'PBKDF2-SHA256',
    iterations: PIN_PBKDF2_ITERATIONS,
    salt,
    hash,
  };
}

function readStoredPin(): StoredPin | null {
  try {
    const raw = localStorage.getItem(PIN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPinV2> &
      Partial<StoredPinV1>;
    if (
      typeof parsed.salt !== 'string' ||
      !/^[0-9a-f]+$/i.test(parsed.salt) ||
      parsed.salt.length % 2 !== 0 ||
      typeof parsed.hash !== 'string' ||
      !/^[0-9a-f]{64}$/i.test(parsed.hash)
    ) {
      return null;
    }
    if (parsed.v === 1) return parsed as StoredPinV1;
    if (
      parsed.v === 2 &&
      parsed.kdf === 'PBKDF2-SHA256' &&
      typeof parsed.iterations === 'number' &&
      Number.isInteger(parsed.iterations) &&
      parsed.iterations >= 1 &&
      parsed.iterations <= PIN_MAX_ACCEPTED_ITERATIONS
    ) {
      return parsed as StoredPinV2;
    }
    return null;
  } catch {
    return null;
  }
}

export function hasPin(): boolean {
  return readStoredPin() !== null;
}

export async function setPin(pin: string): Promise<void> {
  if (!isValidPinFormat(pin)) {
    throw new Error('Use a PIN of 4 to 6 digits.');
  }
  const stored = await buildStoredPin(pin);
  localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(stored));
  clearAttempts();
  markUnlocked();
}

export async function verifyPin(pin: string): Promise<boolean> {
  const rawBefore = (() => {
    try {
      return localStorage.getItem(PIN_STORAGE_KEY);
    } catch {
      return null;
    }
  })();
  const stored = readStoredPin();
  if (!stored || !isValidPinFormat(pin)) return false;
  // Brute-force backoff: after 5 wrong tries, wait 30s, then 60s,
  // 120s... up to 15 minutes. Guest calm help is never locked.
  if (pinLockoutSeconds() > 0) return false;
  const hash =
    stored.v === 1
      ? await hashPinV1(pin, stored.salt)
      : await hashPinV2(pin, stored.salt, stored.iterations);
  // Constant-length comparison; both are 64-char hex digests.
  let diff = hash.length ^ stored.hash.length;
  for (let i = 0; i < Math.min(hash.length, stored.hash.length); i += 1) {
    diff |= hash.charCodeAt(i) ^ stored.hash.charCodeAt(i);
  }
  if (diff === 0) {
    clearAttempts();
    // Migration / work-factor upgrade: a legacy v1 record (or a v2
    // record below the current iteration count) is rehashed with a
    // fresh salt now that the PIN is known to be correct. Best
    // effort — a failed rehash must not lock the user out; the next
    // successful verify retries it.
    if (stored.v === 1 || stored.iterations < PIN_PBKDF2_ITERATIONS) {
      try {
        const upgraded = await buildStoredPin(pin);
        // Only replace the record we just verified; if another tab
        // changed/removed the PIN meanwhile, leave its record alone.
        if (localStorage.getItem(PIN_STORAGE_KEY) === rawBefore) {
          localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(upgraded));
        }
      } catch {
        /* keep the verified record; retry on next unlock */
      }
    }
    return true;
  }
  recordFailedAttempt();
  return false;
}

export function clearPin(): void {
  clearAttempts();
  try {
    localStorage.removeItem(PIN_STORAGE_KEY);
  } catch {
    // Nothing else to do; the lock screen offers sign-out recovery.
  }
  lockNow();
}

function readLastActivity(): number {
  try {
    const raw = Number(sessionStorage.getItem(PIN_ACTIVITY_KEY));
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  } catch {
    return 0;
  }
}

/** Record interaction (throttled writes); resets the idle clock. */
export function touchPinActivity(now: number = Date.now()): void {
  if (now - readLastActivity() < 30_000) return;
  try {
    sessionStorage.setItem(PIN_ACTIVITY_KEY, String(now));
  } catch {
    // Ignore; idle-lock simply will not arm without storage.
  }
}

/**
 * True when an unlocked session has been idle past the timeout.
 * Sessions unlocked before idle-lock existed (no activity stamp)
 * are treated as just-active, not instantly locked.
 */
export function isPinIdleExpired(now: number = Date.now()): boolean {
  const last = readLastActivity();
  if (!last) return false;
  return now - last >= PIN_IDLE_TIMEOUT_MS;
}

export function isUnlockedForSession(): boolean {
  try {
    return (
      sessionStorage.getItem(PIN_SESSION_KEY) === 'true' &&
      !isPinIdleExpired()
    );
  } catch {
    return false;
  }
}

export function markUnlocked(): void {
  try {
    sessionStorage.setItem(PIN_SESSION_KEY, 'true');
    sessionStorage.setItem(PIN_ACTIVITY_KEY, String(Date.now()));
  } catch {
    // Session storage unavailable: PIN will be asked again next load.
  }
}

/** Lock again: next render of the shell shows the PIN screen. */
export function lockNow(): void {
  try {
    sessionStorage.removeItem(PIN_SESSION_KEY);
    sessionStorage.removeItem(PIN_ACTIVITY_KEY);
  } catch {
    // Ignore; a fresh tab still starts locked.
  }
}

export function requestLockNow(): void {
  lockNow();
  window.dispatchEvent(new Event(PIN_LOCK_EVENT));
}
