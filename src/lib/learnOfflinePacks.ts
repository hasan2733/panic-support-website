/**
 * Opt-in offline download packs for Learn books/resources (#486).
 *
 * Design (also in the PR thread):
 * - Storage: Cache Storage, a dedicated `psw-learn-v1` cache — NOT the
 *   runtime audio FIFO (`psw-audio-v1`, capped at 80 entries, would
 *   evict a downloaded book) and NOT the shell precache (nothing is
 *   downloaded without the explicit tap; precache budget unchanged).
 *   Chapter text already ships in the app bundle, so a pack is the
 *   pre-generated Bangla chapter audio (.mp3.b64) for one document.
 * - Versioning: every pack writes a meta entry recording
 *   LEARN_PACK_VERSION + its URL list + real byte total. Bump the
 *   version when audio is regenerated; a stale-version pack is
 *   treated as not downloaded and its entries are removed on check,
 *   and the service worker drops old `psw-learn-*` caches on
 *   activate. Stale audio is never served as current.
 * - Serving: the service worker checks the pack cache first for
 *   /audio/*.mp3.b64, then the existing runtime-cache path — played
 *   clips keep working exactly as before.
 * - Download: stage-then-swap (like the companion pack) so cancel /
 *   failure / quota never destroys a working pack and never leaves a
 *   partial pack claiming to be downloaded. Progress is real bytes.
 */
import { bnLearningAudioSrc } from '../data/bnAudio';
import { LEARN_AUDIO_BYTES } from '../data/learnPackSizes';
import type { ReaderDocument } from '../data/learning';

export const LEARN_PACK_CACHE = 'psw-learn-v1';
export const LEARN_PACK_VERSION = 1;
const STAGING_PREFIX = 'psw-learn-staging-';
const META_PREFIX = '/__psw_learn_pack__/';

export interface LearnPackManifest {
  docId: string;
  urls: string[];
  /** Real total bytes from the generated size table; 0 if unknown. */
  totalBytes: number;
  /** URLs with no recorded size (should not happen; tested). */
  unknownSizeUrls: string[];
}

export interface LearnPackMeta {
  docId: string;
  version: number;
  urls: string[];
  totalBytes: number;
  downloadedAt: string;
}

export type LearnPackState =
  | { status: 'not-downloaded' }
  | { status: 'downloading'; doneBytes: number; totalBytes: number }
  | { status: 'downloaded'; totalBytes: number }
  | { status: 'error'; kind: 'quota' | 'network' | 'cancelled' | 'unsupported' };

/** Pure state machine for the pack UI (start/cancel/fail/remove). */
export function learnPackReducer(
  state: LearnPackState,
  event:
    | { type: 'start'; totalBytes: number }
    | { type: 'progress'; doneBytes: number }
    | { type: 'complete'; totalBytes: number }
    | { type: 'fail'; kind: 'quota' | 'network' | 'unsupported' }
    | { type: 'cancel' }
    | { type: 'remove' }
    | { type: 'sync'; downloadedBytes: number | null },
): LearnPackState {
  switch (event.type) {
    case 'start':
      return state.status === 'downloading'
        ? state
        : { status: 'downloading', doneBytes: 0, totalBytes: event.totalBytes };
    case 'progress':
      return state.status === 'downloading'
        ? { ...state, doneBytes: Math.min(event.doneBytes, state.totalBytes) }
        : state;
    case 'complete':
      return { status: 'downloaded', totalBytes: event.totalBytes };
    case 'fail':
      return { status: 'error', kind: event.kind };
    case 'cancel':
      return state.status === 'downloading'
        ? { status: 'error', kind: 'cancelled' }
        : state;
    case 'remove':
      return { status: 'not-downloaded' };
    case 'sync':
      if (state.status === 'downloading') return state;
      return event.downloadedBytes === null
        ? { status: 'not-downloaded' }
        : { status: 'downloaded', totalBytes: event.downloadedBytes };
    default:
      return state;
  }
}

