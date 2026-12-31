/**
 * Explicit-tap offline pack: stage-then-swap so a failed
 * re-download never destroys a working pack, completeness is
 * reconciled over every pack URL (partial eviction is not
 * "downloaded"), and the companion JS chunk travels in the pack
 * cache — the service worker never runtime-caches it into the
 * shell cache.
 */
import { COMPANIONS, type CompanionId } from './companionTypes';

export const OFFLINE_CACHE = 'psw-companion-v1';
const STAGING_CACHE = 'psw-companion-staging';

/** Loaded companion chunk URLs (hashed, discovered at runtime). */
export function companionChunkUrls(
  entries: { name: string }[] = typeof performance !== 'undefined'
    ? performance.getEntriesByType('resource')
    : [],
): string[] {
  const urls = new Set<string>();
  for (const e of entries) {
    try {
      const u = new URL(e.name);
      if (/\/assets\/[^/]*[Cc]ompanion[^/]*\.js$/.test(u.pathname)) {
        urls.add(u.pathname);
      }
    } catch {
      /* ignore */
    }
  }
  return [...urls];
}

export function packUrls(
  choice: CompanionId,
  language: 'en' | 'bn',
  chunkUrls: string[] = companionChunkUrls(),
): string[] {
  const p = COMPANIONS[choice];
  return [
    p.portraits.neutral.replace('.webp', '-480w.webp'),
    p.portraits.concerned.replace('.webp', '-480w.webp'),
    p.fixedAudio[language].greeting,
    p.fixedAudio[language]['panic-guide'],
    p.fixedAudio[language].crisis,
    '/companion/corpus.json',
    ...chunkUrls,
  ];
}

type CacheStorageLike = Pick<CacheStorage, 'open' | 'delete' | 'match'>;

export async function packIsComplete(
  urls: string[],
  storage: CacheStorageLike = caches,
): Promise<boolean> {
  const cache = await storage.open(OFFLINE_CACHE);
  for (const url of urls) {
    // ignoreVary parity with the service-worker companion route, and
    // a zero-byte entry is not "downloaded" (#559): the worker evicts
    // it at fetch time and the clip would 503 offline while the UI
    // claimed the pack was complete.
    const hit = await cache.match(url, { ignoreSearch: true, ignoreVary: true });
    if (!hit || !(await hit.clone().blob()).size) return false;
  }
  return urls.length > 0;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Stage every URL first; only swap into the pack cache on full success. */
export async function downloadPack(
  urls: string[],
  storage: CacheStorageLike = caches,
  fetchFn: FetchLike = (input, init) => fetch(input, init),
): Promise<void> {
  const staging = await storage.open(STAGING_CACHE);
  try {
    // no-store (#559 O6): cache.addAll would read/write the browser
    // HTTP cache, so a clip could survive a later purge/delete-all
    // (which clears Cache Storage only) and still play offline.
    // Fetch bypassing HTTP cache and store a no-store copy, so the
    // explicit pack cache is the only offline copy.
    await Promise.all(
      urls.map(async (url) => {
        const response = await fetchFn(url, {
          cache: 'no-store',
          credentials: 'same-origin',
        });
        if (!response.ok) {
          throw new Error(`pack download failed: ${url} (${response.status})`);
        }
        const headers = new Headers(response.headers);
        headers.set('Cache-Control', 'no-store');
        await staging.put(
          url,
          new Response(response.body, {
            status: response.status,
            statusText: response.statusText,
            headers,
          }),
        );
      }),
    );
    const pack = await storage.open(OFFLINE_CACHE);
    for (const url of urls) {
      const hit = await staging.match(url, { ignoreSearch: true });
      if (!hit) throw new Error(`staging miss: ${url}`);
      await pack.put(url, hit.clone());
    }
    // Drop stale entries from an older pack (other companion/lang).
    const keep = new Set(urls);
    for (const req of await pack.keys()) {
      const path = new URL(req.url).pathname;
      if (!keep.has(path)) await pack.delete(req);
    }
  } finally {
    await storage.delete(STAGING_CACHE).catch(() => undefined);
  }
}

export async function deletePack(
  storage: CacheStorage & CacheStorageLike = caches,
): Promise<void> {
  // Every companion cache version, not just the current name.
  const names = await storage.keys().catch(() => [OFFLINE_CACHE, STAGING_CACHE]);
  await Promise.all(
    names
      .filter((n) => n.startsWith('psw-companion-'))
      .map((n) => storage.delete(n).catch(() => false)),
  );
}
