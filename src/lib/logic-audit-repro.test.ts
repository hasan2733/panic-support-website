/**
 * Repro tests for logic-audit findings (panic-support-website @ 7d786b4).
 * NOT run during the audit (execution-risk hold on the clone).
 * To run: copy to repo/src/lib/logic-audit-repro.test.ts and `npm test`.
 * Each test is written failing-first against current behaviour.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

const tombstoneMock = vi.hoisted(() => ({ wipedAt: 0 }));
vi.mock('./db', () => ({
  getUserDoc: async (_uid: string, _col: string, id: string) =>
    id === 'dataTombstones' && tombstoneMock.wipedAt
      ? { wipedAt: tombstoneMock.wipedAt }
      : null,
}));

import {
  clearCheckInCache,
  enqueuePendingSync,
  isPreWipeOp,
  processPendingSync,
  readPendingSync,
  rememberWipedAt,
  type PendingSyncOp,
} from './checkinStorage';
import { planEpisodeSync, planMigration } from './canonicalData';
import { reconcileRoutineAfterPull } from './routine';
import { blankCheckIn } from './canonicalData';
import { validateBackup } from './dataStores';
import { summarizeDashboard } from './dashboardSummary';

describe('P0-1 pending-sync queue races', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    tombstoneMock.wipedAt = 0;
    clearCheckInCache('user-a');
  });

  it('newer same-doc write enqueued during a flush is not lost', async () => {
    await enqueuePendingSync('user-a', [
      {
        collection: 'dailyCheckins',
        docId: '2026-12-20',
        kind: 'replace',
        data: { note: 'v1' },
      },
    ]);
    const written: unknown[] = [];
    let edited = false;
    const flush = processPendingSync('user-a', async (op: PendingSyncOp) => {
      written.push(op.data?.note);
      // User edits the same check-in while the v1 write is in flight.
      if (!edited) {
        edited = true;
        await enqueuePendingSync('user-a', [
          {
            collection: 'dailyCheckins',
            docId: '2026-12-20',
            kind: 'replace',
            data: { note: 'v2' },
          },
        ]);
      }
    });
    await flush;
    // v2 must either have been written by the flush loop or still be queued.
    const state = await readPendingSync('user-a');
    const v2Survives =
      written.includes('v2') ||
      state.queue.some((op) => op.data?.note === 'v2');
    expect(v2Survives).toBe(true);
  });

  it('concurrent enqueues do not overwrite each other', async () => {
    await Promise.all([
      enqueuePendingSync('user-a', [
        { collection: 'episodes', docId: 'e1', kind: 'upsert', data: {} },
      ]),
      enqueuePendingSync('user-a', [
        {
          collection: 'sleepLogs',
          docId: 'sleep_2026-12-20',
          kind: 'upsert',
          data: {},
        },
      ]),
    ]);
    const state = await readPendingSync('user-a');
    expect(state.queue.map((op) => op.id).sort()).toEqual([
      'episodes/e1',
      'sleepLogs/sleep_2026-12-20',
    ]);
  });
});

describe('P1-3 migration repairs stale deterministic docs', () => {
  it('plans a sleep write when sleep_{date} disagrees with a newer check-in', () => {
    const checkin = {
      ...blankCheckIn('2026-12-20'),
      sleepHours: 5,
      sleepQuality: 'poor' as const,
      updatedAt: 2000,
      createdAt: 1000,
    };
    const writes = planMigration({
      checkins: [checkin],
      episodes: [],
      sleepLogs: [
        {
          id: 'sleep_2026-12-20',
          date: '2026-12-20',
          hours: 7,
          quality: 'okay',
          createdAt: 1000,
          updatedAt: 1000,
          source: 'checkin',
          localDate: '2026-12-20',
          linkedCheckinDate: '2026-12-20',
        },
      ],
      moodLogs: [],
      now: 3000,
    });
    expect(
      writes.some((w) => w.collection === 'sleepLogs' && w.data.hours === 5),
    ).toBe(true);
  });

  it('plans a mood write when mood_{date} score disagrees with a newer check-in', () => {
    const checkin = {
      ...blankCheckIn('2026-12-20'),
      mood: 2,
      updatedAt: 2000,
      createdAt: 1000,
    };
    const writes = planMigration({
      checkins: [checkin],
      episodes: [],
      sleepLogs: [],
      moodLogs: [
        {
          id: 'mood_2026-12-20',
          mood: 'calm',
          score: 10,
          createdAt: 1000,
          updatedAt: 1000,
          source: 'checkin',
          localDate: '2026-12-20',
          linkedCheckinDate: '2026-12-20',
        },
      ],
      now: 3000,
    });
    expect(
      writes.some((w) => w.collection === 'moodLogs' && w.data.score === 2),
    ).toBe(true);
  });
});

describe('P1-5/P1-6 dashboard + import honesty', () => {
  it('guest check-in sleep counts as today sleep on the dashboard', () => {
    const today = new Date();
    const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const checkin = {
      ...blankCheckIn(key),
      sleepHours: 6,
      sleepQuality: 'okay' as const,
    };
    const summary = summarizeDashboard({
      now: today,
      moods: [],
      checkins: [checkin],
      sleepLogs: [],
      sessions: [],
      records: [],
      episodes: [],
    });
    expect(summary.sleepToday?.hours).toBe(6);
    expect(summary.avgSleep7).toBe(6);
  });

  it('duplicate dailyCheckins dates keep the newest row on import validation', () => {
    const backup = validateBackup({
      schemaVersion: 2,
      app: 'panic-support-website',
      exportedAt: 5000,
      firestore: {
        dailyCheckins: [
          {
            id: 'a',
            date: '2026-12-20',
            sleepHours: 8,
            updatedAt: 4000,
            createdAt: 1,
          },
          {
            id: 'b',
            date: '2026-12-20',
            sleepHours: 3,
            updatedAt: 1000,
            createdAt: 1,
          },
        ],
      },
      local: {},
    });
    // importFirestore rewrites both to id=date; validation should collapse
    // to one row, the newest, so batch order cannot resurrect the stale one.
    expect(backup.firestore.dailyCheckins).toHaveLength(1);
    expect(backup.firestore.dailyCheckins[0].sleepHours).toBe(8);
  });

  it('rejects poison check-in fields instead of importing them', () => {
    expect(() =>
      validateBackup({
        schemaVersion: 2,
        app: 'panic-support-website',
        exportedAt: 5000,
        firestore: {
          dailyCheckins: [
            {
              id: '2026-12-20',
              date: '2026-12-20',
              sleepHours: 7,
              mood: 999,
              createdAt: 1,
            },
          ],
        },
        local: {},
      }),
    ).toThrow();
  });
});

describe('P0-2 wipe-generation pruning', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    tombstoneMock.wipedAt = 0;
    clearCheckInCache('user-a');
  });

  it('queued pre-wipe writes are pruned, deletes and tombstones exempt', async () => {
    await enqueuePendingSync('user-a', [
      {
        collection: 'dailyCheckins',
        docId: '2026-12-20',
        kind: 'replace',
        data: { note: 'old' },
      },
      { collection: 'episodes', docId: 'e1', kind: 'delete' },
      {
        collection: 'settings',
        docId: 'deletedCheckins',
        kind: 'replace',
        data: { dates: {} },
      },
    ]);
    // Delete-all happened on another device after these were queued.
    tombstoneMock.wipedAt = Date.now() + 1000;
    rememberWipedAt('user-a', tombstoneMock.wipedAt);
    const written: string[] = [];
    await processPendingSync('user-a', async (op) => {
      written.push(op.id);
    });
    expect(written).toEqual(['episodes/e1', 'settings/deletedCheckins']);
    expect((await readPendingSync('user-a')).queue).toEqual([]);
  });

  it('isPreWipeOp only prunes non-delete writes queued before the wipe', () => {
    const base = {
      id: 'episodes/e1',
      collection: 'episodes',
      docId: 'e1',
      attempts: 0,
    };
    expect(isPreWipeOp({ ...base, kind: 'upsert', queuedAt: 10 }, 20)).toBe(
      true,
    );
    expect(isPreWipeOp({ ...base, kind: 'upsert', queuedAt: 30 }, 20)).toBe(
      false,
    );
    expect(isPreWipeOp({ ...base, kind: 'delete', queuedAt: 10 }, 20)).toBe(
      false,
    );
  });
});

describe('P0-4/P1-1 routine delete-in-flight + episode double-count', () => {
  it('a routine item/log deleted during the pull stays deleted', () => {
    const item = {
      id: 'm1',
      name: 'Med',
      type: 'medicine' as const,
      times: ['08:00'],
      food: null,
      days: [],
      enabled: true,
      timeZone: 'Asia/Dhaka',
      scheduleVersion: 1,
      createdAt: 1,
      updatedAt: 1,
    };
    const log = {
      id: 'l1',
      itemId: 'm1',
      scheduledFor: '2026-12-20T08:00',
      status: 'taken' as const,
      at: '2026-12-20T08:01:00',
    };
    const out = reconcileRoutineAfterPull([item], [], [log], []);
    expect(out.items).toEqual([]);
    expect(out.log).toEqual([]);
    expect([...out.deletedItemIds]).toEqual(['m1']);
    expect(out.deletedLogKeys.size).toBe(1);
  });

  it('check-in save links the manual episode and deletes checkin_{date}', () => {
    const checkin = {
      ...blankCheckIn('2026-12-20'),
      panic: {
        ...blankCheckIn('2026-12-20').panic,
        hadEpisode: true,
        intensity: 7,
      },
      updatedAt: 2000,
    };
    const episodes = [
      {
        id: 'checkin_2026-12-20',
        symptoms: [],
        intensity: 7,
        context: '',
        afterwards: '',
        classification: 'yes' as const,
        minutesToNormal: null,
        createdAt: 1000,
        updatedAt: 1000,
        source: 'checkin' as const,
        localDate: '2026-12-20',
        linkedCheckinDate: '2026-12-20',
      },
      {
        id: 'manual-1',
        symptoms: ['Racing heart'],
        intensity: 8,
        context: 'bus',
        afterwards: 'sat down',
        classification: 'yes' as const,
        minutesToNormal: 20,
        createdAt: 3000,
        updatedAt: 3000,
        source: 'tracker' as const,
        localDate: '2026-12-20',
      },
    ];
    const action = planEpisodeSync(checkin, episodes, 4000);
    expect(action.kind).toBe('upsert');
    if (action.kind === 'upsert') {
      expect(action.id).toBe('manual-1');
      expect(action.alsoDelete).toEqual(['checkin_2026-12-20']);
      expect(action.episode.linkedCheckinDate).toBe('2026-12-20');
    }
  });
});
