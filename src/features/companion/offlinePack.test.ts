import { describe, expect, it } from 'vitest';
import { companionChunkUrls, deletePack, downloadPack, packIsComplete, packUrls } from './offlinePack';

function fakeStorage(failAddAll = false) {
  const stores = new Map<string, Map<string, Response>>();
  const open = async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name)!;
    return {
      addAll: async (urls: string[]) => {
        if (failAddAll) throw new Error('network');
        for (const u of urls) store.set(u, new Response(u));
      },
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
    await downloadPack(['/a', '/b'], good as never);
    expect(await packIsComplete(['/a', '/b'], good as never)).toBe(true);
    const failing = fakeStorage(true);
    failing.stores.set('psw-companion-v1', good.stores.get('psw-companion-v1')!);
    await expect(downloadPack(['/a', '/c'], failing as never)).rejects.toThrow();
    expect(await packIsComplete(['/a', '/b'], failing as never)).toBe(true);
  });
  it('zero-byte entry is not complete (#559)', async () => {
    const s = fakeStorage();
    await downloadPack(['/companion/audio/joya-en-crisis.mp3'], s as never);
    expect(await packIsComplete(['/companion/audio/joya-en-crisis.mp3'], s as never)).toBe(true);
    s.stores.get('psw-companion-v1')!.set(
      '/companion/audio/joya-en-crisis.mp3', new Response(''),
    );
    expect(await packIsComplete(['/companion/audio/joya-en-crisis.mp3'], s as never)).toBe(false);
  });
  it('partial eviction is not complete; delete clears all versions', async () => {
    const s = fakeStorage();
    await downloadPack(['/a'], s as never);
    expect(await packIsComplete(['/a', '/missing'], s as never)).toBe(false);
    s.stores.set('psw-companion-v0', new Map());
    await deletePack(s as never);
    expect([...s.stores.keys()].filter((k) => k.startsWith('psw-companion-'))).toEqual([]);
  });
});
