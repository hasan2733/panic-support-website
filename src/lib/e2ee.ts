/**
 * Opt-in E2EE cloud sync — Phase 1 pilot (#331), per
 * docs/design/331-e2ee-cloud-sync.md. Pilot collection only
 * (`dailyCheckins`): random 256-bit account data key (ADK)
 * wrapped by a PBKDF2-HMAC-SHA-256 passphrase KEK (>=600k
 * iterations, versioned) and by an HKDF recovery-code KEK;
 * per-collection HKDF subkeys; per-document AES-256-GCM
 * envelope (fresh 96-bit IV) with AAD binding uid, collection,
 * document id, key id and version. Pure crypto/shapes here;
 * memory-only session + Firestore wiring in e2eeVault.ts.
 */
export const E2EE_PILOT_COLLECTION = 'dailyCheckins';
export const PBKDF2_MIN_ITERATIONS = 600_000;
const PBKDF2_MAX_ITERATIONS = 5_000_000;
export const PASSPHRASE_MIN_LENGTH = 12;

export const E2EE_COPY = {
  locked: {
    en: 'Your synced daily check-ins are locked. Unlock with your E2EE passphrase or recovery code to see them. Emergency help and 999 still work without unlocking.',
    bn: 'আপনার সিঙ্ক করা দৈনিক চেক-ইন লক করা আছে। দেখতে E2EE পাসফ্রেজ বা রিকভারি কোড দিয়ে আনলক করুন। আনলক না করলেও জরুরি সাহায্য ও 999 ব্যবহার করা যাবে।',
  },
  wrongSecret: {
    en: 'That passphrase/recovery code did not unlock this data. Nothing was changed. Check it and try again, or use your recovery code.',
    bn: 'ওই পাসফ্রেজ/রিকভারি কোডে এই তথ্য আনলক হয়নি। কিছুই বদলায়নি। যাচাই করে আবার চেষ্টা করুন, অথবা রিকভারি কোড ব্যবহার করুন।',
  },
  enableWarning: {
    en: 'Your synced daily check-in content will be encrypted on this device before it is saved. We cannot read it or reset your E2EE passphrase for you. If you lose both your passphrase and recovery code, this synced content cannot be recovered. Dates, record counts and timestamps stay visible as metadata. Emergency help and 999 will still work without unlocking.',
    bn: 'আপনার সিঙ্ক করা দৈনিক চেক-ইনের তথ্য সংরক্ষণের আগে এই ডিভাইসেই এনক্রিপ্ট করা হবে। আমরা তা পড়তে পারব না, আর আপনার E2EE পাসফ্রেজও রিসেট করে দিতে পারব না। পাসফ্রেজ ও রিকভারি কোড—দুটোই হারালে এই সিঙ্ক করা তথ্য আর ফিরে পাওয়া যাবে না। তারিখ, রেকর্ডের সংখ্যা ও সময় মেটাডেটা হিসেবে দেখা যাবে। আনলক না করলেও জরুরি সাহায্য ও 999 ব্যবহার করা যাবে।',
  },
} as const;

export class E2eeLockedError extends Error {
  constructor() {
    super(E2EE_COPY.locked.en);
    this.name = 'E2eeLockedError';
  }
}
export class E2eeWrongSecretError extends Error {
  constructor() {
    super(E2EE_COPY.wrongSecret.en);
    this.name = 'E2eeWrongSecretError';
  }
}

export interface E2eeWrapSlot {
  kdf: 'PBKDF2-HMAC-SHA-256' | 'HKDF-SHA-256';
  iterations?: number;
  salt: string;
  wrapAlg: 'A256GCM';
  iv: string;
  wrappedKey: string;
}
export interface E2eeMetadata {
  v: 1;
  state: 'preparing' | 'migrating' | 'enabled' | 'rolling-back' | 'disabled';
  kid: string;
  createdAt: number;
  updatedAt: number;
  passphrase: E2eeWrapSlot;
  recovery: E2eeWrapSlot;
  collections: Record<string, { state: string; migrated: number; remaining: number }>;
}
export interface E2eeEnvelope {
  v: 1;
  alg: 'A256GCM';
  kid: string;
  iv: string;
  ct: string;
}
/** Unlocked vault material. Memory only — never persisted. */
export interface E2eeSession {
  uid: string;
  kid: string;
  adk: CryptoKey;
}

