import { describe, expect, it } from 'vitest';
import {
  buildAllData,
  filterAllData,
  hasAnyData,
  noteKeywords,
  thoughtRecordToNote,
} from './allData';
import { buildSummary } from './summary';
import { aggregate } from './aggregate';
import { allDataToCsv } from './csv';
import { reflectionStorageKey, loadReflections } from '../lib/dramaTriangle';

const ms = (d: string) => Date.parse(`${d}T12:00:00`);

describe('all-data report adapter', () => {
  it('sleep/mood duplicates collapse to one canonical entry per date', () => {
    const all = buildAllData({
      sleepLogs: [
        {
          date: '2026-12-23',
          hours: 5,
          quality: 'poor',
          createdAt: ms('2026-12-23'),
        },
        // Newer correction for the same night wins.
        {
          id: 'sleep_2026-12-23',
          date: '2026-12-23',
          hours: 7,
          quality: 'good',
          createdAt: ms('2026-12-23'),
          updatedAt: ms('2026-12-24'),
        } as never,
        // Corrupt row dropped, not averaged as 0 hours.
        {
          date: '2026-12-22',
          hours: 'x',
          quality: 'okay',
          createdAt: ms('2026-12-22'),
        } as never,
      ],
      moodLogs: [
        { mood: 'low', createdAt: ms('2026-12-23') },
        {
          id: 'mood_2026-12-23',
          mood: 'calm',
          localDate: '2026-12-23',
          createdAt: ms('2026-12-25'),
          updatedAt: ms('2026-12-25'),
        } as never,
      ],
    });
    expect(all.sleepLogs).toEqual([
      { date: '2026-12-23', hours: 7, quality: 'good' },
    ]);
    // Backfilled mood counts on its localDate, once.
    expect(all.moodLogs).toEqual([{ date: '2026-12-23', mood: 'calm' }]);
  });

  it('labels CBT vs quick notes and joins CBT fields', () => {
    const cbt = thoughtRecordToNote({
      situation: 'Class presentation',
      automaticThought: 'I will panic',
      evidenceFor: '',
      evidenceAgainst: 'Last time was okay',
      alternativeThought: 'I can pause',
      balancedResponse: '',
      nextAction: 'Practice once',
      entryMode: 'cbt',
      createdAt: ms('2026-12-20'),
    });
    expect(cbt.kind).toBe('cbt');
    expect(cbt.text).toContain('Evidence against: Last time was okay');
    const quick = thoughtRecordToNote({
      situation: '',
      automaticThought: 'Tense before exam',
      evidenceFor: '',
      evidenceAgainst: '',
      alternativeThought: '',
      balancedResponse: '',
      nextAction: '',
      entryMode: 'quick',
      feelings: ['anxious'],
      intensity: 7,
      createdAt: ms('2026-12-21'),
    });
    expect(quick.kind).toBe('quick');
    expect(quick.feelings).toEqual(['anxious']);
  });

  it('merges all sources and filters by calendar period', () => {
    const all = buildAllData({
      thoughtRecords: [
        {
          situation: 'Exam',
          automaticThought: 'Fail',
          evidenceFor: '',
          evidenceAgainst: '',
          alternativeThought: '',
          balancedResponse: '',
          nextAction: '',
          entryMode: 'quick',
          createdAt: ms('2026-12-23'),
        },
      ],
      episodes: [
        {
          symptoms: ['racing heart'],
          intensity: 8,
          context: 'Bus',
          afterwards: 'Sat down',
          classification: 'yes',
          minutesToNormal: 20,
          createdAt: ms('2026-12-23'),
        },
      ],
      sleepLogs: [
        {
          date: '2026-12-23',
          hours: 5.5,
          quality: 'poor',
          createdAt: ms('2026-12-23'),
        },
        {
          date: '2026-11-01',
          hours: 8,
          quality: 'good',
          createdAt: ms('2026-11-01'),
        },
      ],
      moodLogs: [{ mood: 'anxious', createdAt: ms('2026-12-23') }],
      faithNotes: [
        {
          kind: 'gratitude',
          text: 'Family called',
          createdAt: ms('2026-12-22'),
        },
      ],
      drama: [
        {
          id: '1',
          date: '2026-12-23',
          scenarioId: 'exam',
          enteredAs: 'victim',
          path: ['victim', 'adult'],
          exited: true,
          trigger: 'exam',
        },
      ],
    });
    expect(hasAnyData(all)).toBe(true);
    const week = filterAllData(all, '2026-12-18', '2026-12-24');
    expect(week.notes).toHaveLength(2);
    expect(week.trackerEpisodes).toHaveLength(1);
    expect(week.sleepLogs).toHaveLength(1); // November log excluded
    expect(week.drama).toHaveLength(1);
  });

  it('notes-only data still produces a summary with numbers, no diagnosis', () => {
    const extra = buildAllData({
      thoughtRecords: [
        {
          situation: 'Exam exam',
          automaticThought: 'exam fear',
          evidenceFor: '',
          evidenceAgainst: '',
          alternativeThought: '',
          balancedResponse: '',
          nextAction: '',
          entryMode: 'cbt',
          feelings: ['anxious'],
          createdAt: ms('2026-12-20'),
        },
        {
          situation: 'Exam again',
          automaticThought: 'exam worry',
          evidenceFor: '',
          evidenceAgainst: '',
          alternativeThought: '',
          balancedResponse: '',
          nextAction: '',
          entryMode: 'quick',
          feelings: ['anxious'],
          createdAt: ms('2026-12-21'),
        },
      ],
    });
    const summary = buildSummary(
      { d: aggregate([], 7), extra, daysInPeriod: 7 },
      'en',
    );
    const text = summary.join(' ');
    expect(text).toContain('1 CBT notes, 1 quick notes');
    expect(text.toLowerCase()).not.toContain('you have');
    expect(noteKeywords(extra.notes)[0]).toEqual(['exam', 2]);
    const bn = buildSummary(
      { d: aggregate([], 7), extra, daysInPeriod: 7 },
      'bn',
    ).join(' ');
    expect(bn).toContain('CBT');
  });

  it('CSV includes notes and episodes sections with formula guard', () => {
    const extra = buildAllData({
      thoughtRecords: [
        {
          situation: '=cmd',
          automaticThought: 'x',
          evidenceFor: '',
          evidenceAgainst: '',
          alternativeThought: '',
          balancedResponse: '',
          nextAction: '',
          entryMode: 'quick',
          createdAt: ms('2026-12-20'),
        },
      ],
      episodes: [
        {
          symptoms: ['dizzy'],
          intensity: 6,
          context: 'Market',
          afterwards: '',
          classification: 'unsure',
          minutesToNormal: null,
          createdAt: ms('2026-12-20'),
        },
      ],
    });
    const csv = allDataToCsv([], extra);
    expect(csv).toContain('# notes');
    expect(csv).toContain('# tracker_episodes');
    expect(csv).toContain('Situation: =cmd'); // cell does not start with =, no formula risk
  });

  it('drama reflections are account-scoped (no cross-account leak)', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null };
    store.set(
      reflectionStorageKey('uid-a'),
      JSON.stringify([
        {
          id: '1',
          date: '2026-12-20',
          scenarioId: 'x',
          enteredAs: 'victim',
          path: ['victim'],
          exited: false,
          trigger: '',
        },
      ]),
    );
    expect(loadReflections(storage, 'uid-a')).toHaveLength(1);
    expect(loadReflections(storage, 'uid-b')).toHaveLength(0);
    expect(loadReflections(storage, null)).toHaveLength(0);
  });
});

