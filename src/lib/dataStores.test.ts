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
import {
  clearEmergencyContactsCache,
  readEmergencyContactsStateAsync,
} from './emergencyContacts';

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
    // Routine reminders: local-only, always account-scoped, wiped on
    // delete-all and logout, included in export.
    for (const id of ['routineItems', 'routineLog']) {
      const store = byId.get(id);
      expect(store?.exportable, id).toBe(true);
      expect(store?.clearOnWipe, id).toBe(true);
      expect(store?.clearOnLogout, id).toBe(true);
    }
    expect(byId.get('routineItems')?.key(null)).toBe('psw_routine_items_guest');
    expect(byId.get('routineItems')?.key('user-a')).toBe('psw_routine_items_user-a');
    expect(byId.get('routineLog')?.key(null)).toBe('psw_routine_log_guest');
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

describe('parallel stores + robustness (area 7 audit)', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    clearEmergencyContactsCache('user-a');
    __resetActiveDataScopeForTests();
  });

  it('emergencyContacts + learningProgress export, merge-import, wipe and logout', async () => {
    localStorage.setItem(
      'psw_emergency_contacts_v1_user-a',
      JSON.stringify({
        version: 1,
        contacts: [{ id: 'c1', name: 'Maa', phone: '01712345678' }],
        hiddenPredefinedIds: ['bd-999'],
        updatedAt: 1,
      }),
    );
    localStorage.setItem(
      'psw_learning_progress_v1_user-a',
      JSON.stringify({
        version: 1,
        fontScale: 1,
        docs: {
          d1: { readSectionIds: ['s1'], updatedAt: 5, mcq: { rounds: 1 } },
        },
      }),
    );
    const local = await exportLocalData('user-a');
    expect(local.emergencyContacts).toMatchObject({
      contacts: [{ id: 'c1' }],
    });
    expect(local.learningProgress).toMatchObject({ docs: { d1: {} } });

    // Import merges: existing contact kept, new one added, hidden unioned.
    await importLocalData('user-a', {
      emergencyContacts: {
        version: 1,
        contacts: [{ id: 'c2', name: 'Bhai', phone: '01812345678' }],
        hiddenPredefinedIds: ['nimh-dhaka'],
        updatedAt: 2,
      },
      learningProgress: {
        version: 1,
        fontScale: 1.15,
        docs: {
          d1: { readSectionIds: [], updatedAt: 1, mcq: { rounds: 0 } },
          d2: { readSectionIds: ['s9'], updatedAt: 9, mcq: { rounds: 2 } },
        },
      },
    });
    // Stored encrypted (legacy plain seed migrated on export read);
    // decrypted view has both contacts and the hidden union.
    const rawEmerg =
      localStorage.getItem('psw_emergency_contacts_v1_user-a') ?? '';
    // Envelope shape + no plaintext keys; short substrings like 'Maa'
    // can appear in random base64 ciphertext by chance (flaky).
    const emergEnvelope = JSON.parse(rawEmerg) as {
      v?: number;
      iv?: string;
      data?: string;
    };
    expect(emergEnvelope.v).toBe(1);
    expect(emergEnvelope.iv).toBeTruthy();
    expect(emergEnvelope.data).toBeTruthy();
    expect(rawEmerg).not.toContain('"name"');
    expect(rawEmerg).not.toContain('01712345678');
    const emerg = await readEmergencyContactsStateAsync('user-a');
    expect(emerg.contacts.map((c) => c.id).sort()).toEqual(['c1', 'c2']);
    expect(emerg.hiddenPredefinedIds.sort()).toEqual(['bd-999', 'nimh-dhaka']);
    const learn = JSON.parse(
      localStorage.getItem('psw_learning_progress_v1_user-a') ?? '{}',
    ) as { docs: Record<string, { updatedAt: number }> };
    expect(learn.docs.d1.updatedAt).toBe(5); // newer existing wins
    expect(learn.docs.d2.updatedAt).toBe(9);

    await clearLocalData('user-a', { reason: 'logout' });
    expect(localStorage.getItem('psw_emergency_contacts_v1_user-a')).toBeNull();
    expect(localStorage.getItem('psw_learning_progress_v1_user-a')).toBeNull();
    // In-memory copy cleared too: no resurrection on next read.
    await expect(
      readEmergencyContactsStateAsync('user-a'),
    ).resolves.toMatchObject({ contacts: [] });
  });

  it('wipe removes legacy scoped Drama and unscoped plaintext contacts', async () => {
    localStorage.setItem('psw_drama_triangle_reflections_user-a', '[]');
    localStorage.setItem('psw_drama_triangle_recent_user-a', '[]');
    localStorage.setItem('psw_trusted_contacts', '[{"name":"x"}]');
    localStorage.setItem('psw_emergency_contacts', 'a@b.com');
    localStorage.setItem('psw_latest_articles_v1', '{}');
    localStorage.setItem('psw_pin_attempts', '{}');
    await clearLocalData('user-a', { reason: 'wipe' });
    for (const k of [
      'psw_drama_triangle_reflections_user-a',
      'psw_drama_triangle_recent_user-a',
      'psw_trusted_contacts',
      'psw_emergency_contacts',
      'psw_latest_articles_v1',
      'psw_pin_attempts',
    ]) {
      expect(localStorage.getItem(k), k).toBeNull();
    }
  });

  it("checkinLearned stored as '1' exports as true; corrupt store omitted, export survives", async () => {
    localStorage.setItem('psw_checkin_learned_user-a', '1');
    localStorage.setItem('psw_trusted_contacts_enc_user-a', 'not-encrypted');
    localStorage.setItem('psw_drama_triangle_reflections_v1:user-a', '{broken');
    localStorage.setItem('psw_toolbox_user-a', '["chat"]');
    const local = await exportLocalData('user-a');
    expect(local.checkinLearned).toBe(true);
    expect(local.toolbox).toEqual(['chat']);
    expect(local.dramaReflections).toBeUndefined();
  });

  it('registered memory-cache clearers run on wipe; a failing one does not block', async () => {
    const { registerMemoryCacheClearer } = await import('./dataStores');
    let cleared = false;
    const off = registerMemoryCacheClearer('test-store', () => {
      cleared = true;
    });
    const offBad = registerMemoryCacheClearer('test-bad', () => {
      throw new Error('boom');
    });
    await clearLocalData('user-a', { reason: 'wipe' });
    expect(cleared).toBe(true);
    off();
    offBad();
  });

  it('validateBackup: version/app gates, local shapes, real dates, long plan', () => {
    expect(() => validateBackup({ schemaVersion: 3, moodLogs: [] })).toThrow(
      /schema version 3/,
    );
    expect(() => validateBackup({ app: 'other-app', moodLogs: [] })).toThrow(
      /not a panic-support/,
    );
    expect(() => validateBackup({ schemaVersion: 2 })).toThrow(/malformed/);
    expect(() =>
      validateBackup({
        schemaVersion: 2,
        firestore: {},
        local: { toolbox: 'chat' },
      }),
    ).toThrow(/malformed/);
    expect(() =>
      validateBackup({
        schemaVersion: 2,
        firestore: {},
        local: { language: 'fr' },
      }),
    ).toThrow(/malformed/);
    expect(() =>
      validateBackup({
        schemaVersion: 2,
        firestore: {},
        local: { emergencyContacts: { contacts: [{ id: 'c1' }] } },
      }),
    ).toThrow(/malformed/);
    expect(() =>
      validateBackup({
        dailyCheckins: [{ date: '2026-99-99', sleepHours: 7 }],
      }),
    ).toThrow(/invalid date/);
    // A long safety plan (>30k chars) round-trips.
    const ok = validateBackup({
      plans: [{ title: 'Safety', body: 'x'.repeat(40000), createdAt: 1 }],
    });
    expect(ok.firestore.plans).toHaveLength(1);
    // New local stores are accepted.
    const v2 = validateBackup({
      schemaVersion: 2,
      firestore: {},
      local: {
        emergencyContacts: {
          version: 1,
          contacts: [],
          hiddenPredefinedIds: [],
        },
        learningProgress: { version: 1, fontScale: 1, docs: {} },
      },
    });
    expect(Object.keys(v2.local).sort()).toEqual([
      'emergencyContacts',
      'learningProgress',
    ]);
  });

  it('importLocalData validates before writing anything', async () => {
    await expect(
      importLocalData('user-a', {
        toolbox: ['chat'],
        emergencyContacts: { contacts: [{ id: 'c1' }] },
      }),
    ).rejects.toThrow(/malformed/);
    expect(localStorage.getItem('psw_toolbox_user-a')).toBeNull();
  });
});
