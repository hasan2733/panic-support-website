import { describe, expect, it } from 'vitest';
import { emptyTime, type DailyCheckIn } from './checkin';
import {
  blankCheckIn,
  canonicalMoodByDate,
  canonicalSleepByDate,
  checkinEpisodeId,
  countPanicEpisodes,
  dedupeEpisodes,
  dropPreWipeCheckins,
  isBlankCheckInDraft,
  derivedDaySummary,
  mergeCheckinDraft,
  moodLabelForScore,
  moodLogId,
  moodScoreOf,
  panicFieldsForDraft,
  planEpisodeSync,
  planMigration,
  sleepLogId,
  type EpisodeWithId,
  type MoodLogWithId,
  type SleepLogWithId,
} from './canonicalData';

const DATE = '2026-12-20';
const NOW = Date.parse('2026-12-20T20:00:00');

const checkin = (patch: Partial<DailyCheckIn> = {}): DailyCheckIn => ({
  date: DATE,
  sleepHours: 6.5,
  sleepQuality: 'poor',
  time: emptyTime(),
  followUps: {},
  egogram: {},
  mood: 4,
  anxietyAvg: 6,
  anxietyPeak: 9,
  anxietyNow: 3,
  panic: {
    hadEpisode: true,
    caffeine: 'more',
    place: 'bus',
    sensation: 'racing heart',
    fearedThought: 'I will faint',
    beliefPeak: 90,
    beliefAfter: 20,
    avoidance: 'skipped market',
    whatHelped: 'slow breathing',
    intensity: 8,
    minutesToNormal: 15,
  },
  note: '',
  createdAt: NOW - 1000,
  updatedAt: NOW - 1000,
  ...patch,
});

const episode = (patch: Partial<EpisodeWithId> = {}): EpisodeWithId => ({
  id: 'manual-1',
  symptoms: ['Racing heart'],
  intensity: 7,
  context: 'bus',
  afterwards: 'sat down',
  classification: 'yes',
  minutesToNormal: 10,
  createdAt: NOW - 5000,
  localDate: DATE,
  source: 'tracker',
  ...patch,
});

describe('episodes canonical: check-in auto-log', () => {
  it('creates deterministic checkin_{date} with source/localDate/timezone/linkage', () => {
    const action = planEpisodeSync(checkin(), [], NOW);
    expect(action.kind).toBe('upsert');
    if (action.kind !== 'upsert') return;
    expect(action.id).toBe(checkinEpisodeId(DATE));
    expect(action.episode).toMatchObject({
      source: 'checkin',
      localDate: DATE,
      linkedCheckinDate: DATE,
      classification: 'yes',
      intensity: 8,
      minutesToNormal: 15,
    });
    expect(action.episode.timezone).toBeTruthy();
    expect(action.episode.checkinPanic?.place).toBe('bus');
  });

  it('is idempotent: saving again updates the same document', () => {
    const first = planEpisodeSync(checkin(), [], NOW);
    if (first.kind !== 'upsert') throw new Error('expected upsert');
    const stored: EpisodeWithId = { ...first.episode, id: first.id };
    const second = planEpisodeSync(
      checkin({ panic: { ...checkin().panic, place: 'train' } }),
      [stored],
      NOW + 1000,
    );
    expect(second.kind).toBe('upsert');
    if (second.kind !== 'upsert') return;
    expect(second.id).toBe(first.id);
    expect(second.episode.context).toContain('train');
    expect(second.episode.createdAt).toBe(stored.createdAt);
  });

  it('manual tracker episode + check-in panic links instead of double-counting', () => {
    const manual = episode();
    const action = planEpisodeSync(checkin(), [manual], NOW);
    expect(action.kind).toBe('upsert');
    if (action.kind !== 'upsert') return;
    expect(action.id).toBe('manual-1');
    expect(action.episode.linkedCheckinDate).toBe(DATE);
    expect(action.episode.source).toBe('tracker');
    const all = dedupeEpisodes([{ ...action.episode, id: action.id }]);
    expect(countPanicEpisodes(all)).toBe(1);
  });

  it('removing panic in check-in deletes a check-in-created episode', () => {
    const linked = episode({
      id: checkinEpisodeId(DATE),
      source: 'checkin',
      linkedCheckinDate: DATE,
    });
    const noPanic = checkin({
      panic: { ...checkin().panic, hadEpisode: false },
    });
    expect(planEpisodeSync(noPanic, [linked], NOW)).toEqual({
      kind: 'delete',
      id: checkinEpisodeId(DATE),
    });
  });

  it('removing panic unlinks (keeps) a manual tracker episode', () => {
    const linked = episode({ linkedCheckinDate: DATE });
    const noPanic = checkin({
      panic: { ...checkin().panic, hadEpisode: false },
    });
    const action = planEpisodeSync(noPanic, [linked], NOW);
    expect(action.kind).toBe('unlink');
    if (action.kind !== 'unlink') return;
    expect(action.id).toBe('manual-1');
    expect(action.episode.linkedCheckinDate).toBeUndefined();
    expect(action.episode.classification).toBe('yes');
  });
});