/**
 * Every pre-generated audio file for a document: section title (00)
 * plus one file per Bangla paragraph — the same URLs LearningAudio
 * requests, so a downloaded pack plays with highlighting in sync.
 */
export function learnPackManifest(
  doc: Pick<ReaderDocument, 'id' | 'sections'>,
  sizes: Record<string, number> = LEARN_AUDIO_BYTES,
): LearnPackManifest {
  const urls: string[] = [];
  for (const section of doc.sections) {
    if (!section.paragraphsBn.length) continue;
    urls.push(bnLearningAudioSrc(doc.id, section.id, -1));
    section.paragraphsBn.forEach((_, i) => {
      urls.push(bnLearningAudioSrc(doc.id, section.id, i));
    });
  }
  const unknownSizeUrls = urls.filter((u) => !(u in sizes));
  const totalBytes = urls.reduce((sum, u) => sum + (sizes[u] ?? 0), 0);
  return { docId: doc.id, urls, totalBytes, unknownSizeUrls };
}

const metaKey = (docId: string) => `${META_PREFIX}${encodeURIComponent(docId)}`;

type CacheStorageLike = Pick<CacheStorage, 'open' | 'delete' | 'keys'>;

const defaultStorage = (): CacheStorageLike | null =>
  typeof caches !== 'undefined' ? caches : null;

export class LearnPackError extends Error {
  kind: 'quota' | 'network' | 'cancelled' | 'unsupported';
  constructor(kind: LearnPackError['kind'], message: string) {
    super(message);
    this.kind = kind;
  }
}

const isQuotaError = (e: unknown): boolean =>
  e instanceof Error &&
  (e.name === 'QuotaExceededError' || /quota/i.test(e.message));

