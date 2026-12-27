// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  buildServiceWorkerSource, precacheVersion, selectPrecacheAssets,
  type BundleEntryLike,
} from './precache';

const bundle: Record<string, BundleEntryLike> = {
  'assets/index-aaa.js': {
    type: 'chunk', fileName: 'assets/index-aaa.js', isEntry: true,
    facadeModuleId: '/src/main.tsx', imports: ['assets/shared-ccc.js'],
  },
  'assets/PanicMode-bbb.js': {
    type: 'chunk', fileName: 'assets/PanicMode-bbb.js',
    facadeModuleId: '/src/components/PanicMode.tsx',
    imports: ['assets/shared-ccc.js'],
  },
  'assets/shared-ccc.js': { type: 'chunk', fileName: 'assets/shared-ccc.js' },
  'assets/AdaptivePanic-ggg.js': {
    type: 'chunk', fileName: 'assets/AdaptivePanic-ggg.js',
    facadeModuleId: '/src/components/AdaptivePanic.tsx',
    imports: ['assets/shared-ccc.js'],
  },
  'assets/PanicCopingCapture-hhh.js': {
    type: 'chunk', fileName: 'assets/PanicCopingCapture-hhh.js',
    facadeModuleId: '/src/components/PanicCopingCapture.tsx',
  },
  'assets/AIChat-ddd.js': {
    type: 'chunk', fileName: 'assets/AIChat-ddd.js',
    facadeModuleId: '/src/components/AIChat.tsx',
  },
  'assets/index-eee.css': { type: 'asset', fileName: 'assets/index-eee.css' },
  'assets/audio-fff.mp3': { type: 'asset', fileName: 'assets/audio-fff.mp3' },
};

describe('PWA precache selection', () => {
  it('includes entry, PanicMode, shared imports and CSS only', () => {
    const assets = selectPrecacheAssets(bundle);
    expect(assets).toContain('/assets/index-aaa.js');
    expect(assets).toContain('/assets/PanicMode-bbb.js');
    expect(assets).toContain('/assets/shared-ccc.js');
    // Lazy PanicMode children must work offline too.
    expect(assets).toContain('/assets/AdaptivePanic-ggg.js');
    expect(assets).toContain('/assets/PanicCopingCapture-hhh.js');
    expect(assets).toContain('/assets/index-eee.css');
    expect(assets).toContain('/manifest.webmanifest');
    expect(assets).toContain('/icon-192.png');
    expect(assets.join(' ')).not.toMatch(/AIChat|mp3/);
    // No duplicate/full-size logo or install-only icons in the shell.
    expect(assets).not.toContain('/logo.png');
    expect(assets).not.toContain('/icon-512.png');
    expect(assets).not.toContain('/icon-maskable-512.png');
    expect(assets).not.toContain('/apple-touch-icon.png');
  });
  it('manifest shortcut does not promise saved contacts offline', () => {
    // /?panic=1 hides account contacts on a locked/guest rendering,
    // so the shortcut must not claim saved contacts work there.
    const manifest = JSON.parse(
      readFileSync(resolve('public/manifest.webmanifest'), 'utf8'),
    );
    const text = JSON.stringify(manifest.shortcuts);
    expect(text).not.toMatch(/saved contacts/i);
    expect(text).toMatch(/helplines/);
    expect(text).toMatch(/999|offline/);
  });
  it('fails the build without a PanicMode chunk', () => {
    const { ['assets/PanicMode-bbb.js']: _omit, ...rest } = bundle;
    expect(() => selectPrecacheAssets(rest)).toThrow(/PanicMode/);
  });
  it('version changes with hashed names; SW stays same-origin only', () => {
    const a = selectPrecacheAssets(bundle);
    expect(precacheVersion(a)).toBe(precacheVersion([...a]));
    expect(precacheVersion(a)).not.toBe(precacheVersion([...a, '/assets/x.js']));
    const sw = buildServiceWorkerSource(a);
    expect(sw).toContain('psw-shell-');
    expect(sw).toContain("request.method !== 'GET'");
    expect(sw).toContain('url.origin !== self.location.origin');
    // Offline Calm space: the PanicMode chunk is in the precache list.
    expect(sw).toContain('/assets/PanicMode-bbb.js');
    // Update flow (P0-2): skipWaiting exists exactly once, behind the
    // SKIP_WAITING message — never bare in install, which would delete
    // old caches under open pages.
    expect(sw.match(/self\.skipWaiting\(\)/g)).toHaveLength(1);
    const installBlock = sw.slice(sw.indexOf("'install'"), sw.indexOf("'message'"));
    expect(installBlock).not.toContain('self.skipWaiting()');
    const messageBlock = sw.slice(sw.indexOf("'message'"), sw.indexOf("'activate'"));
    expect(messageBlock).toContain("event.data.type === 'SKIP_WAITING'");
    expect(messageBlock).toContain('self.skipWaiting()');
    // clients.claim only on activate (first install / user accepted /
    // no clients left), so a first visit is controlled without a reload.
    expect(sw.match(/clients\.claim\(\)/g)).toHaveLength(1);
    const activateBlock = sw.slice(sw.indexOf("'activate'"), sw.indexOf("'fetch'"));
    expect(activateBlock).toContain('self.clients.claim()');
    expect(sw).toContain(String.raw`/^\/assets\//`);
    expect(sw).toContain(String.raw`/\.(js|css|png|svg|ico)$/`);
  });
});

