import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  LOCAL_STORES,
  __resetActiveDataScopeForTests,
  activateDataScope,
  clearLocalData,
  deterministicImportId,
  exportLocalData,
  getActiveDataScope,
  importLocalData,
  validateBackup,
} from './dataStores';
import { readToolbox, saveToolbox, TOOLBOX_STORAGE_KEY } from './toolbox';
import {
  readCheckInReminder,
  saveCheckInReminder,
  REMINDER_STORAGE_KEY,
} from '../hooks/useCheckInReminder';
import {
  ISLAMIC_COMFORT_STORAGE_KEY,
  readIslamicComfortOptIn,
} from '../context/IslamicComfortContext';
import { getChatProvider, setChatProvider } from './chatProvider';
import { writeLocalCheckIns, readLocalCheckIns } from './checkinStorage';
import { blankCheckIn } from './canonicalData';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

describe('account scoping', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    __resetActiveDataScopeForTests();
  });

  it('API key slot swaps per account and never leaks to guest/next account', () => {
    // Guest enters a key.
    localStorage.setItem('psw_openrouter_key', 'guest-key');
    activateDataScope('user-a');
    expect(localStorage.getItem('psw_openrouter_key')).toBeNull();
    localStorage.setItem('psw_openrouter_key', 'a-key');
    activateDataScope('user-b');
    expect(localStorage.getItem('psw_openrouter_key')).toBeNull();
    activateDataScope('user-a');
    expect(localStorage.getItem('psw_openrouter_key')).toBe('a-key');
    activateDataScope(null);
    expect(localStorage.getItem('psw_openrouter_key')).toBe('guest-key');
    expect(getActiveDataScope()).toBeNull();
  });

  it('toolbox, reminder, Islamic opt-in and chat provider are scoped', () => {
    saveToolbox(['chat']);
    saveCheckInReminder({ enabled: true, time: '07:15' });
    localStorage.setItem(ISLAMIC_COMFORT_STORAGE_KEY, 'true');
    setChatProvider('own-key');

    activateDataScope('user-a');
    expect(readToolbox()).toEqual([]);
    expect(readCheckInReminder().enabled).toBe(false);
    expect(readIslamicComfortOptIn()).toBe(false);
    expect(getChatProvider()).toBe('keyless');

    saveToolbox(['notes']);
    activateDataScope('user-b');
    expect(readToolbox()).toEqual([]);
    activateDataScope('user-a');
    expect(readToolbox()).toEqual(['notes']);
    activateDataScope(null);
    expect(readToolbox()).toEqual(['chat']);
    expect(readIslamicComfortOptIn()).toBe(true);
  });

  it('registry keys match the owning module constants', () => {
    const byId = new Map(LOCAL_STORES.map((s) => [s.id, s]));
    expect(byId.get('toolbox')?.key(null)).toBe(TOOLBOX_STORAGE_KEY);
    expect(byId.get('checkinReminder')?.key(null)).toBe(REMINDER_STORAGE_KEY);
    expect(byId.get('islamicComfortOptIn')?.key(null)).toBe(
      ISLAMIC_COMFORT_STORAGE_KEY,
    );
    expect(byId.get('journalDraft')?.key('user-a')).toBe(
      'psw_journal_draft_user-a',
    );
    expect(byId.get('dramaReflections')?.key(null)).toBe(
      'psw_drama_triangle_reflections_v1',
    );
    expect(byId.get('dramaReflections')?.key('user-a')).toBe(
      'psw_drama_triangle_reflections_v1:user-a',
    );
  });
});

describe('clearLocalData', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    __resetActiveDataScopeForTests();
  });

  it('wipe clears every scoped store incl. guest Drama, keeps other scopes', async () => {
    localStorage.setItem('psw_drama_triangle_reflections_v1', '[]');
    localStorage.setItem('psw_drama_triangle_reflections_v1:user-a', '[]');
    localStorage.setItem('psw_journal_draft_user-a', '{"situation":"x"}');
    localStorage.setItem('psw_journal_draft', '{"situation":"legacy"}');
    localStorage.setItem('psw_toolbox_user-a', '["chat"]');
    localStorage.setItem('psw_toolbox', '["notes"]');
    localStorage.setItem('psw_openrouter_key_user-a', 'a-key');
    localStorage.setItem('psw_pin_lock', '{"hash":"x"}');
    localStorage.setItem('psw_language', 'bn');
    activateDataScope('user-a');
    localStorage.setItem('psw_openrouter_key', 'a-key');

    await clearLocalData('user-a', { reason: 'wipe' });

    expect(
      localStorage.getItem('psw_drama_triangle_reflections_v1:user-a'),
    ).toBeNull();
    expect(localStorage.getItem('psw_journal_draft_user-a')).toBeNull();
    expect(localStorage.getItem('psw_journal_draft')).toBeNull();
    expect(localStorage.getItem('psw_toolbox_user-a')).toBeNull();
    expect(localStorage.getItem('psw_openrouter_key_user-a')).toBeNull();
    expect(localStorage.getItem('psw_openrouter_key')).toBeNull();
    expect(localStorage.getItem('psw_pin_lock')).toBeNull();
    // Guest scope and device language survive an account wipe.
    expect(localStorage.getItem('psw_drama_triangle_reflections_v1')).toBe(
      '[]',
    );
    expect(localStorage.getItem('psw_toolbox')).toBe('["notes"]');
    expect(localStorage.getItem('psw_language')).toBe('bn');
  });

  it('guest wipe clears guest Drama (previously survived)', async () => {
    localStorage.setItem('psw_drama_triangle_reflections_v1', '[{"id":"1"}]');
    localStorage.setItem('psw_drama_triangle_recent_v1', '["s1"]');
    await clearLocalData(null, { reason: 'wipe' });
    expect(
      localStorage.getItem('psw_drama_triangle_reflections_v1'),
    ).toBeNull();
    expect(localStorage.getItem('psw_drama_triangle_recent_v1')).toBeNull();
  });

  it('logout clears sensitive/plaintext but keeps encrypted check-ins for re-sync', async () => {
    await writeLocalCheckIns('user-a', [blankCheckIn('2026-12-20')]);
    localStorage.setItem('psw_journal_draft_user-a', '{"situation":"x"}');
    localStorage.setItem('psw_trusted_contacts_enc_user-a', 'enc');
    activateDataScope('user-a');
    localStorage.setItem('psw_openrouter_key', 'a-key');

    await clearLocalData('user-a', { reason: 'logout' });

    expect(localStorage.getItem('psw_journal_draft_user-a')).toBeNull();
    expect(localStorage.getItem('psw_trusted_contacts_enc_user-a')).toBeNull();
    expect(localStorage.getItem('psw_openrouter_key')).toBeNull();
    await expect(readLocalCheckIns('user-a')).resolves.toHaveLength(1);
  });
});