describe('hidden duplicate + wipe guard', () => {
  it('panic removal also deletes the hidden checkin_{date} duplicate', () => {
    const manual = episode({ linkedCheckinDate: DATE });
    const hidden = episode({
      id: checkinEpisodeId(DATE),
      source: 'checkin',
      linkedCheckinDate: DATE,
    });
    const noPanic = checkin({
      panic: { ...checkin().panic, hadEpisode: false },
    });
    const action = planEpisodeSync(noPanic, [manual, hidden], NOW);
    expect(action.kind).toBe('unlink');
    if (action.kind !== 'unlink') return;
    expect(action.alsoDelete).toEqual([checkinEpisodeId(DATE)]);
  });

  it('migration does not fabricate a sleep log from the untouched 7h default', () => {
    const writes = planMigration({
      checkins: [
        checkin({
          sleepHours: 7,
          sleepQuality: undefined,
          mood: null,
          panic: { ...checkin().panic, hadEpisode: false },
        }),
      ],
      episodes: [],
      sleepLogs: [],
      moodLogs: [],
      now: NOW,
    });
    expect(writes).toEqual([]);
    // A recorded 7h (quality present) still migrates.
    const recorded = planMigration({
      checkins: [
        checkin({
          sleepHours: 7,
          sleepQuality: 'good',
          mood: null,
          panic: { ...checkin().panic, hadEpisode: false },
        }),
      ],
      episodes: [],
      sleepLogs: [],
      moodLogs: [],
      now: NOW,
    });
    expect(recorded.map((w) => w.collection)).toEqual(['sleepLogs']);
  });

  it('dropPreWipeCheckins drops stale local rows, keeps cloud/newer rows', () => {
    const stale = checkin({ updatedAt: 100 });
    const newer = checkin({ date: '2026-12-21', updatedAt: 300 });
    const inCloud = checkin({ date: '2026-12-19', updatedAt: 100 });
    expect(
      dropPreWipeCheckins(
        [stale, newer, inCloud],
        new Set(['2026-12-19']),
        200,
      ).map((c) => c.date),
    ).toEqual(['2026-12-21', '2026-12-19']);
    expect(dropPreWipeCheckins([stale], new Set(), 0)).toHaveLength(1);
  });
});

describe('classification counting', () => {
  it('no/unsure are never counted as panic', () => {
    const list = [
      episode({ id: 'a', classification: 'yes' }),
      episode({ id: 'b', classification: 'no' }),
      episode({ id: 'c', classification: 'unsure' }),
    ];
    expect(countPanicEpisodes(list)).toBe(1);
    const summary = derivedDaySummary(list, DATE, null);
    expect(summary.panicCount).toBe(1);
    expect(summary.notPanicCount).toBe(2);
    expect(summary.trackerOnly).toBe(true);
  });

  it('dedupe collapses checkin doc + linked manual for the same date', () => {
    const list = [
      episode({ id: 'manual-1', linkedCheckinDate: DATE }),
      episode({
        id: checkinEpisodeId(DATE),
        source: 'checkin',
        linkedCheckinDate: DATE,
      }),
      episode({ id: 'manual-2', createdAt: NOW }),
    ];
    const deduped = dedupeEpisodes(list);
    expect(deduped.map((e) => e.id).sort()).toEqual(['manual-1', 'manual-2']);
    // Two distinct manual attacks in a day still count as two.
    expect(countPanicEpisodes(deduped)).toBe(2);
  });

  it('tracker episode derives check-in panic fields without a check-in record', () => {
    const fields = panicFieldsForDraft(undefined, [episode()], DATE);
    // No linkage yet: nothing derived until linked/migrated.
    expect(fields).toBeNull();
    const linked = episode({ linkedCheckinDate: DATE, updatedAt: NOW });
    const derived = panicFieldsForDraft(undefined, [linked], DATE);
    expect(derived?.hadEpisode).toBe(true);
    expect(derived?.intensity).toBe(7);
    const reclassified = episode({
      linkedCheckinDate: DATE,
      classification: 'unsure',
      updatedAt: NOW,
    });
    expect(
      panicFieldsForDraft(checkin(), [reclassified], DATE)?.hadEpisode,
    ).toBe(false);
  });
});