type SwHandler = (event: {
  data?: { type?: string };
  waitUntil: (p: Promise<unknown>) => void;
}) => void;

/** Execute the generated SW source against stubs and capture its handlers. */
function loadServiceWorker(assets: string[]) {
  const handlers = new Map<string, SwHandler>();
  const skipWaiting = vi.fn(async () => {});
  const claim = vi.fn(async () => {});
  const addAll = vi.fn(async (urls: string[]) => { void urls; });
  const cacheDelete = vi.fn(async (key: string) => { void key; return true; });
  const currentCache = `psw-shell-${precacheVersion(assets)}`;
  const selfStub = {
    addEventListener: (type: string, handler: SwHandler) =>
      handlers.set(type, handler),
    skipWaiting,
    clients: { claim },
    location: { origin: 'https://example.test' },
  };
  const cachesStub = {
    open: vi.fn(async () => ({ addAll, match: async () => undefined, put: async () => {} })),
    keys: vi.fn(async () => ['psw-shell-old', currentCache, 'unrelated']),
    delete: cacheDelete,
  };
  const run = new Function('self', 'caches', 'fetch', buildServiceWorkerSource(assets));
  run(selfStub, cachesStub, vi.fn());
  const dispatch = async (type: string, data?: { type?: string }) => {
    const handler = handlers.get(type);
    if (!handler) throw new Error(`no ${type} handler registered`);
    let waited: Promise<unknown> = Promise.resolve();
    handler({ data, waitUntil: (p) => { waited = p; } });
    await waited;
  };
  return { dispatch, skipWaiting, claim, addAll, cacheDelete, currentCache };
}

describe('generated service worker update behaviour', () => {
  const assets = selectPrecacheAssets(bundle);

  it('install precaches PanicMode and does not skipWaiting', async () => {
    const sw = loadServiceWorker(assets);
    await sw.dispatch('install');
    expect(sw.addAll).toHaveBeenCalledWith(
      expect.arrayContaining(['/assets/PanicMode-bbb.js', '/assets/index-aaa.js', '/']),
    );
    expect(sw.skipWaiting).not.toHaveBeenCalled();
  });

  it('only the SKIP_WAITING message activates the waiting worker', async () => {
    const sw = loadServiceWorker(assets);
    await sw.dispatch('message', { type: 'SOMETHING_ELSE' });
    await sw.dispatch('message', undefined);
    expect(sw.skipWaiting).not.toHaveBeenCalled();
    await sw.dispatch('message', { type: 'SKIP_WAITING' });
    expect(sw.skipWaiting).toHaveBeenCalledTimes(1);
  });

  it('activate deletes only old shell caches, then claims clients', async () => {
    const sw = loadServiceWorker(assets);
    await sw.dispatch('activate');
    expect(sw.cacheDelete).toHaveBeenCalledTimes(1);
    expect(sw.cacheDelete).toHaveBeenCalledWith('psw-shell-old');
    expect(sw.cacheDelete).not.toHaveBeenCalledWith(sw.currentCache);
    expect(sw.claim).toHaveBeenCalledTimes(1);
  });
});