describe('local export/import', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    __resetActiveDataScopeForTests();
  });

  it('export covers Drama, prefs and local-only check-ins; never the API key', async () => {
    localStorage.setItem(
      'psw_drama_triangle_reflections_v1:user-a',
      JSON.stringify([{ id: 'd1', date: '2026-12-20' }]),
    );
    localStorage.setItem('psw_toolbox_user-a', '["chat"]');
    localStorage.setItem('psw_openrouter_key_user-a', 'secret-key');
    localStorage.setItem('psw_islamic_comfort_opt_in_user-a', 'true');
    await writeLocalCheckIns('user-a', [blankCheckIn('2026-12-20')]);

    const local = await exportLocalData('user-a');
    expect(local.dramaReflections).toEqual([{ id: 'd1', date: '2026-12-20' }]);
    expect(local.toolbox).toEqual(['chat']);
    expect(local.islamicComfortOptIn).toBe(true);
    expect(local.dailyCheckinsLocal).toHaveLength(1);
    expect(JSON.stringify(local)).not.toContain('secret-key');
    expect(local.openrouterKey).toBeUndefined();
  });

  it('import merges by id/date and is idempotent', async () => {
    const local = {
      dramaReflections: [{ id: 'd1', date: '2026-12-20' }],
      toolbox: ['chat'],
      dailyCheckinsLocal: [blankCheckIn('2026-12-20')],
    };
    await importLocalData('user-a', local);
    await importLocalData('user-a', local);
    const drama = JSON.parse(
      localStorage.getItem('psw_drama_triangle_reflections_v1:user-a') ?? '[]',
    ) as unknown[];
    expect(drama).toHaveLength(1);
    await expect(readLocalCheckIns('user-a')).resolves.toHaveLength(1);
    expect(localStorage.getItem('psw_toolbox_user-a')).toBe('["chat"]');
    // Nothing leaked into guest scope.
    expect(localStorage.getItem('psw_toolbox')).toBeNull();
  });
});

describe('validateBackup', () => {
  it('accepts v1 and v2, assigns deterministic ids, collapses duplicates', () => {
    const row = { mood: 'calm', createdAt: 100 };
    const v1 = validateBackup({ moodLogs: [row, row] });
    expect(v1.firestore.moodLogs).toHaveLength(1);
    expect(v1.firestore.moodLogs[0].id).toBe(
      deterministicImportId('moodLogs', row),
    );
    const v2 = validateBackup({
      schemaVersion: 2,
      exportedAt: 123,
      firestore: { moodLogs: [row] },
      local: { toolbox: ['chat'] },
    });
    expect(v2.schemaVersion).toBe(2);
    expect(v2.local.toolbox).toEqual(['chat']);
  });

  it('rejects unknown collections, bad enums, missing fields, dangerous keys', () => {
    expect(() => validateBackup({ nope: [] })).toThrow(/Unknown collection/);
    expect(() =>
      validateBackup({
        episodes: [{ symptoms: [], intensity: 5, classification: 'maybe' }],
      }),
    ).toThrow(/unknown value/);
    expect(() => validateBackup({ episodes: [{ intensity: 5 }] })).toThrow(
      /missing/,
    );
    expect(() =>
      validateBackup({ moodLogs: [{ mood: 'calm', createdAt: -1 }] }),
    ).toThrow(/createdAt/);
    expect(() =>
      validateBackup(
        JSON.parse('{"moodLogs":[{"mood":"calm","__proto__":{}}]}'),
      ),
    ).toThrow(/forbidden/);
    expect(() =>
      validateBackup({
        dailyCheckins: [{ date: '20-12-2026', sleepHours: 7 }],
      }),
    ).toThrow(/invalid date/);
    expect(() =>
      validateBackup({ schemaVersion: 2, firestore: {}, local: { evil: 1 } }),
    ).toThrow(/Unknown local store/);
    expect(() => validateBackup({})).toThrow(/empty/);
  });
});
