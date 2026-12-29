/**
 * "My toolbox": up to six favourite tools pinned to a row on the Dashboard.
 * Kept on this device only, AES-GCM encrypted at rest (issue #512),
 * scoped per account/guest so pins never leak between accounts on a
 * shared device; pre-encryption plain JSON migrates in place on
 * first read. Calm space (panic) and Reach out
 * (emergency) are not pinnable: they always stay in the main list, so the
 * toolbox can never hide them.
 */

import { getActiveDataScope, scopedKey, type DataScope } from './dataStores';
import { createEncryptedObjectStore } from './encryptedObjectStore';

export const TOOLBOX_STORAGE_KEY = 'psw_toolbox';

/** Account-scoped key; the guest scope keeps the historical key. */
export const toolboxStorageKey = (scope: DataScope = getActiveDataScope()) =>
  scopedKey(TOOLBOX_STORAGE_KEY, scope);
export const TOOLBOX_MAX = 6;

/** Dashboard tools that can be pinned. */
export const PINNABLE_TOOLS = [
  'notes',
  'practice',
  'chat',
  'checkin',
  'faith',
  'episodes',
  'hospitals',
  'learn',
  'settings',
] as const;
export type ToolId = (typeof PINNABLE_TOOLS)[number];

/** Suggested first pins for an empty toolbox. */
export const SUGGESTED_TOOLS: readonly ToolId[] = ['practice', 'chat', 'notes'];

const isToolId = (value: unknown): value is ToolId =>
  typeof value === 'string' &&
  (PINNABLE_TOOLS as readonly string[]).includes(value);

/** Keeps known tool ids once each, in order, up to {@link TOOLBOX_MAX}. */
export function sanitizeToolbox(value: unknown): ToolId[] {
  if (!Array.isArray(value)) return [];
  const out: ToolId[] = [];
  for (const item of value) {
    if (isToolId(item) && !out.includes(item) && out.length < TOOLBOX_MAX)
      out.push(item);
  }
  return out;
}

export const TOOLBOX_CHANGED_EVENT = 'psw-toolbox-changed';

const store = createEncryptedObjectStore<ToolId[]>({
  keyId: 'toolbox-aes-gcm',
  storageKey: toolboxStorageKey,
  storageKeyPrefix: TOOLBOX_STORAGE_KEY,
  parse: sanitizeToolbox,
  empty: () => [],
  changedEvent: TOOLBOX_CHANGED_EVENT,
});

/**
 * Pinned tools; `pending` while an encrypted toolbox is decrypting
 * (pins then read as empty — callers must not save while pending,
 * or the empty read could overwrite the real pins).
 */
export function readToolboxState(
  scope: DataScope = getActiveDataScope(),
): { pinned: ToolId[]; pending: boolean } {
  const { value, pending } = store.read(scope);
  return { pinned: value, pending };
}

export function readToolbox(scope: DataScope = getActiveDataScope()): ToolId[] {
  return readToolboxState(scope).pinned;
}

/** Async read that waits for decryption/migration (export/share). */
export const readToolboxAsync = (
  scope: DataScope = getActiveDataScope(),
): Promise<ToolId[]> => store.readAsync(scope);

export function saveToolbox(
  ids: readonly ToolId[],
  scope: DataScope = getActiveDataScope(),
): void {
  store.write(sanitizeToolbox(ids), scope);
}

export const flushToolboxWrites = (
  scope: DataScope = getActiveDataScope(),
): Promise<void> => store.flush(scope);
export const decryptToolbox = (raw: string): Promise<ToolId[]> =>
  store.decryptRaw(raw);
export const clearToolboxCache = (scope: DataScope): void =>
  store.clearCache(scope);
export const subscribeToolbox = (onChange: () => void): (() => void) =>
  store.subscribe(onChange);

/** Adds a tool at the end. Unchanged if it is already pinned or the toolbox is full. */
export function pinTool(ids: readonly ToolId[], id: ToolId): ToolId[] {
  if (ids.includes(id) || ids.length >= TOOLBOX_MAX) return [...ids];
  return [...ids, id];
}

export function unpinTool(ids: readonly ToolId[], id: ToolId): ToolId[] {
  return ids.filter((x) => x !== id);
}

/** Moves a pinned tool one place earlier (-1) or later (1). Unchanged at the ends. */
export function moveTool(
  ids: readonly ToolId[],
  id: ToolId,
  direction: -1 | 1,
): ToolId[] {
  const from = ids.indexOf(id);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= ids.length) return [...ids];
  const next = [...ids];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}
