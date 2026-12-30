import { describe, expect, it, vi } from 'vitest';
import { BOOK_RECS, LEARNING_RESOURCES, bookToReaderDocument, resourceToReaderDocument } from '../data/learning';
import {
  LEARN_PACK_CACHE,
  LearnPackError,
  downloadLearnPack,
  formatPackBytes,
  learnPackManifest,
  learnPackReducer,
  learnPackStatus,
  learnPacksTotalBytes,
  removeLearnPack,
} from './learnOfflinePacks';

/** Minimal in-memory Cache Storage with the surface the pack code uses. */
function fakeStorage() {
  const stores = new Map<string, Map<string, Response>>();
  const open = async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const map = stores.get(name) as Map<string, Response>;
    const keyOf = (req: string | Request) =>
      new URL(typeof req === 'string' ? req : req.url, 'https://example.test').pathname;
    return {
      match: async (req: string | Request) => map.get(keyOf(req))?.clone(),
      put: async (req: string | Request, res: Response) => {
        map.set(keyOf(req), res.clone());
      },
      delete: async (req: string | Request) => map.delete(keyOf(req)),
      keys: async () =>
        [...map.keys()].map((path) => new Request(`https://example.test${path}`)),
    } as unknown as Cache;
  };
  return {
    stores,
    storage: {
      open,
      delete: async (name: string) => stores.delete(name),
      keys: async () => [...stores.keys()],
    },
  };
}

const doc = resourceToReaderDocument(LEARNING_RESOURCES[0]);
const manifest = learnPackManifest(doc);
const okFetch = (async (url: string) =>
  new Response(`audio:${url}`, { status: 200 })) as typeof fetch;

describe('learn pack manifest (#486)', () => {
  it('covers title + every Bangla paragraph with real recorded sizes', () => {
    expect(manifest.urls.length).toBeGreaterThan(10);
    expect(manifest.unknownSizeUrls).toEqual([]);
    expect(manifest.totalBytes).toBeGreaterThan(500_000);
    expect(manifest.urls[0]).toContain('/audio/bn/learning/resource-cci-panic/overview/00.mp3.b64');
  });

  it('every book/resource manifest is fully sized', () => {
    for (const r of LEARNING_RESOURCES) {
      expect(learnPackManifest(resourceToReaderDocument(r)).unknownSizeUrls).toEqual([]);
    }
    for (const b of BOOK_RECS) {
      expect(learnPackManifest(bookToReaderDocument(b)).unknownSizeUrls).toEqual([]);
    }
  });

  it('formats sizes honestly', () => {
    expect(formatPackBytes(512)).toBe('512 B');
    expect(formatPackBytes(2048)).toBe('2 KB');
    expect(formatPackBytes(1_572_864)).toBe('1.5 MB');
  });
});

describe('learn pack state machine (#486)', () => {
  it('start/progress/complete, cancel, fail, remove, sync', () => {
    let s = learnPackReducer({ status: 'not-downloaded' }, { type: 'start', totalBytes: 100 });
    expect(s).toEqual({ status: 'downloading', doneBytes: 0, totalBytes: 100 });
    s = learnPackReducer(s, { type: 'progress', doneBytes: 150 });
    expect(s).toEqual({ status: 'downloading', doneBytes: 100, totalBytes: 100 });
    // Sync during download must not clobber progress.
    expect(learnPackReducer(s, { type: 'sync', downloadedBytes: null })).toEqual(s);
    expect(learnPackReducer(s, { type: 'cancel' })).toEqual({ status: 'error', kind: 'cancelled' });
    s = learnPackReducer(s, { type: 'complete', totalBytes: 100 });
    expect(s).toEqual({ status: 'downloaded', totalBytes: 100 });
    expect(learnPackReducer(s, { type: 'remove' })).toEqual({ status: 'not-downloaded' });
    expect(
      learnPackReducer({ status: 'not-downloaded' }, { type: 'fail', kind: 'quota' }),
    ).toEqual({ status: 'error', kind: 'quota' });
    expect(
      learnPackReducer({ status: 'not-downloaded' }, { type: 'sync', downloadedBytes: 42 }),
    ).toEqual({ status: 'downloaded', totalBytes: 42 });
  });
});

