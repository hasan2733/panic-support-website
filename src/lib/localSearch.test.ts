import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildLocalSearchIndex,
  buildLocalSearchIndexAsync,
  buildSnippetParts,
  checkInsToSearchDocs,
  episodesToSearchDocs,
  faithNotesToSearchDocs,
  queryLocalSearch,
  reflectionsToSearchDocs,
  romanBanglaKey,
  thoughtRecordsToSearchDocs,
  tokenize,
  type SearchDoc,
  textMatchesQuery,
} from './localSearch';
import { exportLocalData } from './dataStores';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

const sampleDocs: SearchDoc[] = [
  ...thoughtRecordsToSearchDocs([
    {
      id: 't1',
      situation: 'Crowded bus ride',
      automaticThought: 'My heart is racing during panic attack',
      evidenceFor: '',
      evidenceAgainst: 'Passed in 10 minutes before',
      alternativeThought: '',
      balancedResponse: 'Slow breathing helps calm my chest',
      nextAction: 'Drink water',
      entryMode: 'cbt',
      feelings: ['Anxious / on edge'],
      createdAt: 1_700_000_200_000,
    },
    {
      id: 't2',
      situation: 'রাতে ঘুম আসছে না',
      automaticThought: 'খুব ভয় লাগছে, বুক ধড়ফড় করছে',
      evidenceFor: '',
      evidenceAgainst: '',
      alternativeThought: '',
      balancedResponse: 'ধীরে শ্বাস নিলে শান্ত হওয়া যায়',
      nextAction: '',
      entryMode: 'quick',
      createdAt: 1_700_000_300_000,
    },
    {
      id: 't3',
      situation: 'Office meeting',
      automaticThought: 'khub bhoy lagchilo, ghum kom hoyeche',
      evidenceFor: '',
      evidenceAgainst: '',
      alternativeThought: '',
      balancedResponse: '',
      nextAction: '',
      entryMode: 'quick',
      createdAt: 1_700_000_400_000,
    },
  ]),
  ...faithNotesToSearchDocs([
    {
      id: 'f1',
      kind: 'gratitude',
      text: 'Grateful to my friend for listening calmly',
      createdAt: 1_700_000_100_000,
    },
  ]),
  ...reflectionsToSearchDocs([
    {
      id: 'r1',
      kind: 'weekly',
      text: 'Morning walk reduced restlessness before exams',
      createdAt: 1_700_000_050_000,
    },
  ]),
  ...episodesToSearchDocs([
    {
      id: 'e1',
      symptoms: ['dizzy', 'racing heart'],
      intensity: 7,
      context: 'Train station platform',
      afterwards: 'Sat quietly and drank water',
      classification: 'yes',
      minutesToNormal: 12,
      createdAt: 1_700_000_500_000,
    },
  ]),
  ...checkInsToSearchDocs([
    {
      date: '2026-12-26',
      sleepHours: 6,
      time: {
        withdrawal: 0,
        rituals: 0,
        pastimes: 0,
        activities: 8,
        games: 0,
        intimacy: 2,
      },
      followUps: {},
      egogram: {},
      mood: 6,
      anxietyAvg: 4,
      anxietyPeak: 6,
      anxietyNow: 3,
      panic: {
        hadEpisode: false,
        caffeine: '',
        place: '',
        sensation: '',
        fearedThought: '',
        beliefPeak: null,
        beliefAfter: null,
        avoidance: '',
        whatHelped: '',
      },
      note: 'Better energy after resting outside',
      createdAt: 1_700_000_600_000,
      updatedAt: 1_700_000_600_000,
    },
  ]),
];