describe('sleep + mood single source', () => {
  it('canonical sleep per date: latest wins, deterministic wins ties', () => {
    const logs: SleepLogWithId[] = [
      {
        id: 'random',
        date: DATE,
        hours: 5,
        quality: 'poor',
        createdAt: 100,
        updatedAt: 100,
      },
      {
        id: sleepLogId(DATE),
        date: DATE,
        hours: 6.5,
        quality: 'poor',
        createdAt: 50,
        updatedAt: 200,
      },
      {
        id: 'random2',
        date: DATE,
        hours: 9,
        quality: 'great',
        createdAt: 300,
        updatedAt: 150,
      },
    ];
    expect(canonicalSleepByDate(logs).get(DATE)?.hours).toBe(6.5);
  });

  it('canonical mood per date collapses dashboard corrections', () => {
    const logs: MoodLogWithId[] = [
      { id: 'm1', mood: 'low', createdAt: 100, localDate: DATE },
      { id: 'm2', mood: 'okay', createdAt: 200, localDate: DATE },
      {
        id: moodLogId(DATE),
        mood: 'tense',
        score: 4,
        createdAt: 150,
        updatedAt: 300,
        localDate: DATE,
      },
    ];
    const canonical = canonicalMoodByDate(logs).get(DATE);
    expect(canonical?.id).toBe(moodLogId(DATE));
    expect(moodScoreOf(canonical!)).toBe(4);
  });

  it('mood score/label mapping is consistent both ways', () => {
    expect(moodLabelForScore(0)).toBe('low');
    expect(moodLabelForScore(4)).toBe('tense');
    expect(moodLabelForScore(6)).toBe('anxious');
    expect(moodLabelForScore(8)).toBe('okay');
    expect(moodLabelForScore(10)).toBe('calm');
  });
});

describe('stale draft merge', () => {
  it('changed fields win, newer cloud fields survive', () => {
    const base = checkin({ note: 'base', mood: 4 });
    const draft = { ...base, note: 'my edit' };
    const newer = checkin({
      note: 'base',
      mood: 7,
      sleepHours: 8,
      updatedAt: NOW + 5000,
      panic: { ...base.panic, place: 'office' },
    });
    const merged = mergeCheckinDraft(base, draft, newer);
    expect(merged.note).toBe('my edit');
    expect(merged.mood).toBe(7);
    expect(merged.sleepHours).toBe(8);
    expect(merged.panic.place).toBe('office');
  });
});

describe('idempotent migration', () => {
  it('creates linked episode + deterministic sleep/mood, then no-ops', () => {
    const writes = planMigration({
      checkins: [checkin()],
      episodes: [],
      sleepLogs: [],
      moodLogs: [],
      now: NOW,
    });
    expect(writes.map((w) => `${w.collection}/${w.id}`).sort()).toEqual([
      `episodes/${checkinEpisodeId(DATE)}`,
      `moodLogs/${moodLogId(DATE)}`,
      `sleepLogs/${sleepLogId(DATE)}`,
    ]);
    // Apply writes and re-plan: nothing left to do.
    const episodes = writes
      .filter((w) => w.collection === 'episodes')
      .map((w) => ({ ...(w.data as object), id: w.id }) as EpisodeWithId);
    const sleepLogs = writes
      .filter((w) => w.collection === 'sleepLogs')
      .map((w) => ({ ...(w.data as object), id: w.id }) as SleepLogWithId);
    const moodLogs = writes
      .filter((w) => w.collection === 'moodLogs')
      .map((w) => ({ ...(w.data as object), id: w.id }) as MoodLogWithId);
    expect(
      planMigration({
        checkins: [checkin()],
        episodes,
        sleepLogs,
        moodLogs,
        now: NOW + 1,
      }),
    ).toEqual([]);
  });

  it('links an existing manual episode instead of creating a duplicate', () => {
    const writes = planMigration({
      checkins: [checkin()],
      episodes: [episode()],
      sleepLogs: [
        {
          id: sleepLogId(DATE),
          date: DATE,
          hours: 6.5,
          quality: 'poor',
          createdAt: 1,
          updatedAt: NOW,
        },
      ],
      moodLogs: [
        {
          id: moodLogId(DATE),
          mood: 'tense',
          score: 4,
          createdAt: 1,
          updatedAt: NOW,
          localDate: DATE,
        },
      ],
      now: NOW,
    });
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ collection: 'episodes', id: 'manual-1' });
  });

  it('never recreates a deleted check-in or deleted episode', () => {
    const base = {
      checkins: [checkin()],
      episodes: [] as EpisodeWithId[],
      sleepLogs: [] as SleepLogWithId[],
      moodLogs: [] as MoodLogWithId[],
      now: NOW,
    };
    expect(
      planMigration({ ...base, deletedCheckinDates: { [DATE]: NOW } }),
    ).toEqual([]);
    const writes = planMigration({
      ...base,
      deletedEpisodeIds: { [checkinEpisodeId(DATE)]: NOW },
    });
    expect(writes.some((w) => w.collection === 'episodes')).toBe(false);
  });

  it('newer manual sleep log updates the check-in instead of being overwritten', () => {
    const writes = planMigration({
      checkins: [
        checkin({
          panic: { ...checkin().panic, hadEpisode: false },
          mood: null,
        }),
      ],
      episodes: [],
      sleepLogs: [
        {
          id: 'manual-sleep',
          date: DATE,
          hours: 8,
          quality: 'good',
          createdAt: NOW,
          updatedAt: NOW + 10000,
        },
      ],
      moodLogs: [],
      now: NOW + 20000,
    });
    expect(writes).toEqual([
      expect.objectContaining({
        collection: 'dailyCheckins',
        id: DATE,
        data: expect.objectContaining({ sleepHours: 8, sleepQuality: 'good' }),
      }),
    ]);
  });

  it('blank draft defaults are not a check-in', () => {
    const blank = blankCheckIn(DATE, NOW);
    expect(blank.mood).toBeNull();
    expect(blank.panic.hadEpisode).toBe(false);
  });
});

