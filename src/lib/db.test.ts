import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

/** In-memory Firestore stand-in: path -> document data. */
const store = vi.hoisted(() => new Map<string, Record<string, unknown>>());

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
      return {
        set: (
          docRef: { path: string },
          data: Record<string, unknown>,
          opts?: { merge?: boolean },
        ) => ops.push(() => mergeInto(docRef.path, data, opts?.merge)),
        delete: (docRef: { path: string }) =>
          ops.push(() => store.delete(docRef.path)),
        commit: async () => ops.forEach((op) => op()),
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

const seed = (path: string, data: Record<string, unknown>) =>
  store.set(path, data);

describe('export v2 / import / wipe', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    store.clear();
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
      JSON.stringify([{ id: 'd1' }]),
    );
    localStorage.setItem('psw_toolbox_user-a', '["chat"]');

    const data = await exportUserDataV2('user-a');
    expect(data.schemaVersion).toBe(2);
    expect(data.firestore.episodes).toHaveLength(1);
    expect(data.episodes).toEqual(data.firestore.episodes); // legacy top-level
    expect(data.local.dramaReflections).toEqual([{ id: 'd1' }]);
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
    expect(localStorage.getItem('psw_toolbox_user-a')).toBe('["chat"]');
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
    expect(localStorage.getItem('psw_toolbox')).toBe('["notes"]');
    expect(store.size).toBe(0);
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
