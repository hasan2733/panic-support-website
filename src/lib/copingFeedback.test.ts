import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

// Signed-in writes queue cloud sync; keep Firestore out of this
// store test (sync behaviour itself is covered in copingSync.test).
vi.mock('./db', () => ({
  deleteItem: async () => undefined,
  replaceUserDoc: async () => undefined,
  setUserDoc: async () => undefined,
  listUserDocs: async () => [],
  getUserDoc: async () => null,
}));
import {
  addCopingEntry,
  clearCopingFeedbackCache,
  copingFeedbackStorageKey,
  deleteCopingEntry,
  flushCopingFeedbackWrites,
  legacyAdaptiveFeedbackStorageKey,
  readCopingFeedback,
  readCopingFeedbackAsync,
  readCopingFeedbackStateAsync,
  writeCopingFeedback,
} from './copingFeedback';
import { deriveAdaptiveFeedback } from './adaptivePanic';
import {
  clearLocalData,
  exportLocalData,
  importLocalData,
  validateBackup,
} from './dataStores';

const input = {
  techniqueId: 'box-breathing',
  kind: 'technique' as const,
  distressBefore: 8,
  distressAfter: 5,
  helpful: 'yes' as const,
};

describe('copingFeedback store', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    clearCopingFeedbackCache(null);
    clearCopingFeedbackCache('user-a');
    clearCopingFeedbackCache('user-b');
  });

  it('adds, encrypts at rest, and reads back per scope', async () => {
    const saved = await addCopingEntry(null, input);
    expect(saved?.id).toBeTruthy();
    const raw = localStorage.getItem(copingFeedbackStorageKey(null));
    expect(raw).toBeTruthy();
    expect(raw).not.toContain('box-breathing');
    // Guest entry is not visible in an account scope.
    expect(await readCopingFeedbackAsync('user-a')).toEqual([]);
    clearCopingFeedbackCache(null);
    const entries = await readCopingFeedbackAsync(null);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject(input);
  });

  it('append after hydration does not overwrite stored entries', async () => {
    await addCopingEntry(null, input);
    // Simulate a fresh page load: cache empty, ciphertext on disk.
    clearCopingFeedbackCache(null);
    expect(readCopingFeedback(null).pending).toBe(true);
    await addCopingEntry(null, { ...input, techniqueId: 'five-senses' });
    const entries = await readCopingFeedbackAsync(null);
    expect(entries.map((e) => e.techniqueId).sort()).toEqual([
      'box-breathing',
      'five-senses',
    ]);
  });

  it('deletes one entry', async () => {
    const a = await addCopingEntry(null, input);
    await addCopingEntry(null, { ...input, techniqueId: 'pmr' });
    await deleteCopingEntry(null, a!.id);
    const entries = await readCopingFeedbackAsync(null);
    expect(entries).toHaveLength(1);
    expect(entries[0].techniqueId).toBe('pmr');
  });

  it('rejects invalid input without writing', async () => {
    expect(
      await addCopingEntry(null, { ...input, techniqueId: 'Bad Id!' }),
    ).toBeNull();
    expect(await readCopingFeedbackAsync(null)).toEqual([]);
  });

  it('export/import round-trips and merges by id (newer wins)', async () => {
    const saved = await addCopingEntry('user-a', input);
    const exported = await exportLocalData('user-a');
    const exportedState = exported.copingFeedback as {
      version: number;
      entries: Record<string, unknown>[];
      legacyCounts: Record<string, unknown>;
    };
    expect(exportedState.version).toBe(2);
    expect(exportedState.entries).toHaveLength(1);
    expect(exportedState.legacyCounts).toEqual({});

    // Import into guest scope; re-import is idempotent.
    await importLocalData(null, { copingFeedback: exported.copingFeedback });
    await importLocalData(null, { copingFeedback: exported.copingFeedback });
    expect(await readCopingFeedbackAsync(null)).toHaveLength(1);

    // A newer copy of the same id replaces the older one. A v1
    // bare-array backup value still imports too.
    const newer = {
      ...exportedState.entries[0],
      distressAfter: 2,
      updatedAt: (saved?.updatedAt ?? 0) + 1000,
    };
    await importLocalData(null, { copingFeedback: [newer] });
    const entries = await readCopingFeedbackAsync(null);
    expect(entries).toHaveLength(1);
    expect(entries[0].distressAfter).toBe(2);
  });

  it('validateBackup rejects malformed coping feedback', () => {
    expect(() =>
      validateBackup({
        schemaVersion: 2,
        firestore: {},
        local: {
          copingFeedback: [
            {
              id: 'x',
              techniqueId: 'box-breathing',
              kind: 'technique',
              distressBefore: 99,
              createdAt: 1,
            },
          ],
        },
      }),
    ).toThrow(/copingFeedback/);
  });

  it('wipe clears the scope; logout retains ratings', async () => {
    await addCopingEntry('user-a', input);
    await flushCopingFeedbackWrites('user-a');
    await clearLocalData('user-a', { reason: 'logout' });
    expect(
      localStorage.getItem(copingFeedbackStorageKey('user-a')),
    ).not.toBeNull();
    expect(await readCopingFeedbackAsync('user-a')).toHaveLength(1);

    await clearLocalData('user-a', { reason: 'wipe' });
    expect(localStorage.getItem(copingFeedbackStorageKey('user-a'))).toBeNull();
    clearCopingFeedbackCache('user-a');
    expect(await readCopingFeedbackAsync('user-a')).toEqual([]);
  });

  it('write sanitises rows (no free-text note survives)', async () => {
    writeCopingFeedback(
      [
        {
          id: 'x1',
          techniqueId: 'pmr',
          kind: 'technique',
          distressBefore: 20,
          distressAfter: 4,
          helpful: 'somewhat',
          createdAt: 1000,
          updatedAt: 1000,
          // @ts-expect-error unknown field must be dropped
          note: 'secret note',
        },
      ],
      null,
    );
    await flushCopingFeedbackWrites(null);
    const entries = await readCopingFeedbackAsync(null);
    expect(entries[0].distressBefore).toBe(10);
    expect(entries[0]).not.toHaveProperty('note');
  });

  it('panic-adaptive taps are entries with null distress, encrypted', async () => {
    const saved = await addCopingEntry('user-a', {
      techniqueId: 'grounding-54321',
      kind: 'technique',
      distressBefore: null,
      distressAfter: null,
      helpful: 'yes',
      source: 'panic-adaptive',
    });
    expect(saved).toMatchObject({
      techniqueId: 'grounding-54321',
      distressBefore: null,
      distressAfter: null,
      helpful: 'yes',
      source: 'panic-adaptive',
    });
    const raw = localStorage.getItem(copingFeedbackStorageKey('user-a'));
    expect(raw).not.toContain('grounding-54321');
    // No plain-JSON adaptive store is written any more.
    expect(
      localStorage.getItem(legacyAdaptiveFeedbackStorageKey('user-a')),
    ).toBeNull();
    const state = await readCopingFeedbackStateAsync('user-a');
    expect(deriveAdaptiveFeedback(state.entries, state.legacyCounts)).toEqual({
      'grounding-54321': { helped: 1, notHelped: 0 },
    });
  });

  it('migrates legacy adaptive counts without fabricating entries', async () => {
    localStorage.setItem(
      legacyAdaptiveFeedbackStorageKey('user-a'),
      JSON.stringify({
        'orient-here': { helped: 4, notHelped: 1 },
        'retired-technique': { helped: 2, notHelped: 0 },
      }),
    );
    const state = await readCopingFeedbackStateAsync('user-a');
    expect(state.entries).toEqual([]);
    expect(state.legacyCounts).toEqual({
      'orient-here': { helped: 4, notHelped: 1 },
      'retired-technique': { helped: 2, notHelped: 0 },
    });
    // Plain-JSON key deleted only after the encrypted write landed.
    expect(
      localStorage.getItem(legacyAdaptiveFeedbackStorageKey('user-a')),
    ).toBeNull();
    expect(
      localStorage.getItem(copingFeedbackStorageKey('user-a')),
    ).toBeTruthy();
    // Other scopes see none of it.
    expect(await readCopingFeedbackStateAsync('user-b')).toEqual({
      version: 2,
      entries: [],
      legacyCounts: {},
    });
    // Idempotent across a fresh load: counts unchanged, no entries.
    clearCopingFeedbackCache('user-a');
    const again = await readCopingFeedbackStateAsync('user-a');
    expect(again.entries).toEqual([]);
    expect(again.legacyCounts).toEqual(state.legacyCounts);
    // Export carries the legacy counts; import round-trips them.
    const exported = await exportLocalData('user-a');
    await importLocalData(null, { copingFeedback: exported.copingFeedback });
    await importLocalData(null, { copingFeedback: exported.copingFeedback });
    expect((await readCopingFeedbackStateAsync(null)).legacyCounts).toEqual(
      state.legacyCounts,
    );
  });

  it('migration keeps existing entries and merges counts by max', async () => {
    await addCopingEntry('user-a', input);
    localStorage.setItem(
      legacyAdaptiveFeedbackStorageKey('user-a'),
      JSON.stringify({ 'orient-here': { helped: 1, notHelped: 0 } }),
    );
    clearCopingFeedbackCache('user-a');
    const state = await readCopingFeedbackStateAsync('user-a');
    expect(state.entries).toHaveLength(1);
    expect(state.legacyCounts).toEqual({
      'orient-here': { helped: 1, notHelped: 0 },
    });
    // A later legacy value with smaller counts cannot shrink them.
    localStorage.setItem(
      legacyAdaptiveFeedbackStorageKey('user-a'),
      JSON.stringify({ 'orient-here': { helped: 0, notHelped: 3 } }),
    );
    clearCopingFeedbackCache('user-a');
    const merged = await readCopingFeedbackStateAsync('user-a');
    expect(merged.legacyCounts).toEqual({
      'orient-here': { helped: 1, notHelped: 3 },
    });
  });

  it('corrupt legacy JSON is ignored without wiping entries', async () => {
    await addCopingEntry('user-a', input);
    localStorage.setItem(
      legacyAdaptiveFeedbackStorageKey('user-a'),
      '{not json',
    );
    clearCopingFeedbackCache('user-a');
    const state = await readCopingFeedbackStateAsync('user-a');
    expect(state.entries).toHaveLength(1);
    expect(state.legacyCounts).toEqual({});
  });

  it('imports a pre-unification adaptiveFeedback backup section', async () => {
    const backup = {
      schemaVersion: 2,
      firestore: {},
      local: {
        adaptiveFeedback: { 'colour-hunt': { helped: 5, notHelped: 2 } },
      },
    };
    const validated = validateBackup(backup);
    const applied = await importLocalData('user-a', validated.local);
    expect(applied).toContain('copingFeedback');
    const state = await readCopingFeedbackStateAsync('user-a');
    expect(state.entries).toEqual([]);
    expect(state.legacyCounts).toEqual({
      'colour-hunt': { helped: 5, notHelped: 2 },
    });
    // Re-import is idempotent (max-merge, not sum).
    await importLocalData('user-a', validated.local);
    expect((await readCopingFeedbackStateAsync('user-a')).legacyCounts).toEqual(
      state.legacyCounts,
    );
    // Malformed legacy counts are rejected before anything writes.
    expect(() =>
      validateBackup({
        schemaVersion: 2,
        firestore: {},
        local: { adaptiveFeedback: { 'colour-hunt': { helped: -1 } } },
      }),
    ).toThrow(/adaptiveFeedback/);
  });

  it('wipe/logout clear an unmigrated legacy key for that scope only', async () => {
    localStorage.setItem(
      legacyAdaptiveFeedbackStorageKey('user-a'),
      JSON.stringify({ 'orient-here': { helped: 1, notHelped: 0 } }),
    );
    localStorage.setItem(
      legacyAdaptiveFeedbackStorageKey(null),
      JSON.stringify({ 'orient-here': { helped: 2, notHelped: 0 } }),
    );
    await clearLocalData('user-a', { reason: 'logout' });
    expect(
      localStorage.getItem(legacyAdaptiveFeedbackStorageKey('user-a')),
    ).toBeNull();
    // Guest legacy counts are a different scope: untouched.
    expect(
      localStorage.getItem(legacyAdaptiveFeedbackStorageKey(null)),
    ).not.toBeNull();
  });
});
