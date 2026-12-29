import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import {
  appendDramaReflection,
  clearDramaReflections,
  flushDramaReflectionWrites,
  readDramaReflections,
  readDramaReflectionsAsync,
} from './dramaReflectionStore';
import {
  REFLECTION_STORAGE_KEY,
  reflectionStorageKey,
  type ReflectionEntry,
} from './dramaTriangle';

const entry = (id: string, trigger = 'secret-trigger'): ReflectionEntry => ({
  id,
  date: '2026-12-24',
  scenarioId: 'family-marks',
  enteredAs: 'victim',
  path: ['victim', 'adult'],
  exited: true,
  trigger,
});

describe('dramaReflectionStore (#377)', () => {
  // jsdom has no IndexedDB; the device key lives there.
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    clearDramaReflections(null);
    clearDramaReflections('uid-a');
  });

  it('stores an encrypted envelope, never the plaintext trigger', async () => {
    await appendDramaReflection(entry('1'), null);
    await flushDramaReflectionWrites(null);
    const raw = localStorage.getItem(REFLECTION_STORAGE_KEY);
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw as string)).toMatchObject({ v: 1 });
    expect(raw).not.toContain('secret-trigger');
    expect(raw).not.toContain('family-marks');
    expect(await readDramaReflectionsAsync(null)).toHaveLength(1);
  });

  it('migrates legacy plaintext in place on first read', async () => {
    localStorage.setItem(
      REFLECTION_STORAGE_KEY,
      JSON.stringify([entry('legacy', 'legacy-trigger')]),
    );
    // Legacy plaintext is served immediately (no empty-log flash)…
    expect(readDramaReflections(null).entries[0]?.trigger).toBe(
      'legacy-trigger',
    );
    await flushDramaReflectionWrites(null);
    // …and re-saved encrypted under the same key.
    const raw = localStorage.getItem(REFLECTION_STORAGE_KEY);
    expect(JSON.parse(raw as string)).toMatchObject({ v: 1 });
    expect(raw).not.toContain('legacy-trigger');
    expect(await readDramaReflectionsAsync(null)).toHaveLength(1);
  });

  it('keeps scopes separate and clears only its own scope', async () => {
    await appendDramaReflection(entry('g'), null);
    await appendDramaReflection(entry('a'), 'uid-a');
    await flushDramaReflectionWrites(null);
    await flushDramaReflectionWrites('uid-a');
    expect(localStorage.getItem(reflectionStorageKey('uid-a'))).toBeTruthy();
    clearDramaReflections('uid-a');
    expect(await readDramaReflectionsAsync('uid-a')).toEqual([]);
    expect(await readDramaReflectionsAsync(null)).toHaveLength(1);
  });
});