describe('all-data csv formula guard (free-text cells)', () => {
  it('guards a faith note whose text starts with a formula prefix', () => {
    const extra = buildAllData({
      faithNotes: [
        { kind: 'gratitude', text: '=1+1', createdAt: ms('2026-12-22') },
        { kind: 'gratitude', text: '+1+1', createdAt: ms('2026-12-22') },
        { kind: 'gratitude', text: '-1+1', createdAt: ms('2026-12-22') },
        { kind: 'gratitude', text: '@SUM(A1)', createdAt: ms('2026-12-22') },
      ],
    });
    const lines = allDataToCsv([], extra).split('\n');
    expect(lines).toContain("2026-12-22,faith,,,'=1+1,gratitude,,");
    expect(lines).toContain("2026-12-22,faith,,,'+1+1,gratitude,,");
    expect(lines).toContain("2026-12-22,faith,,,'-1+1,gratitude,,");
    expect(lines).toContain("2026-12-22,faith,,,'@SUM(A1),gratitude,,");
  });
  it('guards an episode context that starts with a formula prefix', () => {
    const extra = buildAllData({
      episodes: [
        {
          symptoms: ['dizzy'],
          intensity: 6,
          context: '@SUM(A1)',
          afterwards: '',
          classification: 'unsure',
          minutesToNormal: null,
          createdAt: ms('2026-12-20'),
        },
      ],
    });
    expect(allDataToCsv([], extra).split('\n')).toContain(
      "2026-12-20,6,dizzy,'@SUM(A1),,unsure,,,",
    );
  });
  it('leaves formula characters in the middle of an episode context unchanged', () => {
    const extra = buildAllData({
      episodes: [
        {
          symptoms: ['dizzy'],
          intensity: 6,
          context: 'Bus=queue+wait',
          afterwards: '',
          classification: 'unsure',
          minutesToNormal: null,
          createdAt: ms('2026-12-20'),
        },
      ],
    });
    expect(allDataToCsv([], extra).split('\n')).toContain(
      '2026-12-20,6,dizzy,Bus=queue+wait,,unsure,,,',
    );
  });
  it('guards a drama trigger that starts with a formula prefix', () => {
    const extra = buildAllData({
      drama: [
        {
          id: '1',
          date: '2026-12-23',
          scenarioId: 'exam',
          enteredAs: 'victim',
          path: ['victim', 'adult'],
          exited: true,
          trigger: '-Exam',
        },
      ],
    });
    expect(allDataToCsv([], extra).split('\n')).toContain(
      "2026-12-23,victim,victim > adult,true,'-Exam",
    );
  });
});

