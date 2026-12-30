import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import {
  LEARNING_PROGRESS_EVENT,
  REVIEW_DECK_CAP,
  REVIEW_DUE_MS,
  docProgressPercent,
  dueReviewCount,
  dueReviewItems,
  emptyLearningProgress,
  learningProgressStorageKey,
  loadLearningProgress,
  markSectionRead,
  parseLearningProgress,
  recordMcqResult,
  saveLearningProgress,
  serializeLearningProgress,
  clearLearningProgressCache,
  flushLearningProgressWrites,
  loadLearningProgressAsync,
  stepFontScale,
  updateReviewDeck,
} from './learningProgress';
import {
  clearLocalData,
  exportLocalData,
  importLocalData,
} from './dataStores';

beforeAll(() => installFakeIndexedDb());

describe('learning progress store', () => {
  beforeEach(() => {
    localStorage.clear();
    clearLearningProgressCache(null);
    clearLearningProgressCache('user-a');
  });

  it('marks sections read/unread and derives percent from real sections only', () => {
    let p = emptyLearningProgress();
    p = markSectionRead(p, 'resource:cci-panic', 'overview', true, 1000);
    p = markSectionRead(p, 'resource:cci-panic', 'overview', true, 1001);
    p = markSectionRead(p, 'resource:cci-panic', 'key-points', true, 1002);
    expect(p.docs['resource:cci-panic'].readSectionIds).toEqual([
      'overview',
      'key-points',
    ]);
    expect(
      docProgressPercent(p, 'resource:cci-panic', [
        'overview',
        'key-points',
        'reflect',
      ]),
    ).toBe(67);
    // Stale section ids from an older version do not inflate progress.
    expect(docProgressPercent(p, 'resource:cci-panic', ['overview'])).toBe(100);
    p = markSectionRead(p, 'resource:cci-panic', 'overview', false, 1003);
    expect(
      docProgressPercent(p, 'resource:cci-panic', ['overview', 'key-points']),
    ).toBe(50);
    expect(docProgressPercent(p, 'missing', [])).toBe(0);
  });

  it('records MCQ rounds, last and best score', () => {
    let p = emptyLearningProgress();
    p = recordMcqResult(p, 'book:x', 2, 3, 1000);
    p = recordMcqResult(p, 'book:x', 1, 4, 2000);
    const mcq = p.docs['book:x'].mcq;
    expect(mcq.rounds).toBe(2);
    expect(mcq.lastScore).toBe(1);
    expect(mcq.bestScore).toBe(2);
    expect(mcq.bestTotal).toBe(3);
    expect(mcq.correctTotal).toBe(3);
    expect(mcq.questionsTotal).toBe(7);
    // Score can never exceed total, and empty rounds are ignored.
    p = recordMcqResult(p, 'book:x', 99, 4, 3000);
    expect(p.docs['book:x'].mcq.lastScore).toBe(4);
    expect(recordMcqResult(p, 'book:x', 0, 0)).toBe(p);
  });

  it('steps font scale within bounds', () => {
    let p = emptyLearningProgress();
    p = stepFontScale(p, 1);
    expect(p.fontScale).toBe(1.15);
    p = stepFontScale(stepFontScale(p, 1), 1);
    expect(p.fontScale).toBe(1.3);
    p = stepFontScale(stepFontScale(stepFontScale(p, -1), -1), -1);
    expect(p.fontScale).toBe(0.9);
    expect(stepFontScale(p, -1).fontScale).toBe(0.9);
  });

  it('sanitizes corrupt or imported data', () => {
    expect(parseLearningProgress(null)).toEqual(emptyLearningProgress());
    expect(parseLearningProgress('junk')).toEqual(emptyLearningProgress());
    const parsed = parseLearningProgress({
      version: 99,
      fontScale: 7,
      docs: {
        'resource:a': {
          readSectionIds: ['overview', 'overview', 42, ''],
          updatedAt: 'soon',
          mcq: { rounds: -3, lastScore: 2.9 },
        },
        bad: 'nope',
      },
    });
    expect(parsed.fontScale).toBe(1);
    expect(parsed.docs['resource:a'].readSectionIds).toEqual(['overview']);
    expect(parsed.docs['resource:a'].mcq.rounds).toBe(0);
    expect(parsed.docs['resource:a'].mcq.lastScore).toBe(2);
    expect(parsed.docs.bad).toBeUndefined();
  });

  it('round-trips through export serialization and localStorage with a sync event', async () => {
    let p = markSectionRead(
      emptyLearningProgress(),
      'article:1',
      'abstract',
      true,
      5000,
    );
    p = recordMcqResult(p, 'article:1', 3, 4, 6000);
    expect(parseLearningProgress(serializeLearningProgress(p))).toEqual(p);

    const listener = vi.fn();
    window.addEventListener(LEARNING_PROGRESS_EVENT, listener);
    saveLearningProgress(p);
    window.removeEventListener(LEARNING_PROGRESS_EVENT, listener);
    expect(listener).toHaveBeenCalledTimes(1);
    // Encrypted at rest (#512): no plain doc ids in localStorage.
    await flushLearningProgressWrites();
    const raw = localStorage.getItem(learningProgressStorageKey());
    expect(raw).toBeTruthy();
    expect(raw).not.toContain('article:1');
    expect(JSON.parse(raw as string)).toMatchObject({ v: 2 });
    expect(loadLearningProgress()).toEqual(p);
    clearLearningProgressCache(null);
    expect(await loadLearningProgressAsync()).toEqual(p);
  });

  it('migrates legacy plain JSON; corrupt ciphertext is empty (#512)', async () => {
    const legacy = markSectionRead(
      emptyLearningProgress(),
      'article:legacy',
      'intro',
      true,
      7000,
    );
    localStorage.setItem(
      learningProgressStorageKey(),
      JSON.stringify(legacy),
    );
    expect(loadLearningProgress()).toEqual(legacy);
    await flushLearningProgressWrites();
    expect(localStorage.getItem(learningProgressStorageKey())).not.toContain(
      'article:legacy',
    );
    const corrupt = JSON.stringify({ v: 1, iv: 'AAAA', data: 'AAAA' });
    localStorage.setItem(learningProgressStorageKey(), corrupt);
    clearLearningProgressCache(null);
    expect(await loadLearningProgressAsync()).toEqual(emptyLearningProgress());
    expect(localStorage.getItem(learningProgressStorageKey())).toBe(corrupt);
  });

  it('export/import round-trips; wipe/logout leave no residue (#512)', async () => {
    const p = markSectionRead(
      emptyLearningProgress(),
      'article:1',
      'abstract',
      true,
      5000,
    );
    saveLearningProgress(p, 'user-a');
    await flushLearningProgressWrites('user-a');
    const local = await exportLocalData('user-a');
    expect(
      (local.learningProgress as typeof p).docs['article:1'].readSectionIds,
    ).toEqual(['abstract']);
    await clearLocalData('user-a', { reason: 'logout' });
    expect(localStorage.getItem(learningProgressStorageKey('user-a'))).toBeNull();
    expect(await loadLearningProgressAsync('user-a')).toEqual(
      emptyLearningProgress(),
    );
    await importLocalData('user-a', { learningProgress: p });
    expect(
      (await loadLearningProgressAsync('user-a')).docs['article:1']
        .readSectionIds,
    ).toEqual(['abstract']);
    expect(
      localStorage.getItem(learningProgressStorageKey('user-a')),
    ).not.toContain('article:1');
    await clearLocalData('user-a', { reason: 'wipe' });
    expect(localStorage.getItem(learningProgressStorageKey('user-a'))).toBeNull();
  });

  it('survives corrupt stored JSON', () => {
    localStorage.setItem(learningProgressStorageKey(), '{not json');
    expect(loadLearningProgress()).toEqual(emptyLearningProgress());
  });
  it('missed questions enter the deck, correct answers retire them (#483)', () => {
    const t0 = 1_700_000_000_000;
    let p = updateReviewDeck(emptyLearningProgress(), 'resource:a', [
      { sourceKey: 'Line one.', lang: 'en', correct: false },
      { sourceKey: 'Line two.', lang: 'en', correct: true },
    ], t0);
    expect(p.docs['resource:a'].mcq.reviewDeck).toEqual([
      {
        sourceKey: 'Line one.',
        lang: 'en',
        missedAt: t0,
        dueAt: t0 + REVIEW_DUE_MS,
        misses: 1,
      },
    ]);
    // Not due the same day; due after a day.
    expect(dueReviewItems(p, 'resource:a', t0 + 1000)).toEqual([]);
    expect(dueReviewItems(p, 'resource:a', t0 + REVIEW_DUE_MS)).toHaveLength(1);
    expect(dueReviewCount(p, t0 + REVIEW_DUE_MS)).toBe(1);
    // Missing again reschedules and counts the miss.
    p = updateReviewDeck(p, 'resource:a', [
      { sourceKey: 'Line one.', lang: 'en', correct: false },
    ], t0 + REVIEW_DUE_MS);
    expect(p.docs['resource:a'].mcq.reviewDeck[0].misses).toBe(2);
    expect(p.docs['resource:a'].mcq.reviewDeck[0].dueAt).toBe(t0 + 2 * REVIEW_DUE_MS);
    // A correct answer retires it.
    p = updateReviewDeck(p, 'resource:a', [
      { sourceKey: 'Line one.', lang: 'en', correct: true },
    ], t0 + 2 * REVIEW_DUE_MS);
    expect(p.docs['resource:a'].mcq.reviewDeck).toEqual([]);
  });

  it('deck is capped with oldest misses dropped (#483)', () => {
    const outcomes = Array.from({ length: REVIEW_DECK_CAP + 5 }, (_, i) => ({
      sourceKey: `Line ${i}.`,
      lang: 'en' as const,
      correct: false,
    }));
    const p = updateReviewDeck(emptyLearningProgress(), 'book:b', outcomes, 1000);
    const deck = p.docs['book:b'].mcq.reviewDeck;
    expect(deck).toHaveLength(REVIEW_DECK_CAP);
    expect(deck[0].sourceKey).toBe('Line 5.');
  });

  it('pre-deck progress migrates to an empty deck, deck round-trips export (#483)', () => {
    const legacy = parseLearningProgress({
      version: 1,
      fontScale: 1,
      docs: {
        'resource:a': {
          readSectionIds: ['overview'],
          updatedAt: 500,
          mcq: { rounds: 2, lastScore: 1, lastTotal: 4, bestScore: 3, bestTotal: 4, correctTotal: 4, questionsTotal: 8 },
        },
      },
    });
    expect(legacy.docs['resource:a'].mcq.rounds).toBe(2);
    expect(legacy.docs['resource:a'].mcq.reviewDeck).toEqual([]);

    const withDeck = updateReviewDeck(legacy, 'resource:a', [
      { sourceKey: 'fixed:0', lang: 'bn', correct: false },
    ], 2000);
    // Export serialization keeps the deck; recording a round keeps it too.
    expect(parseLearningProgress(serializeLearningProgress(withDeck))).toEqual(withDeck);
    const afterRound = recordMcqResult(withDeck, 'resource:a', 4, 4, 3000);
    expect(afterRound.docs['resource:a'].mcq.reviewDeck).toHaveLength(1);
    // Corrupt deck entries are dropped, duplicates merged.
    const parsed = parseLearningProgress({
      version: 1,
      fontScale: 1,
      docs: {
        'resource:a': {
          readSectionIds: [],
          updatedAt: 1,
          mcq: {
            reviewDeck: [
              { sourceKey: 'Line.', lang: 'en', missedAt: 10, dueAt: 20, misses: 1 },
              { sourceKey: 'Line.', lang: 'en', missedAt: 30, dueAt: 40, misses: 2 },
              { sourceKey: '', lang: 'en' },
              'junk',
            ],
          },
        },
      },
    });
    expect(parsed.docs['resource:a'].mcq.reviewDeck).toEqual([
      { sourceKey: 'Line.', lang: 'en', missedAt: 30, dueAt: 40, misses: 2 },
    ]);
  });
});
