import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

/** In-memory Firestore stand-in: path -> document data. */
const store = vi.hoisted(() => new Map<string, Record<string, unknown>>());
/** Collection paths whose getDocs should throw permission-denied. */
const failPaths = vi.hoisted(() => new Set<string>());
/** Doc paths whose batch delete commit should throw (wipe atomicity). */
const failBatchPaths = vi.hoisted(() => new Set<string>());

vi.mock('./firestore', () => ({ db: {} }));
vi.mock('./rateLimit', () => ({
  CHAT_WRITE_RULE: {},
  GLOBAL_WRITE_RULE: {},
  WRITE_RULE: {},
  checkRateLimit: () => {},
}));
vi.mock('firebase/firestore', () => {
  const ref = (...segments: string[]) => ({ path: segments.join('/') });
  const mergeInto = (
    path: string,
    data: Record<string, unknown>,
    merge?: boolean,
  ) => {
    const next = merge ? { ...(store.get(path) ?? {}) } : {};
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === 'object' && '__deleteField' in (v as object)) {
        delete next[k];
      } else if (
        merge &&
        v &&
        typeof v === 'object' &&
        !Array.isArray(v) &&
        next[k] &&
        typeof next[k] === 'object'
      ) {
        next[k] = { ...(next[k] as object), ...(v as object) };
      } else {
        next[k] = v;
      }
    }
    store.set(path, next);
  };
  return {
    collection: (_db: unknown, ...segments: string[]) => ref(...segments),
    doc: (_db: unknown, ...segments: string[]) =>
      segments.length
        ? ref(...segments)
        : ref(`auto-${Math.random().toString(36).slice(2)}`),
    query: (colRef: unknown) => colRef,
    orderBy: () => ({}),
    getDocs: async (colRef: { path: string }) => {
      if (failPaths.has(colRef.path)) {
        throw Object.assign(new Error('permission-denied'), {
          code: 'firestore/permission-denied',
        });
      }
      const prefix = `${colRef.path}/`;
      const docs = [...store.entries()]
        .filter(
          ([path]) =>
            path.startsWith(prefix) && !path.slice(prefix.length).includes('/'),
        )
        .map(([path, data]) => ({
          id: path.slice(prefix.length),
          ref: { path },
          data: () => ({ ...data }),
        }));
      return { docs };
    },
    getDoc: async (docRef: { path: string }) => ({
      exists: () => store.has(docRef.path),
      data: () => store.get(docRef.path),
    }),
    setDoc: async (
      docRef: { path: string },
      data: Record<string, unknown>,
      opts?: { merge?: boolean },
    ) => mergeInto(docRef.path, data, opts?.merge),
    updateDoc: async (
      docRef: { path: string },
      data: Record<string, unknown>,
    ) => mergeInto(docRef.path, data, true),
    deleteDoc: async (docRef: { path: string }) => {
      store.delete(docRef.path);
    },
    addDoc: async (colRef: { path: string }, data: Record<string, unknown>) => {
      const id = `auto-${store.size}`;
      store.set(`${colRef.path}/${id}`, data);
      return { id };
    },
    writeBatch: () => {
      const ops: (() => void)[] = [];
      const deletePaths: string[] = [];
      return {
        set: (
          docRef: { path: string },
          data: Record<string, unknown>,
          opts?: { merge?: boolean },
        ) => ops.push(() => mergeInto(docRef.path, data, opts?.merge)),
        delete: (docRef: { path: string }) => {
          deletePaths.push(docRef.path);
          ops.push(() => store.delete(docRef.path));
        },
        commit: async () => {
          if (deletePaths.some((path) => failBatchPaths.has(path))) {
            throw new Error('batch commit failed');
          }
          ops.forEach((op) => op());
        },
      };
    },
    deleteField: () => ({ __deleteField: true }),
  };
});

import {
  exportUserDataV2,
  importUserDataV2,
  setUserDoc,
  validateImportData,
  wipeUserData,
} from './db';
import { loadTrustedContacts, saveTrustedContacts } from './trustedContacts';
import {
  loadCustomSupportMessages,
  saveCustomSupportMessages,
} from './supportMessages';
import {
  __resetActiveDataScopeForTests,
  activateDataScope,
} from './dataStores';
import {
  enqueuePendingSync,
  processPendingSync,
  readPendingSync,
} from './checkinStorage';

const seed = (path: string, data: Record<string, unknown>) =>
  store.set(path, data);

