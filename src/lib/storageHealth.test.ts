import { afterEach, describe, expect, it, vi } from 'vitest';
import { readStorageHealth, requestPersistentStorage } from './storageHealth';

function stubStorage(value: unknown) {
  Object.defineProperty(navigator, 'storage', {
    configurable: true,
    value,
  });
}

describe('storageHealth (#515)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports usage, quota and persisted state', async () => {
    stubStorage({
      estimate: vi.fn(async () => ({ usage: 5_242_880, quota: 1_073_741_824 })),
      persisted: vi.fn(async () => true),
      persist: vi.fn(async () => true),
    });
    await expect(readStorageHealth()).resolves.toEqual({
      supported: true,
      usageBytes: 5_242_880,
      quotaBytes: 1_073_741_824,
      persisted: true,
      canRequestPersist: true,
    });
  });

  it('reports not-persisted without requesting anything', async () => {
    const persist = vi.fn(async () => true);
    stubStorage({
      estimate: vi.fn(async () => ({ usage: 1024, quota: 2048 })),
      persisted: vi.fn(async () => false),
      persist,
    });
    const health = await readStorageHealth();
    expect(health.persisted).toBe(false);
    expect(health.canRequestPersist).toBe(true);
    // Reading health must never trigger a (possibly prompting) request.
    expect(persist).not.toHaveBeenCalled();
  });

  it('degrades silently when the Storage API is unsupported', async () => {
    stubStorage(undefined);
    await expect(readStorageHealth()).resolves.toEqual({
      supported: false,
      usageBytes: null,
      quotaBytes: null,
      persisted: null,
      canRequestPersist: false,
    });
    await expect(requestPersistentStorage()).resolves.toBeNull();
  });

  it('degrades silently when estimate() is missing', async () => {
    stubStorage({ persisted: vi.fn(async () => true) });
    const health = await readStorageHealth();
    expect(health.supported).toBe(false);
    expect(health.usageBytes).toBeNull();
  });

  it('survives estimate() throwing and still reads persistence', async () => {
    stubStorage({
      estimate: vi.fn(async () => {
        throw new Error('denied');
      }),
      persisted: vi.fn(async () => true),
      persist: vi.fn(async () => true),
    });
    await expect(readStorageHealth()).resolves.toMatchObject({
      supported: true,
      usageBytes: null,
      quotaBytes: null,
      persisted: true,
    });
  });

  it('survives persisted() throwing (state unknown, not an error)', async () => {
    stubStorage({
      estimate: vi.fn(async () => ({ usage: 10, quota: 20 })),
      persisted: vi.fn(async () => {
        throw new Error('denied');
      }),
    });
    const health = await readStorageHealth();
    expect(health.persisted).toBeNull();
    expect(health.canRequestPersist).toBe(false);
  });

  it('ignores non-finite or negative estimate values', async () => {
    stubStorage({
      estimate: vi.fn(async () => ({ usage: Number.NaN, quota: -5 })),
      persisted: vi.fn(async () => false),
    });
    const health = await readStorageHealth();
    expect(health.usageBytes).toBeNull();
    expect(health.quotaBytes).toBeNull();
  });

  it('requestPersistentStorage resolves the browser answer, true or false', async () => {
    stubStorage({ persist: vi.fn(async () => true) });
    await expect(requestPersistentStorage()).resolves.toBe(true);
    stubStorage({ persist: vi.fn(async () => false) });
    await expect(requestPersistentStorage()).resolves.toBe(false);
  });

  it('requestPersistentStorage never throws on denial', async () => {
    stubStorage({
      persist: vi.fn(async () => {
        throw new Error('denied');
      }),
    });
    await expect(requestPersistentStorage()).resolves.toBeNull();
  });
});