describe('offline-first gaps: css, audio runtime cache, navigation', () => {
  it('precaches only shell-imported CSS and dedupes the shell', () => {
    const withCss: Record<string, BundleEntryLike> = {
      ...bundle,
      'assets/index-aaa.js': {
        ...bundle['assets/index-aaa.js'],
        viteMetadata: { importedCss: new Set(['assets/index-eee.css']) },
      },
      'assets/leaflet-fff.css': { type: 'asset', fileName: 'assets/leaflet-fff.css' },
    };
    const assets = selectPrecacheAssets(withCss);
    expect(assets).toContain('/assets/index-eee.css');
    expect(assets).not.toContain('/assets/leaflet-fff.css');
    expect(assets.filter((a) => a === '/icon-192.png')).toHaveLength(1);
    expect(assets.join(' ')).not.toMatch(/audio|\.mp3/);
  });

  it('SW runtime-caches played audio only, bounded, and times out navigation to cache', () => {
    const sw = buildServiceWorkerSource(selectPrecacheAssets(bundle));
    expect(sw).toContain("const AUDIO_CACHE = 'psw-audio-v1'");
    // Report fonts: runtime-cached cache-first, never precached.
    expect(sw).toContain("const FONT_CACHE = 'psw-fonts-v1'");
    expect(sw).toContain(String.raw`/^\/fonts\/[^/]+\.ttf$/`);
    expect(selectPrecacheAssets(bundle).join(' ')).not.toMatch(/fonts|\.ttf/);
    expect(sw).toContain('AUDIO_CACHE_LIMIT = 80');
    expect(sw).toContain(String.raw`/^\/audio\//`);
    expect(sw).toContain('NAVIGATION_TIMEOUT_MS = 3500');
    // Cached cors script/style must carry ACAO or the offline shell is blank.
    expect(sw).toContain("headers.set('Access-Control-Allow-Origin', '*')");
    // Activate still only deletes shell caches, so played audio survives updates.
    const activateBlock = sw.slice(sw.indexOf("'activate'"), sw.indexOf("'fetch'"));
    expect(activateBlock).toContain('CACHE_PREFIX');
    expect(activateBlock).not.toContain('AUDIO_CACHE');
  });

  it('fetch handler: audio cache-first, sensitive/cross-origin paths untouched', async () => {
    const assets = selectPrecacheAssets(bundle);
    const handlers = new Map<string, (e: never) => void>();
    const store = new Map<string, unknown>();
    const audioCache = {
      match: async (req: { url: string }) => store.get(req.url),
      put: async (req: { url: string }, res: unknown) => { store.set(req.url, res); },
      keys: async () => [...store.keys()].map((url) => ({ url })),
      delete: async (k: { url: string }) => store.delete(k.url),
      addAll: async () => {},
    };
    const fetchStub = vi.fn(async () => ({
      status: 200, type: 'basic', ok: true,
      clone() { return this; },
    }));
    const selfStub = {
      addEventListener: (t: string, h: (e: never) => void) => handlers.set(t, h),
      skipWaiting: async () => {}, clients: { claim: async () => {} },
      location: { origin: 'https://example.test' },
    };
    const cachesStub = {
      open: async () => audioCache,
      keys: async () => [], delete: async () => true,
    };
    new Function('self', 'caches', 'fetch', buildServiceWorkerSource(assets))(
      selfStub, cachesStub, fetchStub,
    );
    const dispatchFetch = (url: string) => {
      let responded: Promise<unknown> | undefined;
      const waits: Promise<unknown>[] = [];
      handlers.get('fetch')!({
        request: {
          method: 'GET', url, mode: 'cors',
          headers: { has: () => false },
        },
        respondWith: (p: Promise<unknown>) => { responded = p; },
        waitUntil: (p: Promise<unknown>) => { waits.push(p); },
      } as never);
      return { responded, waits };
    };

    // Played audio: fetched once, stored, then served from cache offline.
    const audioUrl = 'https://example.test/audio/bn/techniques/box-breathing/00.mp3.b64';
    const first = dispatchFetch(audioUrl);
    await first.responded; await Promise.all(first.waits);
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(store.has(audioUrl)).toBe(true);
    const second = dispatchFetch(audioUrl);
    await second.responded;
    expect(fetchStub).toHaveBeenCalledTimes(1);

    // Non-allowlisted same-origin and cross-origin requests are never
    // intercepted, so no user/API data can land in a cache.
    expect(dispatchFetch('https://example.test/api/user/journal').responded).toBeUndefined();
    expect(dispatchFetch('https://firestore.googleapis.com/v1/x').responded).toBeUndefined();
  });
});
