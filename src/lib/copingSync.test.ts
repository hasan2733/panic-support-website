/**
 * Coping feedback cloud sync + encrypted local cache.
 * Firestore (lib/db) is mocked with an in-memory users/{uid} tree;
 * the pending-sync queue and AES-GCM cache run for real.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

const cloud = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  fail: false as false | 'offline' | 'permission',
  key: (uid: string, col: string, id: string) => `${uid}/${col}/${id}`,
}));

function cloudError() {
  if (cloud.fail === 'permission') {
    return Object.assign(new Error('permission-denied'), {
      code: 'firestore/permission-denied',
    });
  }
  return new Error('offline');
}

vi.mock('./db', () => ({
  deleteItem: async (uid: string, col: string, id: string) => {
    if (cloud.fail) throw cloudError();
    cloud.docs.delete(cloud.key(uid, col, id));
  },
  replaceUserDoc: async (
    uid: string,
    col: string,
    id: string,
    data: Record<string, unknown>,
  ) => {
    if (cloud.fail) throw cloudError();
    cloud.docs.set(cloud.key(uid, col, id), { ...data });
  },
  setUserDoc: async (
    uid: string,
    col: string,
    id: string,
    data: Record<string, unknown>,
  ) => {
    if (cloud.fail) throw cloudError();
    const k = cloud.key(uid, col, id);
    cloud.docs.set(k, { ...(cloud.docs.get(k) ?? {}), ...data });
  },
  listUserDocs: async (uid: string, col: string) => {
    if (cloud.fail) throw cloudError();
    return [...cloud.docs.entries()]
      .filter(([k]) => k.startsWith(`${uid}/${col}/`))
      .map(([k, v]) => ({ id: k.split('/').pop(), ...v }));
  },
  getUserDoc: async (uid: string, col: string, id: string) => {
    if (cloud.fail) throw cloudError();
    return cloud.docs.get(cloud.key(uid, col, id)) ?? null;
  },
}));

import {
  addCopingEntry,
  clearCopingFeedbackCache,
  copingFeedbackStorageKey,
  deleteCopingEntry,
  flushCopingFeedbackWrites,
  flushCopingSync,
  readCopingFeedbackAsync,
  readCopingFeedbackStateAsync,
  syncCopingFeedbackWithCloud,
  writeCopingFeedbackState,
} from './copingFeedback';
import {
  __resetActiveDataScopeForTests,
  clearLocalData,
  importLocalData,
} from './dataStores';
import { readPendingSync } from './checkinStorage';
import type { CopingEntry } from './copingEffectiveness';

const UID = 'user-a';
const cloudEntries = () =>
  [...cloud.docs.keys()].filter((k) => k.startsWith(`${UID}/copingFeedback/`));

async function settle(uid: string = UID) {
  await flushCopingFeedbackWrites(uid);
  await flushCopingFeedbackWrites(null);
  for (let i = 0; i < 50; i += 1) {
    await new Promise((r) => setTimeout(r, 10));
    await flushCopingSync(uid);
    if ((await readPendingSync(uid)).queue.length === 0 && i >= 2) return;
  }
  throw new Error('pending sync queue did not drain');
}

const entry = (over: Partial<CopingEntry> = {}): CopingEntry => ({
  id: 'entry-1',
  techniqueId: 'box-breathing',
  kind: 'technique',
  distressBefore: 8,
  distressAfter: 5,
  helpful: 'yes',
  source: 'practice',
  createdAt: 1000,
  updatedAt: 1000,
  ...over,
});

describe('coping feedback sync', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    cloud.docs.clear();
    cloud.fail = false;
    clearCopingFeedbackCache(null);
    clearCopingFeedbackCache(UID);
    __resetActiveDataScopeForTests();
  });

  it('guest entries never queue and never reach the cloud', async () => {
    const saved = await addCopingEntry(null, {
      techniqueId: 'box-breathing',
      kind: 'technique',
      distressBefore: 8,
      distressAfter: 5,
      helpful: 'yes',
    });
    expect(saved).not.toBeNull();
    await flushCopingFeedbackWrites(null);
    await new Promise((r) => setTimeout(r, 30));
    expect(cloud.docs.size).toBe(0);
    expect((await readPendingSync(UID)).queue).toEqual([]);
    expect((await readPendingSync(null)).queue).toEqual([]);
    // Encrypted at rest.
    const raw = localStorage.getItem(copingFeedbackStorageKey(null)) ?? '';
    expect(raw).not.toContain('box-breathing');
    expect(JSON.parse(raw)).toMatchObject({ v: 2 });
  });

  it('signed-in add syncs the exact cloud shape, incl. panic-adaptive null distress', async () => {
    const saved = await addCopingEntry(UID, {
      techniqueId: 'grounding-54321',
      kind: 'technique',
      distressBefore: null,
      distressAfter: null,
      helpful: 'yes',
      source: 'panic-adaptive',
    });
    await settle();
    expect(cloudEntries()).toHaveLength(1);
    expect(cloud.docs.get(cloud.key(UID, 'copingFeedback', saved!.id))).toEqual(
      {
        id: saved!.id,
        techniqueId: 'grounding-54321',
        kind: 'technique',
        distressBefore: null,
        distressAfter: null,
        helpful: 'yes',
        source: 'panic-adaptive',
        createdAt: saved!.createdAt,
        updatedAt: saved!.updatedAt,
      },
    );
  });

  it('offline add + delete coalesce; delete wins and tombstones', async () => {
    cloud.fail = 'offline';
    const saved = await addCopingEntry(UID, {
      techniqueId: 'box-breathing',
      kind: 'technique',
      distressBefore: 8,
      distressAfter: 5,
      helpful: 'yes',
    });
    await deleteCopingEntry(UID, saved!.id);
    await vi.waitFor(async () => {
      const queue = (await readPendingSync(UID)).queue;
      expect(queue.filter((op) => op.docId === saved!.id)).toHaveLength(1);
      expect(queue.find((op) => op.docId === saved!.id)?.kind).toBe('delete');
    });
    expect(await readCopingFeedbackAsync(UID)).toEqual([]);
    cloud.fail = false;
    await settle();
    expect(cloudEntries()).toHaveLength(0);
    const tombstone = cloud.docs.get(
      cloud.key(UID, 'settings', 'deletedCopingFeedback'),
    );
    expect(
      (tombstone?.ids as Record<string, number>)?.[saved!.id],
    ).toBeGreaterThan(0);
  });

  it('cross-device merge: newer wins, dedupes by id, legacyCounts preserved', async () => {
    writeCopingFeedbackState(
      {
        version: 2,
        entries: [entry({ distressAfter: 3, updatedAt: 2000 })],
        legacyCounts: { 'slow-breathing': { helped: 2, notHelped: 1 } },
      },
      UID,
    );
    await flushCopingFeedbackWrites(UID);
    // Cloud has an older copy of entry-1 plus a phone-only entry.
    cloud.docs.set(cloud.key(UID, 'copingFeedback', 'entry-1'), {
      ...entry({ distressAfter: 9, updatedAt: 1000 }),
    });
    cloud.docs.set(cloud.key(UID, 'copingFeedback', 'entry-2'), {
      ...entry({ id: 'entry-2', techniqueId: 'cold-water', createdAt: 3000, updatedAt: 3000 }),
    });
    const result = await syncCopingFeedbackWithCloud(UID);
    expect(result.ok).toBe(true);
    const state = await readCopingFeedbackStateAsync(UID);
    expect(state.entries.map((e) => e.id).sort()).toEqual([
      'entry-1',
      'entry-2',
    ]);
    expect(state.entries.find((e) => e.id === 'entry-1')?.distressAfter).toBe(3);
    expect(state.legacyCounts).toEqual({
      'slow-breathing': { helped: 2, notHelped: 1 },
    });
    await settle();
    // Newer local copy pushed back; legacyCounts never synced as docs.
    expect(
      cloud.docs.get(cloud.key(UID, 'copingFeedback', 'entry-1'))
        ?.distressAfter,
    ).toBe(3);
    expect(cloudEntries()).toHaveLength(2);
  });

  it('guest rows are NOT adopted into whichever account signs in', async () => {
    await addCopingEntry(null, {
      techniqueId: 'box-breathing',
      kind: 'technique',
      distressBefore: 8,
      distressAfter: 5,
      helpful: 'yes',
    });
    const result = await syncCopingFeedbackWithCloud(UID);
    expect(result.ok).toBe(true);
    expect(await readCopingFeedbackAsync(UID)).toEqual([]);
    await settle();
    expect(cloudEntries()).toHaveLength(0);
    expect(await readCopingFeedbackAsync(null)).toHaveLength(1);
  });

  it('delete tombstone beats a stale cloud copy (no resurrection)', async () => {
    cloud.docs.set(cloud.key(UID, 'copingFeedback', 'entry-1'), {
      ...entry(),
    });
    cloud.docs.set(cloud.key(UID, 'settings', 'deletedCopingFeedback'), {
      ids: { 'entry-1': 9999999999999 },
      updatedAt: 9999999999999,
    });
    const result = await syncCopingFeedbackWithCloud(UID);
    expect(result.ok).toBe(true);
    expect(await readCopingFeedbackAsync(UID)).toEqual([]);
    await settle();
    expect(cloudEntries()).toHaveLength(0);
  });

  it('failed pull queues no diff ops, so a delete elsewhere is not resurrected', async () => {
    // Local stale copy; another device already deleted it (cloud
    // row gone, tombstone present).
    writeCopingFeedbackState(
      { version: 2, entries: [entry()], legacyCounts: {} },
      UID,
    );
    cloud.docs.set(cloud.key(UID, 'settings', 'deletedCopingFeedback'), {
      ids: { 'entry-1': 9999999999999 },
      updatedAt: 9999999999999,
    });
    cloud.fail = 'offline';
    const offline = await syncCopingFeedbackWithCloud(UID);
    expect(offline.ok).toBe(false);
    expect((await readPendingSync(UID)).queue).toEqual([]);
    // Back online: tombstone wins, nothing is pushed back.
    cloud.fail = false;
    const online = await syncCopingFeedbackWithCloud(UID);
    expect(online.ok).toBe(true);
    await settle();
    expect(await readCopingFeedbackAsync(UID)).toEqual([]);
    expect(cloudEntries()).toHaveLength(0);
  });

  it('second device does not resurrect entries after a wipe elsewhere', async () => {
    const saved = await addCopingEntry(UID, {
      techniqueId: 'box-breathing',
      kind: 'technique',
      distressBefore: 8,
      distressAfter: 5,
      helpful: 'yes',
    });
    await settle();
    expect(cloudEntries()).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 10));
    const wipedAt = Date.now();
    expect(wipedAt).toBeGreaterThan(saved!.updatedAt);
    cloud.docs.clear();
    cloud.docs.set(cloud.key(UID, 'settings', 'dataTombstones'), {
      wipedAt,
      deletedHashes: [],
      updatedAt: wipedAt,
    });
    const result = await syncCopingFeedbackWithCloud(UID);
    expect(result.ok).toBe(true);
    expect(await readCopingFeedbackAsync(UID)).toEqual([]);
    await settle();
    expect(cloudEntries()).toHaveLength(0);
  });

  it('permission-denied (rules unpublished) keeps local working, then drains after publish incl. dead-letter', async () => {
    cloud.fail = 'permission';
    const saved = await addCopingEntry(UID, {
      techniqueId: 'box-breathing',
      kind: 'technique',
      distressBefore: 8,
      distressAfter: 5,
      helpful: 'yes',
    });
    const result = await syncCopingFeedbackWithCloud(UID);
    expect(result.ok).toBe(false);
    expect(await readCopingFeedbackAsync(UID)).toHaveLength(1);
    // Repeated flushes eventually dead-letter the poisoned op
    // instead of blocking the queue forever.
    for (let i = 0; i < 8; i += 1) {
      await flushCopingSync(UID);
      await new Promise((r) => setTimeout(r, 10));
    }
    const pending = await readPendingSync(UID);
    expect(
      pending.deadLetter?.some((d) => d.docId === saved!.id),
    ).toBe(true);
    expect(await readCopingFeedbackAsync(UID)).toHaveLength(1);
    // Rules published: a fresh sync re-queues and drains.
    cloud.fail = false;
    const after = await syncCopingFeedbackWithCloud(UID);
    expect(after.ok).toBe(true);
    await settle();
    expect(cloudEntries()).toHaveLength(1);
    expect((await readPendingSync(UID)).queue).toEqual([]);
  });

  it('local import skips tombstoned rows and queues upserts when signed in', async () => {
    cloud.docs.set(cloud.key(UID, 'settings', 'deletedCopingFeedback'), {
      ids: { 'entry-1': 5000 },
      updatedAt: 5000,
    });
    await importLocalData(UID, {
      copingFeedback: {
        version: 2,
        entries: [
          entry(), // tombstoned at 5000 >= updatedAt 1000: skipped
          entry({ id: 'entry-2', createdAt: 6000, updatedAt: 6000 }),
        ],
        legacyCounts: { 'slow-breathing': { helped: 1, notHelped: 0 } },
      },
    });
    const state = await readCopingFeedbackStateAsync(UID);
    expect(state.entries.map((e) => e.id)).toEqual(['entry-2']);
    expect(state.legacyCounts).toEqual({
      'slow-breathing': { helped: 1, notHelped: 0 },
    });
    await settle();
    expect(cloudEntries()).toEqual([`${UID}/copingFeedback/entry-2`]);
  });

  it('logout retains encrypted local entries + queue, with no guest leak', async () => {
    cloud.fail = 'offline';
    await addCopingEntry(UID, {
      techniqueId: 'box-breathing',
      kind: 'technique',
      distressBefore: 8,
      distressAfter: 5,
      helpful: 'yes',
    });
    await vi.waitFor(async () => {
      expect((await readPendingSync(UID)).queue.length).toBeGreaterThan(0);
    });
    await clearLocalData(UID, { reason: 'logout' });
    // Retained for the account; guest scope sees nothing.
    expect(await readCopingFeedbackAsync(UID)).toHaveLength(1);
    expect((await readPendingSync(UID)).queue.length).toBeGreaterThan(0);
    expect(await readCopingFeedbackAsync(null)).toEqual([]);
    cloud.fail = false;
    await settle();
    expect(cloudEntries()).toHaveLength(1);
  });

  it('wipe clears local entries, queue and tombstones', async () => {
    cloud.fail = 'offline';
    await addCopingEntry(UID, {
      techniqueId: 'box-breathing',
      kind: 'technique',
      distressBefore: 8,
      distressAfter: 5,
      helpful: 'yes',
    });
    await vi.waitFor(async () => {
      expect((await readPendingSync(UID)).queue.length).toBeGreaterThan(0);
    });
    await clearLocalData(UID, { reason: 'wipe' });
    expect(await readCopingFeedbackAsync(UID)).toEqual([]);
    expect(localStorage.getItem(copingFeedbackStorageKey(UID))).toBeNull();
    const pending = await readPendingSync(UID);
    expect(
      pending.queue.filter((op) => op.collection === 'copingFeedback'),
    ).toEqual([]);
    expect(pending.deletedCopingIds ?? {}).toEqual({});
    cloud.fail = false;
    await flushCopingSync(UID);
    expect(cloudEntries()).toHaveLength(0);
  });

  it('chaos: flapping offline/online with add+delete converges, no dupes (#442)', async () => {
    const add = () =>
      addCopingEntry(UID, {
        techniqueId: 'box-breathing',
        kind: 'technique',
        distressBefore: 8,
        distressAfter: 5,
        helpful: 'yes',
      });
    // Offline: three adds queue up.
    cloud.fail = 'offline';
    const a = await add();
    const b = await add();
    const c = await add();
    expect(a && b && c).toBeTruthy();
    // Delete one while still offline (coalesces with its add).
    await deleteCopingEntry(UID, b!.id);
    // Flap: brief online window, then offline again mid-flush era,
    // then stable online. Repeated flushes must be idempotent.
    cloud.fail = false;
    await flushCopingSync(UID);
    cloud.fail = 'offline';
    await flushCopingSync(UID);
    cloud.fail = false;
    await settle();
    await flushCopingSync(UID);
    await flushCopingSync(UID);
    const ids = cloudEntries().map((k) => k.split('/').pop()).sort();
    expect(ids).toEqual([a!.id, c!.id].sort());
    expect((await readPendingSync(UID)).queue).toEqual([]);
    // Local state matches cloud: exactly the two survivors.
    const local = await readCopingFeedbackAsync(UID);
    expect(local.map((e) => e.id).sort()).toEqual(ids);
  });
});
