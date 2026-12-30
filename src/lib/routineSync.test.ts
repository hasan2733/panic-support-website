/**
 * Medicine/routine database sync + encrypted local cache.
 * Firestore (lib/db) is mocked with an in-memory users/{uid} tree;
 * the pending-sync queue and AES-GCM cache run for real.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

const cloud = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  fail: false,
  key: (uid: string, col: string, id: string) => `${uid}/${col}/${id}`,
}));

vi.mock('./db', () => ({
  deleteItem: async (uid: string, col: string, id: string) => {
    if (cloud.fail) throw new Error('offline');
    cloud.docs.delete(cloud.key(uid, col, id));
  },
  replaceUserDoc: async (
    uid: string,
    col: string,
    id: string,
    data: Record<string, unknown>,
  ) => {
    if (cloud.fail) throw new Error('offline');
    cloud.docs.set(cloud.key(uid, col, id), { ...data });
  },
  setUserDoc: async (
    uid: string,
    col: string,
    id: string,
    data: Record<string, unknown>,
  ) => {
    if (cloud.fail) throw new Error('offline');
    const k = cloud.key(uid, col, id);
    cloud.docs.set(k, { ...(cloud.docs.get(k) ?? {}), ...data });
  },
  listUserDocs: async (uid: string, col: string) => {
    if (cloud.fail) throw new Error('permission-denied');
    return [...cloud.docs.entries()]
      .filter(([k]) => k.startsWith(`${uid}/${col}/`))
      .map(([k, v]) => ({ id: k.split('/').pop(), ...v }));
  },
  getUserDoc: async (uid: string, col: string, id: string) => {
    if (cloud.fail) throw new Error('permission-denied');
    return cloud.docs.get(cloud.key(uid, col, id)) ?? null;
  },
}));

import {
  clearRoutineCache,
  deleteRoutineItem,
  flushRoutineSync,
  flushRoutineWrites,
  logOccurrence,
  readRoutineItems,
  readRoutineItemsAsync,
  readRoutineLog,
  routineItemsStorageKey,
  routineLogStorageKey,
  snoozeOccurrence,
  syncRoutineWithCloud,
  upsertRoutineItem,
  writeRoutineItems,
} from './routine';
import {
  __resetActiveDataScopeForTests,
  activateDataScope,
  clearLocalData,
  exportLocalData,
  importLocalData,
} from './dataStores';
import { readPendingSync } from './checkinStorage';

const UID = 'user-a';
const cloudItems = () =>
  [...cloud.docs.keys()].filter((k) => k.startsWith(`${UID}/routineItems/`));
const cloudLog = () =>
  [...cloud.docs.keys()].filter((k) => k.startsWith(`${UID}/routineLog/`));

async function settle(uid: string = UID) {
  await flushRoutineWrites(uid);
  await flushRoutineWrites(null);
  // Writes enqueue fire-and-forget; give the queue a chance to land,
  // then flush until it drains.
  for (let i = 0; i < 50; i += 1) {
    await new Promise((r) => setTimeout(r, 10));
    await flushRoutineSync(uid);
    if ((await readPendingSync(uid)).queue.length === 0 && i >= 2) return;
  }
  throw new Error('pending sync queue did not drain');
}

describe('routine encryption + database sync', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    cloud.docs.clear();
    cloud.fail = false;
    clearRoutineCache(null);
    clearRoutineCache(UID);
    __resetActiveDataScopeForTests();
  });

  it('guest data is AES-GCM encrypted at rest, no clear-text fallback', async () => {
    upsertRoutineItem({
      name: 'SecretTablet',
      type: 'medicine',
      times: ['08:00'],
      note: 'private note',
    });
    await flushRoutineWrites(null);
    const raw = localStorage.getItem(routineItemsStorageKey(null)) ?? '';
    expect(raw).not.toContain('SecretTablet');
    expect(raw).not.toContain('private note');
    expect(JSON.parse(raw)).toMatchObject({ v: 2 });
    // Cold read decrypts.
    clearRoutineCache(null);
    expect(await readRoutineItemsAsync(null)).toHaveLength(1);
    expect(cloud.docs.size).toBe(0);
  });

  it('legacy plain-JSON records migrate to encrypted storage', async () => {
    localStorage.setItem(
      routineItemsStorageKey(null),
      JSON.stringify([
        {
          id: 'legacy-1',
          name: 'LegacyTablet',
          type: 'medicine',
          times: ['08:00'],
          food: null,
          days: [],
          enabled: true,
          createdAt: 1,
          updatedAt: 1,
        },
      ]),
    );
    expect(readRoutineItems(null).map((i) => i.name)).toEqual(['LegacyTablet']);
    await flushRoutineWrites(null);
    const raw = localStorage.getItem(routineItemsStorageKey(null)) ?? '';
    expect(raw).not.toContain('LegacyTablet');
    expect(JSON.parse(raw)).toMatchObject({ v: 2 });
  });

  it('corrupt stored value reads as empty, never crashes', async () => {
    localStorage.setItem(routineItemsStorageKey(null), '{"v":1,"iv":"x"');
    expect(readRoutineItems(null)).toEqual([]);
    localStorage.setItem(
      routineLogStorageKey(null),
      JSON.stringify({ v: 1, iv: 'AAAA', data: 'AAAA' }),
    );
    clearRoutineCache(null);
    expect(readRoutineLog(null)).toEqual([]);
    await flushRoutineWrites(null);
  });

  it('signed-in items + taken/snooze log save to the account database', async () => {
    activateDataScope(UID);
    const item = upsertRoutineItem({
      name: 'Morning tablet',
      type: 'medicine',
      times: ['08:00'],
      food: 'after',
    })!;
    await settle();
    expect(cloudItems()).toHaveLength(1);
    const stored = cloud.docs.get(cloud.key(UID, 'routineItems', item.id));
    expect(stored).toMatchObject({ name: 'Morning tablet', food: 'after' });
    // Local cache is encrypted too.
    const raw = localStorage.getItem(routineItemsStorageKey(UID)) ?? '';
    expect(raw).not.toContain('Morning tablet');

    snoozeOccurrence(item.id, '2026-12-27T08:00', 10, UID);
    await settle();
    expect(cloudLog()).toHaveLength(1);
    logOccurrence(item.id, '2026-12-27T08:00', 'taken', UID);
    await settle();
    // Same deterministic doc: snooze replaced, no orphan.
    expect(cloudLog()).toHaveLength(1);
    const logDoc = [...cloud.docs.values()].find(
      (d) => d.scheduledFor === '2026-12-27T08:00',
    );
    expect(logDoc).toMatchObject({ status: 'taken' });
    expect(logDoc?.snoozedUntil).toBeUndefined();

    deleteRoutineItem(item.id, UID);
    await settle();
    expect(cloudItems()).toHaveLength(0);
    expect(cloudLog()).toHaveLength(0);
    const tombstone = cloud.docs.get(
      cloud.key(UID, 'settings', 'deletedRoutine'),
    );
    expect(
      (tombstone?.ids as Record<string, number>)?.[item.id],
    ).toBeGreaterThan(0);
  });

  it('offline writes queue, coalesce per document, delete wins', async () => {
    activateDataScope(UID);
    cloud.fail = true;
    const item = upsertRoutineItem({
      name: 'Tablet',
      type: 'medicine',
      times: ['08:00'],
    })!;
    upsertRoutineItem({ ...item, name: 'Tablet v2' }, UID);
    deleteRoutineItem(item.id, UID);
    await flushRoutineWrites(UID);
    await vi.waitFor(async () => {
      const queue = (await readPendingSync(UID)).queue;
      // One coalesced delete + tombstone doc, not three writes.
      expect(queue.filter((op) => op.docId === item.id)).toHaveLength(1);
      expect(queue.find((op) => op.docId === item.id)?.kind).toBe('delete');
    });
    cloud.fail = false;
    expect(await flushRoutineSync(UID)).toBe(0);
    expect(cloudItems()).toHaveLength(0);
    expect(readRoutineItems(UID)).toHaveLength(0);
  });

  it('cross-device load: cloud rows merge into the local cache', async () => {
    cloud.docs.set(cloud.key(UID, 'routineItems', 'item-1'), {
      id: 'item-1',
      name: 'From phone',
      type: 'medicine',
      times: ['21:00'],
      food: null,
      days: [],
      enabled: true,
      createdAt: 10,
      updatedAt: 10,
    });
    const result = await syncRoutineWithCloud(UID);
    expect(result.ok).toBe(true);
    expect(readRoutineItems(UID).map((i) => i.name)).toEqual(['From phone']);
    await flushRoutineWrites(UID);
    expect(localStorage.getItem(routineItemsStorageKey(UID))).not.toContain(
      'From phone',
    );
  });

  it('guest rows are NOT adopted into whichever account signs in', async () => {
    // Shared-device privacy: person A's guest medicine list must not
    // be uploaded into person B's account by a silent sign-in sync.
    const guestItem = upsertRoutineItem({
      name: 'Guest tablet',
      type: 'medicine',
      times: ['08:00'],
    })!;
    logOccurrence(guestItem.id, '2026-12-27T08:00', 'taken', null);
    await flushRoutineWrites(null);
    const result = await syncRoutineWithCloud(UID);
    expect(result.ok).toBe(true);
    expect(readRoutineItems(UID)).toHaveLength(0);
    expect(cloudItems()).toHaveLength(0);
    expect(cloudLog()).toHaveLength(0);
    // Guest scope is untouched and still there on return to guest.
    expect(readRoutineItems(null).map((i) => i.name)).toEqual([
      'Guest tablet',
    ]);
    expect(localStorage.getItem(routineItemsStorageKey(null))).toBeTruthy();
    // A second account signing in gets nothing either.
    await syncRoutineWithCloud('user-b');
    expect(readRoutineItems('user-b')).toHaveLength(0);
    expect(
      [...cloud.docs.keys()].filter((k) =>
        k.startsWith('user-b/routineItems/'),
      ),
    ).toHaveLength(0);
    expect(readRoutineItems(null)).toHaveLength(1);
  });

  it('delete tombstone beats a stale cloud copy from another device', async () => {
    const stale = {
      id: 'item-1',
      name: 'Deleted tablet',
      type: 'medicine',
      times: ['08:00'],
      food: null,
      days: [],
      enabled: true,
      createdAt: 10,
      updatedAt: 10,
    };
    cloud.docs.set(cloud.key(UID, 'routineItems', 'item-1'), stale);
    cloud.docs.set(cloud.key(UID, 'settings', 'deletedRoutine'), {
      ids: { 'item-1': 9999999999999 },
      updatedAt: 9999999999999,
    });
    await syncRoutineWithCloud(UID);
    expect(readRoutineItems(UID)).toHaveLength(0);
    expect(cloudItems()).toHaveLength(0);
  });

  it('second device does not resurrect routine rows after a wipe elsewhere', async () => {
    activateDataScope(UID);
    upsertRoutineItem({
      name: 'Pre-wipe tablet',
      type: 'medicine',
      times: ['08:00'],
    });
    await settle();
    expect(cloudItems()).toHaveLength(1);
    // Another device wipes everything: cloud rows gone, only the
    // dataTombstones generation marker remains.
    await new Promise((r) => setTimeout(r, 10));
    const wipedAt = Date.now();
    cloud.docs.clear();
    cloud.docs.set(cloud.key(UID, 'settings', 'dataTombstones'), {
      wipedAt,
      deletedHashes: [],
      updatedAt: wipedAt,
    });
    const result = await syncRoutineWithCloud(UID);
    expect(result.ok).toBe(true);
    expect(readRoutineItems(UID)).toHaveLength(0);
    await settle();
    expect(cloudItems()).toHaveLength(0);
  });

  it('permission-denied (rules unpublished) keeps local data working', async () => {
    activateDataScope(UID);
    cloud.fail = true;
    upsertRoutineItem({ name: 'Tablet', type: 'medicine', times: ['08:00'] });
    const result = await syncRoutineWithCloud(UID);
    expect(result.ok).toBe(false);
    expect(readRoutineItems(UID)).toHaveLength(1);
    expect(result.remaining).toBeGreaterThan(0);
    cloud.fail = false;
    expect(await flushRoutineSync(UID)).toBe(0);
    expect(cloudItems()).toHaveLength(1);
  });

  it('export decrypts, import merges by id through store + sync', async () => {
    activateDataScope(UID);
    const item = upsertRoutineItem({
      name: 'Export tablet',
      type: 'medicine',
      times: ['08:00'],
    })!;
    await settle();
    const exported = await exportLocalData(UID);
    expect((exported.routineItems as { name: string }[])[0].name).toBe(
      'Export tablet',
    );

    // Import an older copy + a new row: newer local wins, new row syncs.
    await importLocalData(UID, {
      routineItems: [
        { ...item, name: 'Old name', updatedAt: 1 },
        {
          id: 'imported-1',
          name: 'Imported tablet',
          type: 'medicine',
          times: ['21:00'],
          food: null,
          days: [],
          enabled: true,
          createdAt: 5,
          updatedAt: 5,
        },
      ],
    });
    await settle();
    const names = readRoutineItems(UID)
      .map((i) => i.name)
      .sort();
    expect(names).toEqual(['Export tablet', 'Imported tablet']);
    expect(cloudItems()).toHaveLength(2);
    const raw = localStorage.getItem(routineItemsStorageKey(UID)) ?? '';
    expect(raw).not.toContain('Imported tablet');
  });

  it('logout clears the local cache with no resurrection', async () => {
    activateDataScope(UID);
    upsertRoutineItem({ name: 'Tablet', type: 'medicine', times: ['08:00'] });
    await settle();
    await clearLocalData(UID, { reason: 'logout' });
    expect(localStorage.getItem(routineItemsStorageKey(UID))).toBeNull();
    expect(readRoutineItems(UID)).toHaveLength(0);
    await flushRoutineWrites(UID);
    expect(localStorage.getItem(routineItemsStorageKey(UID))).toBeNull();
    // Account database copy remains for next sign-in.
    expect(cloudItems()).toHaveLength(1);
    await syncRoutineWithCloud(UID);
    expect(readRoutineItems(UID)).toHaveLength(1);
  });

  it('delete-all wipe removes local rows and queued routine ops', async () => {
    activateDataScope(UID);
    cloud.fail = true;
    writeRoutineItems(
      [
        {
          id: 'wipe-1',
          name: 'Wipe tablet',
          type: 'medicine',
          times: ['08:00'],
          food: null,
          days: [],
          enabled: true,
          timeZone: 'Asia/Dhaka',
          scheduleVersion: 1,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      UID,
    );
    await flushRoutineWrites(UID);
    await vi.waitFor(async () => {
      expect((await readPendingSync(UID)).queue.length).toBeGreaterThan(0);
    });
    await clearLocalData(UID, { reason: 'wipe' });
    expect(readRoutineItems(UID)).toHaveLength(0);
    const queue = (await readPendingSync(UID)).queue;
    expect(
      queue.filter(
        (op) =>
          op.collection === 'routineItems' || op.collection === 'routineLog',
      ),
    ).toHaveLength(0);
    cloud.fail = false;
    await flushRoutineSync(UID);
    expect(cloudItems()).toHaveLength(0);
  });
});
