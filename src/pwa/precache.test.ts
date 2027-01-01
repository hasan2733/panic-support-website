// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  buildServiceWorkerSource, precacheCacheName, precacheVersion,
  selectPrecacheAssets, splitPrecacheAssets,
  SERVICE_WORKER_CACHE_VERSION, type BundleEntryLike,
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
    expect(assets).toContain('/theme-boot.js');
    // Data-saver crisis page (#388) is precached for offline/2G use.
    expect(assets).toContain('/crisis.html');
    expect(assets).toContain('/crisis.js');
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
  it('never precaches the AI companion chunk or /companion/ assets', () => {
    // Joya/Joy companion: lazy chunk + public avatar/voice/corpus
    // files load only when opened. Even a (mistaken) static import
    // from the entry must not pull the companion into the shell.
    const withCompanion: Record<string, BundleEntryLike> = {
      ...bundle,
      'assets/index-aaa.js': {
        ...bundle['assets/index-aaa.js'],
        imports: ['assets/shared-ccc.js', 'assets/CompanionPrototype-iii.js'],
        dynamicImports: ['assets/CompanionPrototype-iii.js'],
      },
      'assets/CompanionPrototype-iii.js': {
        type: 'chunk', fileName: 'assets/CompanionPrototype-iii.js',
        facadeModuleId: '/src/features/companion/CompanionPrototype.tsx',
        imports: ['assets/shared-ccc.js'],
      },
      'companion/avatar/joya.webp': {
        type: 'asset', fileName: 'companion/avatar/joya.webp',
      },
      'companion/avatar/joy.webp': {
        type: 'asset', fileName: 'companion/avatar/joy.webp',
      },
      'companion/audio/joya-en-greeting.mp3': {
        type: 'asset', fileName: 'companion/audio/joya-en-greeting.mp3',
      },
      'companion/corpus.json': {
        type: 'asset', fileName: 'companion/corpus.json',
      },
      'assets/CompanionPrototype-jjj.css': {
        type: 'asset', fileName: 'assets/CompanionPrototype-jjj.css',
      },
    };
    // Static import from entry is now a loud build error.
    expect(() => selectPrecacheAssets(withCompanion)).toThrow(/statically pulls in companion/);
    // Lazy (dynamic-only) companion stays out of the shell.
    const lazy = {
      ...withCompanion,
      'assets/index-aaa.js': {
        ...bundle['assets/index-aaa.js'],
        imports: ['assets/shared-ccc.js'],
        dynamicImports: ['assets/CompanionPrototype-iii.js'],
      },
    };
    const assets = selectPrecacheAssets(lazy);
    expect(assets.join(' ')).not.toMatch(/companion/i);
    expect(assets.join(' ')).not.toMatch(/\.webp|\.mp3|corpus\.json/);
    // The offline shell itself is unaffected.
    expect(assets).toContain('/assets/index-aaa.js');
    expect(assets).toContain('/assets/PanicMode-bbb.js');
    expect(assets).toContain('/assets/shared-ccc.js');
  });
  it('never precaches the lazy Community prototype chunk', () => {
    const withCommunity: Record<string, BundleEntryLike> = {
      ...bundle,
      'assets/index-aaa.js': {
        ...bundle['assets/index-aaa.js'],
        imports: ['assets/shared-ccc.js', 'assets/CommunityHost-zzz.js'],
      },
      'assets/CommunityHost-zzz.js': {
        type: 'chunk', fileName: 'assets/CommunityHost-zzz.js',
        facadeModuleId: '/src/features/community/CommunityHost.tsx',
        imports: ['assets/shared-ccc.js'],
      },
    };
    expect(() => selectPrecacheAssets(withCommunity)).toThrow(/statically pulls in community/);
    const lazy = {
      ...withCommunity,
      'assets/index-aaa.js': {
        ...bundle['assets/index-aaa.js'],
        imports: ['assets/shared-ccc.js'],
        dynamicImports: ['assets/CommunityHost-zzz.js'],
      },
    };
    const assets = selectPrecacheAssets(lazy);
    expect(assets.join(' ')).not.toMatch(/community/i);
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
    // Data-saver crisis page (#388): precached, cache-first on
    // navigation, and never overwrites the '/' shell entry.
    expect(sw).toContain('/crisis.html');
    expect(sw).toContain('url.pathname === CRISIS_PATH');
    expect(sw).toContain('cache.put(CRISIS_PATH, copy)');
    // #542: cache version bump drops shell caches poisoned before the
    // standalone validation existed, even if the precache list is same.
    expect(sw).toContain(`psw-shell-r2-${SERVICE_WORKER_CACHE_VERSION}-`);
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
  request?: unknown;
  respondWith?: (p: Promise<unknown>) => void;
  waitUntil: (p: Promise<unknown>) => void;
}) => void;

interface SwStubOptions {
  /** Return an HTTP 500 for these pathnames (every attempt). */
  failUrls?: Set<string>;
  /** Throw (network down) for these pathnames, or for all when '*'. */
  throwUrls?: Set<string>;
  /** Fail the first N attempts for a pathname, then succeed. */
  transientFailures?: Map<string, number>;
}

