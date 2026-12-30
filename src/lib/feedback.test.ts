import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import {
  addFeedback,
  clearFeedback,
  clearFeedbackCache,
  feedbackStorageKey,
  flushFeedbackWrites,
  readFeedback,
  recordToolUse,
  sanitizeFeedback,
  setSharingConsent,
  summarizeFeedback,
} from './feedback';
import {
  __resetActiveDataScopeForTests,
  clearLocalData,
  exportLocalData,
  importLocalData,
  validateBackup,
} from './dataStores';

beforeAll(() => installFakeIndexedDb());

describe('tool feedback (F34/F32, local only, encrypted)', () => {
  beforeEach(() => {
    localStorage.clear();
    clearFeedbackCache(null);
    clearFeedbackCache('uid-1');
    __resetActiveDataScopeForTests();
  });

  it('defaults to sharing consent off and no entries', () => {
    const { state } = readFeedback(null);
    expect(state.sharingConsent).toBe(false);
    expect(state.entries).toEqual([]);
    expect(summarizeFeedback(state)).toEqual([]);
  });

  it('stores marks and usage per scope without leaking; encrypted at rest', async () => {
    recordToolUse('breathing', null);
    recordToolUse('breathing', null);
    addFeedback('breathing', 'helpful', null, 1000);
    addFeedback('grounding', 'not-for-me', 'uid-1', 2000);

    expect(summarizeFeedback(readFeedback(null).state)).toEqual([
      { tool: 'breathing', used: 2, helpful: 1, notForMe: 0 },
    ]);
    expect(summarizeFeedback(readFeedback('uid-1').state)).toEqual([
      { tool: 'grounding', used: 0, helpful: 0, notForMe: 1 },
    ]);
    await flushFeedbackWrites(null);
    await flushFeedbackWrites('uid-1');
    const guestRaw = localStorage.getItem(feedbackStorageKey(null));
    expect(guestRaw).toBeTruthy();
    expect(localStorage.getItem(feedbackStorageKey('uid-1'))).toBeTruthy();
    // Encrypted envelope, never plain JSON marks.
    expect(guestRaw).not.toContain('helpful');
    expect(JSON.parse(guestRaw as string)).toMatchObject({ v: 2 });
  });

  it('sanitize drops unknown tools, ratings and identifiers', () => {
    const clean = sanitizeFeedback({
      sharingConsent: 'yes',
      entries: [
        { id: 'a', tool: 'breathing', rating: 'helpful', at: 5, note: 'x' },
        { id: 'b', tool: 'journal', rating: 'helpful', at: 5 },
        { id: 'c', tool: 'games', rating: 'meh', at: 5 },
      ],
      usage: { breathing: 3, journal: 9 },
    });
    expect(clean.sharingConsent).toBe(false);
    expect(clean.entries).toEqual([
      { id: 'a', tool: 'breathing', rating: 'helpful', at: 5 },
    ]);
    expect(clean.usage).toEqual({ breathing: 3 });
  });

  it('consent toggle persists and clear deletes everything', async () => {
    addFeedback('games', 'helpful', null, 1000);
    expect(setSharingConsent(true, null)?.sharingConsent).toBe(true);
    expect(readFeedback(null).state.sharingConsent).toBe(true);
    clearFeedback(null);
    expect(readFeedback(null).state.entries).toEqual([]);
    await flushFeedbackWrites(null);
    expect(localStorage.getItem(feedbackStorageKey(null))).toBeNull();
  });

  it('export decrypts, import re-encrypts, wipe removes it', async () => {
    addFeedback('breathing', 'helpful', null, 1000);
    recordToolUse('breathing', null);
    const local = await exportLocalData(null);
    expect(local.toolFeedback).toBeTruthy();
    const validated = validateBackup({
      schemaVersion: 2,
      app: 'panic-support-website',
      firestore: {},
      local,
    });
    expect(validated.local.toolFeedback).toBeTruthy();

    await importLocalData('uid-1', { toolFeedback: local.toolFeedback });
    expect(readFeedback('uid-1').state.entries).toHaveLength(1);
    await flushFeedbackWrites('uid-1');
    expect(localStorage.getItem(feedbackStorageKey('uid-1'))).not.toContain(
      'helpful',
    );

    await clearLocalData(null, { reason: 'wipe' });
    expect(localStorage.getItem(feedbackStorageKey(null))).toBeNull();
  });

  it('rejects malformed feedback in a backup', () => {
    expect(() =>
      validateBackup({
        schemaVersion: 2,
        app: 'panic-support-website',
        firestore: {},
        local: {
          toolFeedback: {
            entries: [{ id: 'a', tool: 'journal', rating: 'helpful', at: 5 }],
          },
        },
      }),
    ).toThrow();
  });
});
