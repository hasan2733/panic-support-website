import { describe, expect, it } from 'vitest';
import {
  dropPreWipeCopingEntries,
  mergeCopingEntries,
  mergeLegacyCounts,
  type CopingEntry,
} from './copingEffectiveness';

/**
 * Property-style convergence tests for sync merge + tombstones (#446).
 *
 * The repo has no property-testing library (checked package.json:
 * no fast-check), and adding a dependency was out of scope, so this
 * uses a small seeded PRNG: every run generates the same random
 * operation sequences (deterministic, CI-stable), and a failure
 * prints the seed + iteration so the case can be committed as a
 * regression test. Properties asserted:
 * - merge convergence: any order/interleaving of device states
 *   converges to the same final state (unique updatedAt per version;
 *   exact-timestamp ties are local-wins by design, documented in
 *   mergeCopingEntries, so generators never emit tied versions with
 *   different payloads);
 * - idempotence: merging a state with itself / re-merging changes
 *   nothing;
 * - tombstone wins: a deleted record never resurrects from a stale
 *   device, in any merge order;
 * - wipe guard: pre-wipe entries absent from cloud are dropped and
 *   cannot be re-pushed by a second device;
 * - clock skew: a device hours/days ahead still converges (its
 *   newer updatedAt wins, deterministically, on every device).
 */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BASE = 1_700_000_000_000;
let stampSeq = 0;
function entry(id: string, updatedAt: number, after: number): CopingEntry {
  return {
    id,
    techniqueId: 'box-breathing',
    kind: 'technique',
    distressBefore: 8,
    distressAfter: after,
    helpful: 'yes',
    source: 'practice',
    createdAt: BASE,
    updatedAt,
  };
}

interface Scenario {
  devices: CopingEntry[][];
  tombstones: Record<string, number>;
}

function scenario(rand: () => number): Scenario {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  const devices: CopingEntry[][] = [[], [], []];
  const tombstones: Record<string, number> = {};
  // Random create/update/delete ops; each version gets a unique,
  // increasing updatedAt so convergence is well-defined. Device 2's
  // clock is skewed +2 days (its stamps jump ahead).
  const ops = 4 + Math.floor(rand() * 14);
  for (let op = 0; op < ops; op += 1) {
    stampSeq += 1;
    const device = Math.floor(rand() * devices.length);
    const skew = device === 2 ? 2 * 86_400_000 : 0;
    const at = BASE + stampSeq * 1000 + skew;
    const id = ids[Math.floor(rand() * ids.length)];
    const roll = rand();
    if (roll < 0.2) {
      tombstones[id] = Math.max(tombstones[id] ?? 0, at);
    } else {
      const list = devices[device].filter((e) => e.id !== id);
      list.push(entry(id, at, Math.floor(rand() * 11)));
      devices[device] = list;
    }
  }
  return { devices, tombstones };
}

const key = (entries: readonly CopingEntry[]) =>
  entries
    .map((e) => `${e.id}@${e.updatedAt}:${e.distressAfter}`)
    .sort()
    .join('|');

describe('sync merge convergence properties (#446)', () => {
  it('any merge order converges; idempotent; tombstones never resurrect', () => {
    for (let iter = 0; iter < 300; iter += 1) {
      const rand = mulberry32(0x446000 + iter);
      const { devices, tombstones } = scenario(rand);
      const [d0, d1, d2] = devices;
      const orders = [
        mergeCopingEntries(mergeCopingEntries(d0, d1, tombstones), d2, tombstones),
        mergeCopingEntries(mergeCopingEntries(d2, d1, tombstones), d0, tombstones),
        mergeCopingEntries(d0, mergeCopingEntries(d1, d2, tombstones), tombstones),
        mergeCopingEntries(d2, mergeCopingEntries(d0, d1, tombstones), tombstones),
      ];
      const expected = key(orders[0]);
      for (const result of orders) {
        expect(key(result), `seed iter ${iter}`).toBe(expected);
        // Idempotence: re-merging the converged state changes nothing.
        expect(key(mergeCopingEntries(result, result, tombstones))).toBe(
          expected,
        );
        // Tombstone wins over every surviving copy.
        for (const e of result) {
          expect(tombstones[e.id] ?? 0).toBeLessThan(e.updatedAt);
        }
      }
      // A stale device re-syncing after convergence cannot resurrect
      // or roll back the converged state.
      for (const stale of devices) {
        expect(
          key(mergeCopingEntries(orders[0], stale, tombstones)),
          `stale re-sync iter ${iter}`,
        ).toBe(expected);
      }
    }
  });

  it('wipe guard: pre-wipe entries absent from cloud never come back', () => {
    for (let iter = 0; iter < 200; iter += 1) {
      const rand = mulberry32(0x446100 + iter);
      const wipedAt = BASE + 500_000;
      const entries: CopingEntry[] = [];
      const cloudIds = new Set<string>();
      for (let i = 0; i < 8; i += 1) {
        const id = `e${i}`;
        const updatedAt = BASE + Math.floor(rand() * 1_000_000);
        entries.push(entry(id, updatedAt, 3));
        if (rand() < 0.4) cloudIds.add(id);
      }
      const kept = dropPreWipeCopingEntries(entries, cloudIds, wipedAt);
      for (const e of kept) {
        expect(cloudIds.has(e.id) || e.updatedAt > wipedAt).toBe(true);
      }
      // Re-applying the guard (second device) is a no-op.
      expect(dropPreWipeCopingEntries(kept, cloudIds, wipedAt)).toEqual(kept);
    }
  });

  it('legacy counts merge is commutative and idempotent', () => {
    for (let iter = 0; iter < 200; iter += 1) {
      const rand = mulberry32(0x446200 + iter);
      const make = () => {
        const out: Record<string, { helped: number; notHelped: number }> = {};
        for (const id of ['slow-breathing', 'grounding-54321', 'let-it-be']) {
          if (rand() < 0.7) {
            out[id] = {
              helped: Math.floor(rand() * 10),
              notHelped: Math.floor(rand() * 10),
            };
          }
        }
        return out;
      };
      const a = make();
      const b = make();
      expect(mergeLegacyCounts(a, b)).toEqual(mergeLegacyCounts(b, a));
      expect(mergeLegacyCounts(a, a)).toEqual(mergeLegacyCounts(a, {}));
    }
  });
});
