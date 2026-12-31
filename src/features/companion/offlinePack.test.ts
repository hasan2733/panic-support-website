import { describe, expect, it } from 'vitest';
import { companionChunkUrls, deletePack, downloadPack, packIsComplete, packUrls } from './offlinePack';

function fakeStorage() {
  const stores = new Map<string, Map<string, Response>>();
  const open = async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name)!;
    return {
      match: async (u: string) => store.get(u),
      put: async (u: string, r: Response) => { store.set(u, r); },
      keys: async () => [...store.keys()].map((url) => ({ url: `https://x${url}` })),
      delete: async (req: { url: string }) => store.delete(new URL(req.url).pathname),
    };
  };
  return {
    stores,
    open,
    delete: async (name: string) => stores.delete(name),
    match: async () => undefined,
    keys: async () => [...stores.keys()],
  };
}

// Pack download must fetch no-store (#559 O6), never cache.addAll:
// an HTTP-cached clip would survive purge/delete-all.
function fakeFetch(mode: 'ok' | 'throw' | 'http500' = 'ok') {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchFn = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (mode === 'throw') throw new Error('network');
    if (mode === 'http500') return new Response('no', { status: 500 });
    return new Response(url, {
      headers: { 'Cache-Control': 'public, max-age=86400' },
    });
  };
  return { calls, fetchFn };
}

describe('offline pack', () => {
  it('pack urls include companion chunk', () => {
    const urls = packUrls('joya', 'en', ['/assets/CompanionHost-a.js']);
    expect(urls).toContain('/assets/CompanionHost-a.js');
    expect(urls).toContain('/companion/corpus.json');
  });
  it('chunk discovery filters companion js only', () => {
    expect(companionChunkUrls([
      { name: 'https://x/assets/CompanionHost-a.js' },
      { name: 'https://x/assets/index-b.js' },
    ])).toEqual(['/assets/CompanionHost-a.js']);
  });
  it('failed re-download keeps old pack (stage-then-swap)', async () => {
    const good = fakeStorage();
    await downloadPack(['/a', '/b'], good as never, fakeFetch().fetchFn);
    expect(await packIsComplete(['/a', '/b'], good as never)).toBe(true);
    const failing = fakeStorage();
    failing.stores.set('psw-companion-v1', good.stores.get('psw-companion-v1')!);
    await expect(
      downloadPack(['/a', '/c'], failing as never, fakeFetch('throw').fetchFn),
    ).rejects.toThrow();
    await expect(
      downloadPack(['/a', '/c'], failing as never, fakeFetch('http500').fetchFn),
    ).rejects.toThrow(/pack download failed/);
    expect(await packIsComplete(['/a', '/b'], failing as never)).toBe(true);
  });
  it('zero-byte entry is not complete (#559)', async () => {
    const s = fakeStorage();
    await downloadPack(
      ['/companion/audio/joya-en-crisis.mp3'], s as never, fakeFetch().fetchFn,
    );
    expect(await packIsComplete(['/companion/audio/joya-en-crisis.mp3'], s as never)).toBe(true);
    s.stores.get('psw-companion-v1')!.set(
      '/companion/audio/joya-en-crisis.mp3', new Response(''),
    );
    expect(await packIsComplete(['/companion/audio/joya-en-crisis.mp3'], s as never)).toBe(false);
  });
  it('partial eviction is not complete; delete clears all versions', async () => {
    const s = fakeStorage();
    await downloadPack(['/a'], s as never, fakeFetch().fetchFn);
    expect(await packIsComplete(['/a', '/missing'], s as never)).toBe(false);
    s.stores.set('psw-companion-v0', new Map());
    await deletePack(s as never);
    expect([...s.stores.keys()].filter((k) => k.startsWith('psw-companion-'))).toEqual([]);
  });
  it('downloads no-store and stores no-store copies (#559 O6)', async () => {
    const s = fakeStorage();
    const { calls, fetchFn } = fakeFetch();
    const urls = ['/companion/audio/joya/en/crisis.mp3', '/companion/corpus.json'];
    await downloadPack(urls, s as never, fetchFn);
    expect(calls.map((c) => c.url).sort()).toEqual([...urls].sort());
    for (const call of calls) {
      expect(call.init?.cache).toBe('no-store');
      expect(call.init?.credentials).toBe('same-origin');
    }
    // Even though the network answered public/max-age, the stored
    // pack copy is no-store, so nothing re-enters the HTTP cache.
    const stored = s.stores.get('psw-companion-v1')!.get(urls[0])!;
    expect(stored.headers.get('Cache-Control')).toBe('no-store');
    expect(await packIsComplete(urls, s as never)).toBe(true);
  });
});
