/**
 * Build-time PWA precache selection + service-worker generation (held PR
 * #98). Imported only by vite.config.ts; pure functions, unit-tested.
 * Precaches the entry chunk, the lazy PanicMode chunk (so Calm space works
 * offline even if never opened online), their static imports, CSS, and the
 * public shell. AIChat/EmergencyMap/audio are deliberately excluded
 * from the precache: audio is runtime-cached only after the user plays
 * it (see the fetch handler), never downloaded up front.
 */
export interface BundleEntryLike {
  type: string;
  fileName: string;
  facadeModuleId?: string | null;
  isEntry?: boolean;
  imports?: string[];
  dynamicImports?: string[];
  moduleIds?: string[];
  viteMetadata?: { importedCss?: Set<string> | string[] };
}

// Only what the offline shell actually renders. logo.png/icon-512.png
// are byte-identical 512px images shown at 36-80px, so the shell ships
// the small icon-192.png instead; install icons (icon-512, maskable,
// apple-touch) are fetched by the OS/browser at install time and are
// not precached.
// Non-critical shell assets (#516): nice to have offline, but a failed
// favicon/icon/manifest fetch must never abort install and leave the
// user with no offline Calm space. Everything else precached — entry,
// PanicMode + children, shared chunks, shell CSS, '/', the data-saver
// crisis page/script and theme-boot — is critical: if it cannot be
// fetched after bounded retries, install fails loudly instead of
// claiming offline support with a half-broken shell.
export const NON_CRITICAL_PRECACHE = [
  '/favicon.png',
  '/icon-192.png',
  '/manifest.webmanifest',
] as const;

export function splitPrecacheAssets(assets: string[]): {
  critical: string[];
  nonCritical: string[];
} {
  const nonCritical = new Set<string>(NON_CRITICAL_PRECACHE);
  return {
    critical: assets.filter((a) => !nonCritical.has(a)),
    nonCritical: assets.filter((a) => nonCritical.has(a)),
  };
}

export const PUBLIC_SHELL = [
  '/',
  // Data-saver crisis page (#388): standalone text-first HTML+JS,
  // precached so 999/helplines/breathing work offline and on 2G.
  '/crisis.html',
  '/crisis.js',
  '/manifest.webmanifest',
  '/favicon.png',
  '/icon-192.png',
  '/theme-boot.js',
] as const;

export function selectPrecacheAssets(
  bundle: Record<string, BundleEntryLike>,
): string[] {
  const entries = Object.values(bundle);
  const isPanic = (e: BundleEntryLike) =>
    (e.facadeModuleId ?? '').replace(/\\/g, '/').endsWith('/src/components/PanicMode.tsx') ||
    (e.moduleIds ?? []).some((id) =>
      id.replace(/\\/g, '/').endsWith('/src/components/PanicMode.tsx'),
    ) ||
    /(^|\/)PanicMode-[^/]+\.js$/.test(e.fileName);
  // PanicMode lazy-loads AdaptivePanic ("For me now") and
  // PanicCopingCapture; dynamic imports are not in `imports`, so seed
  // them explicitly or offline Calm space blanks on those tools.
  const isPanicChild = (e: BundleEntryLike) =>
    /\/src\/components\/(AdaptivePanic|PanicCopingCapture)\.tsx$/.test(
      (e.facadeModuleId ?? '').replace(/\\/g, '/'),
    ) ||
    /(^|\/)(AdaptivePanic|PanicCopingCapture)-[^/]+\.js$/.test(e.fileName);
  const seeds = entries.filter(
    (e) => e.type === 'chunk' && (e.isEntry || isPanic(e) || isPanicChild(e)),
  );
  if (!seeds.some(isPanic)) {
    throw new Error('PWA precache: PanicMode chunk not found in bundle');
  }
  const picked = new Set<string>();
  const queue = [...seeds];
  while (queue.length) {
    const entry = queue.pop()!;
    if (picked.has(entry.fileName)) continue;
    picked.add(entry.fileName);
    for (const dep of entry.imports ?? []) {
      const depEntry = bundle[dep];
      if (depEntry?.type === 'chunk') queue.push(depEntry);
    }
  }
  // Only CSS the shell/PanicMode chunks actually import. Lazy-screen CSS
  // (Leaflet map, DailyCheckIn) belongs to chunks that are not precached,
  // so precaching it only spends the offline budget; it is runtime-cached
  // if that screen is ever opened online. Fall back to all CSS when the
  // bundler metadata is absent (unit fixtures, older Vite).
  const importedCss = new Set<string>();
  for (const fileName of picked) {
    for (const css of bundle[fileName]?.viteMetadata?.importedCss ?? []) {
      importedCss.add(css);
    }
  }
  for (const e of entries) {
    if (e.type !== 'asset' || !e.fileName.endsWith('.css')) continue;
    if (importedCss.size === 0 || importedCss.has(e.fileName)) {
      picked.add(e.fileName);
    }
  }
  return [...new Set([...PUBLIC_SHELL, ...[...picked].map((f) => `/${f}`)])].sort();
}

