/**
 * "My toolbox": up to six favourite tools pinned to a row on the Dashboard.
 * Kept in this device's localStorage only, scoped per account/guest
 * so pins never leak between accounts on a shared device. Calm space (panic) and Reach out
 * (emergency) are not pinnable: they always stay in the main list, so the
 * toolbox can never hide them.
 */

import { getActiveDataScope, scopedKey, type DataScope } from './dataStores';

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

export function readToolbox(scope: DataScope = getActiveDataScope()): ToolId[] {
  try {
    const raw = localStorage.getItem(toolboxStorageKey(scope));
    return raw ? sanitizeToolbox(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

export function saveToolbox(
  ids: readonly ToolId[],
  scope: DataScope = getActiveDataScope(),
): void {
  try {
    localStorage.setItem(
      toolboxStorageKey(scope),
      JSON.stringify(sanitizeToolbox(ids)),
    );
  } catch {
    /* storage unavailable: the choice lasts until the page is closed */
  }
}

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