/**
 * Execute the generated SW source against an in-memory Cache Storage
 * and a fault-injecting fetch stub, and capture its handlers.
 */
function loadServiceWorker(assets: string[], options: SwStubOptions = {}) {
  const handlers = new Map<string, SwHandler>();
  const skipWaiting = vi.fn(async () => {});
  const claim = vi.fn(async () => {});
  const store = new Map<string, unknown>();
  const attempts = new Map<string, number>();
  const state = { offline: false };
  const failUrls = options.failUrls ?? new Set<string>();
  const throwUrls = options.throwUrls ?? new Set<string>();
  const transient = new Map(options.transientFailures ?? []);
  const keyOf = (req: unknown): string => {
    const raw = typeof req === 'string' ? req : (req as { url: string }).url;
    return raw.startsWith('http') ? new URL(raw).pathname : raw.split('?')[0];
  };
  const addAll = vi.fn(async (urls: string[]) => {
    // Atomic like the real Cache.addAll: any failure stores nothing.
    for (const url of urls) {
      if (failUrls.has(url) || throwUrls.has(url)) throw new Error('addAll failed');
    }
    for (const url of urls) store.set(url, { precacheUrl: url });
  });
  const cache = {
    addAll,
    match: async (req: unknown) => store.get(keyOf(req)),
    put: async (req: unknown, res: unknown) => { store.set(keyOf(req), res); },
    delete: async (req: unknown) => store.delete(keyOf(req)),
    keys: async () => [...store.keys()].map((url) => ({ url })),
  };
  const cacheDelete = vi.fn(async (key: string) => { void key; return true; });
  const currentCache = precacheCacheName(assets);
  const selfStub = {
    addEventListener: (type: string, handler: SwHandler) =>
      handlers.set(type, handler),
    skipWaiting,
    clients: { claim },
    location: { origin: 'https://example.test' },
  };
  const cachesStub = {
    open: vi.fn(async () => cache),
    keys: vi.fn(async () => [
      'psw-shell-old', currentCache, 'psw-audio-v1', 'psw-fonts-v1', 'unrelated',
    ]),
    delete: cacheDelete,
  };
  const fetchStub = vi.fn(async (input: unknown) => {
    const pathname = keyOf(input);
    attempts.set(pathname, (attempts.get(pathname) ?? 0) + 1);
    if (state.offline || throwUrls.has('*') || throwUrls.has(pathname)) {
      throw new TypeError('network down');
    }
    const left = transient.get(pathname) ?? 0;
    if (left > 0) {
      transient.set(pathname, left - 1);
      return { ok: false, status: 503, type: 'basic', clone() { return this; } };
    }
    if (failUrls.has(pathname)) {
      return { ok: false, status: 500, type: 'basic', clone() { return this; } };
    }
    return {
      ok: true, status: 200, type: 'basic', precacheUrl: pathname,
      headers: { has: () => false },
      clone() { return this; },
      // #542 validation reads crisis bodies before caching/serving.
      text: async () => pathname === '/crisis.html'
        ? '<html data-standalone-crisis="1"><a href="tel:999">999</a></html>'
        : pathname === '/crisis.js'
          ? '/* psw_data_saver */ document.documentElement.dataset.lang = "en";'
          : '',
    };
  });
  // Immediate timers: retry backoff and the navigation timeout must not
  // slow the suite; the delays themselves are asserted from the source.
  const fakeSetTimeout = (fn: () => void) => { fn(); return 0; };
  const run = new Function(
    'self', 'caches', 'fetch', 'setTimeout', buildServiceWorkerSource(assets),
  );
  run(selfStub, cachesStub, fetchStub, fakeSetTimeout);
  const dispatch = async (type: string, data?: { type?: string }) => {
    const handler = handlers.get(type);
    if (!handler) throw new Error(`no ${type} handler registered`);
    const waits: Promise<unknown>[] = [];
    handler({ data, waitUntil: (p) => { waits.push(p); } });
    await Promise.all(waits);
  };
  const dispatchFetch = (url: string, mode = 'navigate') => {
    const handler = handlers.get('fetch');
    if (!handler) throw new Error('no fetch handler registered');
    let responded: Promise<unknown> | undefined;
    const waits: Promise<unknown>[] = [];
    handler({
      request: {
        method: 'GET', url, mode,
        headers: { has: () => false },
      },
      respondWith: (p) => { responded = p; },
      waitUntil: (p) => { waits.push(p); },
    });
    return { responded, waits };
  };
  return {
    dispatch, dispatchFetch, skipWaiting, claim, addAll, cacheDelete,
    currentCache, store, attempts, fetchStub, state, failUrls,
  };
}