describe('export v2 / import / wipe', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    store.clear();
    failBatchPaths.clear();
    failPaths.clear();
    localStorage.clear();
    __resetActiveDataScopeForTests();
  });

  it('export covers Firestore + local stores and redacts the API key', async () => {
    seed('users/user-a/episodes/checkin_2026-12-20', {
      symptoms: [],
      intensity: 8,
      classification: 'yes',
      createdAt: 100,
      source: 'checkin',
      linkedCheckinDate: '2026-12-20',
    });
    seed('users/user-a/settings/openrouter', {
      key: 'secret',
      model: 'm',
      updatedAt: 1,
    });
    localStorage.setItem(
      'psw_drama_triangle_reflections_v1:user-a',
      JSON.stringify([{
        id: 'd1',
        date: '2026-12-20',
        scenarioId: 'family-marks',
        enteredAs: 'victim',
        path: ['victim', 'adult'],
        exited: true,
        trigger: 'marks',
      }]),
    );
    localStorage.setItem('psw_toolbox_user-a', '["chat"]');

    const data = await exportUserDataV2('user-a');
    expect(data.schemaVersion).toBe(2);
    expect(data.firestore.episodes).toHaveLength(1);
    expect(data.episodes).toEqual(data.firestore.episodes); // legacy top-level
    expect(data.local.dramaReflections).toEqual([{
        id: 'd1',
        date: '2026-12-20',
        scenarioId: 'family-marks',
        enteredAs: 'victim',
        path: ['victim', 'adult'],
        exited: true,
        trigger: 'marks',
      }]);
    expect(data.local.toolbox).toEqual(['chat']);
    expect(JSON.stringify(data)).not.toContain('secret');
    expect(JSON.stringify(data)).toContain('[redacted]');
  });

  it('import is idempotent: same backup twice, no duplicates', async () => {
    const backup = {
      schemaVersion: 2,
      exportedAt: 1000,
      firestore: {
        moodLogs: [{ mood: 'calm', createdAt: 100 }],
        episodes: [
          {
            id: 'checkin_2026-12-20',
            symptoms: [],
            intensity: 8,
            classification: 'yes',
            createdAt: 100,
          },
        ],
      },
      local: { toolbox: ['chat'] },
    };
    const first = await importUserDataV2('user-a', backup);
    const sizeAfterFirst = store.size;
    const second = await importUserDataV2('user-a', backup);
    expect(store.size).toBe(sizeAfterFirst);
    expect(first.counts).toEqual({ moodLogs: 1, episodes: 1 });
    expect(second.counts).toEqual({ moodLogs: 1, episodes: 1 });
    expect(localStorage.getItem('psw_toolbox_user-a')).not.toContain('chat'); // encrypted (#512)
  });

  it('validateImportData rejects malformed rows before any write', () => {
    expect(() =>
      validateImportData({
        episodes: [{ symptoms: 'x', intensity: 99, classification: 'yes' }],
      }),
    ).toThrow();
    expect(store.size).toBe(0);
  });

  it('wipe deletes everything and pre-wipe backup does not resurrect', async () => {
    seed('users/user-a/episodes/e1', {
      symptoms: [],
      intensity: 5,
      classification: 'yes',
      createdAt: 100,
    });
    seed('users/user-a/dailyCheckins/2026-12-20', {
      date: '2026-12-20',
      sleepHours: 7,
      createdAt: 100,
      updatedAt: 100,
    });
    seed('adminUsers/user-a', { uid: 'user-a' });
    localStorage.setItem('psw_toolbox_user-a', '["chat"]');
    const backup = await exportUserDataV2('user-a');

    await wipeUserData('user-a');
    const remaining = [...store.keys()].filter((k) =>
      k.startsWith('users/user-a/'),
    );
    expect(remaining).toEqual(['users/user-a/settings/dataTombstones']);
    expect(store.has('adminUsers/user-a')).toBe(false);
    expect(localStorage.getItem('psw_toolbox_user-a')).toBeNull();

    const result = await importUserDataV2('user-a', backup);
    expect(result.skippedDeleted).toBeGreaterThan(0);
    expect(store.has('users/user-a/episodes/e1')).toBe(false);
    expect(store.has('users/user-a/dailyCheckins/2026-12-20')).toBe(false);

    // Explicit user-confirmed restore is possible.
    const restored = await importUserDataV2('user-a', backup, {
      allowResurrectDeleted: true,
    });
    expect(restored.counts.episodes).toBe(1);
    expect(store.has('users/user-a/episodes/e1')).toBe(true);
  });

  it('wipe failure mid-delete keeps tombstone + local cleared, retry finishes (#380)', async () => {
    seed('users/user-a/episodes/e1', {
      symptoms: [],
      intensity: 5,
      classification: 'yes',
      createdAt: 100,
    });
    localStorage.setItem('psw_toolbox_user-a', '["chat"]');
    const backup = await exportUserDataV2('user-a');

    failBatchPaths.add('users/user-a/episodes/e1');
    await expect(wipeUserData('user-a')).rejects.toThrow();
    // Tombstone was written BEFORE the failed delete, so the
    // pre-wipe backup cannot resurrect e1 even though it remains.
    expect(store.has('users/user-a/settings/dataTombstones')).toBe(true);
    expect(store.has('users/user-a/episodes/e1')).toBe(true);
    expect(localStorage.getItem('psw_toolbox_user-a')).toBeNull();
    const partial = await importUserDataV2('user-a', backup);
    expect(partial.skippedDeleted).toBeGreaterThan(0);

    failBatchPaths.clear();
    await wipeUserData('user-a');
    const remaining = [...store.keys()].filter((k) =>
      k.startsWith('users/user-a/'),
    );
    expect(remaining).toEqual(['users/user-a/settings/dataTombstones']);
  });

  it('wipe clears memory caches: trusted contacts/support do not resurrect', async () => {
    activateDataScope('user-a');
    await saveTrustedContacts('user-a', [
      { id: 'c1', name: 'Mum', phone: '0123456789' },
    ]);
    await saveCustomSupportMessages('user-a', [
      { id: 'm1', label: 'Help', text: 'Please call me' },
    ]);
    expect(store.has('users/user-a/settings/trustedContacts')).toBe(true);

    await wipeUserData('user-a');
    expect(store.has('users/user-a/settings/trustedContacts')).toBe(false);

    await expect(loadTrustedContacts('user-a')).resolves.toEqual([]);
    await expect(loadCustomSupportMessages('user-a')).resolves.toEqual([]);
    // Loading must not re-upload the wiped data.
    expect(store.has('users/user-a/settings/trustedContacts')).toBe(false);
    expect(store.has('users/user-a/settings/supportMessages')).toBe(false);
  });

  it('contacts deleted on another device are not re-uploaded from local cache', async () => {
    await saveTrustedContacts('user-a', [{ id: 'c1', name: 'Mum' }]);
    // Another device wipes: cloud doc disappears, local cache remains.
    store.delete('users/user-a/settings/trustedContacts');
    await expect(loadTrustedContacts('user-a')).resolves.toEqual([]);
    expect(store.has('users/user-a/settings/trustedContacts')).toBe(false);
  });

  it('guest export/import touches local stores only', async () => {
    localStorage.setItem('psw_toolbox', '["notes"]');
    const data = await exportUserDataV2(null);
    expect(data.firestore).toEqual({});
    expect(data.local.toolbox).toEqual(['notes']);
    localStorage.clear();
    const result = await importUserDataV2(null, data);
    expect(result.localStores).toContain('toolbox');
    // Imported pins land encrypted (#512), readable via export.
    expect(localStorage.getItem('psw_toolbox')).not.toContain('notes');
    expect((await exportUserDataV2(null)).local.toolbox).toEqual(['notes']);
    expect(store.size).toBe(0);
  });

  it('round-trips fixed hasOnly docs without stamping createdAt; openrouter skipped', async () => {
    seed('users/user-a/plans/safety-plan', {
      title: 'Plan',
      body: 'breathe',
      updatedAt: 10,
    });
    seed('users/user-a/copingCards/default', {
      title: 'Card',
      steps: 'step',
      updatedAt: 11,
    });
    seed('users/user-a/settings/trustedContacts', {
      contacts: [{ id: 'c1', name: 'Mum' }],
      updatedAt: 12,
    });
    seed('users/user-a/settings/openrouter', {
      key: 'secret',
      model: 'm',
      updatedAt: 13,
    });
    seed('users/user-a/routineItems/r1', {
      id: 'r1',
      name: 'Med',
      type: 'medicine',
      times: ['08:00'],
      createdAt: 100,
      updatedAt: 0,
    });
    const backup = await exportUserDataV2('user-a');
    store.clear();
    localStorage.clear();
    const result = await importUserDataV2('user-a', backup);
    // Exactly the shapes firestore.rules hasOnly(...) allows.
    expect(store.get('users/user-a/plans/safety-plan')).toEqual({
      title: 'Plan',
      body: 'breathe',
      updatedAt: 10,
    });
    expect(store.get('users/user-a/copingCards/default')).toEqual({
      title: 'Card',
      steps: 'step',
      updatedAt: 11,
    });
    expect(store.get('users/user-a/settings/trustedContacts')).toEqual({
      contacts: [{ id: 'c1', name: 'Mum' }],
      updatedAt: 12,
    });
    // Synced key doc never imported (would be rules-denied keyless).
    expect(store.has('users/user-a/settings/openrouter')).toBe(false);
    expect(result.skippedDeleted).toBe(0);
    // routineItems.updatedAt clamped > 0 (rules require it).
    expect(
      (store.get('users/user-a/routineItems/r1')?.updatedAt as number) > 0,
    ).toBe(true);
  });

  it('partial export reports unreadable stores instead of silent success', async () => {
    localStorage.setItem('psw_toolbox_user-a', '{corrupt');
    localStorage.setItem('psw_chat_provider_user-a', 'keyless');
    const data = await exportUserDataV2('user-a');
    expect(data.exportWarnings).toEqual(['toolbox']);
    expect(data.local.toolbox).toBeUndefined();
    expect(data.local.chatProvider).toBe('keyless');
  });

  it('wipe does not resurrect the pending-sync queue via the routine clearer', async () => {
    await enqueuePendingSync('user-a', [
      {
        collection: 'routineItems',
        docId: 'r1',
        kind: 'upsert',
        data: { name: 'Med' },
      },
      {
        collection: 'dailyCheckins',
        docId: '2026-12-20',
        kind: 'upsert',
        data: { date: '2026-12-20' },
      },
    ]);
    expect(localStorage.getItem('psw_pending_sync_user-a')).toBeTruthy();
    await wipeUserData('user-a');
    expect(localStorage.getItem('psw_pending_sync_user-a')).toBeNull();
    expect((await readPendingSync('user-a')).queue).toEqual([]);
    const written: string[] = [];
    await processPendingSync('user-a', async (op) => {
      written.push(op.id);
    });
    expect(written).toEqual([]);
    expect(localStorage.getItem('psw_pending_sync_user-a')).toBeNull();
  });

  it('setUserDoc merge keeps sibling settings fields', async () => {
    await setUserDoc('user-a', 'settings', 'deletedCheckins', {
      dates: { '2026-12-20': 5 },
      updatedAt: 5,
    });
    await setUserDoc('user-a', 'settings', 'deletedCheckins', {
      dates: { '2026-12-21': 6 },
      updatedAt: 6,
    });
    expect(store.get('users/user-a/settings/deletedCheckins')?.dates).toEqual({
      '2026-12-20': 5,
      '2026-12-21': 6,
    });
  });
});

