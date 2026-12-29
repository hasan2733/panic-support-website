/**
 * #447 migration engine test matrix: fresh install, upgrade from
 * each prior version, interrupted migration, downgrade refusal,
 * quota rollback, verification failure, IndexedDB adapter.
 * Synthetic fixtures only — no real user data shapes.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import {
  createIndexedDbKvAdapter,
  createMemoryKvAdapter,
  fingerprintData,
  planMigration,
  recoverInterruptedMigration,
  runMigration,
  type KvAdapter,
  type MigrationStep,
} from './idbMigration';

const renameStep: MigrationStep = {
  id: 'v0-to-v1-rename',
  from: 0,
  to: 1,
  apply: (data) => {
    const next = new Map<string, string>();
    for (const [key, value] of data) {
      next.set(key.replace(/^old_/, 'new_'), value);
    }
    return next;
  },
};
const wrapStep: MigrationStep = {
  id: 'v1-to-v2-wrap',
  from: 1,
  to: 2,
  apply: (data) =>
    new Map([...data].map(([k, v]) => [k, JSON.stringify({ v })])),
};
const steps = [renameStep, wrapStep];

const seeded = () =>
  createMemoryKvAdapter(
    new Map([
      ['old_journal', 'envelope-a'],
      ['old_notes', 'envelope-b'],
    ]),
  );

describe('planMigration (#447)', () => {
  it('plans ordered steps and refuses downgrade/missing/overshoot', () => {
    expect(planMigration(0, 2, steps)).toMatchObject({ ok: true });
    expect(planMigration(2, 2, steps)).toEqual({ ok: true, steps: [] });
    expect(planMigration(2, 1, steps)).toMatchObject({
      ok: false,
      reason: 'downgrade',
    });
    expect(planMigration(0, 3, steps)).toMatchObject({
      ok: false,
      reason: 'missing-step',
    });
    expect(planMigration(-1, 1, steps)).toMatchObject({
      ok: false,
      reason: 'invalid-version',
    });
  });
});

describe('runMigration (#447)', () => {
  it('fresh install migrates an empty set and stamps the version', async () => {
    const adapter = createMemoryKvAdapter();
    expect(await runMigration(adapter, 2, steps)).toEqual({
      status: 'migrated',
      fromVersion: 0,
      toVersion: 2,
    });
    expect(await runMigration(adapter, 2, steps)).toEqual({
      status: 'already-current',
      version: 2,
    });
  });

  it('upgrade preserves every record through both steps', async () => {
    const adapter = seeded();
    const result = await runMigration(adapter, 2, steps, {
      verify: (before, after) => before.size === after.size,
    });
    expect(result.status).toBe('migrated');
    const dump = adapter.dump();
    expect(dump.get('new_journal')).toBe(JSON.stringify({ v: 'envelope-a' }));
    expect(dump.get('new_notes')).toBe(JSON.stringify({ v: 'envelope-b' }));
    expect(dump.has('old_journal')).toBe(false);
    // Journal + snapshot are cleaned up after success.
    expect([...dump.keys()].filter((k) => k.includes('migration'))).toEqual([]);
  });

  it('upgrade from v1 runs only the remaining step', async () => {
    const adapter = createMemoryKvAdapter(
      new Map([
        ['__psw_storage_version__', '1'],
        ['new_journal', 'envelope-a'],
      ]),
    );
    expect(await runMigration(adapter, 2, steps)).toMatchObject({
      status: 'migrated',
      fromVersion: 1,
    });
    expect(adapter.dump().get('new_journal')).toBe(
      JSON.stringify({ v: 'envelope-a' }),
    );
  });

  it('a throwing step rolls back to the exact pre-migration set', async () => {
    const adapter = seeded();
    const boom: MigrationStep = {
      id: 'v1-to-v2-boom',
      from: 1,
      to: 2,
      apply: () => {
        throw new Error('synthetic failure');
      },
    };
    const result = await runMigration(adapter, 2, [renameStep, boom]);
    expect(result).toMatchObject({ status: 'rolled-back', version: 0 });
    const dump = adapter.dump();
    expect(dump.get('old_journal')).toBe('envelope-a');
    expect(dump.get('old_notes')).toBe('envelope-b');
    expect(dump.has('new_journal')).toBe(false);
  });

  it('verification failure rolls back instead of swapping', async () => {
    const adapter = seeded();
    const result = await runMigration(adapter, 1, steps, {
      verify: () => false,
    });
    expect(result.status).toBe('rolled-back');
    expect(adapter.dump().get('old_journal')).toBe('envelope-a');
  });

  it('quota failure during swap keeps previous data (unavailable)', async () => {
    const inner = seeded();
    let puts = 0;
    const quota: KvAdapter = {
      ...inner,
      put: async (key, value) => {
        puts += 1;
        // Fail once the swap starts writing transformed keys.
        if (key.startsWith('new_')) {
          throw Object.assign(new Error('quota'), {
            name: 'QuotaExceededError',
          });
        }
        return inner.put(key, value);
      },
    };
    const result = await runMigration(quota, 1, steps);
    expect(result.status).toBe('unavailable');
    expect(puts).toBeGreaterThan(0);
    expect(inner.dump().get('old_journal')).toBe('envelope-a');
    expect(inner.dump().get('old_notes')).toBe('envelope-b');
  });

  it('interrupted migration (journal on load) restores the snapshot', async () => {
    const before = new Map([
      ['old_journal', 'envelope-a'],
      ['old_notes', 'envelope-b'],
    ]);
    const adapter = createMemoryKvAdapter(
      new Map([
        // Half-swapped live set + journal + snapshot, as a crash
        // mid-swap would leave behind.
        ['new_journal', 'partial'],
        ['__psw_storage_version__', '0'],
        [
          '__psw_migration_journal__',
          JSON.stringify({
            fromVersion: 0,
            toVersion: 1,
            stepIds: ['v0-to-v1-rename'],
            startedAt: 1,
            snapshotKeys: [...before.keys()],
            snapshotFingerprint: fingerprintData(before),
          }),
        ],
        ...[...before].map(
          ([k, v]) => [`__psw_migration_snapshot__:${k}`, v] as const,
        ),
      ]),
    );
    expect(await recoverInterruptedMigration(adapter)).toBe(0);
    const dump = adapter.dump();
    expect(dump.get('old_journal')).toBe('envelope-a');
    expect(dump.get('old_notes')).toBe('envelope-b');
    expect(dump.has('new_journal')).toBe(false);
    expect(dump.has('__psw_migration_journal__')).toBe(false);
  });

  it('a torn snapshot never replaces live data', async () => {
    const adapter = createMemoryKvAdapter(
      new Map([
        ['live', 'good'],
        [
          '__psw_migration_journal__',
          JSON.stringify({
            fromVersion: 0,
            toVersion: 1,
            stepIds: [],
            startedAt: 1,
            snapshotKeys: ['live'],
            snapshotFingerprint: 'does-not-match',
          }),
        ],
        ['__psw_migration_snapshot__:live', 'torn'],
      ]),
    );
    await recoverInterruptedMigration(adapter);
    expect(adapter.dump().get('live')).toBe('good');
  });

  it('downgrade is refused without touching data', async () => {
    const adapter = createMemoryKvAdapter(
      new Map([
        ['__psw_storage_version__', '2'],
        ['new_journal', 'envelope-a'],
      ]),
    );
    expect(await runMigration(adapter, 1, steps)).toMatchObject({
      status: 'refused',
    });
    expect(adapter.dump().get('new_journal')).toBe('envelope-a');
  });

  it('large synthetic set migrates with counts preserved', async () => {
    const rows = new Map(
      Array.from({ length: 2000 }, (_, i) => [
        `old_entry_${i}`,
        `envelope-${i}`,
      ]),
    );
    const adapter = createMemoryKvAdapter(rows);
    const result = await runMigration(adapter, 1, steps, {
      verify: (before, after) => before.size === after.size,
    });
    expect(result.status).toBe('migrated');
    expect(adapter.dump().get('new_entry_1999')).toBe('envelope-1999');
  });
});

describe('IndexedDB adapter (#447)', () => {
  beforeAll(() => installFakeIndexedDb());

  it('round-trips through IndexedDB and runs a migration', async () => {
    const adapter = createIndexedDbKvAdapter('psw-test-migration', 'kv');
    expect(adapter).not.toBeNull();
    await adapter!.put('old_journal', 'envelope-a');
    expect(await adapter!.get('old_journal')).toBe('envelope-a');
    const result = await runMigration(adapter!, 1, steps);
    expect(result.status).toBe('migrated');
    expect(await adapter!.get('new_journal')).toBe('envelope-a');
    expect(await adapter!.get('old_journal')).toBeNull();
  });
});