describe('localSearch privacy-first on-device search (#386)', () => {
  beforeEach(() => {
    installFakeIndexedDb();
    localStorage.clear();
  });

  it('tokenizes English, Bengali script (keeping conjuncts), and digits cleanly', () => {
    expect(tokenize('Panic attack! 4-6 breathing.')).toEqual([
      'panic',
      'attack',
      '4',
      '6',
      'breathing',
    ]);
    expect(tokenize('খুব ভয় লাগছে, বুক ধড়ফড় করছে।')).toEqual([
      'খুব',
      'ভয়',
      'লাগছে',
      'বুক',
      'ধড়ফড়',
      'করছে',
    ]);
    expect(romanBanglaKey('bhoy')).toBe(romanBanglaKey('voy'));
    expect(romanBanglaKey('ghoom')).toBe(romanBanglaKey('ghum'));
  });

  it('finds English, Bengali script, and Roman Bangla matches with ranking & snippets', () => {
    const index = buildLocalSearchIndex(sampleDocs);

    // English exact & prefix
    const enHits = queryLocalSearch(index, 'breath calm');
    expect(enHits[0].doc.id).toBe('thought:t1');
    expect(enHits[0].snippetParts.some((p) => p.match)).toBe(true);

    // Bengali script
    const bnHits = queryLocalSearch(index, 'ভয় ঘুম');
    expect(bnHits[0].doc.id).toBe('thought:t2');

    // Roman Bangla variant spelling (`voy` matches `bhoy` AND Bengali `ভয়`!)
    const romanHits = queryLocalSearch(index, 'voy');
    expect(romanHits.map((r) => r.doc.id)).toContain('thought:t3');
    expect(romanHits.map((r) => r.doc.id)).toContain('thought:t2');

    // Roman Bangla `ghoom` matches `ghum` and `ঘুম`
    const ghoomHits = queryLocalSearch(index, 'ghoom');
    expect(ghoomHits.map((r) => r.doc.id)).toContain('thought:t3');
    expect(ghoomHits.map((r) => r.doc.id)).toContain('thought:t2');

    // Source filtering across episodes, faith, reflections, and check-ins
    expect(
      queryLocalSearch(index, 'station', { sources: ['episode'] }).map(
        (r) => r.doc.id,
      ),
    ).toEqual(['episode:e1']);
    expect(
      queryLocalSearch(index, 'station', { sources: ['faith'] }),
    ).toEqual([]);
    expect(
      queryLocalSearch(index, 'grateful', { sources: ['faith'] }).map(
        (r) => r.doc.id,
      ),
    ).toEqual(['faith:f1']);
    expect(
      queryLocalSearch(index, 'resting', { sources: ['checkin'] }).map(
        (r) => r.doc.id,
      ),
    ).toEqual(['checkin:2026-12-26']);
    expect(
      queryLocalSearch(index, 'exams', { sources: ['reflection'] }).map(
        (r) => r.doc.id,
      ),
    ).toEqual(['reflection:r1']);

    // Snippet stays structured (never raw HTML).
    const parts = buildSnippetParts('My heart is racing during <script>alert(1)</script>', ['racing']);
    expect(parts.some((p) => p.match && p.text.toLowerCase() === 'racing')).toBe(true);
  });

  it('never writes plaintext index or query to localStorage or export payloads', async () => {
    const beforeKeys = Object.keys(localStorage);
    const index = buildLocalSearchIndex(sampleDocs);
    const hits = queryLocalSearch(index, 'Crowded panic secret-query-token');
    expect(hits.length).toBeGreaterThan(0);

    expect(Object.keys(localStorage)).toEqual(beforeKeys);
    const exported = JSON.stringify(await exportLocalData(null));
    expect(exported).not.toContain('secret-query-token');
    expect(exported).not.toContain('localSearch');
    expect(exported).not.toContain('Crowded bus ride');
  });

  it('removes deleted/wiped content immediately and exposes nothing while PIN-locked', () => {
    const fullIndex = buildLocalSearchIndex(sampleDocs);
    expect(queryLocalSearch(fullIndex, 'station').length).toBe(1);

    // PIN locked: returns nothing even for an exact match.
    expect(
      queryLocalSearch(fullIndex, 'station', { locked: true }),
    ).toEqual([]);

    // Wipe / delete removes entries on immediate rebuild.
    const afterDelete = buildLocalSearchIndex(
      sampleDocs.filter((d) => d.id !== 'episode:e1'),
    );
    expect(queryLocalSearch(afterDelete, 'station')).toEqual([]);
    const afterWipe = buildLocalSearchIndex([]);
    expect(queryLocalSearch(afterWipe, 'panic')).toEqual([]);
  });

  it('handles 5,000 realistic EN/BN/Roman-Bangla entries quickly in memory', () => {
    const bulk: SearchDoc[] = Array.from({ length: 5000 }, (_, i) => ({
      id: `thought:b${i}`,
      source: i % 2 === 0 ? 'journal' : 'quick',
      title: `Entry ${i} ${i % 5 === 0 ? 'panic bus' : 'calm walk'}`,
      body:
        i % 3 === 0
          ? 'আজকে একটু অস্থির লাগছিল, ধীরে শ্বাস নিয়ে শান্ত হলাম।'
          : i % 3 === 1
            ? 'khub bhoy lagchilo but ghum bhalo hoyeche after drinking water'
            : 'Short breathing exercise helped settle racing heart and tension.',
      tags: ['breathing', 'calm'],
      createdAt: 1_700_000_000_000 + i,
    }));

    const buildStart = performance.now();
    const index = buildLocalSearchIndex(bulk);
    const buildMs = performance.now() - buildStart;

    const queryStart = performance.now();
    const hits = queryLocalSearch(index, 'voy ghum', { limit: 20 });
    const queryMs = performance.now() - queryStart;

    expect(hits).toHaveLength(20);
    // Log benchmark so verification output records exact measured timings.
    console.info(
      `[localSearch 5000-entry benchmark] build=${buildMs.toFixed(1)}ms query=${queryMs.toFixed(1)}ms`,
    );
    expect(buildMs).toBeLessThan(2000);
    expect(queryMs).toBeLessThan(500);
  });
});

