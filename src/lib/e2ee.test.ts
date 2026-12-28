import { webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';

// jsdom may expose a Crypto without SubtleCrypto; use Node's
// WebCrypto (same API as browsers) for these unit tests.
if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
}
import {
  E2eeWrongSecretError,
  createVault,
  decodeMixedDocs,
  decryptDocument,
  encryptDocument,
  isValidRecoveryCode,
  planMigrationBatch,
  unlockWithPassphrase,
  unlockWithRecoveryCode,
  validatePassphrase,
} from './e2ee';

const UID = 'user-1';
const PASS = 'correct horse battery staple';

describe('e2ee crypto (#331 phase 1)', () => {
  it('passphrase policy: min 12, no composition rules', () => {
    expect(validatePassphrase('short')).not.toBeNull();
    expect(validatePassphrase('alllowercasewords')).toBeNull();
    expect(validatePassphrase('123456789012')).toBeNull();
  });

  it('wrap/unwrap round-trip via passphrase and recovery code', async () => {
    const created = await createVault(UID, PASS);
    expect(created.metadata.passphrase.iterations).toBeGreaterThanOrEqual(600_000);
    expect(isValidRecoveryCode(created.recoveryCode)).toBe(true);
    // Metadata must never carry secrets.
    const serialized = JSON.stringify(created.metadata);
    expect(serialized).not.toContain(PASS);
    expect(serialized).not.toContain(created.recoveryCode.replace(/-/g, ''));

    const doc = { date: '2026-12-28', note: 'private note', mood: 7, createdAt: 1000, updatedAt: 2000 };
    const stored = await encryptDocument(created.session, 'dailyCheckins', '2026-12-28', doc);
    expect(Object.keys(stored).sort()).toEqual(['createdAt', 'e2ee', 'updatedAt']);
    expect(JSON.stringify(stored)).not.toContain('private note');

    const viaPass = await unlockWithPassphrase(UID, created.metadata, PASS);
    await expect(
      decryptDocument(viaPass, 'dailyCheckins', '2026-12-28', stored),
    ).resolves.toMatchObject({ note: 'private note', mood: 7 });

    const viaRecovery = await unlockWithRecoveryCode(
      UID,
      created.metadata,
      created.recoveryCode.toLowerCase(),
    );
    await expect(
      decryptDocument(viaRecovery, 'dailyCheckins', '2026-12-28', stored),
    ).resolves.toMatchObject({ note: 'private note' });
  }, 30_000);

  it('wrong passphrase/recovery fails safely', async () => {
    const created = await createVault(UID, PASS);
    await expect(
      unlockWithPassphrase(UID, created.metadata, 'wrong passphrase here'),
    ).rejects.toBeInstanceOf(E2eeWrongSecretError);
    await expect(
      unlockWithRecoveryCode(UID, created.metadata, 'AAAA-AAAA-AAAA-AAAA'),
    ).rejects.toBeInstanceOf(E2eeWrongSecretError);
    // Tampered KDF parameters are rejected before deriving.
    const tampered = structuredClone(created.metadata);
    tampered.passphrase.iterations = 1;
    await expect(unlockWithPassphrase(UID, tampered, PASS)).rejects.toBeInstanceOf(
      E2eeWrongSecretError,
    );
  }, 30_000);

  it('ciphertext cannot be transplanted to another doc/account', async () => {
    const created = await createVault(UID, PASS);
    const stored = await encryptDocument(created.session, 'dailyCheckins', '2026-12-28', {
      date: '2026-12-28',
      note: 'x',
      createdAt: 1,
      updatedAt: 1,
    });
    await expect(
      decryptDocument(created.session, 'dailyCheckins', '2026-12-29', stored),
    ).rejects.toThrow();
    await expect(
      decryptDocument({ ...created.session, uid: 'user-2' }, 'dailyCheckins', '2026-12-28', stored),
    ).rejects.toThrow();
  }, 30_000);

  it('mixed plaintext/ciphertext read + locked counting', async () => {
    const created = await createVault(UID, PASS);
    const encrypted = await encryptDocument(created.session, 'dailyCheckins', '2026-12-28', {
      date: '2026-12-28',
      note: 'secret',
      createdAt: 2,
      updatedAt: 2,
    });
    const docs = [
      { id: '2026-12-27', date: '2026-12-27', note: 'plain', createdAt: 1, updatedAt: 1 },
      { id: '2026-12-28', ...encrypted },
    ];
    const unlocked = await decodeMixedDocs(created.session, 'dailyCheckins', docs);
    expect(unlocked.items).toHaveLength(2);
    expect(unlocked.lockedCount).toBe(0);
    expect(unlocked.plaintextCount).toBe(1);

    const locked = await decodeMixedDocs(null, 'dailyCheckins', docs);
    expect(locked.items).toHaveLength(1);
    expect(locked.lockedCount).toBe(1);
    expect(JSON.stringify(locked.items)).not.toContain('secret');
  }, 30_000);

  it('migration encrypts plaintext, skips ciphertext, is idempotent', async () => {
    const created = await createVault(UID, PASS);
    const docs = [
      { id: '2026-12-27', date: '2026-12-27', note: 'a', createdAt: 1, updatedAt: 1 },
      { id: '2026-12-28', date: '2026-12-28', note: 'b', createdAt: 2, updatedAt: 2 },
    ];
    const first = await planMigrationBatch(created.session, 'dailyCheckins', docs);
    expect(first.writes).toHaveLength(2);
    expect(JSON.stringify(first.writes)).not.toContain('"note"');
    const migratedDocs = first.writes.map((w) => ({ id: w.id, ...w.data }));
    const second = await planMigrationBatch(created.session, 'dailyCheckins', migratedDocs);
    expect(second.writes).toHaveLength(0);
    expect(second.alreadyEncrypted).toBe(2);
    const read = await decodeMixedDocs(created.session, 'dailyCheckins', migratedDocs);
    expect(read.items.map((i) => i.note).sort()).toEqual(['a', 'b']);
  }, 30_000);
});
