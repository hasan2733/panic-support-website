import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  OPENROUTER_KEY_STORAGE,
  SETTINGS_CHANGED_EVENT,
  clearApiKeyCache,
  getStoredKey,
  hydrateStoredKey,
  setStoredKey,
} from './apiKeyStorage';
import {
  __resetActiveDataScopeForTests,
  activateDataScope,
  clearLocalData,
} from './dataStores';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

describe('OpenRouter API key encrypted at rest', () => {
  beforeAll(() => installFakeIndexedDb());

  beforeEach(() => {
    localStorage.clear();
    __resetActiveDataScopeForTests();
    clearApiKeyCache();
  });

  afterEach(() => {
    __resetActiveDataScopeForTests();
    clearApiKeyCache();
  });

  it('stores an AES-GCM envelope, never the plaintext key', async () => {
    await setStoredKey('sk-or-v1-secret-key');
    const raw = localStorage.getItem(OPENROUTER_KEY_STORAGE) ?? '';
    expect(raw).not.toContain('sk-or-v1-secret-key');
    const envelope = JSON.parse(raw) as Record<string, unknown>;
    expect(envelope.v).toBe(1);
    expect(envelope.enc).toBe('aes-gcm');
    expect(envelope.iv).toBeTruthy();
    expect(envelope.data).toBeTruthy();
    // Synchronous readers see the cached key immediately.
    expect(getStoredKey()).toBe('sk-or-v1-secret-key');

    // After a reload (cache dropped), hydration decrypts it back and
    // broadcasts so synchronous readers that saw '' re-read.
    clearApiKeyCache();
    expect(getStoredKey()).toBe('');
    const onChanged = vi.fn();
    window.addEventListener(SETTINGS_CHANGED_EVENT, onChanged);
    try {
      await expect(hydrateStoredKey()).resolves.toBe('sk-or-v1-secret-key');
    } finally {
      window.removeEventListener(SETTINGS_CHANGED_EVENT, onChanged);
    }
    expect(onChanged).toHaveBeenCalled();
    expect(getStoredKey()).toBe('sk-or-v1-secret-key');
  });

  it('migrates a legacy plaintext key to an envelope on read', async () => {
    localStorage.setItem(OPENROUTER_KEY_STORAGE, 'sk-or-legacy-key');
    // Existing users keep working synchronously on first load...
    expect(getStoredKey()).toBe('sk-or-legacy-key');
    // ...and the slot is re-stored encrypted in the background.
    await vi.waitFor(() => {
      const raw = localStorage.getItem(OPENROUTER_KEY_STORAGE) ?? '';
      expect(raw).not.toContain('sk-or-legacy-key');
      expect(JSON.parse(raw).enc).toBe('aes-gcm');
    });
    clearApiKeyCache();
    await expect(hydrateStoredKey()).resolves.toBe('sk-or-legacy-key');
  });

  it('clearing removes the envelope and the cached copy', async () => {
    await setStoredKey('sk-or-v1-secret-key');
    await setStoredKey('');
    expect(localStorage.getItem(OPENROUTER_KEY_STORAGE)).toBeNull();
    expect(getStoredKey()).toBe('');
    clearApiKeyCache();
    await expect(hydrateStoredKey()).resolves.toBe('');
  });

  it('keeps keys isolated per account scope through the slot swap', async () => {
    activateDataScope('user-a');
    await setStoredKey('sk-or-a-key');
    activateDataScope('user-b');
    await expect(hydrateStoredKey()).resolves.toBe('');
    expect(getStoredKey()).toBe('');
    activateDataScope('user-a');
    await expect(hydrateStoredKey()).resolves.toBe('sk-or-a-key');
    activateDataScope(null);
    await expect(hydrateStoredKey()).resolves.toBe('');
    // The stash that travelled between scopes is the envelope.
    expect(
      localStorage.getItem(`${OPENROUTER_KEY_STORAGE}_user-a`),
    ).not.toContain('sk-or-a-key');
  });

  it('wipe removes slot, stash and cache — no resurrection', async () => {
    activateDataScope('user-a');
    await setStoredKey('sk-or-a-key');
    await clearLocalData('user-a', { reason: 'wipe' });
    expect(localStorage.getItem(OPENROUTER_KEY_STORAGE)).toBeNull();
    expect(localStorage.getItem(`${OPENROUTER_KEY_STORAGE}_user-a`)).toBeNull();
    await expect(hydrateStoredKey()).resolves.toBe('');
    expect(getStoredKey()).toBe('');
  });

  it('an in-flight encrypt cannot resurrect a key after wipe', async () => {
    activateDataScope('user-a');
    const pending = setStoredKey('sk-or-race-key');
    await clearLocalData('user-a', { reason: 'wipe' });
    await pending;
    expect(localStorage.getItem(OPENROUTER_KEY_STORAGE)).toBeNull();
    expect(localStorage.getItem(`${OPENROUTER_KEY_STORAGE}_user-a`)).toBeNull();
    expect(getStoredKey()).toBe('');
  });

  it('a corrupt envelope reads as no key and is left in place', async () => {
    const corrupt = JSON.stringify({
      v: 1,
      enc: 'aes-gcm',
      iv: btoa('123456789012'),
      data: btoa('not-a-real-ciphertext'),
    });
    localStorage.setItem(OPENROUTER_KEY_STORAGE, corrupt);
    await expect(hydrateStoredKey()).resolves.toBe('');
    expect(getStoredKey()).toBe('');
    expect(localStorage.getItem(OPENROUTER_KEY_STORAGE)).toBe(corrupt);
    // Re-entering a key replaces the corrupt envelope.
    await setStoredKey('sk-or-fresh-key');
    expect(getStoredKey()).toBe('sk-or-fresh-key');
    expect(localStorage.getItem(OPENROUTER_KEY_STORAGE)).not.toContain(
      'sk-or-fresh-key',
    );
  });
});
