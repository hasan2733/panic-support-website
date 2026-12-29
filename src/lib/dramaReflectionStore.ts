/**
 * Drama Triangle reflection log, AES-GCM encrypted at rest (#377).
 *
 * Same encryptedObjectStore pattern as the journal draft / guest
 * safety plan / calm setup: encrypted envelope under the historical
 * scoped key (`psw_drama_triangle_reflections_v1` guest,
 * `..._v1:<uid>` signed-in), non-extractable device key in
 * IndexedDB, legacy plaintext served immediately and migrated in
 * place on first read. Reads are sync-with-`pending` while
 * decryption lands; callers subscribe and must append through
 * appendDramaReflection (which waits for decryption) so a save can
 * never overwrite the real log with an empty pending read.
 * dataStores registers the `encrypted-drama-reflections` kind so
 * export decrypts (restorable backup JSON, never ciphertext),
 * import re-encrypts, and wipe/logout clear it like before.
 */
import type { DataScope } from './dataStores';
import {
  parseReflections,
  reflectionStorageKey,
  type ReflectionEntry,
} from './dramaTriangle';
import { createEncryptedObjectStore } from './encryptedObjectStore';

const MAX_REFLECTIONS = 200;

const store = createEncryptedObjectStore<ReflectionEntry[]>({
  keyId: 'drama-reflections-aes-gcm',
  storageKey: (scope) => reflectionStorageKey(scope),
  storageKeyPrefix: 'psw_drama_triangle_reflections_v1',
  parse: parseReflections,
  empty: () => [],
  changedEvent: 'psw-drama-reflections-changed',
});

/** Sync read; `pending` while an encrypted log is decrypting. */
export const readDramaReflections = (
  scope: DataScope,
): { entries: ReflectionEntry[]; pending: boolean } => {
  const { value, pending } = store.read(scope);
  return { entries: value, pending };
};

/** Async read that waits for decryption/migration (export/import). */
export const readDramaReflectionsAsync = (
  scope: DataScope,
): Promise<ReflectionEntry[]> => store.readAsync(scope);

/** Append one entry (waits for decryption first; capped, oldest out). */
export async function appendDramaReflection(
  entry: ReflectionEntry,
  scope: DataScope,
): Promise<ReflectionEntry[]> {
  const current = await store.readAsync(scope);
  const next = [...current, entry].slice(-MAX_REFLECTIONS);
  store.write(next, scope);
  return next;
}

/** Replace the log through the encrypted store (import merge). */
export function writeDramaReflections(
  entries: ReflectionEntry[],
  scope: DataScope,
): void {
  store.write(parseReflections(entries).slice(-MAX_REFLECTIONS), scope);
}

/** Delete this scope's log only (storage + memory cache). */
export function clearDramaReflections(scope: DataScope): ReflectionEntry[] {
  store.remove(scope);
  return [];
}

export const flushDramaReflectionWrites = (
  scope: DataScope,
): Promise<void> => store.flush(scope);
export const decryptDramaReflections = (
  raw: string,
): Promise<ReflectionEntry[]> => store.decryptRaw(raw);
export const clearDramaReflectionCache = (scope: DataScope): void =>
  store.clearCache(scope);
export const subscribeDramaReflections = (
  onChange: () => void,
): (() => void) => store.subscribe(onChange);