describe('import keep-newer (P0-3)', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    store.clear();
    failPaths.clear();
    localStorage.clear();
    __resetActiveDataScopeForTests();
  });

  it('older backup does not overwrite newer records or resurrect deleted fields', async () => {
    seed('users/user-a/episodes/e1', {
      symptoms: ['x'],
      intensity: 5,
      classification: 'yes',
      context: 'newer edit',
      createdAt: 100,
      updatedAt: 9000,
    });
    seed('users/user-a/dailyCheckins/2026-12-20', {
      date: '2026-12-20',
      sleepHours: 6,
      mood: 4,
      createdAt: 100,
      updatedAt: 9000,
    });
    const result = await importUserDataV2('user-a', {
      schemaVersion: 2,
      exportedAt: 1000,
      firestore: {
        episodes: [
          {
            id: 'e1',
            symptoms: [],
            intensity: 9,
            classification: 'yes',
            context: 'stale',
            linkedCheckinDate: '2026-12-20',
            createdAt: 100,
            updatedAt: 1000,
          },
        ],
        dailyCheckins: [
          {
            id: '2026-12-20',
            date: '2026-12-20',
            sleepHours: 8,
            mood: 9,
            createdAt: 100,
            updatedAt: 1000,
          },
        ],
      },
      local: {},
    });
    expect(result.skippedNewer).toBe(2);
    expect(store.get('users/user-a/episodes/e1')?.context).toBe('newer edit');
    expect(store.get('users/user-a/dailyCheckins/2026-12-20')?.mood).toBe(4);
  });

  it('restore-deleted second pass only writes the skipped subset', async () => {
    seed('users/user-a/episodes/keep', {
      symptoms: [],
      intensity: 5,
      classification: 'yes',
      context: 'edited after first import',
      createdAt: 100,
      updatedAt: 9000,
    });
    seed('users/user-a/settings/dataTombstones', {
      wipedAt: 5000,
      deletedHashes: [],
      updatedAt: 5000,
    });
    // Mark episodes/gone as deleted by the wipe via a real wipe hash:
    // import with allowResurrect + onlyResurrect must skip 'keep'
    // (not deleted) even though the backup copy is older.
    const result = await importUserDataV2(
      'user-a',
      {
        schemaVersion: 2,
        exportedAt: 1000,
        firestore: {
          episodes: [
            {
              id: 'keep',
              symptoms: [],
              intensity: 9,
              classification: 'yes',
              context: 'stale backup',
              createdAt: 100,
              updatedAt: 1000,
            },
          ],
        },
        local: { toolbox: ['chat'] },
      },
      { allowResurrectDeleted: true, onlyResurrectDeleted: true },
    );
    expect(result.counts.episodes).toBe(0);
    // Pre-wipe local section was part of the skipped subset.
    expect(result.localStores).toEqual(['toolbox']);
    expect(store.get('users/user-a/episodes/keep')?.context).toBe(
      'edited after first import',
    );
    expect(localStorage.getItem('psw_toolbox_user-a')).not.toContain('chat'); // encrypted (#512)
  });
  it('export + wipe cover copingFeedback cloud rows and tombstones', async () => {
    seed('users/user-a/copingFeedback/entry-1', {
      id: 'entry-1',
      techniqueId: 'grounding-54321',
      kind: 'technique',
      distressBefore: null,
      distressAfter: null,
      helpful: 'yes',
      source: 'panic-adaptive',
      createdAt: 1000,
      updatedAt: 1000,
    });
    seed('users/user-a/settings/deletedCopingFeedback', {
      ids: { 'entry-0': 900 },
      updatedAt: 900,
    });
    const data = await exportUserDataV2('user-a');
    expect(data.firestore.copingFeedback).toHaveLength(1);
    expect(data.firestore.copingFeedback[0].techniqueId).toBe(
      'grounding-54321',
    );
    await wipeUserData('user-a');
    expect(store.has('users/user-a/copingFeedback/entry-1')).toBe(false);
    expect(store.has('users/user-a/settings/deletedCopingFeedback')).toBe(
      false,
    );
    // Only the wipe generation marker remains.
    expect(store.has('users/user-a/settings/dataTombstones')).toBe(true);
  });

  it('export tolerates pre-publish copingFeedback permission-denied with a warning; wipe does not', async () => {
    seed('users/user-a/episodes/e1', {
      symptoms: [],
      intensity: 5,
      classification: 'no',
      createdAt: 100,
    });
    failPaths.add('users/user-a/copingFeedback');
    const data = await exportUserDataV2('user-a');
    expect(data.firestore.episodes).toHaveLength(1);
    expect(data.firestore.copingFeedback).toEqual([]);
    expect(data.exportWarnings).toContain('copingFeedback');
    // Wipe must fail loudly, never claim success.
    await expect(wipeUserData('user-a')).rejects.toThrow('permission-denied');
  });

  it('import repairs coping rows, strips unknown keys, unions tombstones, skips deleted', async () => {
    seed('users/user-a/settings/deletedCopingFeedback', {
      ids: { gone: 5000, kept: 100 },
      updatedAt: 5000,
    });
    const result = await importUserDataV2('user-a', {
      schemaVersion: 2,
      exportedAt: 6000,
      firestore: {
        copingFeedback: [
          {
            id: 'gone',
            techniqueId: 'box-breathing',
            kind: 'technique',
            distressBefore: 8,
            distressAfter: 5,
            helpful: 'yes',
            source: 'practice',
            createdAt: 1000,
            updatedAt: 1000,
          },
          {
            id: 'kept',
            techniqueId: 'slow-breathing',
            kind: 'technique',
            // distress/helpful/source missing: repaired to null/practice;
            // updatedAt missing: repaired to createdAt; note stripped.
            note: 'free text must not survive',
            createdAt: 2000,
          },
        ],
        settings: [
          {
            id: 'deletedCopingFeedback',
            ids: { gone: 4000, other: 3000 },
            updatedAt: 4000,
          },
        ],
      },
      local: {},
    });
    expect(result.skippedDeleted).toBe(1);
    expect(store.has('users/user-a/copingFeedback/gone')).toBe(false);
    expect(store.get('users/user-a/copingFeedback/kept')).toEqual({
      id: 'kept',
      techniqueId: 'slow-breathing',
      kind: 'technique',
      distressBefore: null,
      distressAfter: null,
      helpful: null,
      source: 'practice',
      createdAt: 2000,
      updatedAt: 2000,
    });
    // Tombstone union: neither side's deletions are cleared.
    expect(
      store.get('users/user-a/settings/deletedCopingFeedback')?.ids,
    ).toEqual({ gone: 5000, kept: 100, other: 3000 });
  });

});