describe('learn pack download/remove (#486)', () => {
  it('downloads with progress, reports status + total, removes cleanly', async () => {
    const { storage } = fakeStorage();
    const progress: number[] = [];
    const meta = await downloadLearnPack(manifest, {
      storage,
      fetchFn: okFetch,
      onProgress: (done) => progress.push(done),
    });
    expect(meta.totalBytes).toBe(manifest.totalBytes);
    expect(progress[progress.length - 1]).toBe(manifest.totalBytes);
    expect(await learnPackStatus(doc.id, storage)).toMatchObject({ docId: doc.id });
    expect(await learnPacksTotalBytes(storage)).toBe(manifest.totalBytes);
    await removeLearnPack(doc.id, storage);
    expect(await learnPackStatus(doc.id, storage)).toBeNull();
    expect(await learnPacksTotalBytes(storage)).toBe(0);
  });

  it('cancel leaves no partial pack and no staging cache', async () => {
    const { storage, stores } = fakeStorage();
    const controller = new AbortController();
    let calls = 0;
    const fetchFn = (async (url: string) => {
      calls += 1;
      if (calls === 3) controller.abort();
      return new Response(`audio:${url}`, { status: 200 });
    }) as typeof fetch;
    await expect(
      downloadLearnPack(manifest, { storage, fetchFn, signal: controller.signal }),
    ).rejects.toMatchObject({ kind: 'cancelled' });
    expect(await learnPackStatus(doc.id, storage)).toBeNull();
    expect([...stores.keys()].filter((k) => k.includes('staging'))).toEqual([]);
  });

  it('quota error is typed and cleans staging', async () => {
    const { storage, stores } = fakeStorage();
    const quotaStorage = {
      ...storage,
      open: async (name: string) => {
        const cache = await storage.open(name);
        if (!name.includes('staging')) return cache;
        return {
          ...cache,
          put: async () => {
            const e = new Error('quota exceeded');
            e.name = 'QuotaExceededError';
            throw e;
          },
        } as unknown as Cache;
      },
    };
    await expect(
      downloadLearnPack(manifest, { storage: quotaStorage, fetchFn: okFetch }),
    ).rejects.toBeInstanceOf(LearnPackError);
    await expect(
      downloadLearnPack(manifest, { storage: quotaStorage, fetchFn: okFetch }),
    ).rejects.toMatchObject({ kind: 'quota' });
    expect([...stores.keys()].filter((k) => k.includes('staging'))).toEqual([]);
    expect(await learnPackStatus(doc.id, storage)).toBeNull();
  });

  it('network failure keeps a previous working pack', async () => {
    const { storage } = fakeStorage();
    await downloadLearnPack(manifest, { storage, fetchFn: okFetch });
    const failing = vi.fn(async () => new Response('no', { status: 500 })) as unknown as typeof fetch;
    await expect(
      downloadLearnPack(manifest, { storage, fetchFn: failing }),
    ).rejects.toMatchObject({ kind: 'network' });
    expect(await learnPackStatus(doc.id, storage)).not.toBeNull();
  });

  it('stale version is invalidated and entries removed', async () => {
    const { storage, stores } = fakeStorage();
    await downloadLearnPack(manifest, { storage, fetchFn: okFetch, version: 1 });
    expect(await learnPackStatus(doc.id, storage, 2)).toBeNull();
    expect(stores.get(LEARN_PACK_CACHE)?.size ?? 0).toBe(0);
  });

  it('partial eviction is not downloaded', async () => {
    const { storage, stores } = fakeStorage();
    await downloadLearnPack(manifest, { storage, fetchFn: okFetch });
    stores.get(LEARN_PACK_CACHE)?.delete(manifest.urls[0]);
    expect(await learnPackStatus(doc.id, storage)).toBeNull();
  });
});