describe('textMatchesQuery (#484 Learn Roman Bangla search)', () => {
  const sleepDoc = 'Sleep and ঘুম: a workbook about rest';
  const fearDoc = 'ভয় and fear: understanding panic';
  const breathDoc = 'শ্বাস breathing practice for calm';
  it('Roman Bangla queries match Bengali/English content', () => {
    expect(textMatchesQuery(sleepDoc, 'ghum')).toBe(true);
    expect(textMatchesQuery(sleepDoc, 'ghoom')).toBe(true);
    expect(textMatchesQuery(fearDoc, 'bhoy')).toBe(true);
    expect(textMatchesQuery(fearDoc, 'voy')).toBe(true);
    expect(textMatchesQuery(breathDoc, 'shash')).toBe(true);
    expect(textMatchesQuery(breathDoc, 'nishshash')).toBe(true);
    expect(textMatchesQuery('Worry and চিন্তা', 'tension')).toBe(true);
    expect(textMatchesQuery('Worry and চিন্তা', 'chinta')).toBe(true);
    expect(textMatchesQuery(fearDoc, 'panic')).toBe(true);
  });
  it('English and Bengali-script queries keep working', () => {
    expect(textMatchesQuery(sleepDoc, 'sleep')).toBe(true);
    expect(textMatchesQuery(sleepDoc, 'ঘুম')).toBe(true);
    expect(textMatchesQuery(breathDoc, 'breathing')).toBe(true);
  });
  it('multi-word queries match token-by-token across fields', () => {
    expect(textMatchesQuery(sleepDoc, 'ghum problem')).toBe(false);
    expect(
      textMatchesQuery('ঘুমের সমস্যা sleep problem help', 'ghum problem'),
    ).toBe(true);
    expect(textMatchesQuery('panic attack ভয়', 'panic attack')).toBe(true);
    expect(textMatchesQuery(sleepDoc, 'panic attack')).toBe(false);
  });
  it('no-result and empty queries behave honestly', () => {
    expect(textMatchesQuery(sleepDoc, 'xyzqq')).toBe(false);
    expect(textMatchesQuery(sleepDoc, '')).toBe(true);
    expect(textMatchesQuery(sleepDoc, '   ')).toBe(true);
  });
});

describe('chunked async index build with progress + cancel (#441)', () => {
  it('matches the sync builder and reports progress per chunk', async () => {
    const progress: { done: number; total: number }[] = [];
    const asyncIndex = await buildLocalSearchIndexAsync(sampleDocs, {
      chunkSize: 2,
      onProgress: (p) => progress.push(p),
    });
    expect(asyncIndex).not.toBeNull();
    expect(progress.length).toBeGreaterThan(1);
    expect(progress[progress.length - 1]).toEqual({
      done: sampleDocs.length,
      total: sampleDocs.length,
    });
    const syncIndex = buildLocalSearchIndex(sampleDocs);
    for (const q of ['panic', 'voy', 'ঘুম', 'breathing']) {
      expect(
        queryLocalSearch(asyncIndex!, q).map((r) => r.doc.id),
      ).toEqual(queryLocalSearch(syncIndex, q).map((r) => r.doc.id));
    }
  });

  it('cancel returns null and stops reporting progress', async () => {
    const controller = new AbortController();
    const progress: number[] = [];
    const result = await buildLocalSearchIndexAsync(sampleDocs, {
      chunkSize: 1,
      signal: controller.signal,
      onProgress: (p) => {
        progress.push(p.done);
        controller.abort();
      },
    });
    expect(result).toBeNull();
    expect(progress).toEqual([1]);
  });

  it('empty docs build an empty index', async () => {
    const index = await buildLocalSearchIndexAsync([]);
    expect(index?.docs.size).toBe(0);
    expect(queryLocalSearch(index!, 'panic')).toEqual([]);
  });
});
