/**
 * #448: coping tombstone clash detection, encrypted conflict
 * records, explicit resolution, and sync hold-out behaviour.
 * Firestore (lib/db) is mocked in-memory like copingSync.test.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

const cloud = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  key: (uid: string, col: string, id: string) => `${uid}/${col}/${id}`,
}));

vi.mock('./db', () => ({
  deleteItem: async (uid: string, col: string, id: string) => {
    cloud.docs.delete(cloud.key(uid, col, id));
  },
  replaceUserDoc: async (
    uid: string,
    col: string,
    id: string,
    data: Record<string, unknown>,
  ) => {
    cloud.docs.set(cloud.key(uid, col, id), { ...data });
  },
  setUserDoc: async (
    uid: string,
    col: string,
    id: string,
    data: Record<string, unknown>,
  ) => {
    const k = cloud.key(uid, col, id);
    cloud.docs.set(k, { ...(cloud.docs.get(k) ?? {}), ...data });
  },
  listUserDocs: async (uid: string, col: string) =>
    [...cloud.docs.entries()]
      .filter(([k]) => k.startsWith(`${uid}/${col}/`))
      .map(([k, v]) => ({ id: k.split('/').pop(), ...v })),
  getUserDoc: async (uid: string, col: string, id: string) =>
    cloud.docs.get(cloud.key(uid, col, id)) ?? null,
}));

import {
  clearCopingFeedbackCache,
  copingConflictsStorageKey,
  flushCopingSync,
  readCopingConflictsAsync,
  readCopingFeedbackAsync,
  recordCopingConflicts,
  resolveCopingConflict,
  syncCopingFeedbackWithCloud,
} from './copingFeedback';
import {
  detectCopingConflicts,
  parseCopingConflicts,
  type CopingEntry,
} from './copingEffectiveness';
import { clearLocalData, exportLocalData } from './dataStores';
import { clearCheckInCache } from './checkinStorage';

const UID = 'user-a';
const entry = (over: Partial<CopingEntry> = {}): CopingEntry => ({
  id: 'entry-1',
  techniqueId: 'box-breathing',
  kind: 'technique',
  distressBefore: 8,
  distressAfter: 5,
  helpful: 'yes',
  source: 'practice',
  createdAt: 1_000,
  updatedAt: 2_000,
  ...over,
});

describe('detectCopingConflicts (#448)', () => {
  it('flags an entry edited after its tombstone, from either side', () => {
    const edited = entry({ updatedAt: 5_000 });
    expect(
      detectCopingConflicts([], [edited], { 'entry-1': 4_000 }, 9_000),
    ).toEqual([{ entry: edited, deletedAt: 4_000, detectedAt: 9_000 }]);
    expect(
      detectCopingConflicts([edited], [], { 'entry-1': 4_000 }, 9_000),
    ).toHaveLength(1);
  });

  it('does not flag stale copies or live entries (no nagging)', () => {
    expect(
      detectCopingConflicts([], [entry({ updatedAt: 4_000 })], {
        'entry-1': 4_000,
      }),
    ).toEqual([]);
    expect(detectCopingConflicts([], [entry()], {})).toEqual([]);
  });

  it('parse drops malformed records and unknown fields', () => {
    expect(
      parseCopingConflicts([
        {
          entry: { ...entry(), note: 'secret' },
          deletedAt: 1_500,
          detectedAt: 3_000,
        },
        { entry: entry({ updatedAt: 1_000 }), deletedAt: 1_500 },
        'junk',
      ]),
    ).toEqual([{ entry: entry(), deletedAt: 1_500, detectedAt: 3_000 }]);
  });
});

describe('conflict records + resolution (#448)', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    cloud.docs.clear();
    clearCopingFeedbackCache(UID);
    clearCopingFeedbackCache(null);
    clearCheckInCache(UID);
  });

  const seedConflict = async () => {
    await recordCopingConflicts(UID, [
      {
        entry: entry({ updatedAt: 5_000 }),
        deletedAt: 4_000,
        detectedAt: 6_000,
      },
    ]);
  };

  it('records encrypted, account-scoped, never exported, wiped on delete-all', async () => {
    await seedConflict();
    const raw = localStorage.getItem(copingConflictsStorageKey(UID));
    expect(raw).toBeTruthy();
    expect(raw).not.toContain('box-breathing');
    expect(await readCopingConflictsAsync(null)).toEqual([]);
    const exported = await exportLocalData(UID);
    expect(exported.copingConflicts).toBeUndefined();
    expect(JSON.stringify(exported)).not.toContain('box-breathing');
    await clearLocalData(UID, { reason: 'wipe' });
    expect(localStorage.getItem(copingConflictsStorageKey(UID))).toBeNull();
  });

  it('restore brings the entry back once, newer than the tombstone', async () => {
    await seedConflict();
    expect(await resolveCopingConflict(UID, 'entry-1', 'restore')).toBe(true);
    const entries = await readCopingFeedbackAsync(UID);
    expect(entries).toHaveLength(1);
    expect(entries[0].updatedAt).toBeGreaterThan(4_000);
    expect(await readCopingConflictsAsync(UID)).toEqual([]);
    // Second resolve is a no-op (applied exactly once).
    expect(await resolveCopingConflict(UID, 'entry-1', 'restore')).toBe(false);
    await flushCopingSync(UID);
    expect(
      cloud.docs.get(cloud.key(UID, 'copingFeedback', 'entry-1')),
    ).toBeTruthy();
  });

  it('keep-deletion discards the snapshot and queues a cloud delete', async () => {
    cloud.docs.set(cloud.key(UID, 'copingFeedback', 'entry-1'), {
      ...entry({ updatedAt: 5_000 }),
    });
    await seedConflict();
    expect(await resolveCopingConflict(UID, 'entry-1', 'keep-deletion')).toBe(
      true,
    );
    expect(await readCopingFeedbackAsync(UID)).toEqual([]);
    expect(await readCopingConflictsAsync(UID)).toEqual([]);
    await flushCopingSync(UID);
    expect(cloud.docs.has(cloud.key(UID, 'copingFeedback', 'entry-1'))).toBe(
      false,
    );
  });

  it('sync holds a clash out instead of silently restoring or deleting', async () => {
    // Deleted here (tombstone in cloud), edited later elsewhere
    // (newer cloud copy): the old behaviour silently restored it.
    cloud.docs.set(cloud.key(UID, 'settings', 'deletedCopingFeedback'), {
      ids: { 'entry-1': 4_000 },
      updatedAt: 4_000,
    });
    cloud.docs.set(cloud.key(UID, 'copingFeedback', 'entry-1'), {
      ...entry({ updatedAt: 5_000 }),
    });
    const result = await syncCopingFeedbackWithCloud(UID);
    expect(result.ok).toBe(true);
    // Not restored locally, cloud copy not deleted, clash recorded.
    expect(await readCopingFeedbackAsync(UID)).toEqual([]);
    expect(cloud.docs.has(cloud.key(UID, 'copingFeedback', 'entry-1'))).toBe(
      true,
    );
    const conflicts = await readCopingConflictsAsync(UID);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].deletedAt).toBe(4_000);
    // Re-sync (postponed decision) changes nothing.
    await syncCopingFeedbackWithCloud(UID);
    expect(await readCopingFeedbackAsync(UID)).toEqual([]);
    expect(await readCopingConflictsAsync(UID)).toHaveLength(1);
    expect(cloud.docs.has(cloud.key(UID, 'copingFeedback', 'entry-1'))).toBe(
      true,
    );
  });
});
