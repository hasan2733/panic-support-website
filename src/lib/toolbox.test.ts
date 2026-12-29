import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import {
  PINNABLE_TOOLS,
  TOOLBOX_MAX,
  TOOLBOX_STORAGE_KEY,
  clearToolboxCache,
  flushToolboxWrites,
  moveTool,
  pinTool,
  readToolbox,
  readToolboxAsync,
  sanitizeToolbox,
  saveToolbox,
  toolboxStorageKey,
  unpinTool,
} from './toolbox';
import {
  clearLocalData,
  exportLocalData,
  importLocalData,
} from './dataStores';

beforeAll(() => installFakeIndexedDb());

describe('toolbox storage', () => {
  beforeEach(() => {
    localStorage.clear();
    clearToolboxCache(null);
    clearToolboxCache('user-a');
    clearToolboxCache('user-b');
  });

  it('starts empty', () => {
    expect(readToolbox()).toEqual([]);
  });

  it('round-trips a saved toolbox in order', () => {
    saveToolbox(['chat', 'notes', 'learn']);
    expect(readToolbox()).toEqual(['chat', 'notes', 'learn']);
  });

  it('ignores broken or unexpected stored values', () => {
    localStorage.setItem(TOOLBOX_STORAGE_KEY, '{not json');
    expect(readToolbox()).toEqual([]);
    localStorage.setItem(TOOLBOX_STORAGE_KEY, JSON.stringify({ chat: true }));
    expect(readToolbox()).toEqual([]);
  });

  it('drops unknown ids, duplicates and anything past the limit', () => {
    expect(sanitizeToolbox(['chat', 'chat', 'nope', 42, null, 'notes'])).toEqual([
      'chat',
      'notes',
    ]);
    expect(sanitizeToolbox([...PINNABLE_TOOLS, ...PINNABLE_TOOLS])).toHaveLength(TOOLBOX_MAX);
    expect(sanitizeToolbox('chat')).toEqual([]);
  });

  it('stores an encrypted envelope, never plain tool ids (#512)', async () => {
    saveToolbox(['chat', 'faith'], 'user-a');
    await flushToolboxWrites('user-a');
    const raw = localStorage.getItem(toolboxStorageKey('user-a'));
    expect(raw).toBeTruthy();
    expect(raw).not.toContain('chat');
    expect(raw).not.toContain('faith');
    expect(JSON.parse(raw as string)).toMatchObject({ v: 1 });
    // Scope isolation: another account / guest sees no pins.
    expect(await readToolboxAsync('user-b')).toEqual([]);
    expect(await readToolboxAsync(null)).toEqual([]);
    clearToolboxCache('user-a');
    expect(await readToolboxAsync('user-a')).toEqual(['chat', 'faith']);
  });

  it('migrates legacy plain JSON in place; corrupt ciphertext is empty (#512)', async () => {
    localStorage.setItem(TOOLBOX_STORAGE_KEY, JSON.stringify(['notes', 'learn']));
    expect(readToolbox()).toEqual(['notes', 'learn']);
    await flushToolboxWrites(null);
    const raw = localStorage.getItem(TOOLBOX_STORAGE_KEY);
    expect(raw).not.toContain('notes');
    clearToolboxCache(null);
    expect(await readToolboxAsync(null)).toEqual(['notes', 'learn']);
    // Corrupt envelope: empty, no clear-text fallback, bytes left alone.
    const corrupt = JSON.stringify({ v: 1, iv: 'AAAA', data: 'AAAA' });
    localStorage.setItem(TOOLBOX_STORAGE_KEY, corrupt);
    clearToolboxCache(null);
    expect(await readToolboxAsync(null)).toEqual([]);
    expect(localStorage.getItem(TOOLBOX_STORAGE_KEY)).toBe(corrupt);
  });

  it('export/import round-trips decrypted; wipe/logout leave no residue (#512)', async () => {
    saveToolbox(['practice', 'chat'], 'user-a');
    await flushToolboxWrites('user-a');
    const local = await exportLocalData('user-a');
    expect(local.toolbox).toEqual(['practice', 'chat']);
    await clearLocalData('user-a', { reason: 'logout' });
    expect(localStorage.getItem(toolboxStorageKey('user-a'))).toBeNull();
    expect(await readToolboxAsync('user-a')).toEqual([]);
    // Old plain backup shape imports into the encrypted store.
    await importLocalData('user-a', { toolbox: ['notes'] });
    expect(await readToolboxAsync('user-a')).toEqual(['notes']);
    expect(localStorage.getItem(toolboxStorageKey('user-a'))).not.toContain('notes');
    await clearLocalData('user-a', { reason: 'wipe' });
    expect(localStorage.getItem(toolboxStorageKey('user-a'))).toBeNull();
  });

  it('never stores the panic or emergency entries', () => {
    expect(sanitizeToolbox(['panic', 'emergency', 'calm', 'reach', 'chat'])).toEqual(['chat']);
  });
});

describe('toolbox editing', () => {
  it('pins at the end and ignores a repeat pin', () => {
    expect(pinTool(['chat'], 'notes')).toEqual(['chat', 'notes']);
    expect(pinTool(['chat'], 'chat')).toEqual(['chat']);
  });

  it('stops at six pinned tools', () => {
    const six = PINNABLE_TOOLS.slice(0, TOOLBOX_MAX);
    expect(pinTool(six, PINNABLE_TOOLS[TOOLBOX_MAX])).toEqual(six);
  });

  it('unpins and keeps the order of the rest', () => {
    expect(unpinTool(['chat', 'notes', 'learn'], 'notes')).toEqual(['chat', 'learn']);
    expect(unpinTool(['chat'], 'learn')).toEqual(['chat']);
  });

  it('moves a tool one place and stops at the ends', () => {
    const ids = ['chat', 'notes', 'learn'] as const;
    expect(moveTool(ids, 'notes', -1)).toEqual(['notes', 'chat', 'learn']);
    expect(moveTool(ids, 'notes', 1)).toEqual(['chat', 'learn', 'notes']);
    expect(moveTool(ids, 'chat', -1)).toEqual([...ids]);
    expect(moveTool(ids, 'learn', 1)).toEqual([...ids]);
    expect(moveTool(ids, 'settings', 1)).toEqual([...ids]);
  });

  it('does not change the list it is given', () => {
    const ids = ['chat', 'notes'] as const;
    pinTool(ids, 'learn');
    unpinTool(ids, 'chat');
    moveTool(ids, 'notes', -1);
    expect(ids).toEqual(['chat', 'notes']);
  });
});
