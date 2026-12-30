import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import { createEncryptedObjectStore } from './encryptedObjectStore';
import { getOrCreateEncryptionKey } from './encryptionKeys';
import type { DataScope } from './dataStores';

interface Box {
  note: string;
}

let counter = 0;
function makeStore(keyId = `test-store-${(counter += 1)}-aes-gcm`) {
  return createEncryptedObjectStore<Box>({
    keyId,
    storageKey: (scope: DataScope) =>
      scope ? `psw_test_box_${scope}` : 'psw_test_box_guest',
    storageKeyPrefix: 'psw_test_box_',
    parse: (value) => ({
      note:
        value && typeof value === 'object' &&
        typeof (value as Box).note === 'string'
          ? (value as Box).note
          : '',
    }),
    empty: () => ({ note: '' }),
    changedEvent: 'psw-test-box-changed',
  });
}

const GUEST_KEY = 'psw_test_box_guest';

describe('encryptedObjectStore fault injection (#495)', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('serves legacy plain JSON immediately and re-saves it encrypted', async () => {
    localStorage.setItem(GUEST_KEY, JSON.stringify({ note: 'secret-marker' }));
    const store = makeStore();
    expect(store.read(null)).toEqual({
      value: { note: 'secret-marker' },
      pending: false,
    });
    await store.flush(null);
    const raw = localStorage.getItem(GUEST_KEY) as string;
    expect(raw).not.toContain('secret-marker');
    expect(JSON.parse(raw)).toMatchObject({ v: 2 });
    store.clearCache(null);
    await expect(store.readAsync(null)).resolves.toEqual({
      note: 'secret-marker',
    });
  });

  it('still decrypts a legacy v1 envelope (no AAD) after the v2 switch (#380)', async () => {
    const keyId = `test-store-legacy-${(counter += 1)}-aes-gcm`;
    const key = await getOrCreateEncryptionKey(keyId);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      new TextEncoder().encode(JSON.stringify({ note: 'legacy' })),
    );
    const b64 = (bytes: Uint8Array) =>
      btoa(String.fromCharCode(...bytes));
    localStorage.setItem(
      GUEST_KEY,
      JSON.stringify({ v: 1, iv: b64(iv), data: b64(new Uint8Array(ct)) }),
    );
    const store = makeStore(keyId);
    await expect(store.readAsync(null)).resolves.toEqual({ note: 'legacy' });
  });

  it('corrupt envelope reads as empty and is left in place, not wiped', async () => {
    const store = makeStore();
    store.write({ note: 'real' }, null);
    await store.flush(null);
    const envelope = JSON.parse(localStorage.getItem(GUEST_KEY) as string);
    envelope.data = envelope.data.replace(/./g, 'A');
    const corrupt = JSON.stringify(envelope);
    localStorage.setItem(GUEST_KEY, corrupt);
    store.clearCache(null);
    expect(store.read(null)).toEqual({ value: { note: '' }, pending: true });
    await expect(store.readAsync(null)).resolves.toEqual({ note: '' });
    expect(localStorage.getItem(GUEST_KEY)).toBe(corrupt);
  });

  it('non-JSON stored bytes read as empty and are left in place', () => {
    localStorage.setItem(GUEST_KEY, 'not-json{{{');
    const store = makeStore();
    expect(store.read(null)).toEqual({ value: { note: '' }, pending: false });
    expect(localStorage.getItem(GUEST_KEY)).toBe('not-json{{{');
  });

  it('IndexedDB unavailable keeps the value session-only, never clear-text', async () => {
    const broken = {
      open: () => {
        throw new Error('idb unavailable');
      },
    };
    Object.defineProperty(globalThis, 'indexedDB', {
      value: broken,
      configurable: true,
    });
    try {
      const store = makeStore();
      store.write({ note: 'session-only-marker' }, null);
      await store.flush(null);
      // Nothing written at all — and certainly no clear-text fallback.
      expect(localStorage.getItem(GUEST_KEY)).toBeNull();
      expect(store.read(null).value).toEqual({ note: 'session-only-marker' });
    } finally {
      installFakeIndexedDb();
    }
  });

  it('remove during an in-flight encrypt cannot resurrect the value', async () => {
    const store = makeStore();
    store.write({ note: 'wipe-me' }, null);
    store.remove(null); // before the encrypt job lands
    await store.flush(null);
    expect(localStorage.getItem(GUEST_KEY)).toBeNull();
    expect(store.read(null).value).toEqual({ note: '' });
  });

  it('clearCache during an in-flight encrypt cannot resurrect the value', async () => {
    const store = makeStore();
    store.write({ note: 'logout-me' }, null);
    store.clearCache(null);
    await store.flush(null);
    expect(localStorage.getItem(GUEST_KEY)).toBeNull();
  });

  it('remove during an in-flight decrypt cannot resurrect the value', async () => {
    const store = makeStore();
    store.write({ note: 'gone' }, null);
    await store.flush(null);
    store.clearCache(null);
    expect(store.read(null).pending).toBe(true); // decrypt in flight
    store.remove(null);
    await store.readAsync(null);
    expect(localStorage.getItem(GUEST_KEY)).toBeNull();
    expect(store.read(null).value).toEqual({ note: '' });
  });

  it('pending read serves the last-known value, then fires changed', async () => {
    const keyId = `test-store-shared-${(counter += 1)}-aes-gcm`;
    const store = makeStore(keyId);
    store.write({ note: 'first' }, null);
    await store.flush(null);
    await store.readAsync(null);
    // Another tab/instance replaces the stored envelope.
    const other = makeStore(keyId);
    other.write({ note: 'second' }, null);
    await other.flush(null);

    const onChange = vi.fn();
    const unsubscribe = store.subscribe(onChange);
    try {
      expect(store.read(null)).toEqual({
        value: { note: 'first' },
        pending: true,
      });
      await expect(store.readAsync(null)).resolves.toEqual({ note: 'second' });
      expect(onChange).toHaveBeenCalled();
    } finally {
      unsubscribe();
    }
  });

  it('cross-tab storage events refresh only for this store prefix', () => {
    const store = makeStore();
    const onChange = vi.fn();
    const unsubscribe = store.subscribe(onChange);
    try {
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'psw_unrelated_key' }),
      );
      expect(onChange).not.toHaveBeenCalled();
      window.dispatchEvent(new StorageEvent('storage', { key: GUEST_KEY }));
      expect(onChange).toHaveBeenCalledTimes(1);
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
      expect(onChange).toHaveBeenCalledTimes(2);
    } finally {
      unsubscribe();
    }
    window.dispatchEvent(new StorageEvent('storage', { key: GUEST_KEY }));
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('guest and account scopes stay isolated', async () => {
    const store = makeStore();
    store.write({ note: 'guest-note' }, null);
    store.write({ note: 'account-note' }, 'user-a');
    await Promise.all([store.flush(null), store.flush('user-a')]);
    store.clearCache(null);
    store.clearCache('user-a');
    await expect(store.readAsync(null)).resolves.toEqual({ note: 'guest-note' });
    await expect(store.readAsync('user-a')).resolves.toEqual({
      note: 'account-note',
    });
    store.remove(null);
    expect(localStorage.getItem(GUEST_KEY)).toBeNull();
    await expect(store.readAsync('user-a')).resolves.toEqual({
      note: 'account-note',
    });
  });
});
