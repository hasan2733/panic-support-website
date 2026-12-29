import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import { PREDEFINED_HELPLINES, SAFETY_RULES } from '../data/helplines';
import {
  EMERGENCY_CONTACTS_CHANGED_EVENT,
  addEmergencyContact,
  clearEmergencyContactsCache,
  deleteEmergencyContact,
  emergencyContactsStorageKey,
  exportEmergencyContacts,
  flushEmergencyContactsWrites,
  hiddenPredefinedHelplines,
  hidePredefinedHelpline,
  importEmergencyContacts,
  normalizePhoneForTel,
  phoneDigits,
  parseEmergencyContactsImport,
  parseEmergencyContactsState,
  readEmergencyContactsState,
  readEmergencyContactsStateAsync,
  restoreAllPredefinedHelplines,
  restorePredefinedHelpline,
  subscribeEmergencyContacts,
  telHref,
  updateEmergencyContact,
  validateEmergencyContactInput,
  visiblePredefinedHelplines,
} from './emergencyContacts';

describe('predefined helplines data', () => {
  it('leads with 999 and labels Kaan Pete Roi hours honestly', () => {
    expect(PREDEFINED_HELPLINES[0].phone).toBe('999');
    const kaan = PREDEFINED_HELPLINES.find((h) => h.id === 'kaan-pete-roi');
    expect(kaan?.phone).toBe('09612-119911');
    expect(kaan?.hours.en).toContain('3pm–3am');
    expect(kaan?.hours.en).toContain('not 24 hours');
    // Never claim Kaan Pete Roi is free.
    expect(kaan?.cost.en.toLowerCase()).not.toContain('free');
    expect(kaan?.cost.bn).not.toContain('ফ্রি');
  });

  it('every predefined line carries a source and verification date', () => {
    for (const helpline of PREDEFINED_HELPLINES) {
      expect(helpline.sourceUrl).toMatch(/^https:\/\//);
      expect(['2026-12-26', '2026-12-28']).toContain(helpline.verifiedOn);
      expect(helpline.name.bn.length).toBeGreaterThan(0);
      expect(helpline.hours.bn.length).toBeGreaterThan(0);
      expect(helpline.cost.bn.length).toBeGreaterThan(0);
      expect(helpline.tel).toMatch(/^\+?\d+$/);
    }
    const ids = PREDEFINED_HELPLINES.map((h) => h.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('does not list unverifiable or stale numbers', () => {
    const phones = PREDEFINED_HELPLINES.map((h) => h.phone.replace(/\D/g, ''));
    expect(phones).not.toContain('16789');
    expect(phones).not.toContain('01404000080');
    expect(phones).not.toContain('01404000081');
  });

  it('records the 2026-12-28 recheck and keeps NIMH on its older source date', () => {
    const byId = new Map(PREDEFINED_HELPLINES.map((h) => [h.id, h]));
    for (const id of [
      'bd-999',
      'kaan-pete-roi',
      'moner-bondhu',
      'shastho-batayon-16263',
      'women-children-109',
      'child-helpline-1098',
    ]) {
      expect(byId.get(id)?.verifiedOn, id).toBe('2026-12-28');
    }
    // nimh.gov.bd was unreachable on 2026-12-28; do not fake a refresh.
    expect(byId.get('nimh-dhaka')?.verifiedOn).toBe('2026-12-26');
    const shastho = byId.get('shastho-batayon-16263');
    expect(shastho?.hours.en).toMatch(/not stated/i);
    expect(shastho?.cost.en).toContain('2.45');
    expect(shastho?.cost.en.toLowerCase()).not.toContain('free');
  });

  it('safety rules are bilingual and put 999 first', () => {
    expect(SAFETY_RULES.length).toBeGreaterThanOrEqual(5);
    expect(SAFETY_RULES[0].body.en).toContain('999');
    for (const rule of SAFETY_RULES) {
      expect(rule.title.bn.length).toBeGreaterThan(0);
      expect(rule.body.bn.length).toBeGreaterThan(0);
    }
  });
});

describe('validation', () => {
  it('accepts BD numbers, short codes and international numbers', () => {
    expect(
      validateEmergencyContactInput({
        name: ' Mother ',
        phone: '01712-345678',
      }),
    ).toEqual({ ok: true, value: { name: 'Mother', phone: '01712-345678' } });
    expect(
      validateEmergencyContactInput({ name: 'Hospital', phone: '16263' }).ok,
    ).toBe(true);
    expect(
      validateEmergencyContactInput({
        name: 'Brother',
        phone: '+880 1712 345678',
      }).ok,
    ).toBe(true);
  });

  it('rejects empty names, letters in phones and overlong fields', () => {
    expect(
      validateEmergencyContactInput({ name: ' ', phone: '01712345678' }),
    ).toEqual({
      ok: false,
      error: 'name-required',
    });
    expect(validateEmergencyContactInput({ name: 'A', phone: ' ' })).toEqual({
      ok: false,
      error: 'phone-required',
    });
    expect(
      validateEmergencyContactInput({ name: 'A', phone: 'call-me-maybe' }),
    ).toEqual({ ok: false, error: 'phone-invalid' });
    expect(validateEmergencyContactInput({ name: 'A', phone: '12' })).toEqual({
      ok: false,
      error: 'phone-invalid',
    });
    expect(
      validateEmergencyContactInput({
        name: 'x'.repeat(81),
        phone: '01712345678',
      }),
    ).toEqual({ ok: false, error: 'name-too-long' });
    expect(
      validateEmergencyContactInput({
        name: 'A',
        phone: '01712345678',
        note: 'x'.repeat(201),
      }),
    ).toEqual({ ok: false, error: 'note-too-long' });
  });

  it('normalizes numbers for tel: links', () => {
    expect(normalizePhoneForTel('09612-119911')).toBe('09612119911');
    expect(normalizePhoneForTel('+880 1712-345678')).toBe('+8801712345678');
    expect(telHref('(01712) 345 678')).toBe('tel:01712345678');
  });
});

describe('emergency contacts store', () => {
  beforeAll(() => {
    installFakeIndexedDb();
  });
  beforeEach(() => {
    localStorage.clear();
    clearEmergencyContactsCache(null);
    clearEmergencyContactsCache('user-1');
  });

  it('adds, edits and deletes own contacts in one scoped record', async () => {
    const added = addEmergencyContact(
      { name: 'Mother', phone: '01712-345678', note: 'call any time' },
      null,
    );
    expect(added.ok).toBe(true);
    if (!added.ok || !added.contact) throw new Error('add failed');
    const id = added.contact.id;

    // Encrypted at rest: no name/phone/note in the stored value.
    await flushEmergencyContactsWrites(null);
    const raw = localStorage.getItem(emergencyContactsStorageKey(null)) ?? '';
    expect(raw).not.toContain('Mother');
    expect(raw).not.toContain('01712-345678');
    expect(raw).not.toContain('call any time');
    const envelope = JSON.parse(raw) as {
      v?: number;
      iv?: string;
      data?: string;
    };
    expect(envelope.v).toBe(1);
    expect(envelope.iv).toBeTruthy();
    expect(envelope.data).toBeTruthy();
    // A cold cache decrypts the same contacts back.
    clearEmergencyContactsCache(null);
    await expect(readEmergencyContactsStateAsync(null)).resolves.toMatchObject({
      contacts: [{ id, name: 'Mother', phone: '01712-345678' }],
    });
    // Guest and account scopes never share a record.
    expect(readEmergencyContactsState('user-1').contacts).toHaveLength(0);

    const updated = updateEmergencyContact(
      id,
      { name: 'Amma', phone: '01812-345678' },
      null,
    );
    expect(updated.ok).toBe(true);
    expect(readEmergencyContactsState(null).contacts[0]).toMatchObject({
      id,
      name: 'Amma',
      phone: '01812-345678',
    });
    expect(readEmergencyContactsState(null).contacts[0].note).toBeUndefined();

    expect(deleteEmergencyContact(id, null).ok).toBe(true);
    expect(readEmergencyContactsState(null).contacts).toHaveLength(0);
    expect(deleteEmergencyContact(id, null)).toEqual({
      ok: false,
      error: 'not-found',
    });
  });

  it('rejects duplicate phone numbers across formatting', () => {
    expect(
      addEmergencyContact({ name: 'A', phone: '01712-345678' }, null).ok,
    ).toBe(true);
    expect(
      addEmergencyContact({ name: 'B', phone: '01712 345 678' }, null),
    ).toEqual({ ok: false, error: 'duplicate-phone' });
    const second = addEmergencyContact(
      { name: 'B', phone: '01912-345678' },
      null,
    );
    if (!second.ok || !second.contact) throw new Error('add failed');
    expect(
      updateEmergencyContact(
        second.contact.id,
        { name: 'B', phone: '01712345678' },
        null,
      ),
    ).toEqual({ ok: false, error: 'duplicate-phone' });
    // Keeping your own number while editing is fine.
    expect(
      updateEmergencyContact(
        second.contact.id,
        { name: 'B renamed', phone: '01912-345678' },
        null,
      ).ok,
    ).toBe(true);
  });

  it('hides and restores predefined helplines', () => {
    let state = hidePredefinedHelpline('kaan-pete-roi', null);
    expect(
      visiblePredefinedHelplines(state).some((h) => h.id === 'kaan-pete-roi'),
    ).toBe(false);
    expect(hiddenPredefinedHelplines(state).map((h) => h.id)).toEqual([
      'kaan-pete-roi',
    ]);
    // Hiding twice / hiding an unknown id is a no-op.
    hidePredefinedHelpline('kaan-pete-roi', null);
    state = hidePredefinedHelpline('no-such-line', null);
    expect(state.hiddenPredefinedIds).toEqual(['kaan-pete-roi']);

    state = restorePredefinedHelpline('kaan-pete-roi', null);
    expect(state.hiddenPredefinedIds).toEqual([]);
    expect(visiblePredefinedHelplines(state)).toHaveLength(
      PREDEFINED_HELPLINES.length,
    );

    hidePredefinedHelpline('bd-999', null);
    hidePredefinedHelpline('child-helpline-1098', null);
    state = restoreAllPredefinedHelplines(null);
    expect(state.hiddenPredefinedIds).toEqual([]);
    expect(readEmergencyContactsState(null).hiddenPredefinedIds).toEqual([]);
  });

  it('dispatches the sync event and notifies subscribers', () => {
    const onEvent = vi.fn();
    const onSubscribe = vi.fn();
    window.addEventListener(EMERGENCY_CONTACTS_CHANGED_EVENT, onEvent);
    const unsubscribe = subscribeEmergencyContacts(onSubscribe);
    try {
      addEmergencyContact({ name: 'A', phone: '01712345678' }, null);
      expect(onEvent).toHaveBeenCalledTimes(1);
      expect(onSubscribe).toHaveBeenCalledTimes(1);
      // Cross-tab write to our key also notifies.
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: emergencyContactsStorageKey(null),
        }),
      );
      expect(onSubscribe).toHaveBeenCalledTimes(2);
      // Unrelated keys do not.
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'psw_language' }),
      );
      expect(onSubscribe).toHaveBeenCalledTimes(2);
    } finally {
      unsubscribe();
      window.removeEventListener(EMERGENCY_CONTACTS_CHANGED_EVENT, onEvent);
    }
    addEmergencyContact({ name: 'B', phone: '01812345678' }, null);
    expect(onSubscribe).toHaveBeenCalledTimes(2);
  });

  it('survives corrupt storage without throwing', () => {
    localStorage.setItem(emergencyContactsStorageKey(null), '{not json');
    expect(readEmergencyContactsState(null)).toEqual({
      version: 1,
      contacts: [],
      hiddenPredefinedIds: [],
      updatedAt: 0,
    });
    localStorage.setItem(
      emergencyContactsStorageKey(null),
      JSON.stringify({
        version: 1,
        contacts: [
          { id: 'ok', name: 'Good', phone: '01712345678' },
          { id: 'bad', name: '', phone: 'nope' },
          'garbage',
          { id: 'ok', name: 'Dupe id', phone: '01812345678' },
          { id: 'dupe-phone', name: 'Dupe phone', phone: '01712-345678' },
        ],
        hiddenPredefinedIds: ['bd-999', 'unknown-id', 'bd-999', 42],
        updatedAt: 'yesterday',
      }),
    );
    const state = readEmergencyContactsState(null);
    expect(state.contacts).toEqual([
      { id: 'ok', name: 'Good', phone: '01712345678' },
    ]);
    expect(state.hiddenPredefinedIds).toEqual(['bd-999']);
    expect(state.updatedAt).toBe(0);
  });

  it('migrates a pre-encryption plain record to encrypted storage', async () => {
    localStorage.setItem(
      emergencyContactsStorageKey(null),
      JSON.stringify({
        version: 1,
        contacts: [{ id: 'c1', name: 'Maa', phone: '01712345678' }],
        hiddenPredefinedIds: ['bd-999'],
        updatedAt: 5,
      }),
    );
    // Served immediately from the plain record (crisis screens wait
    // for nothing), then re-saved encrypted under the same key.
    expect(readEmergencyContactsState(null).contacts[0].name).toBe('Maa');
    await flushEmergencyContactsWrites(null);
    const raw = localStorage.getItem(emergencyContactsStorageKey(null)) ?? '';
    // Envelope shape + no plaintext keys; 'Maa' can appear in random
    // base64 ciphertext by chance (flaky substring check).
    const migratedEnvelope = JSON.parse(raw) as {
      v?: number;
      iv?: string;
      data?: string;
    };
    expect(migratedEnvelope.v).toBe(1);
    expect(migratedEnvelope.iv).toBeTruthy();
    expect(migratedEnvelope.data).toBeTruthy();
    expect(raw).not.toContain('"name"');
    expect(raw).not.toContain('01712345678');
    clearEmergencyContactsCache(null);
    await expect(readEmergencyContactsStateAsync(null)).resolves.toMatchObject({
      contacts: [{ id: 'c1', name: 'Maa' }],
      hiddenPredefinedIds: ['bd-999'],
    });
  });

  it('undecryptable stored value behaves as empty, never throws', async () => {
    localStorage.setItem(
      emergencyContactsStorageKey(null),
      JSON.stringify({ v: 1, iv: 'AAAA', data: 'AAAA' }),
    );
    await expect(readEmergencyContactsStateAsync(null)).resolves.toEqual({
      version: 1,
      contacts: [],
      hiddenPredefinedIds: [],
      updatedAt: 0,
    });
  });

  it('exports and re-imports the same shape; rejects foreign payloads', () => {
    addEmergencyContact({ name: 'Mother', phone: '01712345678' }, null);
    hidePredefinedHelpline('nimh-dhaka', null);
    const exported = exportEmergencyContacts(readEmergencyContactsState(null));

    localStorage.clear();
    const imported = importEmergencyContacts(
      JSON.parse(JSON.stringify(exported)) as unknown,
      null,
    );
    expect(imported?.contacts).toHaveLength(1);
    expect(imported?.hiddenPredefinedIds).toEqual(['nimh-dhaka']);
    expect(readEmergencyContactsState(null).contacts[0].name).toBe('Mother');

    // A payload that is not recognisably ours must not clear contacts.
    expect(parseEmergencyContactsImport(null)).toBeNull();
    expect(
      parseEmergencyContactsImport({ version: 2, contacts: [] }),
    ).toBeNull();
    expect(parseEmergencyContactsImport({ version: 1 })).toBeNull();
    expect(importEmergencyContacts({ hello: 'world' }, null)).toBeNull();
    expect(readEmergencyContactsState(null).contacts).toHaveLength(1);
  });

  it('parseEmergencyContactsState tolerates non-objects', () => {
    for (const raw of [null, undefined, 42, 'x', []]) {
      expect(parseEmergencyContactsState(raw).contacts).toEqual([]);
    }
  });
});

describe('Bengali-digit phone numbers (#481)', () => {
  it('validates, deduplicates and dials ০-৯ like ASCII', () => {
    expect(phoneDigits('০১৭১২-৩৪৫৬৭৮')).toBe('01712345678');
    expect(normalizePhoneForTel('+৮৮০ ১৭১২৩৪৫৬৭৮')).toBe('+8801712345678');
    expect(telHref('০১৭১২৩৪৫৬৭৮')).toBe('tel:01712345678');
    const v = validateEmergencyContactInput({ name: 'A', phone: '০১৭১২৩৪৫৬৭৮' });
    expect(v).toEqual({ ok: true, value: { name: 'A', phone: '01712345678' } });
  });
});
