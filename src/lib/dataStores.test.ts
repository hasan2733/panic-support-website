import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  LEGACY_LOCAL_KEYS,
  LOCAL_STORES,
  __resetActiveDataScopeForTests,
  activateDataScope,
  clearLocalData,
  deterministicImportId,
  exportLocalData,
  exportLocalDataWithReport,
  getActiveDataScope,
  importLocalData,
  localOnlyStoresPresent,
  validateBackup,
} from './dataStores';
import {
  clearToolboxCache,
  readToolbox,
  saveToolbox,
  TOOLBOX_STORAGE_KEY,
} from './toolbox';
import { clearFaithChoiceCache } from './faithChoice';
import {
  clearLearningProgressCache,
  loadLearningProgressAsync,
} from './learningProgress';
import {
  readCheckInReminder,
  DEFAULT_REMINDER,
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
    // Encrypted stores (#512) cache in memory; drop it between tests
    // so a previous test's pins/progress cannot resurrect.
    for (const scope of [null, 'user-a', 'user-b', 'user-unreadable']) {
      clearToolboxCache(scope);
      clearFaithChoiceCache(scope);
      clearLearningProgressCache(scope);
    }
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
    saveCheckInReminder({ ...DEFAULT_REMINDER, enabled: true, time: '07:15' });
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
    expect(byId.get('routineItems')?.key('user-a')).toBe(
      'psw_routine_items_user-a',
    );
    expect(byId.get('routineLog')?.key(null)).toBe('psw_routine_log_guest');
    // Emergency-email cooldown: scoped, never exported, wiped on
    // delete-all and logout (timestamp only, no recipient data).
    const cooldown = byId.get('emergencyEmailCooldown');
    expect(cooldown?.key(null)).toBe('psw_emergency_email_cooldown_guest');
    expect(cooldown?.key('user-a')).toBe('psw_emergency_email_cooldown_user-a');
    expect(cooldown?.exportable).toBe(false);
    expect(cooldown?.clearOnWipe).toBe(true);
    expect(cooldown?.clearOnLogout).toBe(true);
  });
});