describe('generated service worker update behaviour', () => {
  const assets = selectPrecacheAssets(bundle);

  it('install precaches PanicMode per-asset and does not skipWaiting', async () => {
    const sw = loadServiceWorker(assets);
    await sw.dispatch('install');
    // Per-asset install (#516): atomic addAll is gone, every asset is
    // fetched and stored individually, behaviour otherwise identical.
    expect(sw.addAll).not.toHaveBeenCalled();
    for (const asset of assets) {
      expect(sw.store.has(asset)).toBe(true);
      expect(sw.attempts.get(asset)).toBe(1);
    }
    expect(sw.store.has('/assets/PanicMode-bbb.js')).toBe(true);
    // #542: crisis page cached only after standalone validation
    // (harness serves the marker body), never an SPA shell.
    expect(sw.store.has('/crisis.html')).toBe(true);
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
    await sw.dispatch('install');
    await sw.dispatch('activate');
    expect(sw.cacheDelete).toHaveBeenCalledTimes(1);
    expect(sw.cacheDelete).toHaveBeenCalledWith('psw-shell-old');
    expect(sw.cacheDelete).not.toHaveBeenCalledWith(sw.currentCache);
    // Self-repair/activate must never delete played audio or fonts.
    expect(sw.cacheDelete).not.toHaveBeenCalledWith('psw-audio-v1');
    expect(sw.cacheDelete).not.toHaveBeenCalledWith('psw-fonts-v1');
    expect(sw.claim).toHaveBeenCalledTimes(1);
    expect(sw.skipWaiting).not.toHaveBeenCalled();
  });
});

describe('resilient precache install (#516)', () => {
  const assets = selectPrecacheAssets(bundle);

  it('splits critical from non-critical, crisis + theme-boot critical', () => {
    const { critical, nonCritical } = splitPrecacheAssets(assets);
    expect(nonCritical.sort()).toEqual(
      ['/favicon.png', '/icon-192.png', '/manifest.webmanifest']);
    for (const url of [
      '/', '/crisis.html', '/crisis.js', '/theme-boot.js',
      '/assets/index-aaa.js', '/assets/PanicMode-bbb.js',
      '/assets/AdaptivePanic-ggg.js', '/assets/PanicCopingCapture-hhh.js',
      '/assets/index-eee.css',
    ]) {
      expect(critical).toContain(url);
    }
    const sw = buildServiceWorkerSource(assets);
    expect(sw).not.toContain('.addAll(');
    expect(sw).toContain('PRECACHE_RETRY_DELAYS_MS = [250, 1000]');
    expect(sw).not.toContain('location.reload');
    // skipWaiting still exists exactly once, behind the message.
    expect(sw.match(/self\.skipWaiting\(\)/g)).toHaveLength(1);
  });

  it('non-critical failure: install succeeds, recorded, offline Calm + 999 reachable', async () => {
    const sw = loadServiceWorker(assets, {
      failUrls: new Set(['/favicon.png', '/icon-192.png']),
    });
    await sw.dispatch('install');
    // Critical shell fully cached despite the forced icon failures —
    // the old atomic addAll would have left no cache at all.
    for (const url of [
      '/', '/crisis.html', '/crisis.js', '/theme-boot.js',
      '/assets/PanicMode-bbb.js', '/assets/index-aaa.js',
    ]) {
      expect(sw.store.has(url)).toBe(true);
    }
    expect(sw.store.has('/favicon.png')).toBe(false);
    // Bounded retry: 1 attempt + 2 retries, then recorded for later.
    expect(sw.attempts.get('/favicon.png')).toBe(3);
    const record = sw.store.get('/__psw_noncritical_retry__') as Response;
    expect(record).toBeTruthy();
    expect(JSON.parse(await record.clone().text()).sort()).toEqual(
      ['/favicon.png', '/icon-192.png']);

    // Offline: Calm space shell and the crisis 999 page still serve
    // from cache; background repair cannot block either navigation.
    sw.state.offline = true;
    const calm = sw.dispatchFetch('https://example.test/?panic=1');
    const calmResponse = await calm.responded as { precacheUrl: string };
    expect(calmResponse.precacheUrl).toBe('/');
    const crisis = sw.dispatchFetch('https://example.test/crisis.html');
    const crisisResponse = await crisis.responded as { precacheUrl: string };
    expect(crisisResponse.precacheUrl).toBe('/crisis.html');
    await Promise.all([...calm.waits, ...crisis.waits]);
    expect(sw.skipWaiting).not.toHaveBeenCalled();
  });

  it('non-critical failures are retried on activation and record clears', async () => {
    const sw = loadServiceWorker(assets, {
      failUrls: new Set(['/favicon.png']),
    });
    await sw.dispatch('install');
    expect(sw.store.has('/favicon.png')).toBe(false);
    sw.failUrls.delete('/favicon.png');
    await sw.dispatch('activate');
    expect(sw.store.has('/favicon.png')).toBe(true);
    expect(sw.store.has('/__psw_noncritical_retry__')).toBe(false);
    expect(sw.claim).toHaveBeenCalledTimes(1);
  });

  it('critical failure after retries fails install loudly', async () => {
    const sw = loadServiceWorker(assets, {
      failUrls: new Set(['/assets/PanicMode-bbb.js']),
    });
    await expect(sw.dispatch('install')).rejects.toThrow(
      /Critical precache failed: \/assets\/PanicMode-bbb\.js/);
    expect(sw.attempts.get('/assets/PanicMode-bbb.js')).toBe(3);
    expect(sw.skipWaiting).not.toHaveBeenCalled();
  });

  it('crisis page failure is critical and fails install', async () => {
    const sw = loadServiceWorker(assets, {
      throwUrls: new Set(['/crisis.html']),
    });
    await expect(sw.dispatch('install')).rejects.toThrow(
      /Critical precache failed: .*\/crisis\.html/);
    expect(sw.attempts.get('/crisis.html')).toBe(3);
  });

  it('transient critical failure succeeds within bounded retries', async () => {
    const sw = loadServiceWorker(assets, {
      transientFailures: new Map([['/assets/PanicMode-bbb.js', 2]]),
    });
    await sw.dispatch('install');
    expect(sw.attempts.get('/assets/PanicMode-bbb.js')).toBe(3);
    expect(sw.store.has('/assets/PanicMode-bbb.js')).toBe(true);
  });

  it('self-repair re-fetches a missing critical asset in the background', async () => {
    const sw = loadServiceWorker(assets);
    await sw.dispatch('install');
    await sw.dispatch('activate');
    // Simulate eviction/partial write after install.
    sw.store.delete('/assets/PanicMode-bbb.js');
    const nav = sw.dispatchFetch('https://example.test/');
    // Navigation is answered without waiting for repair to finish.
    const response = await nav.responded as { precacheUrl: string };
    expect(response.precacheUrl).toBe('/');
    await Promise.all(nav.waits);
    expect(sw.store.has('/assets/PanicMode-bbb.js')).toBe(true);
    expect(sw.skipWaiting).not.toHaveBeenCalled();
    expect(sw.cacheDelete).not.toHaveBeenCalledWith('psw-audio-v1');
    expect(sw.cacheDelete).not.toHaveBeenCalledWith('psw-fonts-v1');
  });
});


