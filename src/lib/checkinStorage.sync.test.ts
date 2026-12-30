import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearCheckInCache,
  clearDeletedCheckinDate,
  enqueuePendingSync,
  processPendingSync,
  readLocalCheckIns,
  readPendingSync,
  recordDeletedCheckinDate,
  writeLocalCheckIns,
  type PendingSyncOp,
} from './checkinStorage';
import { blankCheckIn } from './canonicalData';

// Tombstone reads (wipe generation guard) hit lib/db; stub it so the
// queue tests never touch Firestore.
vi.mock('./db', () => ({
  getUserDoc: async () => null,
}));
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

describe('pending sync queue', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    clearCheckInCache('user-a');
    clearCheckInCache('user-b');
  });

  it('coalesces writes to the same document, delete wins last', async () => {
    await enqueuePendingSync('user-a', [
      {
        collection: 'dailyCheckins',
        docId: '2026-12-20',
        kind: 'upsert',
        data: { note: 'v1' },
      },
    ]);
    await enqueuePendingSync('user-a', [
      {
        collection: 'dailyCheckins',
        docId: '2026-12-20',
        kind: 'upsert',
        data: { note: 'v2' },
      },
      { collection: 'episodes', docId: 'checkin_2026-12-20', kind: 'delete' },
    ]);
    const state = await readPendingSync('user-a');
    expect(state.queue).toHaveLength(2);
    expect(state.queue[0].data).toEqual({ note: 'v2' });
    // Queue is encrypted at rest and scoped. Assert the envelope shape
    // and that no plaintext JSON keys leak — never substring-check a
    // short string like 'v2' against random base64 ciphertext, which
    // contains it by chance often enough to flake CI.
    const raw = localStorage.getItem('psw_pending_sync_user-a') ?? '';
    const envelope = JSON.parse(raw) as {
      v?: number;
      iv?: string;
      data?: string;
    };
    expect(envelope.v).toBe(2);
    expect(envelope.iv).toBeTruthy();
    expect(envelope.data).toBeTruthy();
    expect(Object.keys(envelope).sort()).toEqual(['data', 'iv', 'v']);
    expect(raw).not.toContain('"note"');
    expect(raw).not.toContain('dailyCheckins');
    await expect(readPendingSync('user-b')).resolves.toEqual({
      queue: [],
      deletedCheckinDates: {},
    });
  });

  it('retry actually retries: failure keeps ops, later success drains in order', async () => {
    await enqueuePendingSync('user-a', [
      {
        collection: 'dailyCheckins',
        docId: '2026-12-20',
        kind: 'upsert',
        data: { note: 'x' },
      },
      {
        collection: 'episodes',
        docId: 'checkin_2026-12-20',
        kind: 'upsert',
        data: {},
      },
    ]);
    const failing = vi.fn(async () => {
      throw new Error('offline');
    });
    await expect(processPendingSync('user-a', failing)).resolves.toBe(2);
    expect(failing).toHaveBeenCalledTimes(1); // stops at first failure, order kept
    let state = await readPendingSync('user-a');
    expect(state.queue[0].attempts).toBe(1);

    const seen: string[] = [];
    const succeeding = vi.fn(async (op: PendingSyncOp) => {
      seen.push(op.id);
    });
    await expect(processPendingSync('user-a', succeeding)).resolves.toBe(0);
    expect(seen).toEqual([
      'dailyCheckins/2026-12-20',
      'episodes/checkin_2026-12-20',
    ]);
    state = await readPendingSync('user-a');
    expect(state.queue).toEqual([]);
  });

  it('poison op is quarantined after permanent failures, rest flush', async () => {
    await enqueuePendingSync('user-a', [
      {
        collection: 'routineItems',
        docId: 'bad',
        kind: 'replace',
        data: { updatedAt: 0 },
      },
      {
        collection: 'dailyCheckins',
        docId: '2026-12-20',
        kind: 'upsert',
        data: {},
      },
    ]);
    const writer = vi.fn(async (op: PendingSyncOp) => {
      if (op.docId === 'bad') {
        throw Object.assign(new Error('denied'), {
          code: 'permission-denied',
        });
      }
    });
    // Attempts 1-4: stops at the poison op, order preserved
    // (permission-denied dead-letters after 5 attempts).
    for (let i = 0; i < 4; i += 1) {
      await expect(processPendingSync('user-a', writer)).resolves.toBe(2);
    }
    // Attempt 5: dead-lettered, the check-in behind it flushes.
    await expect(processPendingSync('user-a', writer)).resolves.toBe(0);
    const state = await readPendingSync('user-a');
    expect(state.queue).toEqual([]);
    expect(state.deadLetter?.map((op) => op.id)).toEqual(['routineItems/bad']);
    // Re-enqueueing the same document supersedes the parked op.
    await enqueuePendingSync('user-a', [
      {
        collection: 'routineItems',
        docId: 'bad',
        kind: 'replace',
        data: { updatedAt: 5 },
      },
    ]);
    expect((await readPendingSync('user-a')).deadLetter).toEqual([]);
  });

  it('transient failures never quarantine, however often they retry', async () => {
    await enqueuePendingSync('user-a', [
      {
        collection: 'dailyCheckins',
        docId: '2026-12-20',
        kind: 'upsert',
        data: {},
      },
    ]);
    const offline = vi.fn(async () => {
      throw Object.assign(new Error('offline'), { code: 'unavailable' });
    });
    for (let i = 0; i < 5; i += 1) {
      await expect(processPendingSync('user-a', offline)).resolves.toBe(1);
    }
    const state = await readPendingSync('user-a');
    expect(state.queue[0].attempts).toBe(5);
    expect(state.deadLetter ?? []).toEqual([]);
  });

  it('delete tombstone persists until cleared', async () => {
    await recordDeletedCheckinDate('user-a', '2026-12-20', 1234);
    expect((await readPendingSync('user-a')).deletedCheckinDates).toEqual({
      '2026-12-20': 1234,
    });
    await clearDeletedCheckinDate('user-a', '2026-12-20');
    expect((await readPendingSync('user-a')).deletedCheckinDates).toEqual({});
  });

  it('permanently rejected op dead-letters and later ops still flush', async () => {
    await enqueuePendingSync('user-a', [
      {
        collection: 'plans',
        docId: 'safety-plan',
        kind: 'upsert',
        data: { createdAt: 1 },
      },
      { collection: 'episodes', docId: 'e1', kind: 'upsert', data: {} },
    ]);
    const written: string[] = [];
    const remaining = await processPendingSync('user-a', async (op) => {
      if (op.collection === 'plans') {
        throw Object.assign(new Error('bad shape'), {
          code: 'firestore/invalid-argument',
        });
      }
      written.push(op.id);
    });
    expect(remaining).toBe(0);
    expect(written).toEqual(['episodes/e1']);
    const state = await readPendingSync('user-a');
    expect(state.queue).toEqual([]);
    expect(state.deadLetter).toHaveLength(1);
    expect(state.deadLetter?.[0]).toMatchObject({
      collection: 'plans',
      code: 'invalid-argument',
    });
  });

  it('permission-denied dead-letters only after repeated attempts; offline never', async () => {
    await enqueuePendingSync('user-c', [
      { collection: 'episodes', docId: 'e1', kind: 'upsert', data: {} },
    ]);
    const denied = async () => {
      throw Object.assign(new Error('denied'), { code: 'permission-denied' });
    };
    for (let i = 0; i < 4; i += 1) {
      expect(await processPendingSync('user-c', denied)).toBe(1);
    }
    expect((await readPendingSync('user-c')).deadLetter ?? []).toEqual([]);
    expect(await processPendingSync('user-c', denied)).toBe(0);
    expect((await readPendingSync('user-c')).deadLetter).toHaveLength(1);

    await enqueuePendingSync('user-d', [
      { collection: 'episodes', docId: 'e2', kind: 'upsert', data: {} },
    ]);
    const offline = async () => {
      throw Object.assign(new Error('offline'), { code: 'unavailable' });
    };
    for (let i = 0; i < 8; i += 1) {
      expect(await processPendingSync('user-d', offline)).toBe(1);
    }
    expect((await readPendingSync('user-d')).deadLetter ?? []).toEqual([]);
  });

  it('clearing the cache prevents resurrection after storage removal', async () => {
    await writeLocalCheckIns('user-a', [blankCheckIn('2026-12-20')]);
    await expect(readLocalCheckIns('user-a')).resolves.toHaveLength(1);
    localStorage.removeItem('psw_daily_checkins_user-a');
    clearCheckInCache('user-a');
    await expect(readLocalCheckIns('user-a')).resolves.toEqual([]);
  });
});