describe('clearLocalData', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    __resetActiveDataScopeForTests();
    // Encrypted stores (#512) cache in memory; drop it between tests
    // so a previous test's pins/progress cannot resurrect.
    for (const scope of [null, 'user-a', 'user-b', 'user-unreadable']) {
      clearToolboxCache(scope);
      clearFaithChoiceCache(scope);
      clearLearningProgressCache(scope);
    }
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

  it('guest wipe clears guest safety plan + motivational prefs; account wipe keeps them', async () => {
    localStorage.setItem('psw_guest_safety_plan', '{"steps":"breathe"}');
    localStorage.setItem('psw_motivational_notes_guest', '{"tone":"gentle"}');
    await clearLocalData('user-a', { reason: 'wipe' });
    expect(localStorage.getItem('psw_guest_safety_plan')).not.toBeNull();
    expect(localStorage.getItem('psw_motivational_notes_guest')).not.toBeNull();
    await clearLocalData(null, { reason: 'wipe' });
    expect(localStorage.getItem('psw_guest_safety_plan')).toBeNull();
    expect(localStorage.getItem('psw_motivational_notes_guest')).toBeNull();
  });

  it('guest wipe clears guest scope only: account data and device PIN survive', async () => {
    localStorage.setItem('psw_toolbox', '["notes"]');
    localStorage.setItem('psw_toolbox_user-a', '["chat"]');
    localStorage.setItem('psw_routine_items_guest', 'enc-guest');
    localStorage.setItem('psw_routine_items_user-a', 'enc-account');
    localStorage.setItem('psw_openrouter_key', 'guest-key');
    localStorage.setItem('psw_openrouter_key_guest', 'guest-key');
    localStorage.setItem('psw_openrouter_key_user-a', 'a-key');
    localStorage.setItem('psw_pin_lock', '{"hash":"x"}');
    localStorage.setItem('psw_pin_attempts', '{"count":3}');
    localStorage.setItem('psw_language', 'bn');
    localStorage.setItem('psw_appearance', '{"theme":"night"}');

    await clearLocalData(null, { reason: 'wipe' });

    expect(localStorage.getItem('psw_toolbox')).toBeNull();
    expect(localStorage.getItem('psw_routine_items_guest')).toBeNull();
    expect(localStorage.getItem('psw_openrouter_key')).toBeNull();
    expect(localStorage.getItem('psw_openrouter_key_guest')).toBeNull();
    // Another scope and device state are not guest data.
    expect(localStorage.getItem('psw_toolbox_user-a')).toBe('["chat"]');
    expect(localStorage.getItem('psw_routine_items_user-a')).toBe(
      'enc-account',
    );
    expect(localStorage.getItem('psw_openrouter_key_user-a')).toBe('a-key');
    expect(localStorage.getItem('psw_pin_lock')).toBe('{"hash":"x"}');
    expect(localStorage.getItem('psw_pin_attempts')).toBe('{"count":3}');
    expect(localStorage.getItem('psw_language')).toBe('bn');
    expect(localStorage.getItem('psw_appearance')).toBe('{"theme":"night"}');
  });

  it('localOnlyStoresPresent flags device-only data sign-out would clear', () => {
    expect(localOnlyStoresPresent('user-a')).toEqual([]);
    localStorage.setItem(
      'psw_drama_triangle_reflections_v1:user-a',
      '[{"id":"1"}]',
    );
    localStorage.setItem('psw_toolbox_user-a', '[]');
    localStorage.setItem('psw_toolbox_user-b', '["chat"]');
    expect(localOnlyStoresPresent('user-a')).toEqual(['dramaReflections']);
    expect(localOnlyStoresPresent(null)).toEqual([]);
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

  it('panic intent is session-only: never exported, cleared on wipe and logout', async () => {
    const store = LOCAL_STORES.find((s) => s.id === 'panicIntent');
    expect(store).toMatchObject({
      kind: 'session-only',
      exportable: false,
      clearOnWipe: true,
      clearOnLogout: true,
    });
    expect(store?.key(null)).toBe('psw_panic_intent');
    expect(store?.key('user-a')).toBe('psw_panic_intent');

    sessionStorage.setItem('psw_panic_intent', '1');
    await expect(exportLocalData(null)).resolves.not.toHaveProperty(
      'panicIntent',
    );
    // Guest delete-all clears the guest's own tab flag.
    await clearLocalData(null, { reason: 'wipe' });
    expect(sessionStorage.getItem('psw_panic_intent')).toBeNull();

    sessionStorage.setItem('psw_panic_intent', '1');
    await clearLocalData('user-a', { reason: 'logout' });
    expect(sessionStorage.getItem('psw_panic_intent')).toBeNull();
  });
});

describe('local export/import', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    __resetActiveDataScopeForTests();
    // Encrypted stores (#512) cache in memory; drop it between tests
    // so a previous test's pins/progress cannot resurrect.
    for (const scope of [null, 'user-a', 'user-b', 'user-unreadable']) {
      clearToolboxCache(scope);
      clearFaithChoiceCache(scope);
      clearLearningProgressCache(scope);
    }
  });

  it('export covers Drama, prefs and local-only check-ins; never the API key', async () => {
    // Legacy plaintext seed: export serves it decrypted/restorable
    // and migrates it to an encrypted envelope on read (#377).
    localStorage.setItem(
      'psw_drama_triangle_reflections_v1:user-a',
      JSON.stringify([{
        id: 'd1',
        date: '2026-12-20',
        scenarioId: 'family-marks',
        enteredAs: 'victim',
        path: ['victim', 'adult'],
        exited: true,
        trigger: 'marks',
      }]),
    );
    localStorage.setItem('psw_toolbox_user-a', '["chat"]');
    localStorage.setItem('psw_openrouter_key_user-a', 'secret-key');
    localStorage.setItem('psw_islamic_comfort_opt_in_user-a', 'true');
    await writeLocalCheckIns('user-a', [blankCheckIn('2026-12-20')]);

    const local = await exportLocalData('user-a');
    expect(local.dramaReflections).toEqual([{
        id: 'd1',
        date: '2026-12-20',
        scenarioId: 'family-marks',
        enteredAs: 'victim',
        path: ['victim', 'adult'],
        exited: true,
        trigger: 'marks',
      }]);
    expect(local.toolbox).toEqual(['chat']);
    // Faith choice is never exported in plain form (#512).
    expect(local.islamicComfortOptIn).toBeUndefined();
    expect(local.faithChoice).toBeUndefined();
    expect(local.dailyCheckinsLocal).toHaveLength(1);
    expect(JSON.stringify(local)).not.toContain('secret-key');
    expect(local.openrouterKey).toBeUndefined();
  });

  it('import merges by id/date and is idempotent', async () => {
    const local = {
      dramaReflections: [{
        id: 'd1',
        date: '2026-12-20',
        scenarioId: 'family-marks',
        enteredAs: 'victim',
        path: ['victim', 'adult'],
        exited: true,
        trigger: 'marks',
      }],
      toolbox: ['chat'],
      dailyCheckinsLocal: [blankCheckIn('2026-12-20')],
    };
    await importLocalData('user-a', local);
    await importLocalData('user-a', local);
    // Imported reflections are encrypted at rest, never plaintext
    // JSON (#377); the decrypted export view has exactly one entry.
    const dramaRaw =
      localStorage.getItem('psw_drama_triangle_reflections_v1:user-a') ?? '';
    expect(JSON.parse(dramaRaw)).toMatchObject({ v: 2 });
    expect(dramaRaw).not.toContain('family-marks');
    const reExported = await exportLocalData('user-a');
    expect(reExported.dramaReflections).toHaveLength(1);
    await expect(readLocalCheckIns('user-a')).resolves.toHaveLength(1);
    // Imported pins are encrypted at rest (#512), readable via export.
    expect(localStorage.getItem('psw_toolbox_user-a')).not.toContain('chat');
    expect(reExported.toolbox).toEqual(['chat']);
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

  it('accepts a long-lived account backup beyond the old 5,000-row cap', () => {
    const rows = Array.from({ length: 6000 }, (_, i) => ({
      id: `m-${i}`,
      mood: 'calm',
      createdAt: 100 + i,
    }));
    const v = validateBackup({ moodLogs: rows });
    expect(v.firestore.moodLogs).toHaveLength(6000);
  });

  it('allows up to 100,000 total cloud rows, rejects beyond (PR #372)', () => {
    const rows = Array.from({ length: 100001 }, (_, i) => ({
      id: `m-${i}`,
      mood: 'calm',
      createdAt: 100 + i,
    }));
    expect(() => validateBackup({ moodLogs: rows })).toThrow(/too large/);
    expect(
      validateBackup({ moodLogs: rows.slice(0, 60000) }).firestore.moodLogs,
    ).toHaveLength(60000);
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
    expect(emergEnvelope.v).toBe(2);
    expect(emergEnvelope.iv).toBeTruthy();
    expect(emergEnvelope.data).toBeTruthy();
    expect(rawEmerg).not.toContain('"name"');
    expect(rawEmerg).not.toContain('01712345678');
    const emerg = await readEmergencyContactsStateAsync('user-a');
    expect(emerg.contacts.map((c) => c.id).sort()).toEqual(['c1', 'c2']);
    expect(emerg.hiddenPredefinedIds.sort()).toEqual(['bd-999', 'nimh-dhaka']);
    // Encrypted at rest (#512): read the decrypted view.
    expect(
      localStorage.getItem('psw_learning_progress_v1_user-a'),
    ).not.toContain('readSectionIds');
    const learn = await loadLearningProgressAsync('user-a');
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
  it('motivational guest prefs, header theme pair and guest flag are registered', async () => {
    const byId = new Map(LOCAL_STORES.map((s) => [s.id, s]));
    const mot = byId.get('guestMotivationalNotes');
    expect(mot?.key(null)).toBe('psw_motivational_notes_guest');
    expect(mot?.key('user-a')).toBeNull(); // guest-only, never adopted
    expect(mot?.exportable).toBe(true);
    expect(mot?.clearOnWipe).toBe(true);
    const pair = byId.get('headerThemePair');
    expect(pair?.key(null)).toBe('psw_header_theme_pair');
    expect(pair?.exportable).toBe(true);
    expect(pair?.clearOnWipe).toBe(false); // device pref like appearance
    expect(pair?.clearOnLogout).toBe(false);
    const guest = byId.get('guestMode');
    expect(guest?.key(null)).toBe('psw_guest_mode');
    expect(guest?.exportable).toBe(false);
    expect(guest?.clearOnWipe).toBe(false);
    expect(guest?.clearOnLogout).toBe(false);

    localStorage.setItem(
      'psw_motivational_notes_guest',
      JSON.stringify({ tone: 'gentle', favoriteIds: [], hidden: false }),
    );
    localStorage.setItem('psw_header_theme_pair', '{"light":"day"}');
    localStorage.setItem('psw_guest_mode', '1');
    const guestExport = await exportLocalData(null);
    expect(guestExport.guestMotivationalNotes).toEqual({
      tone: 'gentle',
      favoriteIds: [],
      hidden: false,
    });
    expect(guestExport.headerThemePair).toEqual({ light: 'day' });
    expect(guestExport.guestMode).toBeUndefined();
    // Signed-in export/wipe must not touch the guest prefs.
    const userExport = await exportLocalData('user-a');
    expect(userExport.motivationalNotesGuest).toBeUndefined();
    await clearLocalData('user-a', { reason: 'wipe' });
    expect(localStorage.getItem('psw_motivational_notes_guest')).toBeTruthy();
    expect(localStorage.getItem('psw_header_theme_pair')).toBeTruthy();
    expect(localStorage.getItem('psw_guest_mode')).toBe('1');
    // Guest wipe clears guest prefs, keeps device prefs/flag.
    await clearLocalData(null, { reason: 'wipe' });
    expect(localStorage.getItem('psw_motivational_notes_guest')).toBeNull();
    expect(localStorage.getItem('psw_header_theme_pair')).toBeTruthy();
    expect(localStorage.getItem('psw_guest_mode')).toBe('1');
  });

  it('export report names unreadable stores instead of swallowing them', async () => {
    localStorage.setItem('psw_toolbox_user-a', '{broken');
    localStorage.setItem('psw_chat_provider_user-a', 'keyless');
    const report = await exportLocalDataWithReport('user-a');
    expect(report.failedStores).toEqual(['toolbox']);
    expect(report.data.chatProvider).toBe('keyless');
  });

  it('export report names encrypted stores it cannot decrypt (PR #372)', async () => {
    const unreadable = JSON.stringify({
      v: 1,
      iv: btoa('123456789012'),
      data: btoa('not the ciphertext of anything'),
    });
    const ids = [
      'dailyCheckinsLocal',
      'trustedContactsLocal',
      'supportMessagesLocal',
      'emergencyContacts',
      'routineItems',
      'routineLog',
    ];
    for (const store of LOCAL_STORES.filter((st) => ids.includes(st.id))) {
      localStorage.setItem(store.key('user-unreadable')!, unreadable);
    }
    localStorage.setItem('psw_toolbox_user-unreadable', '["chat"]');
    const report = await exportLocalDataWithReport('user-unreadable');
    expect(report.data).toEqual({ toolbox: ['chat'] });
    expect(report.failedStores.sort()).toEqual([...ids].sort());
  });

  it('does not report an empty encrypted store as unreadable (PR #372)', async () => {
    await writeLocalCheckIns('user-a', []);
    const report = await exportLocalDataWithReport('user-a');
    expect(localStorage.getItem('psw_daily_checkins_user-a')).toBeTruthy();
    expect(report.failedStores).toEqual([]);
  });

  it('every psw_ storage literal in src is registered or allowlisted', () => {
    const sources = import.meta.glob('../**/*.{ts,tsx}', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>;
    const registered = new Set<string>(LEGACY_LOCAL_KEYS);
    for (const store of LOCAL_STORES) {
      for (const scope of [null, 'scope-x'] as const) {
        const k = store.key(scope);
        if (!k) continue;
        registered.add(k);
        registered.add(k.replace(/(_|:)(guest|scope-x)$/, ''));
      }
    }
    // Allowlist: key -> why it is not a registry store.
    const allowlist: Record<string, string> = {
      // Security stream owns registering/encrypting the guest safety
      // plan; this stream must not touch it. Integrator: drop this
      // entry once that registration lands.
      psw_guest_safety_plan: 'security stream',
      // sessionStorage unlock flag, removed on wipe in clearLocalData.
      psw_pin_unlocked: 'session flag',
      // Prefixes swept on wipe in clearLocalData (rate-limit stamps,
      // article caches); the literal is a prefix, not a full key.
      psw_rate: 'wipe-swept prefix',
      psw_latest_articles: 'wipe-swept prefix',
      // startsWith prefix in the Settings storage-event listener.
      psw_openrouter: 'listener prefix',
      // Pre-unification adaptive helped counts: migration-read only
      // (lib/copingFeedback.ts), removed by clearLocalData on
      // wipe/logout; the counts themselves live in copingFeedback.
      psw_adaptive_feedback: 'legacy migration-read only',
      // IndexedDB database (not a localStorage key), account-scoped
      // and cleared on delete-all via clearMemoryCaches(..., 'wipe').
      psw_prescriptions_v1: 'indexeddb prescription vault',
    };
    const unregistered = new Set<string>();
    for (const [path, text] of Object.entries(sources)) {
      if (/\.test\./.test(path)) continue;
      for (const m of text.matchAll(/['"`](psw_[a-z0-9_]+)/g)) {
        const literal = m[1].replace(/_+$/, '');
        if (!registered.has(literal) && !(literal in allowlist)) {
          unregistered.add(`${literal} (${path})`);
        }
      }
    }
    expect([...unregistered].sort()).toEqual([]);
  });
});

describe('guestGameSessions registry + backup validation (#345)', () => {
  it('exports, validates, imports, and wipes guest game sessions', async () => {
    const rows = [
      { gameId: 'ripples', practicedOn: '2026-12-29', createdAt: 1000, count: 10 },
      { gameId: 'worry', practicedOn: '2026-12-29', createdAt: 2000, count: 1 },
    ];
    localStorage.setItem('psw_game_sessions_v1', JSON.stringify(rows));
    const local = await exportLocalData(null);
    expect(local.guestGameSessions).toEqual(rows);
    expect(
      validateBackup({
        schemaVersion: 2,
        app: 'panic-support-website',
        exportedAt: 3000,
        firestore: {},
        local: { guestGameSessions: rows },
      }).local.guestGameSessions,
    ).toEqual(rows);
    // Typed text must never ride along in a game-session record.
    expect(() =>
      validateBackup({
        schemaVersion: 2,
        app: 'panic-support-website',
        exportedAt: 3000,
        firestore: {},
        local: {
          guestGameSessions: [{ ...rows[1], text: 'private worry' }],
        },
      }),
    ).toThrow();
    localStorage.removeItem('psw_game_sessions_v1');
    await importLocalData(null, { guestGameSessions: rows });
    expect(JSON.parse(localStorage.getItem('psw_game_sessions_v1')!)).toEqual(rows);
    // Guest-only: never adopted into a signed-in account.
    await importLocalData('user-a', { guestGameSessions: [] });
    expect(JSON.parse(localStorage.getItem('psw_game_sessions_v1')!)).toEqual(rows);
    await clearLocalData(null, { reason: 'wipe' });
    expect(localStorage.getItem('psw_game_sessions_v1')).toBeNull();
  });
});

describe('copingFeedback registry + backup validation', () => {
  const row = {
    id: 'entry-1',
    techniqueId: 'grounding-54321',
    kind: 'technique',
    distressBefore: null,
    distressAfter: null,
    helpful: 'yes',
    source: 'panic-adaptive',
    createdAt: 1000,
    updatedAt: 1000,
  };

  it('copingFeedback is a known Firestore collection (export/wipe cover it)', async () => {
    const { FIRESTORE_COLLECTIONS } = await import('./dataStores');
    expect(FIRESTORE_COLLECTIONS).toContain('copingFeedback');
    const local = LOCAL_STORES.find((s) => s.id === 'copingFeedback');
    expect(local).toMatchObject({ clearOnWipe: true, clearOnLogout: false });
  });

  it('validateBackup accepts exact coping rows and rejects poison shapes', () => {
    const ok = validateBackup({
      schemaVersion: 2,
      app: 'panic-support-website',
      exportedAt: 2000,
      firestore: { copingFeedback: [row] },
      local: {},
    });
    expect(ok.firestore.copingFeedback).toHaveLength(1);
    const badRows: Record<string, unknown>[] = [
      { ...row, techniqueId: 'Bad Id!' },
      { ...row, kind: 'game' },
      { ...row, source: 'spy' },
      { ...row, helpful: 'maybe' },
      { ...row, distressBefore: 11, source: 'practice' },
      { ...row, distressAfter: 5.5, source: 'practice' },
      { ...row, distressBefore: 5 }, // panic-adaptive must be null
      { ...row, helpful: 'somewhat' }, // panic-adaptive yes/no only
      { ...row, updatedAt: 500 }, // before createdAt
    ];
    for (const bad of badRows) {
      expect(() =>
        validateBackup({
          schemaVersion: 2,
          app: 'panic-support-website',
          exportedAt: 2000,
          firestore: { copingFeedback: [bad] },
          local: {},
        }),
      ).toThrow();
    }
  });

  it('validateBackup accepts v2 local coping state and v1 array', () => {
    for (const local of [
      { copingFeedback: [row] },
      {
        copingFeedback: {
          version: 2,
          entries: [row],
          legacyCounts: { 'slow-breathing': { helped: 2, notHelped: 0 } },
        },
      },
    ]) {
      expect(() =>
        validateBackup({
          schemaVersion: 2,
          app: 'panic-support-website',
          exportedAt: 2000,
          firestore: {},
          local,
        }),
      ).not.toThrow();
    }
    expect(() =>
      validateBackup({
        schemaVersion: 2,
        app: 'panic-support-website',
        exportedAt: 2000,
        firestore: {},
        local: {
          copingFeedback: {
            version: 2,
            entries: [row],
            legacyCounts: { 'Bad Id': { helped: 1 } },
          },
        },
      }),
    ).toThrow();
  });
});
