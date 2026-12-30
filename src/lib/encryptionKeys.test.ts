import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import {
  ENCRYPTION_KEY_FAMILIES,
  deleteUnusedEncryptionKeys,
  encryptionAad,
  getOrCreateEncryptionKey,
  registerEncryptionKeyReset,
} from './encryptionKeys';

const ALL_IDS = ENCRYPTION_KEY_FAMILIES.map((f) => f.keyId);

function seedKeys(stores: Map<string, Map<string, unknown>>) {
  stores.set('keys', new Map(ALL_IDS.map((id) => [id, `key:${id}`])));
}

describe('deleteUnusedEncryptionKeys (#493)', () => {
  let stores: Map<string, Map<string, unknown>>;

  beforeEach(() => {
    localStorage.clear();
    stores = installFakeIndexedDb().stores;
    seedKeys(stores);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps a key while its ciphertext remains, deletes the rest', async () => {
    localStorage.setItem('psw_trusted_contacts_enc_guest', 'ciphertext');
    const keptReset = vi.fn();
    const goneReset = vi.fn();
    registerEncryptionKeyReset('trusted-contacts-aes-gcm', keptReset);
    registerEncryptionKeyReset('routine-aes-gcm', goneReset);

    const deleted = await deleteUnusedEncryptionKeys();

    expect(deleted).not.toContain('trusted-contacts-aes-gcm');
    expect(deleted).toContain('routine-aes-gcm');
    expect(stores.get('keys')?.has('trusted-contacts-aes-gcm')).toBe(true);
    expect(stores.get('keys')?.has('routine-aes-gcm')).toBe(false);
    expect(keptReset).not.toHaveBeenCalled();
    expect(goneReset).toHaveBeenCalledTimes(1);
  });

  it('deletes every key and returns all ids when no ciphertext remains', async () => {
    const deleted = await deleteUnusedEncryptionKeys();
    expect([...deleted].sort()).toEqual([...ALL_IDS].sort());
    expect(stores.get('keys')?.size).toBe(0);
  });

  it('keeps every key when localStorage is unreadable', async () => {
    localStorage.setItem('anything', 'x');
    vi.spyOn(Storage.prototype, 'key').mockImplementation(() => {
      throw new Error('denied');
    });
    const deleted = await deleteUnusedEncryptionKeys();
    expect(deleted).toEqual([]);
    expect(stores.get('keys')?.size).toBe(ALL_IDS.length);
  });

  it('a throwing reset callback does not stop other families', async () => {
    const after = vi.fn();
    registerEncryptionKeyReset('daily-checkins-aes-gcm', () => {
      throw new Error('boom');
    });
    registerEncryptionKeyReset('guest-safety-plan-aes-gcm', after);
    const deleted = await deleteUnusedEncryptionKeys();
    expect(deleted).toContain('guest-safety-plan-aes-gcm');
    expect(after).toHaveBeenCalled();
  });

  it('family keyIds are unique and no prefix shadows another family', () => {
    expect(new Set(ALL_IDS).size).toBe(ALL_IDS.length);
    for (const a of ENCRYPTION_KEY_FAMILIES) {
      for (const b of ENCRYPTION_KEY_FAMILIES) {
        if (a === b) continue;
        for (const pa of a.storagePrefixes) {
          for (const pb of b.storagePrefixes) {
            expect(pb.startsWith(pa), `${pa} shadows ${pb}`).toBe(false);
          }
        }
      }
    }
  });
});

describe('getOrCreateEncryptionKey cross-tab race (#380)', () => {
  beforeEach(() => {
    localStorage.clear();
    installFakeIndexedDb();
  });

  it('concurrent first-run callers all get the single stored key', async () => {
    const keys = await Promise.all([
      getOrCreateEncryptionKey('race-test-aes-gcm'),
      getOrCreateEncryptionKey('race-test-aes-gcm'),
      getOrCreateEncryptionKey('race-test-aes-gcm'),
    ]);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).toBe(keys[0]);
    const again = await getOrCreateEncryptionKey('race-test-aes-gcm');
    expect(again).toBe(keys[0]);
  });

  it('AAD binds ciphertext to its store: another store id cannot decrypt', async () => {
    const key = await getOrCreateEncryptionKey('aad-test-aes-gcm');
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: encryptionAad('store-a') },
      key,
      new TextEncoder().encode('secret'),
    );
    await expect(
      crypto.subtle.decrypt(
        { name: 'AES-GCM', iv, additionalData: encryptionAad('store-b') },
        key,
        ct,
      ),
    ).rejects.toThrow();
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: encryptionAad('store-a') },
      key,
      ct,
    );
    expect(new TextDecoder().decode(pt)).toBe('secret');
  });
});
