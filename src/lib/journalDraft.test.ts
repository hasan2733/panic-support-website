import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import { clearLocalData, exportLocalData, importLocalData } from './dataStores';
import {
  clearJournalDraftCache,
  emptyJournalDraft,
  flushJournalDraftWrites,
  journalDraftStorageKey,
  readJournalDraft,
  readJournalDraftAsync,
  writeJournalDraft,
} from './journalDraft';
import {
  clearGuestSafetyPlanCache,
  flushGuestSafetyPlanWrites,
  GUEST_SAFETY_PLAN_KEY,
  loadGuestSafetyPlan,
  loadGuestSafetyPlanAsync,
  saveGuestSafetyPlan,
} from './safetyPlan';

const draft = { ...emptyJournalDraft(), situation: 'a very private draft' };
const plan = {
  steps: 'breathe slowly',
  contacts: 'call my sister',
  emergency: 'go to the nearest hospital',
};

describe('journal draft encryption', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    clearJournalDraftCache('user-a');
    clearJournalDraftCache(null);
  });

  it('stores an encrypted envelope, never the plaintext', async () => {
    writeJournalDraft(draft, 'user-a');
    await flushJournalDraftWrites('user-a');
    const raw = localStorage.getItem(journalDraftStorageKey('user-a'));
    expect(raw).toBeTruthy();
    expect(raw).not.toContain('very private');
    expect(JSON.parse(raw as string)).toMatchObject({ v: 2 });
    // Simulate a reload: drop the memory cache, decrypt from storage.
    clearJournalDraftCache('user-a');
    await expect(readJournalDraftAsync('user-a')).resolves.toEqual(draft);
  });

  it('migrates a legacy plaintext draft on read', async () => {
    localStorage.setItem(
      journalDraftStorageKey('user-a'),
      JSON.stringify(draft),
    );
    expect(readJournalDraft('user-a')).toEqual({ draft, pending: false });
    await flushJournalDraftWrites('user-a');
    const raw = localStorage.getItem(journalDraftStorageKey('user-a'));
    expect(raw).not.toContain('very private');
    expect(JSON.parse(raw as string)).toMatchObject({ v: 2 });
  });

  it('wipe and logout remove only their own scope draft', async () => {
    localStorage.setItem(journalDraftStorageKey('user-a'), '{"situation":"a"}');
    localStorage.setItem(journalDraftStorageKey('user-b'), '{"situation":"b"}');
    localStorage.setItem(journalDraftStorageKey(null), '{"situation":"g"}');
    localStorage.setItem('psw_journal_draft', '{"situation":"legacy"}');

    await clearLocalData('user-a', { reason: 'logout' });
    expect(localStorage.getItem(journalDraftStorageKey('user-a'))).toBeNull();
    expect(localStorage.getItem('psw_journal_draft')).toBeNull();
    expect(localStorage.getItem(journalDraftStorageKey('user-b'))).toBeTruthy();

    await clearLocalData('user-a', { reason: 'wipe' });
    // Another scope's unsynced draft is theirs: one account's
    // delete-all must not destroy it on a shared device.
    expect(localStorage.getItem(journalDraftStorageKey('user-b'))).toBeTruthy();
    expect(localStorage.getItem(journalDraftStorageKey(null))).toBeTruthy();
  });

  it('export includes the decrypted draft and import re-encrypts it', async () => {
    writeJournalDraft(draft, 'user-a');
    await flushJournalDraftWrites('user-a');
    const local = await exportLocalData('user-a');
    expect(local.journalDraft).toEqual(draft);

    localStorage.clear();
    clearJournalDraftCache('user-a');
    await importLocalData('user-a', { journalDraft: draft });
    const raw = localStorage.getItem(journalDraftStorageKey('user-a'));
    expect(raw).not.toContain('very private');
    clearJournalDraftCache('user-a');
    await expect(readJournalDraftAsync('user-a')).resolves.toEqual(draft);
  });
});

describe('guest safety plan encryption + registry', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    clearGuestSafetyPlanCache();
  });

  it('stores an encrypted envelope, never the plaintext', async () => {
    saveGuestSafetyPlan(plan);
    await flushGuestSafetyPlanWrites();
    const raw = localStorage.getItem(GUEST_SAFETY_PLAN_KEY);
    expect(raw).toBeTruthy();
    expect(raw).not.toContain('sister');
    expect(JSON.parse(raw as string)).toMatchObject({ v: 2 });
    clearGuestSafetyPlanCache();
    await expect(loadGuestSafetyPlanAsync()).resolves.toEqual(plan);
  });

  it('migrates a legacy plaintext plan on read', async () => {
    localStorage.setItem(GUEST_SAFETY_PLAN_KEY, JSON.stringify(plan));
    expect(loadGuestSafetyPlan()).toEqual(plan);
    await flushGuestSafetyPlanWrites();
    const raw = localStorage.getItem(GUEST_SAFETY_PLAN_KEY);
    expect(raw).not.toContain('sister');
    expect(JSON.parse(raw as string)).toMatchObject({ v: 2 });
  });

  it('guest wipe removes it; a signed-in wipe/logout leaves it alone', async () => {
    saveGuestSafetyPlan(plan);
    await flushGuestSafetyPlanWrites();

    await clearLocalData('user-a', { reason: 'logout' });
    expect(localStorage.getItem(GUEST_SAFETY_PLAN_KEY)).toBeTruthy();
    await clearLocalData('user-a', { reason: 'wipe' });
    expect(localStorage.getItem(GUEST_SAFETY_PLAN_KEY)).toBeTruthy();

    await clearLocalData(null, { reason: 'wipe' });
    expect(localStorage.getItem(GUEST_SAFETY_PLAN_KEY)).toBeNull();
    // Memory cache cleared too: the plan cannot resurrect.
    expect(loadGuestSafetyPlan()).toEqual({
      steps: '',
      contacts: '',
      emergency: '',
    });
  });

  it('guest export includes the decrypted plan; import re-encrypts', async () => {
    saveGuestSafetyPlan(plan);
    await flushGuestSafetyPlanWrites();
    const local = await exportLocalData(null);
    expect(local.guestSafetyPlan).toEqual(plan);
    // Never exported under a signed-in scope.
    expect((await exportLocalData('user-a')).guestSafetyPlan).toBeUndefined();

    localStorage.clear();
    clearGuestSafetyPlanCache();
    await importLocalData(null, { guestSafetyPlan: plan });
    const raw = localStorage.getItem(GUEST_SAFETY_PLAN_KEY);
    expect(raw).not.toContain('sister');
    clearGuestSafetyPlanCache();
    await expect(loadGuestSafetyPlanAsync()).resolves.toEqual(plan);
  });
});
