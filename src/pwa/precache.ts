/**
 * Build-time PWA precache selection + service-worker generation (held PR
 * #98). Imported only by vite.config.ts; pure functions, unit-tested.
 * Precaches the entry chunk, the lazy PanicMode chunk (so Calm space works
 * offline even if never opened online), their static imports, CSS, and the
 * public shell. AIChat/EmergencyMap/audio are deliberately excluded.
 */
export interface BundleEntryLike {
  type: string;
  fileName: string;
  facadeModuleId?: string | null;
  isEntry?: boolean;
  imports?: string[];
  moduleIds?: string[];
}

export const PUBLIC_SHELL = [
  '/',
  '/manifest.webmanifest',
  '/favicon.png',
  '/logo.png',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png',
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
  // My calm plan (plan/card/rehearsal/insights) is part of the offline
  // pack too, so its chunk is precached alongside PanicMode.
  const isCalmSetup = (e: BundleEntryLike) =>
    (e.facadeModuleId ?? '').replace(/\\/g, '/').endsWith('/src/components/CalmSetup.tsx') ||
    (e.moduleIds ?? []).some((id) =>
      id.replace(/\\/g, '/').endsWith('/src/components/CalmSetup.tsx'),
    ) ||
    /(^|\/)CalmSetup-[^/]+\.js$/.test(e.fileName);
  const seeds = entries.filter(
    (e) => e.type === 'chunk' && (e.isEntry || isPanic(e) || isCalmSetup(e)),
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
  for (const e of entries) {
    if (e.type === 'asset' && e.fileName.endsWith('.css')) picked.add(e.fileName);
  }
  return [...PUBLIC_SHELL, ...[...picked].map((f) => `/${f}`)].sort();
}

export function precacheVersion(assets: string[]): string {
  let hash = 0x811c9dc5;
  for (const ch of assets.join('\n')) {
    hash ^= ch.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

export function buildServiceWorkerSource(assets: string[]): string {
  const cacheName = `psw-shell-${precacheVersion(assets)}`;
  return [
    `const CACHE_NAME = ${JSON.stringify(cacheName)};`,
    `const PRECACHE = ${JSON.stringify(assets)};`,
    "const CACHE_PREFIX = 'psw-shell-';",
    '',
    "self.addEventListener('install', (event) => {",
    '  // Deliberately no skipWaiting here: activating immediately would',
    '  // delete the old cache under pages still running the old shell.',
    '  // This worker waits until the page prompts the user and they accept',
    '  // (SKIP_WAITING below), or until every tab/window has closed.',
    '  event.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(PRECACHE)));',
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
    '});',
    '',
    "self.addEventListener('fetch', (event) => {",
    '  const { request } = event;',
    "  if (request.method !== 'GET') return;",
    '  const url = new URL(request.url);',
    '  // Privacy: same-origin GET only. Firestore/Auth/AI/fonts/maps are',
    '  // cross-origin and are never intercepted or cached.',
    '  if (url.origin !== self.location.origin) return;',
    "  if (url.pathname === '/sw.js') return;",
    "  if (request.headers.has('range')) return;",
    '',
    "  if (request.mode === 'navigate') {",
    '    const network = fetch(request).then((response) => {',
    "      if (response.ok && response.type === 'basic') {",
    '        const copy = response.clone();',
    "        event.waitUntil(caches.open(CACHE_NAME).then((c) => c.put('/', copy)));",
    '      }',
    '      return response;',
    '    });',
    '    event.respondWith(',
    '      network.catch(async () => {',
    '        const cache = await caches.open(CACHE_NAME);',
    "        return (await cache.match('/', { ignoreSearch: true })) ||",
    "          new Response('You are offline. Reopen Panic Support when you have a connection.',",
    "            { status: 503, headers: { 'Content-Type': 'text/plain' } });",
    '      }),',
    '    );',
    '    return;',
    '  }',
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
    '      .then((cache) => cache.match(request, { ignoreSearch: true }))',
    '      .then((cached) => cached || network),',
    '  );',
    '});',
    '',
  ].join('\n');
}