describe('all-data learning/games/support + corrupt rows', () => {
  it('learning progress state, games, and count-only support network', () => {
    const all = buildAllData({
      learningProgress: {
        docs: {
          'panic-basics': {
            readSectionIds: ['a', 'b'],
            updatedAt: ms('2026-12-23'),
            mcq: { rounds: 2, bestScore: 4, bestTotal: 5 },
          },
        },
      },
      calmGames: [
        { gameId: 'breathing-bubble', date: '2026-12-23', minutes: 3 },
      ],
      trustedContacts: [{ name: 'Secret Name', phone: '017' }, { name: 'B' }],
      emergencyContacts: { contacts: [{ name: 'Maa', phone: '01' }] },
      reachOuts: [{ date: '2026-12-23' }, { date: '2026-11-01' }],
    });
    expect(all.learning).toEqual([
      {
        date: '2026-12-23',
        refId: 'panic-basics',
        sectionsRead: 2,
        mcqRounds: 2,
        bestScore: 4,
        bestTotal: 5,
      },
    ]);
    expect(all.games).toHaveLength(1);
    expect(all.supportNetwork).toMatchObject({
      trustedContacts: 2,
      emergencyContacts: 1,
      reachOutTotal: 2,
    });
    // No contact PII anywhere in the report data.
    expect(JSON.stringify(all)).not.toContain('Secret Name');
    expect(JSON.stringify(all)).not.toContain('017');
    const week = filterAllData(all, '2026-12-18', '2026-12-24');
    expect(week.learning).toHaveLength(1);
    expect(week.supportNetwork?.reachOutDates).toEqual(['2026-12-23']);
    expect(week.supportNetwork?.reachOutTotal).toBe(2);
    expect(hasAnyData(week)).toBe(true);
  });

  it('signed-in game practiceSessions appear in practice once and in games (#345)', () => {
    const all = buildAllData({
      practiceSessions: [
        {
          techniqueId: 'game-ripples',
          kind: 'game',
          count: 10,
          practicedOn: '2026-12-23',
          createdAt: ms('2026-12-23'),
        },
        {
          techniqueId: 'box-breathing',
          kind: 'technique',
          minutes: 4,
          practicedOn: '2026-12-23',
          createdAt: ms('2026-12-23'),
        },
      ],
      calmGames: [
        { gameId: 'worry', practicedOn: '2026-12-22', createdAt: ms('2026-12-22') },
      ],
    });
    expect(all.practice).toHaveLength(2);
    expect(all.games).toEqual([
      { date: '2026-12-22', gameId: 'worry', minutes: null },
      { date: '2026-12-23', gameId: 'ripples', minutes: null },
    ]);
    const week = filterAllData(all, '2026-12-23', '2026-12-23');
    expect(week.games).toHaveLength(1);
    expect(week.practice).toHaveLength(2);
  });

  it('sleep/mood duplicates collapse to one canonical day', () => {
    const all = buildAllData({
      sleepLogs: [
        { date: '2026-12-23', hours: 5, quality: 'poor', createdAt: 100 },
        {
          date: '2026-12-23',
          hours: 8,
          quality: 'good',
          createdAt: 100,
          updatedAt: 200,
        } as never,
        { date: '2026-12-24', hours: 0, quality: 'poor', createdAt: 100 },
      ],
      moodLogs: [
        { mood: 'low', createdAt: ms('2026-12-25') },
        {
          mood: 'calm',
          createdAt: ms('2026-12-25'),
          localDate: '2026-12-23',
          updatedAt: ms('2026-12-25') + 1,
        } as never,
      ],
    });
    expect(all.sleepLogs).toEqual([
      { date: '2026-12-23', hours: 8, quality: 'good' },
    ]);
    // Backfilled mood counts on its localDate, not creation day.
    expect(all.moodLogs).toEqual([
      { date: '2026-12-23', mood: 'calm' },
      { date: '2026-12-25', mood: 'low' },
    ]);
  });

  it('corrupt rows are skipped/degraded, never crash', () => {
    const all = buildAllData({
      thoughtRecords: [{ situation: 42, createdAt: 'x' }, null] as never,
      faithNotes: [{ kind: 'note', text: 9, createdAt: NaN }] as never,
      episodes: [
        { symptoms: 'racing', intensity: 'high', createdAt: -1 },
      ] as never,
      sleepLogs: [{ date: 'not-a-date', hours: 'x' }] as never,
      drama: [{ id: '1' }] as never,
      chatMessages: [{ role: 'user', createdAt: NaN }] as never,
      learningProgress: { docs: { d: null, e: { updatedAt: 'x' } } } as never,
    });
    expect(all.notes).toEqual([]);
    expect(all.trackerEpisodes).toEqual([]);
    expect(all.sleepLogs).toEqual([]);
    expect(all.drama).toEqual([]);
    expect(all.chatDays).toEqual([]);
    expect(all.learning).toEqual([]);
    expect(hasAnyData(all)).toBe(false);
  });
});
