import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import {
  __resetActiveDataScopeForTests,
  activateDataScope,
} from './dataStores';
import {
  buildIcs,
  clearRoutineCache,
  deleteRoutineItem,
  dueOccurrences,
  flushRoutineWrites,
  nextOccurrence,
  occurrencesForDate,
  readRoutineItems,
  routineJobId,
  sanitizeRoutineItem,
  upsertRoutineItem,
  type RoutineItem,
} from './routine';

const item = (over: Partial<RoutineItem> = {}): RoutineItem => ({
  id: 'item-1',
  name: 'Morning tablet',
  type: 'medicine',
  times: ['08:00'],
  food: 'after',
  days: [],
  enabled: true,
  timeZone: 'Asia/Dhaka',
  scheduleVersion: 1,
  createdAt: 1,
  updatedAt: 1,
  ...over,
});

beforeAll(() => installFakeIndexedDb());
beforeEach(() => {
  localStorage.clear();
  clearRoutineCache(null);
  __resetActiveDataScopeForTests();
  activateDataScope(null);
});

describe('F38 stored timezone + scheduleVersion (on #389 semantics)', () => {
  it('sanitizer keeps a valid IANA zone and version, repairs bad ones', () => {
    const clean = sanitizeRoutineItem({
      name: 'Tablet',
      type: 'medicine',
      times: ['08:00'],
      timeZone: 'America/New_York',
      scheduleVersion: 3,
    });
    expect(clean?.timeZone).toBe('America/New_York');
    expect(clean?.scheduleVersion).toBe(3);
    const repaired = sanitizeRoutineItem({
      name: 'Tablet',
      type: 'medicine',
      times: ['08:00'],
      timeZone: 'Mars/Olympus',
      scheduleVersion: 0,
    });
    expect(repaired?.timeZone).not.toBe('Mars/Olympus');
    expect(repaired?.scheduleVersion).toBe(1);
  });

  it('elapsed occurrence follows the stored zone, not the device', () => {
    const [occ] = occurrencesForDate(
      [item({ scheduleMode: 'elapsed' })],
      '2026-12-27',
    );
    expect(occ.at.toISOString()).toBe('2026-12-27T02:00:00.000Z'); // 08:00 +06
    const [ny] = occurrencesForDate(
      [item({ scheduleMode: 'elapsed', timeZone: 'America/New_York' })],
      '2026-12-27',
    );
    expect(ny.at.toISOString()).toBe('2026-12-27T13:00:00.000Z'); // 08:00 EST
  });

  it('nextOccurrence is computed in the item zone', () => {
    // 2026-12-27T01:00Z = 07:00 Dhaka, before the 08:00 dose.
    const next = nextOccurrence(
      item({ scheduleMode: 'elapsed' }),
      new Date('2026-12-27T01:00:00Z'),
    );
    expect(next?.scheduledFor).toBe('2026-12-27T08:00');
    expect(next?.at.toISOString()).toBe('2026-12-27T02:00:00.000Z');
  });

  it('dueOccurrences uses each item zone today', () => {
    // 2026-12-27T02:30Z = 08:30 Dhaka: inside the 60m due window.
    const due = dueOccurrences(
      [item({ scheduleMode: 'elapsed' })],
      [],
      new Date('2026-12-27T02:30:00Z'),
    );
    expect(due).toHaveLength(1);
    expect(due[0].scheduledFor).toBe('2026-12-27T08:00');
  });

  it('schedule edit bumps version and retires the old job id', () => {
    const saved = upsertRoutineItem({
      name: 'Tablet',
      type: 'medicine',
      times: ['08:00'],
      timeZone: 'Asia/Dhaka',
    })!;
    const [before] = occurrencesForDate([saved], '2026-12-27');
    const edited = upsertRoutineItem({ ...saved, times: ['09:00'] })!;
    expect(edited.scheduleVersion).toBe(saved.scheduleVersion + 1);
    const [after] = occurrencesForDate([edited], '2026-12-27');
    expect(routineJobId(after)).not.toBe(routineJobId(before));
    // A name-only edit is not a schedule change: same job identity.
    const renamed = upsertRoutineItem({ ...edited, name: 'Tablet AM' })!;
    expect(renamed.scheduleVersion).toBe(edited.scheduleVersion);
  });

  it('delete removes the item so no pending job can fire', async () => {
    const saved = upsertRoutineItem({
      name: 'Tablet',
      type: 'medicine',
      times: ['08:00'],
      timeZone: 'Asia/Dhaka',
    })!;
    await flushRoutineWrites();
    deleteRoutineItem(saved.id);
    await flushRoutineWrites();
    expect(readRoutineItems()).toEqual([]);
    expect(
      dueOccurrences(readRoutineItems(), [], new Date('2026-12-27T02:30:00Z')),
    ).toEqual([]);
  });

  it('.ics carries TZID for elapsed items and a versioned UID', () => {
    const ics = buildIcs(
      [item({ scheduleMode: 'elapsed', scheduleVersion: 2 })],
      new Date('2026-12-27T00:00:00Z'),
    );
    expect(ics).toContain('DTSTART;TZID=Asia/Dhaka:');
    expect(ics).toContain('UID:item-1-0800-v2@panic-support');
  });
});