export function precacheVersion(assets: string[]): string {
  let hash = 0x811c9dc5;
  for (const ch of assets.join('\n')) {
    hash ^= ch.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

export function precacheCacheName(assets: string[]): string {
  // r2: resilient per-asset install (#516) starts from a clean shell
  // cache instead of reusing a cache written by the old atomic addAll
  // install; the old psw-shell-* cache is dropped on activate.
  return `psw-shell-r2-${precacheVersion(assets)}`;
}

export function buildServiceWorkerSource(assets: string[]): string {
  const cacheName = precacheCacheName(assets);
  const { critical, nonCritical } = splitPrecacheAssets(assets);
  return [
    `const CACHE_NAME = ${JSON.stringify(cacheName)};`,
    `const PRECACHE = ${JSON.stringify(assets)};`,
    `const CRITICAL_PRECACHE = ${JSON.stringify(critical)};`,
    `const NONCRITICAL_PRECACHE = ${JSON.stringify(nonCritical)};`,
    'const PRECACHE_RETRY_DELAYS_MS = [250, 1000];',
    "const NONCRITICAL_RETRY_KEY = '/__psw_noncritical_retry__';",
    "const CACHE_PREFIX = 'psw-shell-';",
    // Played Bangla audio only: public guided content, cached on demand",
    // in its own cache so a shell update never evicts it (activate only",
    // deletes psw-shell-*). Bounded FIFO so it cannot grow without limit.",
    "const AUDIO_CACHE = 'psw-audio-v1';",
    "const AUDIO_CACHE_LIMIT = 80;",
    // Report fonts (public/fonts/*.ttf, ~405 kB for both weights) are
    // runtime-cached cache-first after the report is first opened
    // online, never precached: precaching them would nearly double
    // the first-visit shell download for every user. Own cache so a
    // shell update never evicts them (activate deletes psw-shell-*).
    "const FONT_CACHE = 'psw-fonts-v1';",
    "const NAVIGATION_TIMEOUT_MS = 3500;",
    '',
    'const precacheSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));',
    '',
    '// Per-asset precache with bounded retry (#516): one transient failure',
    '// (even the favicon) must not atomically kill the whole offline shell',
    '// the way cache.addAll did. Same-origin paths only: PRECACHE is built',
    '// from same-origin shell/bundle assets, never cross-origin URLs.',
    'async function precacheOne(cache, url) {',
    '  let lastError;',
    '  for (let attempt = 0; attempt <= PRECACHE_RETRY_DELAYS_MS.length; attempt++) {',
    '    try {',
    "      const response = await fetch(url, { cache: 'reload' });",
    "      if (!response.ok || response.type !== 'basic') {",
    "        throw new Error('Precache failed for ' + url + ': ' + response.status);",
    '      }',
    '      await cache.put(url, response);',
    '      return;',
    '    } catch (error) {',
    '      lastError = error;',
    '      if (attempt < PRECACHE_RETRY_DELAYS_MS.length) {',
    '        await precacheSleep(PRECACHE_RETRY_DELAYS_MS[attempt]);',
    '      }',
    '    }',
    '  }',
    '  throw lastError;',
    '}',
    '',
    'async function recordNoncriticalRetry(cache, failed) {',
    '  try {',
    '    if (failed.length === 0) {',
    '      await cache.delete(NONCRITICAL_RETRY_KEY);',
    '      return;',
    '    }',
    '    await cache.put(NONCRITICAL_RETRY_KEY, new Response(JSON.stringify(failed), {',
    "      headers: { 'Content-Type': 'application/json' },",
    '    }));',
    '  } catch {',
    '    // Recording is best-effort: self-repair also retries any missing',
    '    // non-critical asset, so a failed record never blocks install.',
    '  }',
    '}',
    '',
    'async function readNoncriticalRetry(cache) {',
    '  try {',
    '    const cached = await cache.match(NONCRITICAL_RETRY_KEY);',
    '    if (!cached) return [];',
    "    const copy = typeof cached.clone === 'function' ? cached.clone() : cached;",
    '    const parsed = JSON.parse(await copy.text());',
    '    return Array.isArray(parsed)',
    '      ? parsed.filter((url) => NONCRITICAL_PRECACHE.includes(url))',
    '      : [];',
    '  } catch {',
    '    return [];',
    '  }',
    '}',
    '',
    '// Background self-repair (#516): if a critical asset is missing from',
    '// the shell cache (evicted, partial write) or a non-critical asset is',
    '// missing / was recorded as failed at install, re-fetch it while',
    '// online. One repair runs at a time (later navigations re-check',
    '// after it settles) and only via waitUntil: it never blocks',
    '// navigation or the crisis path, never deletes the audio/font',
    '// caches, and never skipWaiting or reloads the page.',
    'let selfRepairPromise = null;',
    'function scheduleSelfRepair(event) {',
    '  if (!selfRepairPromise) {',
    '    selfRepairPromise = (async () => {',
    '      const cache = await caches.open(CACHE_NAME);',
    '      const recorded = await readNoncriticalRetry(cache);',
    '      const targets = [];',
    '      for (const url of CRITICAL_PRECACHE) {',
    "        if (!(await cache.match(url, { ignoreSearch: true, ignoreVary: true }))) {",
    '          targets.push(url);',
    '        }',
    '      }',
    '      for (const url of NONCRITICAL_PRECACHE) {',
    "        const missing = !(await cache.match(url, { ignoreSearch: true, ignoreVary: true }));",
    '        if ((missing || recorded.includes(url)) && !targets.includes(url)) {',
    '          targets.push(url);',
    '        }',
    '      }',
    '      if (targets.length === 0) return;',
    '      const results = await Promise.allSettled(',
    '        targets.map((url) => precacheOne(cache, url)));',
    '      const stillFailed = targets.filter(',
    "        (url, i) => results[i].status === 'rejected' &&",
    '          NONCRITICAL_PRECACHE.includes(url));',
    '      await recordNoncriticalRetry(cache, stillFailed);',
    '    })().catch(() => {});',
    '    const repair = selfRepairPromise;',
    '    repair.then(() => {',
    '      if (selfRepairPromise === repair) selfRepairPromise = null;',
    '    });',
    '  }',
    '  if (event) event.waitUntil(selfRepairPromise);',
    '}',
    '',
    "self.addEventListener('install', (event) => {",
    '  // Deliberately no skipWaiting here: activating immediately would',
    '  // delete the old cache under pages still running the old shell.',
    '  // This worker waits until the page prompts the user and they accept',
    '  // (SKIP_WAITING below), or until every tab/window has closed.',
    '  event.waitUntil((async () => {',
    '    const cache = await caches.open(CACHE_NAME);',
    '    const criticalResults = await Promise.allSettled(',
    '      CRITICAL_PRECACHE.map((url) => precacheOne(cache, url)));',
    '    const failedCritical = CRITICAL_PRECACHE.filter(',
    "      (url, i) => criticalResults[i].status === 'rejected');",
    '    if (failedCritical.length > 0) {',
    '      // Fail loudly: a half-broken shell must not claim offline',
    '      // support. The previous worker (different cache name) keeps',
    '      // serving its intact shell; this partial cache is cleaned up',
    '      // on the next successful activation.',
    "      throw new Error('Critical precache failed: ' + failedCritical.join(', '));",
    '    }',
    '    const noncriticalResults = await Promise.allSettled(',
    '      NONCRITICAL_PRECACHE.map((url) => precacheOne(cache, url)));',
    '    const failedNoncritical = NONCRITICAL_PRECACHE.filter(',
    "      (url, i) => noncriticalResults[i].status === 'rejected');",
    '    await recordNoncriticalRetry(cache, failedNoncritical);',
    '  })());',
    '});',
    '',
    "self.addEventListener('message', (event) => {",
    '  // Only the update prompt sends this, after the user accepts; the',
    "  // page then reloads once on 'controllerchange'.",
    "  if (event.data && event.data.type === 'SKIP_WAITING') {",
    '    event.waitUntil(self.skipWaiting());',
    '  }',
    '});',
    '',
    "self.addEventListener('activate', (event) => {",
    '  // Activate only runs on first install, after the user accepted the',
    '  // update prompt (reload follows), or with no clients left — so',
    '  // deleting old caches and claiming clients is safe here.',
    '  event.waitUntil(',
    '    caches.keys()',
    '      .then((keys) => Promise.all(',
    '        keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)',
    '          .map((k) => caches.delete(k))))',
    '      .then(() => self.clients.claim()),',
    '  );',
    '  // Retry recorded/missing non-critical assets (and repair any',
    '  // missing critical asset) in the background; never blocks claim.',
    '  scheduleSelfRepair(event);',
    '});',
    '',
    "self.addEventListener('fetch', (event) => {",
    '  const { request } = event;',
    "  if (request.method !== 'GET') return;",
    '  const url = new URL(request.url);',
    '  // Privacy: same-origin GET only. Firestore/Auth/AI/maps are',
    '  // cross-origin and are never intercepted or cached. The only',
    '  // fonts cached are the same-origin report fonts below.',
    '  if (url.origin !== self.location.origin) return;',
    "  if (url.pathname === '/sw.js') return;",
    "  if (request.headers.has('range')) return;",
    '',
    "  if (request.mode === 'navigate') {",
    '    // Background self-repair on ordinary navigations only: never',
    '    // compete for bandwidth with the crisis page itself.',
    "    if (url.pathname !== '/crisis.html') scheduleSelfRepair(event);",
    '    // Data-saver crisis page (#388): precached standalone page.',
    '    // Cache-first so it opens instantly offline/on 2G; refresh its',
    '    // own cache entry in the background. Never let it overwrite',
    "    // the '/' shell entry below.",
    "    if (url.pathname === '/crisis.html') {",
    '      event.respondWith(',
    '        caches.open(CACHE_NAME).then(async (cache) => {',
    "          const cached = await cache.match('/crisis.html', { ignoreSearch: true, ignoreVary: true });",
    '          const network = fetch(request).then((response) => {',
    "            if (response.ok && response.type === 'basic') {",
    '              const copy = response.clone();',
    "              event.waitUntil(cache.put('/crisis.html', copy));",
    '            }',
    '            return response;',
    '          });',
    '          if (cached) {',
    '            event.waitUntil(network.catch(() => {}));',
    '            return cached;',
    '          }',
    '          return network;',
    '        }),',
    '      );',
    '      return;',
    '    }',
    '    const network = fetch(request).then((response) => {',
    "      if (response.ok && response.type === 'basic' &&",
    "          (url.pathname === '/' || url.pathname === '/index.html')) {",
    '        const copy = response.clone();',
    "        event.waitUntil(caches.open(CACHE_NAME).then((c) => c.put('/', copy)));",
    '      }',
    '      return response;',
    '    });',
    '    // Poor connection is not offline: if the network stalls, serve',
    '    // the cached shell (Calm space included) instead of a blank wait.',
    '    // With no cached shell yet, wait for the network as before.',
    '    const shellFromCache = async () => {',
    '      const cache = await caches.open(CACHE_NAME);',
    "      return cache.match('/', { ignoreSearch: true, ignoreVary: true });",
    '    };',
    '    const timed = new Promise((resolve) => {',
    '      setTimeout(() => resolve(shellFromCache()), NAVIGATION_TIMEOUT_MS);',
    '    });',
    '    event.respondWith(',
    '      Promise.race([network, timed])',
    '        .then(async (response) => response || network)',
    '        .catch(async () =>',
    '          (await shellFromCache()) ||',
    "          new Response('You are offline. Reopen Panic Support when you have a connection.',",
    "            { status: 503, headers: { 'Content-Type': 'text/plain' } })),",
    '    );',
    '    return;',
    '  }',
    '',
    '  // On-demand audio: only clips the user actually played, cache-first',
    '  // so a repeated meditation/technique works offline. Never precached,',
    '  // never any user data — these are public same-origin .mp3.b64 files.',
    "  if (/^\\/audio\\//.test(url.pathname) && /\\.mp3(\\.b64)?$/.test(url.pathname)) {",
    '    event.respondWith(',
    '      caches.open(AUDIO_CACHE).then(async (cache) => {',
    '        const cached = await cache.match(request, { ignoreSearch: true, ignoreVary: true });',
    '        if (cached) return cached;',
    '        try {',
    '          const response = await fetch(request);',
    "          if (response.status === 200 && response.type === 'basic') {",
    '            const copy = response.clone();',
    '            event.waitUntil(',
    '              cache.put(request, copy).then(async () => {',
    '                const keys = await cache.keys();',
    '                await Promise.all(',
    '                  keys.slice(0, Math.max(0, keys.length - AUDIO_CACHE_LIMIT))',
    '                    .map((k) => cache.delete(k)));',
    '              }));',
    '          }',
    '          return response;',
    '        } catch {',
    "          return new Response('Audio is not available offline yet. Play it once while online and it will be saved on this device.',",
    "            { status: 503, headers: { 'Content-Type': 'text/plain' } });",
    '        }',
    '      }),',
    '    );',
    '    return;',
    '  }',
    '',
    '  // On-demand report fonts: cache-first so Bangla PDF export keeps',
    '  // the embedded Noto Sans Bengali after the report was opened once',
    '  // online. Never precached (see FONT_CACHE above), no user data.',
    '    if (/^\\/fonts\\/[^/]+\\.ttf$/.test(url.pathname)) {',
    '      event.respondWith(',
    '        caches.open(FONT_CACHE).then(async (cache) => {',
    '          const cached = await cache.match(request, { ignoreSearch: true, ignoreVary: true });',
    '          if (cached) return cached;',
    '          try {',
    '            const response = await fetch(request);',
    "            if (response.status === 200 && response.type === 'basic') {",
    '              const copy = response.clone();',
    '              event.waitUntil(cache.put(request, copy));',
    '            }',
    '            return response;',
    '          } catch {',
    "            return new Response('', { status: 503, statusText: 'Font not available offline yet' });",
    '          }',
    '        }),',
    '      );',
    '      return;',
    '    }',
    '',
    '  const cacheable =',
    '    PRECACHE.includes(url.pathname) ||',
    '    (/^\\/assets\\//.test(url.pathname) && /\\.(js|css|png|svg|ico)$/.test(url.pathname));',
    '  if (!cacheable) return;',
    '',
    '  const network = fetch(request).then((response) => {',
    "    if (response.status === 200 && response.type === 'basic') {",
    '      const copy = response.clone();',
    '      event.waitUntil(caches.open(CACHE_NAME).then((c) => c.put(request, copy)));',
    '    }',
    '    return response;',
    '  });',
    '  event.waitUntil(network.catch(() => {}));',
    '  event.respondWith(',
    '    caches.open(CACHE_NAME)',
    '      .then((cache) => cache.match(request, { ignoreSearch: true, ignoreVary: true }))',
    '      .then((cached) => {',
    '        if (!cached) return network;',
    '        // Entry <script>/<link> carry crossorigin, so the browser',
    '        // CORS-checks the SW response; a cached same-origin response',
    '        // without ACAO is rejected (ERR_FAILED) and the offline',
    '        // shell renders blank. Re-wrap with ACAO for cors requests.',
    "        if (request.mode !== 'cors' ||",
    "            cached.headers.has('Access-Control-Allow-Origin')) {",
    '          return cached;',
    '        }',
    '        const headers = new Headers(cached.headers);',
    "        headers.set('Access-Control-Allow-Origin', '*');",
    '        return new Response(cached.body, {',
    '          status: cached.status,',
    '          statusText: cached.statusText,',
    '          headers,',
    '        });',
    '      }),',
    '  );',
    '});',
    '',
  ].join('\n');
}
