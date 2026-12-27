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
