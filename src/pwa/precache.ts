/**
 * Build-time PWA precache selection + service-worker generation (held PR
 * #98). Imported only by vite.config.ts; pure functions, unit-tested.
 * Precaches the entry chunk, the lazy PanicMode chunk (so Calm space works
 * offline even if never opened online), the public HelpCentre chunk, their
 * static imports, CSS, and the public shell. AIChat/EmergencyMap/audio are deliberately excluded
 * from the precache: audio is runtime-cached only after the user plays
 * it (see the fetch handler), never downloaded up front. The AI
 * companion (Joya/Joy) is excluded the same way: its lazy chunk and
 * /companion/ assets (avatar images, voice clips, script corpus) load
 * only when the user opens it, so the offline shell never pays for
 * them and Calm space stays instant.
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
    (e.facadeModuleId ?? '')
      .replace(/\\/g, '/')
      .endsWith('/src/components/PanicMode.tsx') ||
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
  const isHelp = (e: BundleEntryLike) =>
    (e.facadeModuleId ?? '').replace(/\\/g, '/').endsWith('/src/components/HelpCentre.tsx') ||
    /(^|\/)HelpCentre-[^/]+\.js$/.test(e.fileName);
  // Companion guard: never seed or traverse into the lazy companion
  // chunk, even if a future static import from the entry/PanicMode
  // would otherwise pull it (and its avatar/voice weight) into the
  // offline shell. Entry points navigate via callback props only.
  const isCompanion = (e: BundleEntryLike) =>
    (e.facadeModuleId ?? '')
      .replace(/\\/g, '/')
      .includes('/src/features/companion/') ||
    (e.moduleIds ?? []).some((id) =>
      id.replace(/\\/g, '/').includes('/src/features/companion/'),
    ) ||
    /(^|\/)[Cc]ompanion[^/]*\.(js|css)$/.test(e.fileName) ||
    /(^|\/)companion\//.test(e.fileName);
  const isCommunity = (e: BundleEntryLike) =>
    (e.facadeModuleId ?? '')
      .replace(/\\/g, '/')
      .includes('/src/features/community/') ||
    (e.moduleIds ?? []).some((id) =>
      id.replace(/\\/g, '/').includes('/src/features/community/'),
    ) ||
    /(^|\/)[Cc]ommunity[^/]*\.(js|css)$/.test(e.fileName) ||
    /(^|\/)community\//.test(e.fileName);
  const seeds = entries.filter(
    (e) =>
      e.type === 'chunk' &&
      !isCompanion(e) &&
      !isCommunity(e) &&
      (e.isEntry || isPanic(e) || isPanicChild(e) || isHelp(e)),
  );
  if (!seeds.some(isPanic)) {
    throw new Error('PWA precache: PanicMode chunk not found in bundle');
  }
  // Loud contamination guard: a shell seed that statically imports
  // (or has merged in) companion or community code is a build error,
  // not a silent skip — both must stay lazy and unprecached.
  const companionFiles = new Set(
    entries.filter(isCompanion).map((e) => e.fileName),
  );
  const communityFiles = new Set(
    entries.filter(isCommunity).map((e) => e.fileName),
  );
  for (const seed of entries.filter(
    (e) => e.type === 'chunk' && (e.isEntry || isPanic(e) || isPanicChild(e) || isHelp(e)),
  )) {
    const merged = (seed.moduleIds ?? []).some((id) =>
      id.replace(/\\/g, '/').includes('/src/features/companion/'),
    );
    const imported = (seed.imports ?? []).some((f) => companionFiles.has(f));
    if (merged || imported) {
      throw new Error(
        `PWA precache: shell chunk ${seed.fileName} statically pulls in companion code; keep the companion lazy`,
      );
    }
    const mergedCommunity = (seed.moduleIds ?? []).some((id) =>
      id.replace(/\\/g, '/').includes('/src/features/community/'),
    );
    const importedCommunity = (seed.imports ?? []).some((f) =>
      communityFiles.has(f),
    );
    if (mergedCommunity || importedCommunity) {
      throw new Error(
        `PWA precache: shell chunk ${seed.fileName} statically pulls in community code; keep community lazy`,
      );
    }
  }
  const picked = new Set<string>();
  const queue = [...seeds];
  while (queue.length) {
    const entry = queue.pop()!;
    if (picked.has(entry.fileName) || isCompanion(entry) || isCommunity(entry))
      continue;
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
    if (isCompanion(e) || isCommunity(e)) continue;
    if (importedCss.size === 0 || importedCss.has(e.fileName)) {
      picked.add(e.fileName);
    }
  }
  return [
    ...new Set([...PUBLIC_SHELL, ...[...picked].map((f) => `/${f}`)]),
  ].sort();
}

export function precacheVersion(assets: string[]): string {
  let hash = 0x811c9dc5;
  for (const ch of assets.join('\n')) {
    hash ^= ch.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

// Bump when the generated worker's behaviour changes in a way that must
// drop previously stored shell caches even if the precache list (and so
// precacheVersion) is unchanged — e.g. a cache entry poisoned with the
// SPA shell under /crisis.html (#542). Activate deletes every other
// psw-shell-* cache, so a new version guarantees a clean shell cache.
export const SERVICE_WORKER_CACHE_VERSION = 'offline-fallback-v3';

// Served by the worker itself if /crisis.html cannot be obtained as the
// standalone page (poisoned cache + shell-from-network, or offline with
// no valid copy): emergency numbers must never depend on the SPA booting.
const CRISIS_FALLBACK_HTML = `<!doctype html><html lang="en" data-standalone-crisis="fallback"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Crisis help — text only · Panic Support</title><style>body{margin:0;background:#101713;color:#eef4ee;font:18px/1.55 system-ui,sans-serif}main{max-width:42rem;margin:0 auto;padding:1rem}a{color:#b7dcb0}.call999{display:block;text-align:center;background:#b91c1c;color:#fff;text-decoration:none;font-size:1.5rem;font-weight:800;padding:1rem;border-radius:1rem;margin:1rem 0}</style></head><body><main><h1>Crisis help — text only</h1><a class="call999" href="tel:999">Call 999 first</a><p><strong>In immediate danger, call 999 first</strong> (free, 24 hours, every day).</p><p><strong>Kaan Pete Roi</strong> — <a href="tel:09612119911">09612-119911</a> · Daily 3pm–3am (not 24 hours) · Your operator may charge its normal call rate</p><p>Breathe in slowly counting 1–2–3–4, then out counting 1–2–3–4–5–6. Repeat.</p><h2 lang="bn">সংকটে সাহায্য — শুধু লেখা</h2><p lang="bn"><strong>সরাসরি বিপদে প্রথমে <a href="tel:999">999</a>-এ কল করুন</strong> (ফ্রি, প্রতিদিন ২৪ ঘণ্টা)।</p><p lang="bn"><strong>কান পেতে রই</strong> — <a href="tel:09612119911">09612-119911</a> · প্রতিদিন বিকেল ৩টা–রাত ৩টা (২৪ ঘণ্টা নয়) · অপারেটরের স্বাভাবিক কল চার্জ প্রযোজ্য হতে পারে</p><p lang="bn">ধীরে শ্বাস নিন ১–২–৩–৪ গুনে, তারপর শ্বাস ছাড়ুন ১–২–৩–৪–৫–৬ গুনে। আবার করুন।</p><p><a href="/">Exit to full app / পুরো অ্যাপে ফিরুন</a></p></main></body></html>`;

// Calm offline fallback (#288): served only when a navigation fails
// AND no cached shell exists yet (first visit offline / cache cleared),
// so the user gets guidance instead of a browser error. English is the
// default; Bangla shows when Settings chose it (psw_language, read by
// the inline script like crisis.js) or via the toggle. Exactly one
// tel:999 button; Kaan hours exact, never free/24-7.
const OFFLINE_FALLBACK_HTML = `<!doctype html><html lang="en" data-offline-fallback="1"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>You are offline · Panic Support</title><style>body{margin:0;background:#101713;color:#eef4ee;font:18px/1.55 system-ui,sans-serif}main{max-width:42rem;margin:0 auto;padding:1rem}a{color:#b7dcb0}.call999{display:block;text-align:center;background:#b91c1c;color:#fff;text-decoration:none;font-size:1.5rem;font-weight:800;padding:1rem;border-radius:1rem;margin:1rem 0}.row{display:flex;gap:.75rem;flex-wrap:wrap;margin:1rem 0}button{min-height:44px;padding:.6rem 1.1rem;border-radius:.8rem;border:1px solid #4b5b4f;background:#1b2620;color:#eef4ee;font:inherit;cursor:pointer}[hidden]{display:none!important}</style></head><body><main><div class="row" role="group" aria-label="Language / ভাষা"><button type="button" id="lang-en" aria-pressed="true">English</button><button type="button" id="lang-bn" aria-pressed="false">বাংলা</button></div><section id="sec-en"><h1>You are offline</h1><p>That is okay. Panic Support could not load yet because this device has no connection and no saved copy. Nothing is wrong with your phone.</p><p>Breathe in slowly counting 1–2–3–4, then out counting 1–2–3–4–5–6. Repeat a few times.</p><p><strong>In immediate danger, call 999 first</strong> (free, 24 hours, every day).</p><p><strong>Kaan Pete Roi</strong> — <a href="tel:09612119911">09612-119911</a> · Daily 3pm–3am (not 24 hours) · Your operator may charge its normal call rate</p></section><section id="sec-bn" lang="bn" hidden><h1>আপনি অফলাইনে আছেন</h1><p>ঠিক আছে। এই ডিভাইসে এখন সংযোগ নেই এবং সংরক্ষিত কপিও নেই, তাই Panic Support এখনো খুলতে পারেনি। আপনার ফোনে কোনো সমস্যা হয়নি।</p><p>ধীরে শ্বাস নিন ১–২–৩–৪ গুনে, তারপর শ্বাস ছাড়ুন ১–২–৩–৪–৫–৬ গুনে। কয়েকবার করুন।</p><p><strong>সরাসরি বিপদে প্রথমে 999-এ কল করুন</strong> (ফ্রি, প্রতিদিন ২৪ ঘণ্টা)।</p><p><strong>কান পেতে রই</strong> — <a href="tel:09612119911">09612-119911</a> · প্রতিদিন বিকেল ৩টা–রাত ৩টা (২৪ ঘণ্টা নয়) · অপারেটরের স্বাভাবিক কল চার্জ প্রযোজ্য হতে পারে</p></section><a class="call999" id="call999" href="tel:999">Call 999 first</a><div class="row"><a href="/" id="retry">Try again</a><a href="/crisis.html" id="crisis-link">Crisis help — text only</a></div><script>(function(){var en=document.getElementById('sec-en'),bn=document.getElementById('sec-bn'),be=document.getElementById('lang-en'),bb=document.getElementById('lang-bn'),call=document.getElementById('call999'),retry=document.getElementById('retry'),link=document.getElementById('crisis-link');function apply(l){var isBn=l==='bn';en.hidden=isBn;bn.hidden=!isBn;be.setAttribute('aria-pressed',String(!isBn));bb.setAttribute('aria-pressed',String(isBn));document.documentElement.lang=isBn?'bn':'en';call.textContent=isBn?'প্রথমে 999-এ কল করুন':'Call 999 first';retry.textContent=isBn?'আবার চেষ্টা করুন':'Try again';link.textContent=isBn?'সংকটে সাহায্য — শুধু লেখা':'Crisis help — text only';try{localStorage.setItem('psw_language',l);}catch(e){}}var saved='en';try{if(localStorage.getItem('psw_language')==='bn')saved='bn';}catch(e){}apply(saved);be.addEventListener('click',function(){apply('en');});bb.addEventListener('click',function(){apply('bn');});})();</script></main></body></html>`;

export function precacheCacheName(assets: string[]): string {
  // r2 (#516 resilient per-asset install) + crisis-standalone version
  // (#542): either change alone must start from a clean shell cache
  // instead of reusing one written by the old atomic/validating-less
  // install; old psw-shell-* caches are dropped on activate.
  return `psw-shell-r2-${SERVICE_WORKER_CACHE_VERSION}-${precacheVersion(assets)}`;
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
    'const AUDIO_CACHE_LIMIT = 80;',
    // Learn offline packs (#486): populated ONLY by the explicit
    // per-book download in Learn. Served cache-first before the
    // runtime audio cache so a downloaded book plays in airplane
    // mode and the 80-entry runtime FIFO can never evict it.
    // Activate drops older psw-learn-* versions (stale audio after
    // regeneration) and any leftover staging cache.
    "const LEARN_CACHE = 'psw-learn-v1';",
    // Report fonts (public/fonts/*.ttf, ~405 kB for both weights) are
    // runtime-cached cache-first after the report is first opened
    // online, never precached: precaching them would nearly double
    // the first-visit shell download for every user. Own cache so a
    // shell update never evicts them (activate deletes psw-shell-*).
    "const FONT_CACHE = 'psw-fonts-v1';",
    // Companion offline pack: populated ONLY by the explicit
    // in-panel download (chosen companion+language). The fetch
    // handler below serves from it cache-first and never adds to
    // it, so merely opening the companion caches nothing. Purged
    // on delete-all/logout/rollback (dataStores.clearLocalData).
    "const COMPANION_CACHE = 'psw-companion-v1';",
    'const NAVIGATION_TIMEOUT_MS = 3500;',
    "const CRISIS_PATH = '/crisis.html';",
    `const CRISIS_FALLBACK_HTML = ${JSON.stringify(CRISIS_FALLBACK_HTML)};`,
    `const OFFLINE_FALLBACK_HTML = ${JSON.stringify(OFFLINE_FALLBACK_HTML)};`,
    '',
    '  // A crisis response is only the standalone page if it carries the',
    '  // standalone marker (or, for copies cached before the marker',
    '  // existed, the distinctive 999 + Kaan Pete Roi tel links). The SPA',
    '  // shell served by the hosting rewrite has none of these, so a',
    '  // shell stored under /crisis.html is detected as poisoned (#542).',
    '  async function isStandaloneCrisis(response) {',
    '    if (!response || !response.ok) return false;',
    '    try {',
    '      const text = await response.clone().text();',
    '      return text.includes(\'href="tel:999"\') &&',
    "        (text.includes('data-standalone-crisis') ||",
    '          text.includes(\'href="tel:09612119911"\'));',
    '    } catch { return false; }',
    '  }',
    '  // Range serving for cached companion media (#559): answer a',
    '  // single-range request with a real 206 slice of the cached body.',
    '  // Returning the full 200 to a Range request works in Chrome but',
    '  // iOS Safari media playback/seeking is stricter and can refuse',
    '  // or stall, which would silence the offline crisis/greeting',
    '  // clips. Invalid or multi-range headers are ignored (full 200,',
    '  // per RFC 9110); an unsatisfiable range gets 416.',
    '  async function rangeResponse(cached, range) {',
    '    const buffer = await cached.clone().arrayBuffer();',
    '    const size = buffer.byteLength;',
    '    const match = /^bytes=(\\d*)-(\\d*)$/.exec(String(range).trim());',
    "    if (!match || (match[1] === '' && match[2] === '')) return cached;",
    '    let start;',
    '    let end;',
    "    if (match[1] === '') {",
    '      const suffix = Number(match[2]);',
    '      if (!suffix) {',
    '        return new Response(null, { status: 416, headers: {',
    "          'Content-Range': 'bytes */' + size, 'Accept-Ranges': 'bytes',",
    '        } });',
    '      }',
    '      start = Math.max(size - suffix, 0);',
    '      end = size - 1;',
    '    } else {',
    '      start = Number(match[1]);',
    "      end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);",
    '    }',
    '    if (start >= size || start > end) {',
    '      return new Response(null, { status: 416, headers: {',
    "        'Content-Range': 'bytes */' + size, 'Accept-Ranges': 'bytes',",
    '      } });',
    '    }',
    '    const headers = {',
    "      'Content-Type': cached.headers.get('Content-Type') || 'application/octet-stream',",
    "      'Accept-Ranges': 'bytes',",
    "      'Content-Range': 'bytes ' + start + '-' + end + '/' + size,",
    "      'Content-Length': String(end - start + 1),",
    '    };',
    '    return new Response(buffer.slice(start, end + 1), { status: 206, headers });',
    '  }',
    '  // Companion audio must never enter the browser HTTP cache',
    '  // (#559 O6): purge/delete-all clears Cache Storage only, so an',
    '  // HTTP-cached clip would survive purge and still play offline.',
    '  // Every companion-audio answer (cached, range slice, network,',
    '  // 503) is re-wrapped no-store; the explicit pack in Cache',
    '  // Storage is the only offline copy.',
    '  function noStore(response) {',
    '    const headers = new Headers(response.headers);',
    "    headers.set('Cache-Control', 'no-store');",
    '    return new Response(response.body, {',
    '      status: response.status,',
    '      statusText: response.statusText,',
    '      headers,',
    '    });',
    '  }',
    '  function crisisFallback() {',
    '    return new Response(CRISIS_FALLBACK_HTML, {',
    '      status: 200,',
    "      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },",
    '    });',
    '  }',
    '  // Fetch the standalone page bypassing HTTP cache; if hosting/CDN',
    '  // still answers with the SPA shell, retry once cache-busted, and',
    '  // only ever cache a validated standalone copy. Any failure yields',
    '  // the numbers fallback, never the shell.',
    '  async function fetchStandaloneCrisis(cache) {',
    "    for (const path of [CRISIS_PATH, CRISIS_PATH + '?psw-standalone=1']) {",
    '      try {',
    "        const response = await fetch(path, { cache: 'reload', credentials: 'same-origin' });",
    '        if (await isStandaloneCrisis(response)) {',
    '          const copy = response.clone();',
    '          await cache.put(CRISIS_PATH, copy).catch(() => {});',
    '          return response;',
    '        }',
    '      } catch { /* try the cache-busted path, then the fallback */ }',
    '    }',
    '    return crisisFallback();',
    '  }',
    '',
    'const precacheSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));',
    '',
    '// Per-asset precache with bounded retry (#516): one transient failure',
    '// (even the favicon) must not atomically kill the whole offline shell',
    '// the way cache.addAll did. Same-origin paths only: PRECACHE is built',
    '// from same-origin shell/bundle assets, never cross-origin URLs.',
    'async function precacheOne(cache, url, allowInvalidCrisis) {',
    '  let lastError;',
    '  for (let attempt = 0; attempt <= PRECACHE_RETRY_DELAYS_MS.length; attempt++) {',
    '    try {',
    "      const response = await fetch(url, { cache: 'reload' });",
    "      if (!response.ok || response.type !== 'basic') {",
    "        throw new Error('Precache failed for ' + url + ': ' + response.status);",
    '      }',
    '      // Never store an SPA shell under a crisis path (#542), at',
    '      // install or during background self-repair.',
    '      if (url === CRISIS_PATH && !(await isStandaloneCrisis(response))) {',
    '        if (allowInvalidCrisis) return;',
    "        const invalid = new Error('Standalone crisis page not served for ' + url);",
    "        invalid.name = 'StandaloneCrisisInvalid';",
    '        throw invalid;',
    '      }',
    "      if (url === '/crisis.js') {",
    '        let scriptOk = false;',
    '        try {',
    '          const text = await response.clone().text();',
    "          scriptOk = text.includes('psw_data_saver') &&",
    "            !text.trimStart().startsWith('<');",
    '        } catch { scriptOk = false; }',
    '        if (!scriptOk) {',
    '          if (allowInvalidCrisis) return;',
    "          const invalid = new Error('Standalone crisis script not served for ' + url);",
    "          invalid.name = 'StandaloneCrisisInvalid';",
    '          throw invalid;',
    '        }',
    '      }',
    '      await cache.put(url, response);',
    '      return;',
    '    } catch (error) {',
    "      if (error && error.name === 'StandaloneCrisisInvalid') throw error;",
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
    '        if (!(await cache.match(url, { ignoreSearch: true, ignoreVary: true }))) {',
    '          targets.push(url);',
    '        }',
    '      }',
    '      for (const url of NONCRITICAL_PRECACHE) {',
    '        const missing = !(await cache.match(url, { ignoreSearch: true, ignoreVary: true }));',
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
    '    // Crisis assets are validated before caching (#542): an SPA-shell',
    '    // body under /crisis.html or /crisis.js is never stored, but does',
    '    // not fail install (fetch handler bypasses/falls back on first',
    '    // hit); a network/HTTP failure after retries is still critical',
    '    // and fails install loudly (#516).',
    '    const criticalResults = await Promise.allSettled(',
    '      CRITICAL_PRECACHE.map((url) => precacheOne(cache, url, true)));',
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
    '        keys.filter((k) =>',
    '          (k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME) ||',
    "          (k.startsWith('psw-companion-') && k !== COMPANION_CACHE) ||",
    "          (k.startsWith('psw-learn-') && k !== LEARN_CACHE))",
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
    '',
    '  // Companion: serve /companion/* cache-first from',
    '  // COMPANION_CACHE (opt-in offline pack). Non-audio is never',
    '  // runtime-cached (opening the companion must not silently',
    '  // store the choice); a companion MP3 the user actually',
    '  // PLAYED is runtime-cached (full 200 only, FIFO cap) so a',
    '  // repeat line is not a fresh download on slow data. It lives',
    '  // in the same purgeable cache: choice-clear / delete-all /',
    '  // logout purge removes played lines with the pack.',
    '  // Before the range bail-out: media range requests get a real',
    '  // 206 slice of the cached body offline (#559), never a full',
    '  // 200 that iOS Safari may reject for playback/seeking.',
    '  if (/^\\/companion\\//.test(url.pathname)) {',
    '    event.respondWith(',
    '      caches.open(COMPANION_CACHE).then(async (cache) => {',
    '        const isAudio = /^\\/companion\\/audio\\//.test(url.pathname) &&',
    '          /\\.mp3(\\.b64)?$/.test(url.pathname);',
    '        let cached = await cache.match(request, { ignoreSearch: true, ignoreVary: true });',
    '        if (cached && !(await cached.clone().blob()).size) {',
    '          await cache.delete(request, { ignoreSearch: true });',
    '          cached = undefined;',
    '        }',
    '        if (cached) {',
    '          // Cache-first only: no stale-while-revalidate, so a',
    '          // low-data user never spends data revalidating the',
    '          // corpus; explicit re-download replaces it.',
    "          const range = request.headers.get('range');",
    '          const served = range ? await rangeResponse(cached, range) : cached;',
    '          return isAudio ? noStore(served) : served;',
    '        }',
    '        try {',
    '          // Audio bypasses the HTTP cache both ways (#559 O6): a',
    '          // no-store fetch never reads or writes it, so purge',
    '          // cannot be undone by a surviving HTTP-cached clip.',
    '          // The Range header rides along for online streaming.',
    '          const response = isAudio',
    '            ? await fetch(request.url, {',
    "                cache: 'no-store',",
    "                credentials: 'same-origin',",
    '                headers: request.headers,',
    '              })',
    '            : await fetch(request);',
    '          if (isAudio && response.status === 200 &&',
    "            (response.headers.get('content-type') || '').startsWith('audio/')) {",
    '            // Full body only: a 206 slice is never stored as the clip.',
    '            const copy = response.clone();',
    '            event.waitUntil(',
    '              cache.put(request, copy).then(async () => {',
    '                const audioKeys = (await cache.keys()).filter((k) =>',
    '                  /\\/companion\\/audio\\//.test(new URL(k.url).pathname));',
    '                await Promise.all(',
    '                  audioKeys.slice(0, Math.max(0, audioKeys.length - 64))',
    '                    .map((k) => cache.delete(k)));',
    '              }).catch(() => {}),',
    '            );',
    '          }',
    '          return isAudio ? noStore(response) : response;',
    '        } catch {',
    "          return new Response('Companion file is not available offline yet.',",
    '            { status: 503, headers: isAudio',
    "              ? { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }",
    "              : { 'Content-Type': 'text/plain' } });",
    '        }',
    '      }),',
    '    );',
    '    return;',
    '  }',
    '',
    '  // On-demand audio: only clips the user actually played, cache-first',
    '  // so a repeated meditation/technique works offline. Before the',
    '  // range bail-out like the companion route (#559): a media Range',
    '  // request for a cached clip gets a real 206 slice offline instead',
    '  // of bypassing the worker to a dead network. Never precached,',
    '  // never any user data — these are public same-origin .mp3.b64 files.',
    '  if (/^\\/audio\\//.test(url.pathname) && /\\.mp3(\\.b64)?$/.test(url.pathname)) {',
    '    event.respondWith(',
    '      (async () => {',
    '        // Downloaded Learn pack first (#486): explicit-download',
    '        // audio must play offline even if the runtime FIFO evicted',
    '        // its copy. A zero-byte pack entry is evicted, never served.',
    '        const learnCache = await caches.open(LEARN_CACHE);',
    '        let packHit = await learnCache.match(request, { ignoreSearch: true, ignoreVary: true });',
    '        if (packHit && packHit.clone().blob && !(await packHit.clone().blob()).size) {',
    '          await learnCache.delete(request, { ignoreSearch: true });',
    '          packHit = undefined;',
    '        }',
    '        if (packHit) {',
    "          const range = request.headers.get('range');",
    '          return range ? rangeResponse(packHit, range) : packHit;',
    '        }',
    '        const cache = await caches.open(AUDIO_CACHE);',
    '        const cached = await cache.match(request, { ignoreSearch: true, ignoreVary: true });',
    '        if (cached) {',
    "          const range = request.headers.get('range');",
    '          return range ? rangeResponse(cached, range) : cached;',
    '        }',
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
    '      })(),',
    '    );',
    '    return;',
    '  }',
    '',
    "  if (request.headers.has('range')) return;",
    '',
    "  if (request.mode === 'navigate') {",
    '    // Background self-repair on ordinary navigations only: never',
    '    // compete for bandwidth with the crisis page itself.',
    "    if (url.pathname !== '/crisis.html') scheduleSelfRepair(event);",
    '    // Data-saver crisis page (#388): precached standalone page.',
    '    // Serve the cached copy only if it really is the standalone',
    '    // page; a poisoned entry (SPA shell stored under this path,',
    '    // #542) is evicted and bypassed, and if the network also',
    '    // answers with the shell the worker serves its own emergency-',
    '    // numbers fallback. First hit must never render the SPA.',
    "    if (url.pathname === CRISIS_PATH || url.pathname === '/crisis') {",
    '      event.respondWith(',
    '        caches.open(CACHE_NAME).then(async (cache) => {',
    '          const cached = await cache.match(CRISIS_PATH, { ignoreSearch: true, ignoreVary: true });',
    '          if (cached && (await isStandaloneCrisis(cached))) {',
    '            // Refresh in the background; only a validated standalone',
    '            // copy may replace the cached one.',
    '            event.waitUntil(fetchStandaloneCrisis(cache).then(() => {}, () => {}));',
    '            return cached;',
    '          }',
    '          if (cached) await cache.delete(CRISIS_PATH);',
    '          return fetchStandaloneCrisis(cache);',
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
    '          new Response(OFFLINE_FALLBACK_HTML, { status: 503, headers: {',
    "            'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',",
    '          } })),',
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
    '  // Crisis script: same poisoning guard as the page — an SPA shell',
    '  // stored under /crisis.js would break the EN/BN toggle on first',
    '  // hit. Serve only a validated script; otherwise fetch bypassing',
    '  // HTTP cache, and fall back to a language-only bootstrap offline.',
    "    if (url.pathname === '/crisis.js') {",
    '      const isCrisisScript = async (response) => {',
    '        if (!response || !response.ok) return false;',
    '        try {',
    '          const text = await response.clone().text();',
    "          return text.includes('psw_data_saver') && !text.trimStart().startsWith('<');",
    '        } catch { return false; }',
    '      };',
    '      const fetchCrisisScript = async (cache) => {',
    '        try {',
    "          const response = await fetch('/crisis.js', { cache: 'reload', credentials: 'same-origin' });",
    '          if (await isCrisisScript(response)) {',
    '            await cache.put(request, response.clone()).catch(() => {});',
    '            return response;',
    '          }',
    '        } catch { /* offline fallback below */ }',
    '        return new Response(',
    `          ${JSON.stringify("try{document.documentElement.dataset.lang=localStorage.getItem('psw_language')==='bn'?'bn':'en'}catch(e){}")},`,
    "          { status: 200, headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' } },",
    '        );',
    '      };',
    '      event.respondWith(',
    '        caches.open(CACHE_NAME).then(async (cache) => {',
    '          const cached = await cache.match(request, { ignoreSearch: true, ignoreVary: true });',
    '          if (cached && (await isCrisisScript(cached))) {',
    '            event.waitUntil(fetchCrisisScript(cache).then(() => {}, () => {}));',
    '            return cached;',
    '          }',
    '          if (cached) await cache.delete(request);',
    '          return fetchCrisisScript(cache);',
    '        }),',
    '      );',
    '      return;',
    '    }',
    '',
    '  // Companion chunk: pack cache only (explicit offline download),',
    '  // never the shell runtime cache — opening the companion must not',
    '  // silently store it. Network otherwise, without caching.',
    '  if (/^\\/assets\\/[^/]*[Cc]ompanion[^/]*\\.js$/.test(url.pathname)) {',
    '    event.respondWith(',
    '      caches.open(COMPANION_CACHE).then(async (cache) => {',
    '        const cached = await cache.match(request, { ignoreSearch: true, ignoreVary: true });',
    '        if (cached) return cached;',
    '        return fetch(request);',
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