describe('crisis page first load: poisoned-cache guard (#542)', () => {
  const assets = selectPrecacheAssets(bundle);
  const standalone =
    '<!doctype html><html data-standalone-crisis="1"><a href="tel:999">999</a>' +
    '<a href="tel:09612119911">09612-119911</a></html>';
  const spaShell =
    '<!doctype html><html><head><title>Panic Support</title></head>' +
    '<body><div id="root"></div><script src="/assets/index-aaa.js"></script></body></html>';
  const html = (body: string) =>
    new Response(body, { status: 200, headers: { 'Content-Type': 'text/html' } });

  function loadCrisisWorker(
    cached: Record<string, string>,
    fetchImpl: (url: string) => Promise<Response>,
  ) {
    const handlers = new Map<string, (e: never) => void>();
    const store = new Map<string, Response>(
      Object.entries(cached).map(([k, v]) => [k, html(v)]),
    );
    const deleted: string[] = [];
    const keyOf = (req: string | { url: string }) =>
      typeof req === 'string' ? req : new URL(req.url).pathname;
    const cache = {
      addAll: vi.fn(async () => {}),
      match: async (req: string | { url: string }) => store.get(keyOf(req))?.clone(),
      put: async (req: string | { url: string }, res: Response) => {
        store.set(keyOf(req), res.clone());
      },
      delete: async (req: string | { url: string }) => {
        deleted.push(keyOf(req));
        return store.delete(keyOf(req));
      },
    };
    const fetchStub = vi.fn(async (input: string) => {
      const response = await fetchImpl(String(input));
      // Same-origin SW fetches are type 'basic'; Node Response is not.
      Object.defineProperty(response, 'type', { value: 'basic' });
      return response;
    });
    const selfStub = {
      addEventListener: (t: string, h: (e: never) => void) => handlers.set(t, h),
      skipWaiting: async () => {}, clients: { claim: async () => {} },
      location: { origin: 'https://example.test' },
    };
    new Function('self', 'caches', 'fetch', buildServiceWorkerSource(assets))(
      selfStub,
      { open: async () => cache, keys: async () => [], delete: async () => true },
      fetchStub,
    );
    const dispatchFetch = (path: string, mode = 'navigate') => {
      let responded: Promise<Response> | undefined;
      const waits: Promise<unknown>[] = [];
      handlers.get('fetch')!({
        request: {
          method: 'GET', url: `https://example.test${path}`, mode,
          headers: { has: () => false },
        },
        respondWith: (p: Promise<Response>) => { responded = p; },
        waitUntil: (p: Promise<unknown>) => { waits.push(p); },
      } as never);
      return { responded: responded!, waits };
    };
    const dispatchInstall = async () => {
      let waited: Promise<unknown> = Promise.resolve();
      handlers.get('install')!({ waitUntil: (p: Promise<unknown>) => { waited = p; } } as never);
      await waited;
    };
    return { dispatchFetch, dispatchInstall, store, deleted, fetchStub, cache };
  }

  it('poisoned cache (SPA shell) is evicted and standalone served on first hit', async () => {
    const sw = loadCrisisWorker(
      { '/crisis.html': spaShell },
      async () => html(standalone),
    );
    const { responded } = sw.dispatchFetch('/crisis.html');
    const text = await (await responded).text();
    expect(text).toContain('data-standalone-crisis');
    expect(text).not.toContain('id="root"');
    expect(sw.deleted).toContain('/crisis.html');
    // Cache repaired with the validated standalone copy.
    expect(await sw.store.get('/crisis.html')!.text()).toContain('tel:999');
  });

  it('valid cached standalone is served even if network answers with the shell', async () => {
    const sw = loadCrisisWorker(
      { '/crisis.html': standalone },
      async () => html(spaShell),
    );
    const { responded, waits } = sw.dispatchFetch('/crisis.html');
    expect(await (await responded).text()).toContain('data-standalone-crisis');
    await Promise.all(waits);
    // Background refresh must not overwrite the good copy with the shell.
    expect(await sw.store.get('/crisis.html')!.text()).toContain('data-standalone-crisis');
  });

  it('shell from network on both attempts yields the numbers fallback, never the SPA', async () => {
    const sw = loadCrisisWorker(
      { '/crisis.html': spaShell },
      async () => html(spaShell),
    );
    const { responded } = sw.dispatchFetch('/crisis.html');
    const text = await (await responded).text();
    expect(text).toContain('href="tel:999"');
    expect(text).toContain('09612-119911');
    expect(text).toContain('কান পেতে রই');
    expect(text).toContain('Daily 3pm–3am (not 24 hours)');
    expect(text).not.toContain('id="root"');
    // Cache-busting retry happened; fallback itself is not cached.
    expect(sw.fetchStub.mock.calls.map((c) => c[0])).toEqual([
      '/crisis.html', '/crisis.html?psw-standalone=1',
    ]);
    expect(sw.store.has('/crisis.html')).toBe(false);
  });

  it('offline with a poisoned cache still shows emergency numbers', async () => {
    const sw = loadCrisisWorker(
      { '/crisis.html': spaShell },
      async () => { throw new Error('offline'); },
    );
    const { responded } = sw.dispatchFetch('/crisis.html');
    const text = await (await responded).text();
    expect(text).toContain('href="tel:999"');
    expect(text).not.toContain('id="root"');
  });

  it('install precaches crisis only when the body is really standalone', async () => {
    const shellFirst = loadCrisisWorker({}, async () => html(spaShell));
    await shellFirst.dispatchInstall();
    expect(shellFirst.store.has('/crisis.html')).toBe(false);

    const good = loadCrisisWorker({}, async () => html(standalone));
    await good.dispatchInstall();
    expect(await good.store.get('/crisis.html')!.text()).toContain('tel:999');
  });

  it('offline navigation with no cached shell serves calm EN/BN fallback (#288)', async () => {
    const sw = loadCrisisWorker({}, async () => { throw new Error('offline'); });
    const { responded } = sw.dispatchFetch('/');
    const response = await responded;
    expect(response.status).toBe(503);
    expect(response.headers.get('Content-Type')).toContain('text/html');
    const text = await response.text();
    expect(text).toContain('data-offline-fallback');
    expect(text).toContain('You are offline');
    expect(text).toContain('আপনি অফলাইনে আছেন');
    expect(text).toContain('psw_language');
    expect(text.match(/href="tel:999"/g)).toHaveLength(1);
    expect(text).toContain('09612-119911');
    expect(text).toContain('Daily 3pm–3am (not 24 hours)');
    expect(text).not.toContain('id="root"');
  });

  it('fallback controls meet the 48px target and expose focus styles', async () => {
    const crisis = loadCrisisWorker(
      { '/crisis.html': spaShell },
      async () => html(spaShell),
    );
    const crisisText = await (await crisis.dispatchFetch('/crisis.html').responded).text();
    expect(crisisText).toContain('min-height:48px');
    expect(crisisText).toContain(':focus-visible');

    const offline = loadCrisisWorker({}, async () => { throw new Error('offline'); });
    const offlineText = await (await offline.dispatchFetch('/').responded).text();
    expect(offlineText).toContain('min-height:48px');
    expect(offlineText).toContain(':focus-visible');
  });

  it('poisoned crisis.js cache is bypassed so the EN/BN toggle works first hit', async () => {
    const script = '/* psw_data_saver */ document.documentElement.dataset.lang = "en";';
    const sw = loadCrisisWorker(
      { '/crisis.js': spaShell },
      async () => new Response(script, { status: 200 }),
    );
    const { responded } = sw.dispatchFetch('/crisis.js', 'no-cors');
    expect(await (await responded).text()).toContain('psw_data_saver');
    expect(sw.deleted).toContain('/crisis.js');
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
    // Learn offline packs (#486): dedicated cache, served before the
    // runtime audio FIFO, old versions dropped on activate, and
    // never precached (explicit download only).
    expect(sw).toContain("const LEARN_CACHE = 'psw-learn-v1'");
    expect(sw.indexOf('caches.open(LEARN_CACHE)')).toBeLessThan(
      sw.indexOf('caches.open(AUDIO_CACHE)'),
    );
    expect(selectPrecacheAssets(bundle).join(' ')).not.toContain('psw-learn');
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
    // Old Learn pack versions are invalidated on activate (#486).
    expect(activateBlock).toContain("k.startsWith('psw-learn-') && k !== LEARN_CACHE");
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
          headers: { has: () => false, get: () => null },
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

describe('CSP-safe theme-boot.js bootstrap', () => {
  const bootSrc = readFileSync(resolve('public/theme-boot.js'), 'utf8');

  function runBoot(opts: {
    storage?: Record<string, string>;
    throwStorage?: boolean;
    prefersDark?: boolean;
  }) {
    const dataset: Record<string, string> = {};
    const root = { dataset, lang: 'en' };
    let metaContent = '#101713';
    const meta = { setAttribute: (k: string, v: string) => { if (k === 'content') metaContent = v; } };
    const doc = {
      documentElement: root,
      querySelector: (sel: string) => (sel === 'meta[name="theme-color"]' ? meta : null),
    };
    const ls = {
      getItem: (key: string) => {
        if (opts.throwStorage) throw new Error('blocked');
        return opts.storage?.[key] ?? null;
      },
    };
    const win = {
      matchMedia: () => ({ matches: Boolean(opts.prefersDark) }),
    };
    new Function('document', 'localStorage', 'window', bootSrc)(doc, ls, win);
    return { theme: dataset.theme, fontSize: dataset.fontSize, lang: root.lang, metaContent };
  }

  it('applies saved theme, fontSize, theme-color, and Bangla lang before paint', () => {
    expect(
      runBoot({
        storage: {
          psw_appearance: JSON.stringify({ theme: 'midnight', fontSize: 'larger' }),
          psw_language: 'bn',
        },
      }),
    ).toEqual({
      theme: 'midnight',
      fontSize: 'larger',
      lang: 'bn',
      metaContent: '#0c1424',
    });
  });

  it('falls back to OS color scheme and ignores invalid/blocked storage without throwing', () => {
    expect(runBoot({ prefersDark: true })).toEqual({
      theme: 'night',
      fontSize: 'normal',
      lang: 'en',
      metaContent: '#101713',
    });
    expect(
      runBoot({ storage: { psw_appearance: '{bad-json' }, prefersDark: false }),
    ).toEqual({
      theme: 'day',
      fontSize: 'normal',
      lang: 'en',
      metaContent: '#f7f8f4',
    });
    expect(runBoot({ throwStorage: true, prefersDark: false })).toEqual({
      theme: 'day',
      fontSize: 'normal',
      lang: 'en',
      metaContent: '#f7f8f4',
    });
  });

  it('is referenced as an external script in index.html (no unsafe-inline needed)', () => {
    const html = readFileSync(resolve('index.html'), 'utf8');
    expect(html).toContain('<script src="/theme-boot.js"></script>');
  });
});

describe('companion SW route (SW spec)', () => {
  it('cache-first /companion/* (no corpus SWR), old companion versions purged on activate, never precached', () => {
    const assets = selectPrecacheAssets(bundle);
    const sw = buildServiceWorkerSource(assets);
    expect(assets.join(' ')).not.toMatch(/companion/i);
    expect(sw).toContain("const COMPANION_CACHE = 'psw-companion-v1';");
    const route = sw.slice(sw.indexOf('/companion/'), sw.indexOf('// On-demand audio'));
    expect(route).toContain('ignoreSearch: true');
    expect(route).toContain('Companion file is not available offline yet.');
    // Cache-first only: no stale-while-revalidate spend, and the
    // companion route never silently populates the pack cache.
    expect(route).not.toContain('stale-while-revalidate online');
    expect(route.match(/cache\.put/g) ?? []).toHaveLength(0);
    const activate = sw.slice(sw.indexOf("'activate'"), sw.indexOf("'fetch'"));
    expect(activate).toContain("k.startsWith('psw-companion-') && k !== COMPANION_CACHE");
  });

  // #559: offline fixed MP3s must answer media Range requests with a
  // real 206 slice. A full 200 reply is tolerated by Chrome but iOS
  // Safari playback/seeking is stricter; these run the generated
  // worker against a cached clip with the network down.
  it('serves 206 range slices of a cached companion MP3 offline', async () => {
    const handlers = new Map<string, (e: never) => void>();
    const clipUrl = 'https://example.test/companion/audio/joya-en-crisis.mp3';
    const store = new Map<string, Response>([[
      clipUrl,
      new Response('0123456789', { headers: { 'Content-Type': 'audio/mpeg' } }),
    ]]);
    const cache = {
      match: async (req: { url: string }) => store.get(req.url)?.clone(),
      put: async () => {},
      delete: async (req: { url: string }) => store.delete(req.url),
      keys: async () => [...store.keys()].map((url) => ({ url })),
      addAll: async () => {},
    };
    const fetchStub = vi.fn(async () => { throw new Error('offline'); });
    const selfStub = {
      addEventListener: (t: string, h: (e: never) => void) => handlers.set(t, h),
      skipWaiting: async () => {}, clients: { claim: async () => {} },
      location: { origin: 'https://example.test' },
    };
    new Function('self', 'caches', 'fetch', buildServiceWorkerSource(selectPrecacheAssets(bundle)))(
      selfStub,
      { open: async () => cache, keys: async () => [], delete: async () => true },
      fetchStub,
    );
    const dispatch = (url: string, range?: string) => {
      let responded: Promise<Response> | undefined;
      handlers.get('fetch')!({
        request: {
          method: 'GET', url, mode: 'cors',
          headers: {
            has: (n: string) => n === 'range' && range !== undefined,
            get: (n: string) => (n === 'range' ? range ?? null : null),
          },
        },
        respondWith: (p: Promise<Response>) => { responded = p; },
        waitUntil: () => {},
      } as never);
      return responded!;
    };

    // Bounded, open-ended (iOS probe bytes=0-1 shape) and suffix ranges.
    const bounded = await dispatch(clipUrl, 'bytes=2-5');
    expect(bounded.status).toBe(206);
    expect(bounded.headers.get('Content-Range')).toBe('bytes 2-5/10');
    expect(bounded.headers.get('Accept-Ranges')).toBe('bytes');
    expect(bounded.headers.get('Content-Length')).toBe('4');
    expect(bounded.headers.get('Content-Type')).toBe('audio/mpeg');
    expect(await bounded.text()).toBe('2345');

    const probe = await dispatch(clipUrl, 'bytes=0-1');
    expect(probe.status).toBe(206);
    expect(await probe.text()).toBe('01');

    const open = await dispatch(clipUrl, 'bytes=8-');
    expect(open.headers.get('Content-Range')).toBe('bytes 8-9/10');
    expect(await open.text()).toBe('89');

    const suffix = await dispatch(clipUrl, 'bytes=-3');
    expect(suffix.headers.get('Content-Range')).toBe('bytes 7-9/10');
    expect(await suffix.text()).toBe('789');

    // End past the body clamps instead of failing playback.
    const clamped = await dispatch(clipUrl, 'bytes=9-999');
    expect(clamped.status).toBe(206);
    expect(await clamped.text()).toBe('9');

    // Unsatisfiable range: honest 416, never a wrong slice.
    const unsatisfiable = await dispatch(clipUrl, 'bytes=99-');
    expect(unsatisfiable.status).toBe(416);
    expect(unsatisfiable.headers.get('Content-Range')).toBe('bytes */10');

    // No range, invalid and multi-range headers: full cached body.
    expect(await (await dispatch(clipUrl)).text()).toBe('0123456789');
    const multi = await dispatch(clipUrl, 'bytes=0-1,3-4');
    expect(multi.status).toBe(200);
    expect(await multi.text()).toBe('0123456789');

    // Nothing above touched the network; an uncached clip offline is
    // the honest 503, so captions/999 remain the fallback.
    expect(fetchStub).not.toHaveBeenCalled();
    const missing = await dispatch('https://example.test/companion/audio/joy-bn-greeting.mp3', 'bytes=0-1');
    expect(missing.status).toBe(503);
  });
});

describe('guided audio SW route range serving (#559)', () => {
  // Guided /audio/*.mp3(.b64) clips are runtime-cached after first
  // play. A media Range request must not bypass the worker to a dead
  // network offline: cached clips answer 206 like companion clips,
  // and an online 206 is never stored as if it were the full clip.
  it('serves 206 slices of a cached guided clip offline, never caches a 206', async () => {
    const handlers = new Map<string, (e: never) => void>();
    const clipUrl = 'https://example.test/audio/bn/techniques/box/01.mp3.b64';
    const store = new Map<string, Response>([[
      clipUrl,
      new Response('0123456789', { headers: { 'Content-Type': 'text/plain' } }),
    ]]);
    const put = vi.fn(async (req: { url: string }, res: Response) => { store.set(req.url, res); });
    const cache = {
      match: async (req: { url: string }) => store.get(req.url)?.clone(),
      put,
      delete: async (req: { url: string }) => store.delete(req.url),
      keys: async () => [...store.keys()].map((url) => ({ url })),
      addAll: async () => {},
    };
    let online = false;
    const fetchStub = vi.fn(async () => {
      if (!online) throw new Error('offline');
      return new Response('01', {
        status: 206,
        headers: { 'Content-Range': 'bytes 0-1/10', 'Content-Type': 'text/plain' },
      });
    });
    const selfStub = {
      addEventListener: (t: string, h: (e: never) => void) => handlers.set(t, h),
      skipWaiting: async () => {}, clients: { claim: async () => {} },
      location: { origin: 'https://example.test' },
    };
    new Function('self', 'caches', 'fetch', buildServiceWorkerSource(selectPrecacheAssets(bundle)))(
      selfStub,
      { open: async () => cache, keys: async () => [], delete: async () => true },
      fetchStub,
    );
    const dispatch = (url: string, range?: string) => {
      let responded: Promise<Response> | undefined;
      const waits: Promise<unknown>[] = [];
      handlers.get('fetch')!({
        request: {
          method: 'GET', url, mode: 'cors',
          headers: {
            has: (n: string) => n === 'range' && range !== undefined,
            get: (n: string) => (n === 'range' ? range ?? null : null),
          },
        },
        respondWith: (p: Promise<Response>) => { responded = p; },
        waitUntil: (p: Promise<unknown>) => { waits.push(p); },
      } as never);
      return { response: responded!, waits };
    };

    const probe = await dispatch(clipUrl, 'bytes=0-1').response;
    expect(probe.status).toBe(206);
    expect(probe.headers.get('Content-Range')).toBe('bytes 0-1/10');
    expect(await probe.text()).toBe('01');
    expect(fetchStub).not.toHaveBeenCalled();

    const suffix = await dispatch(clipUrl, 'bytes=-4').response;
    expect(await suffix.text()).toBe('6789');

    // Uncached + offline: honest 503, captions remain the fallback.
    const missing = await dispatch(
      'https://example.test/audio/bn/techniques/box/02.mp3.b64', 'bytes=0-1',
    ).response;
    expect(missing.status).toBe(503);

    // Uncached + online range: the 206 passes through but is not
    // stored, so a later offline play never gets a 2-byte "clip".
    online = true;
    const fresh = dispatch(
      'https://example.test/audio/bn/techniques/box/03.mp3.b64', 'bytes=0-1',
    );
    expect((await fresh.response).status).toBe(206);
    await Promise.all(fresh.waits);
    expect(put).not.toHaveBeenCalled();
  });
});

describe('companion audio HTTP-cache purge guard (#559 O6)', () => {
  // Purge/delete-all clears Cache Storage only. If a companion clip
  // also lived in the browser HTTP cache (public/max-age hosting
  // header + plain fetch), it would survive purge and still play
  // offline. Every audio answer must be no-store and the network
  // fetch must bypass the HTTP cache; non-audio companion files
  // keep their existing behaviour.
  it('answers cached/range/network/503 audio no-store, fetches no-store', async () => {
    const handlers = new Map<string, (e: never) => void>();
    const clipUrl = 'https://example.test/companion/audio/joya/en/crisis.mp3';
    const corpusUrl = 'https://example.test/companion/corpus.json';
    const publicCc = { 'Cache-Control': 'public, max-age=86400' };
    const store = new Map<string, Response>([
      [clipUrl, new Response('0123456789', {
        headers: { 'Content-Type': 'audio/mpeg', ...publicCc },
      })],
      [corpusUrl, new Response('{}', {
        headers: { 'Content-Type': 'application/json', ...publicCc },
      })],
    ]);
    const cache = {
      match: async (req: { url: string }) => store.get(req.url)?.clone(),
      put: async () => {},
      delete: async (req: { url: string }) => store.delete(req.url),
      keys: async () => [...store.keys()].map((url) => ({ url })),
      addAll: async () => {},
    };
    let offline = false;
    const fetchStub = vi.fn(async () => {
      if (offline) throw new Error('offline');
      return new Response('fresh-clip', {
        headers: { 'Content-Type': 'audio/mpeg', ...publicCc },
      });
    });
    const selfStub = {
      addEventListener: (t: string, h: (e: never) => void) => handlers.set(t, h),
      skipWaiting: async () => {}, clients: { claim: async () => {} },
      location: { origin: 'https://example.test' },
    };
    new Function('self', 'caches', 'fetch', buildServiceWorkerSource(selectPrecacheAssets(bundle)))(
      selfStub,
      { open: async () => cache, keys: async () => [], delete: async () => true },
      fetchStub,
    );
    const dispatch = (url: string, range?: string) => {
      let responded: Promise<Response> | undefined;
      handlers.get('fetch')!({
        request: {
          method: 'GET', url, mode: 'cors',
          headers: {
            has: (n: string) => n === 'range' && range !== undefined,
            get: (n: string) => (n === 'range' ? range ?? null : null),
          },
        },
        respondWith: (p: Promise<Response>) => { responded = p; },
        waitUntil: () => {},
      } as never);
      return responded!;
    };

    // Cached full body and 206 slice: public header overridden.
    const full = await dispatch(clipUrl);
    expect(full.status).toBe(200);
    expect(full.headers.get('Cache-Control')).toBe('no-store');
    expect(await full.text()).toBe('0123456789');
    const slice = await dispatch(clipUrl, 'bytes=2-5');
    expect(slice.status).toBe(206);
    expect(slice.headers.get('Content-Range')).toBe('bytes 2-5/10');
    expect(slice.headers.get('Cache-Control')).toBe('no-store');
    expect(await slice.text()).toBe('2345');
    const unsatisfiable = await dispatch(clipUrl, 'bytes=99-');
    expect(unsatisfiable.status).toBe(416);
    expect(unsatisfiable.headers.get('Cache-Control')).toBe('no-store');
    expect(fetchStub).not.toHaveBeenCalled();

    // Scope: non-audio companion files are served as stored.
    const corpus = await dispatch(corpusUrl);
    expect(corpus.headers.get('Cache-Control')).toBe('public, max-age=86400');

    // Uncached online: fetch bypasses HTTP cache (Range preserved
    // via headers) and the public network answer is re-wrapped.
    const freshUrl = 'https://example.test/companion/audio/joy/bn/greeting.mp3';
    const fresh = await dispatch(freshUrl, 'bytes=0-1');
    expect(fresh.status).toBe(200);
    expect(fresh.headers.get('Cache-Control')).toBe('no-store');
    expect(await fresh.text()).toBe('fresh-clip');
    expect(fetchStub).toHaveBeenCalledTimes(1);
    const [fetchInput, fetchInit] = fetchStub.mock.calls[0] as unknown as [
      string, { cache?: string; credentials?: string },
    ];
    expect(fetchInput).toBe(freshUrl);
    expect(fetchInit.cache).toBe('no-store');
    expect(fetchInit.credentials).toBe('same-origin');

    // Uncached offline (e.g. after purge): honest 503, also
    // no-store, never a surviving HTTP-cached clip.
    offline = true;
    const missing = await dispatch(freshUrl, 'bytes=0-1');
    expect(missing.status).toBe(503);
    expect(missing.headers.get('Cache-Control')).toBe('no-store');
  });
});