function subtle(): SubtleCrypto {
  if (!globalThis.crypto?.subtle) throw new Error('WebCrypto is unavailable in this browser.');
  return globalThis.crypto.subtle;
}
const enc = new TextEncoder();
const dec = new TextDecoder();

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('invalid base64url');
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(length));
}

/** Deterministic JSON (sorted keys) for the encrypted payload. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export function validatePassphrase(passphrase: string): string | null {
  // Separate from account password/PIN; length only, no
  // composition rules (maintainer decision D9).
  if ([...passphrase.normalize('NFC')].length < PASSPHRASE_MIN_LENGTH) {
    return `Use a passphrase of at least ${PASSPHRASE_MIN_LENGTH} characters.`;
  }
  return null;
}

/* Recovery code: 160 random bits, Crockford Base32 in groups
 * of 4, plus a checksum character catching transcription
 * errors before any key derivation. */
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function generateRecoveryCode(): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of randomBytes(20)) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += CROCKFORD[(value << (5 - bits)) & 31];
  const checksum = CROCKFORD[[...out].reduce((s, ch) => s + CROCKFORD.indexOf(ch), 0) % 32];
  return (out + checksum).replace(/(.{4})(?=.)/g, '$1-');
}
export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
}
export function isValidRecoveryCode(code: string): boolean {
  const normalized = normalizeRecoveryCode(code);
  if (normalized.length < 10) return false;
  if ([...normalized].some((ch) => !CROCKFORD.includes(ch))) return false;
  const body = normalized.slice(0, -1);
  const checksum = CROCKFORD[[...body].reduce((s, ch) => s + CROCKFORD.indexOf(ch), 0) % 32];
  return checksum === normalized[normalized.length - 1];
}

const wrapAad = (uid: string, kid: string, slot: string, kdf: string) =>
  enc.encode(`panic-support/e2ee/v1/wrap|${uid}|${kid}|${slot}|${kdf}`);
const docAad = (uid: string, col: string, id: string, kid: string, v: number) =>
  enc.encode(`panic-support/e2ee/v1/doc|${uid}|${col}|${id}|${kid}|${v}`);

async function passphraseKek(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  if (!Number.isInteger(iterations) || iterations < PBKDF2_MIN_ITERATIONS || iterations > PBKDF2_MAX_ITERATIONS) {
    // Reject tampered/absurd stored parameters before deriving.
    throw new E2eeWrongSecretError();
  }
  const base = await subtle().importKey('raw', enc.encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  );
}
async function recoveryKek(code: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', enc.encode(normalizeRecoveryCode(code)), 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('panic-support/e2ee/v1/recovery-kek') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  );
}
async function wrapAdk(kek: CryptoKey, adk: CryptoKey, aad: Uint8Array<ArrayBuffer>) {
  const iv = randomBytes(12);
  const wrapped = await subtle().wrapKey('raw', adk, kek, { name: 'AES-GCM', iv, additionalData: aad });
  return { iv: bytesToBase64Url(iv), wrappedKey: bytesToBase64Url(new Uint8Array(wrapped)) };
}
async function unwrapAdk(kek: CryptoKey, slot: E2eeWrapSlot, aad: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  try {
    return await subtle().unwrapKey(
      'raw',
      base64UrlToBytes(slot.wrappedKey),
      kek,
      { name: 'AES-GCM', iv: base64UrlToBytes(slot.iv), additionalData: aad },
      { name: 'HKDF' },
      false,
      ['deriveKey'],
    );
  } catch {
    // GCM authentication failure is the wrong-secret check;
    // nothing is overwritten or "repaired".
    throw new E2eeWrongSecretError();
  }
}

export interface CreatedVault {
  metadata: E2eeMetadata;
  recoveryCode: string;
  session: E2eeSession;
}

/**
 * Create a vault in memory only. Caller must show the recovery
 * code, require confirmation, and only then persist metadata
 * and migrate (decision D4).
 */
