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
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

describe('pending sync queue', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => localStorage.clear());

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
    expect(envelope.v).toBe(1);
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

  it('delete tombstone persists until cleared', async () => {
    await recordDeletedCheckinDate('user-a', '2026-12-20', 1234);
    expect((await readPendingSync('user-a')).deletedCheckinDates).toEqual({
      '2026-12-20': 1234,
    });
    await clearDeletedCheckinDate('user-a', '2026-12-20');
    expect((await readPendingSync('user-a')).deletedCheckinDates).toEqual({});
  });

  it('clearing the cache prevents resurrection after storage removal', async () => {
    await writeLocalCheckIns('user-a', [blankCheckIn('2026-12-20')]);
    await expect(readLocalCheckIns('user-a')).resolves.toHaveLength(1);
    localStorage.removeItem('psw_daily_checkins_user-a');
    clearCheckInCache('user-a');
    await expect(readLocalCheckIns('user-a')).resolves.toEqual([]);
  });
});