async function readMeta(
  cache: Cache,
  docId: string,
): Promise<LearnPackMeta | null> {
  try {
    const hit = await cache.match(metaKey(docId));
    if (!hit) return null;
    const parsed = JSON.parse(await hit.clone().text()) as LearnPackMeta;
    if (
      parsed.docId !== docId ||
      !Array.isArray(parsed.urls) ||
      typeof parsed.totalBytes !== 'number'
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Downloaded meta for a doc, or null. A stale-version pack is
 * invalidated here (entries + meta removed) so regenerated audio is
 * never served as current; a pack with missing/zero-byte entries
 * (partial eviction) is likewise not "downloaded".
 */
export async function learnPackStatus(
  docId: string,
  storage: CacheStorageLike | null = defaultStorage(),
  version: number = LEARN_PACK_VERSION,
): Promise<LearnPackMeta | null> {
  if (!storage) return null;
  const cache = await storage.open(LEARN_PACK_CACHE);
  const meta = await readMeta(cache, docId);
  if (!meta) return null;
  if (meta.version !== version) {
    await removeLearnPack(docId, storage);
    return null;
  }
  for (const url of meta.urls) {
    const hit = await cache.match(url, { ignoreSearch: true, ignoreVary: true });
    if (!hit || !(await hit.clone().blob()).size) return null;
  }
  return meta;
}

/** Total bytes of every downloaded Learn pack on this device. */
export async function learnPacksTotalBytes(
  storage: CacheStorageLike | null = defaultStorage(),
  version: number = LEARN_PACK_VERSION,
): Promise<number> {
  if (!storage) return 0;
  const cache = await storage.open(LEARN_PACK_CACHE);
  let total = 0;
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    if (!path.startsWith(META_PREFIX)) continue;
    const docId = decodeURIComponent(path.slice(META_PREFIX.length));
    const meta = await learnPackStatus(docId, storage, version);
    if (meta) total += meta.totalBytes;
  }
  return total;
}

export async function removeLearnPack(
  docId: string,
  storage: CacheStorageLike | null = defaultStorage(),
): Promise<void> {
  if (!storage) return;
  const cache = await storage.open(LEARN_PACK_CACHE);
  const meta = await readMeta(cache, docId);
  if (meta) {
    await Promise.all(
      meta.urls.map((url) => cache.delete(url, { ignoreSearch: true })),
    );
  }
  await cache.delete(metaKey(docId));
}

/** Purge every Learn pack version (delete-all-data). */
export async function purgeLearnPackCaches(
  storage: CacheStorageLike | null = defaultStorage(),
): Promise<void> {
  if (!storage) return;
  const names = await storage.keys().catch(() => [LEARN_PACK_CACHE]);
  await Promise.all(
    names
      .filter((n) => n.startsWith('psw-learn-'))
      .map((n) => storage.delete(n).catch(() => false)),
  );
}

export interface DownloadLearnPackOptions {
  storage?: CacheStorageLike | null;
  fetchFn?: typeof fetch;
  signal?: AbortSignal;
  onProgress?: (doneBytes: number, totalBytes: number) => void;
  version?: number;
}

/**
 * Download a pack with real-byte progress. Stages every file first,
 * then swaps into the pack cache and writes meta last — cancel,
 * network failure and quota errors clean the staging cache and leave
 * any previous working pack untouched.
 */
export async function downloadLearnPack(
  manifest: LearnPackManifest,
  options: DownloadLearnPackOptions = {},
): Promise<LearnPackMeta> {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  if (!storage) {
    throw new LearnPackError('unsupported', 'Cache Storage is not available');
  }
  const fetchFn = options.fetchFn ?? fetch;
  const stagingName = `${STAGING_PREFIX}${encodeURIComponent(manifest.docId)}`;
  const staging = await storage.open(stagingName);
  let doneBytes = 0;
  try {
    for (const url of manifest.urls) {
      if (options.signal?.aborted) {
        throw new LearnPackError('cancelled', 'Download cancelled');
      }
      let response: Response;
      try {
        response = await fetchFn(url, { signal: options.signal });
      } catch (e) {
        if (options.signal?.aborted || (e instanceof Error && e.name === 'AbortError')) {
          throw new LearnPackError('cancelled', 'Download cancelled');
        }
        throw new LearnPackError('network', `Could not download ${url}`);
      }
      if (!response.ok) {
        throw new LearnPackError('network', `Download failed (${response.status}) for ${url}`);
      }
      const body = await response.clone().blob();
      if (!body.size) {
        throw new LearnPackError('network', `Empty file for ${url}`);
      }
      try {
        await staging.put(url, response);
      } catch (e) {
        if (isQuotaError(e)) {
          throw new LearnPackError('quota', 'Device storage is full');
        }
        throw e;
      }
      doneBytes += LEARN_AUDIO_BYTES[url] ?? body.size;
      options.onProgress?.(doneBytes, manifest.totalBytes);
    }
    const pack = await storage.open(LEARN_PACK_CACHE);
    try {
      for (const url of manifest.urls) {
        const hit = await staging.match(url, { ignoreSearch: true });
        if (!hit) throw new LearnPackError('network', `Staging miss: ${url}`);
        await pack.put(url, hit.clone());
      }
    } catch (e) {
      if (isQuotaError(e)) {
        throw new LearnPackError('quota', 'Device storage is full');
      }
      throw e;
    }
    const meta: LearnPackMeta = {
      docId: manifest.docId,
      version: options.version ?? LEARN_PACK_VERSION,
      urls: manifest.urls,
      totalBytes: manifest.totalBytes,
      downloadedAt: new Date().toISOString(),
    };
    await pack.put(
      metaKey(manifest.docId),
      new Response(JSON.stringify(meta), {
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    return meta;
  } finally {
    await storage.delete(stagingName).catch(() => undefined);
  }
}

/** Human size, e.g. 0.9 MB / ৯০০ KB handled by the caller's digits. */
export function formatPackBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