export async function createVault(uid: string, passphrase: string): Promise<CreatedVault> {
  const problem = validatePassphrase(passphrase);
  if (problem) throw new Error(problem);
  const kid = bytesToBase64Url(randomBytes(16));
  const adkRaw = randomBytes(32);
  const adkExtractable = await subtle().importKey('raw', adkRaw, { name: 'HKDF' }, true, ['deriveKey']);
  const recoveryCode = generateRecoveryCode();
  const passSalt = randomBytes(32);
  const recSalt = randomBytes(32);
  const now = Date.now();
  const passWrap = await wrapAdk(
    await passphraseKek(passphrase, passSalt, PBKDF2_MIN_ITERATIONS),
    adkExtractable,
    wrapAad(uid, kid, 'passphrase', 'PBKDF2-HMAC-SHA-256'),
  );
  const recWrap = await wrapAdk(
    await recoveryKek(recoveryCode, recSalt),
    adkExtractable,
    wrapAad(uid, kid, 'recovery', 'HKDF-SHA-256'),
  );
  const metadata: E2eeMetadata = {
    v: 1,
    state: 'preparing',
    kid,
    createdAt: now,
    updatedAt: now,
    passphrase: {
      kdf: 'PBKDF2-HMAC-SHA-256',
      iterations: PBKDF2_MIN_ITERATIONS,
      salt: bytesToBase64Url(passSalt),
      wrapAlg: 'A256GCM',
      ...passWrap,
    },
    recovery: { kdf: 'HKDF-SHA-256', salt: bytesToBase64Url(recSalt), wrapAlg: 'A256GCM', ...recWrap },
    collections: { [E2EE_PILOT_COLLECTION]: { state: 'preparing', migrated: 0, remaining: 0 } },
  };
  const adk = await subtle().importKey('raw', adkRaw, { name: 'HKDF' }, false, ['deriveKey']);
  adkRaw.fill(0);
  return { metadata, recoveryCode, session: { uid, kid, adk } };
}

export async function unlockWithPassphrase(uid: string, metadata: E2eeMetadata, passphrase: string): Promise<E2eeSession> {
  const slot = metadata.passphrase;
  const kek = await passphraseKek(passphrase, base64UrlToBytes(slot.salt), slot.iterations ?? 0);
  return { uid, kid: metadata.kid, adk: await unwrapAdk(kek, slot, wrapAad(uid, metadata.kid, 'passphrase', slot.kdf)) };
}
export async function unlockWithRecoveryCode(uid: string, metadata: E2eeMetadata, code: string): Promise<E2eeSession> {
  if (!isValidRecoveryCode(code)) throw new E2eeWrongSecretError();
  const slot = metadata.recovery;
  const kek = await recoveryKek(code, base64UrlToBytes(slot.salt));
  return { uid, kid: metadata.kid, adk: await unwrapAdk(kek, slot, wrapAad(uid, metadata.kid, 'recovery', slot.kdf)) };
}

function collectionKey(session: E2eeSession, collection: string): Promise<CryptoKey> {
  return subtle().deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: enc.encode(session.kid),
      info: enc.encode(`panic-support/e2ee/v1/collection/${collection}`),
    },
    session.adk,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export function isE2eeEnvelopeDoc(
  data: Record<string, unknown>,
): data is Record<string, unknown> & { e2ee: E2eeEnvelope } {
  const e = data.e2ee as Partial<E2eeEnvelope> | undefined;
  return Boolean(
    e && typeof e === 'object' && e.v === 1 && e.alg === 'A256GCM' &&
      typeof e.kid === 'string' && typeof e.iv === 'string' && typeof e.ct === 'string',
  );
}

/**
 * Stored shape `{createdAt, updatedAt, e2ee:{...}}`: timestamps
 * stay outside as accepted visible metadata (D2); all content
 * fields live only inside `ct`.
 */
