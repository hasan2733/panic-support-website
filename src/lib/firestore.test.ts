import { describe, expect, it, vi } from 'vitest';

vi.mock('./firebase', () => ({ app: { name: 'test-app' } }));
vi.mock('firebase/firestore', () => ({
  initializeFirestore: vi.fn(() => ({ kind: 'db' })),
  persistentLocalCache: vi.fn((opts: unknown) => ({ kind: 'persistent', opts })),
  persistentMultipleTabManager: vi.fn(() => ({ kind: 'multi-tab' })),
  memoryLocalCache: vi.fn(() => ({ kind: 'memory' })),
  terminate: vi.fn(async () => undefined),
  clearIndexedDbPersistence: vi.fn(async () => undefined),
}));

import {
  FIRESTORE_CACHE_SIZE_BYTES,
  clearFirestorePersistence,
  createFirestoreDb,
} from './firestore';

describe('createFirestoreDb (#330)', () => {
  it('uses persistent multi-tab cache with a size cap', () => {
    const initialize = vi.fn(() => ({ kind: 'db' }) as never);
    const persistentCache = vi.fn((opts: unknown) => ({ opts }) as never);
    const multiTabManager = vi.fn(() => 'tabs' as never);
    const memoryCache = vi.fn(() => 'memory' as never);
    createFirestoreDb({
      initialize: initialize as never,
      persistentCache: persistentCache as never,
      multiTabManager: multiTabManager as never,
      memoryCache: memoryCache as never,
    });
    expect(persistentCache).toHaveBeenCalledWith({
      tabManager: 'tabs',
      cacheSizeBytes: FIRESTORE_CACHE_SIZE_BYTES,
    });
    expect(memoryCache).not.toHaveBeenCalled();
  });

  it('falls back to memory cache when IndexedDB is unavailable', () => {
    let calls = 0;
    const initialize = vi.fn(() => {
      calls += 1;
      if (calls === 1) throw new Error('IndexedDB unavailable');
      return { kind: 'db' } as never;
    });
    const memoryCache = vi.fn(() => 'memory' as never);
    const result = createFirestoreDb({
      initialize: initialize as never,
      persistentCache: vi.fn(() => 'persistent' as never) as never,
      multiTabManager: vi.fn(() => 'tabs' as never) as never,
      memoryCache: memoryCache as never,
    });
    expect(result).toEqual({ kind: 'db' });
    expect(memoryCache).toHaveBeenCalledOnce();
    expect(initialize).toHaveBeenLastCalledWith(expect.anything(), {
      localCache: 'memory',
    });
  });
});

describe('clearFirestorePersistence (#330)', () => {
  it('terminates then clears the IndexedDB cache', async () => {
    const order: string[] = [];
    const ok = await clearFirestorePersistence({} as never, {
      terminateDb: vi.fn(async () => {
        order.push('terminate');
      }) as never,
      clearPersistence: vi.fn(async () => {
        order.push('clear');
      }) as never,
    });
    expect(ok).toBe(true);
    expect(order).toEqual(['terminate', 'clear']);
  });

  it('reports failure instead of throwing when another tab holds the cache', async () => {
    const ok = await clearFirestorePersistence({} as never, {
      terminateDb: vi.fn(async () => undefined) as never,
      clearPersistence: vi.fn(async () => {
        throw new Error('failed-precondition');
      }) as never,
    });
    expect(ok).toBe(false);
  });
});
