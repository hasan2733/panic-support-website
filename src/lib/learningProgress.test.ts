import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LEARNING_PROGRESS_EVENT,
  docProgressPercent,
  emptyLearningProgress,
  learningProgressStorageKey,
  loadLearningProgress,
  markSectionRead,
  parseLearningProgress,
  recordMcqResult,
  saveLearningProgress,
  serializeLearningProgress,
  stepFontScale,
} from './learningProgress';

describe('learning progress store', () => {
  beforeEach(() => localStorage.clear());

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

  it('round-trips through export serialization and localStorage with a sync event', () => {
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
    expect(localStorage.getItem(learningProgressStorageKey())).toContain(
      'article:1',
    );
    expect(loadLearningProgress()).toEqual(p);
  });

  it('survives corrupt stored JSON', () => {
    localStorage.setItem(learningProgressStorageKey(), '{not json');
    expect(loadLearningProgress()).toEqual(emptyLearningProgress());
  });
});