export async function encryptDocument(
  session: E2eeSession,
  collection: string,
  docId: string,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { createdAt, updatedAt, ...content } = payload;
  const now = Date.now();
  const storedCreatedAt = typeof createdAt === 'number' && createdAt > 0 ? createdAt : now;
  const storedUpdatedAt = typeof updatedAt === 'number' && updatedAt > 0 ? updatedAt : now;
  const plaintext = enc.encode(
    canonicalJson({ schema: 1, fields: { ...content, createdAt: storedCreatedAt, updatedAt: storedUpdatedAt } }),
  );
  if (plaintext.length > 700_000) throw new Error('This record is too large to encrypt for sync.');
  const iv = randomBytes(12);
  const ct = await subtle().encrypt(
    { name: 'AES-GCM', iv, additionalData: docAad(session.uid, collection, docId, session.kid, 1) },
    await collectionKey(session, collection),
    plaintext,
  );
  return {
    createdAt: storedCreatedAt,
    updatedAt: storedUpdatedAt,
    e2ee: { v: 1, alg: 'A256GCM', kid: session.kid, iv: bytesToBase64Url(iv), ct: bytesToBase64Url(new Uint8Array(ct)) } satisfies E2eeEnvelope,
  };
}

export async function decryptDocument(
  session: E2eeSession,
  collection: string,
  docId: string,
  data: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (!isE2eeEnvelopeDoc(data)) throw new Error('not an E2EE envelope');
  const { e2ee } = data;
  if (e2ee.kid !== session.kid) throw new E2eeLockedError();
  let plaintext: ArrayBuffer;
  try {
    plaintext = await subtle().decrypt(
      { name: 'AES-GCM', iv: base64UrlToBytes(e2ee.iv), additionalData: docAad(session.uid, collection, docId, e2ee.kid, e2ee.v) },
      await collectionKey(session, collection),
      base64UrlToBytes(e2ee.ct),
    );
  } catch {
    throw new E2eeLockedError();
  }
  const parsed = JSON.parse(dec.decode(plaintext)) as { schema?: number; fields?: Record<string, unknown> };
  if (parsed.schema !== 1 || !parsed.fields || typeof parsed.fields !== 'object') throw new E2eeLockedError();
  return parsed.fields;
}

export interface MixedReadResult<T> {
  items: T[];
  lockedCount: number;
  plaintextCount: number;
}

/**
 * Mixed plaintext/ciphertext read: plaintext passes through,
 * envelopes decrypt when unlocked, locked/corrupt envelopes are
 * counted — never shown as content or treated as deleted.
 */
export async function decodeMixedDocs<T extends Record<string, unknown>>(
  session: E2eeSession | null,
  collection: string,
  docs: T[],
): Promise<MixedReadResult<T>> {
  const items: T[] = [];
  let lockedCount = 0;
  let plaintextCount = 0;
  for (const docData of docs) {
    if (!isE2eeEnvelopeDoc(docData)) {
      plaintextCount += 1;
      items.push(docData);
      continue;
    }
    if (!session) {
      lockedCount += 1;
      continue;
    }
    try {
      const fields = await decryptDocument(session, collection, String(docData.id ?? ''), docData);
      items.push({ ...fields, id: docData.id } as T);
    } catch {
      lockedCount += 1;
    }
  }
  return { items, lockedCount, plaintextCount };
}

/**
 * Migration batch: encrypt plaintext, skip valid ciphertext
 * (idempotent/resumable), verify each envelope in memory
 * before the caller replaces the live document.
 */
export async function planMigrationBatch(
  session: E2eeSession,
  collection: string,
  docs: Record<string, unknown>[],
): Promise<{
  writes: { id: string; data: Record<string, unknown> }[];
  alreadyEncrypted: number;
  remainingPlaintext: number;
}> {
  const writes: { id: string; data: Record<string, unknown> }[] = [];
  let alreadyEncrypted = 0;
  for (const docData of docs) {
    const id = String(docData.id ?? '');
    if (!id) continue;
    if (isE2eeEnvelopeDoc(docData)) {
      alreadyEncrypted += 1;
      continue;
    }
    const { id: _ignored, ...payload } = docData;
    void _ignored;
    const data = await encryptDocument(session, collection, id, payload);
    await decryptDocument(session, collection, id, data);
    writes.push({ id, data });
  }
  return { writes, alreadyEncrypted, remainingPlaintext: 0 };
}