describe('corrupt rows never crash canonical helpers', () => {
  it('dedupe/count/summary/migration tolerate malformed records', () => {
    const bad = [
      null,
      { id: 'e1', classification: 'yes', intensity: 'high', createdAt: 'x' },
      { classification: 'yes' },
    ] as never;
    expect(countPanicEpisodes(bad)).toBe(2);
    expect(dedupeEpisodes(bad)).toHaveLength(1);
    expect(() => derivedDaySummary(bad, DATE)).not.toThrow();
    expect(
      planMigration({
        checkins: [{ date: DATE, panic: null, mood: 'x' }, null] as never,
        episodes: bad,
        sleepLogs: [null] as never,
        moodLogs: [null] as never,
        now: NOW,
      }),
    ).toBeInstanceOf(Array);
    expect(() =>
      mergeCheckinDraft(
        {} as never,
        { date: DATE } as never,
        blankCheckIn(DATE, NOW),
      ),
    ).not.toThrow();
  });
});

describe('isBlankCheckInDraft (#317)', () => {
  const blank = () => blankCheckIn(DATE, NOW);

  it('blank defaults are empty, ignoring date/timestamps/timezone', () => {
    expect(isBlankCheckInDraft(blank())).toBe(true);
    expect(
      isBlankCheckInDraft({
        ...blank(),
        date: '2026-01-01',
        createdAt: 1,
        updatedAt: 2,
        timezone: 'Asia/Dhaka',
        note: '   \n\t ',
        panic: { ...blank().panic, place: '  ', sensation: ' ' },
        followUps: { games: '  ' },
      }),
    ).toBe(true);
  });

  it('any entered content counts, including explicit zeroes', () => {
    const cases: Partial<DailyCheckIn>[] = [
      { note: ' x ' },
      { sleepHours: 6.5 },
      { sleepQuality: 'okay' },
      { time: { ...emptyTime(), activities: 0.5 } },
      { followUps: { games: 'Night' } },
      { egogram: { cp1: 0 } },
      { egogram: { cp1: null } },
      { mood: 0 },
      { anxietyAvg: 0 },
      { anxietyPeak: 0 },
      { anxietyNow: 0 },
      { panic: { ...blank().panic, hadEpisode: true } },
      { panic: { ...blank().panic, caffeine: 'none' } },
      { panic: { ...blank().panic, place: 'bus' } },
      { panic: { ...blank().panic, beliefPeak: 0 } },
      { panic: { ...blank().panic, beliefAfter: 0 } },
      { panic: { ...blank().panic, intensity: 0 } },
      { panic: { ...blank().panic, minutesToNormal: 0 } },
    ];
    for (const patch of cases) {
      expect(isBlankCheckInDraft({ ...blank(), ...patch })).toBe(false);
    }
  });

  it('touched sleep counts even back at the 7h default', () => {
    expect(isBlankCheckInDraft(blank(), { sleepTouched: true })).toBe(false);
    expect(isBlankCheckInDraft(blank(), { sleepTouched: false })).toBe(true);
  });
});
