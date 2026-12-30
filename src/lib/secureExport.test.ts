import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

vi.mock('./firestore', () => ({ db: {} }));
vi.mock('./rateLimit', () => ({
  CHAT_WRITE_RULE: {},
  GLOBAL_WRITE_RULE: {},
  WRITE_RULE: {},
  checkRateLimit: () => {},
}));
// Guest scope only: export/import never call Firestore, but db.ts imports it.
vi.mock('firebase/firestore', () => ({
  addDoc: vi.fn(),
  collection: vi.fn(() => ({})),
  deleteDoc: vi.fn(),
  doc: vi.fn(() => ({})),
  getDoc: vi.fn(async () => ({ exists: () => false, data: () => ({}) })),
  getDocs: vi.fn(async () => ({ docs: [] })),
  query: vi.fn(() => ({})),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  writeBatch: vi.fn(() => ({
    set: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    commit: vi.fn(),
  })),
}));

import {
  FIRESTORE_COLLECTIONS,
  LOCAL_STORES,
  __resetActiveDataScopeForTests,
  clearLocalData,
  clearMemoryCaches,
  exportLocalDataWithReport,
  validateBackup,
  type LocalStoreKind,
} from './dataStores';
import { exportUserDataV2, importUserDataV2 } from './db';
import {
  emptyJournalDraft,
  flushJournalDraftWrites,
  readJournalDraftAsync,
  writeJournalDraft,
} from './journalDraft';
import { readRoutineItemsAsync } from './routine';
import {
  COLLECTION_LABEL_IDS,
  LOCAL_STORE_LABEL_IDS,
  SECURE_FILE_FORMAT,
  SECURE_FILE_VERSION,
  SecureFileError,
  collectionLabel,
  describeBackup,
  lockPayload,
  openAndValidate,
  openPayload,
  parseSecureFile,
  passphraseStrength,
  payloadHasData,
} from './secureExport';

const PASSPHRASE = 'quiet harbour lantern 42';
const JOURNAL_TEXT = 'A private sentence that must never appear in the file';
// Planted only to prove they never reach the backup file. Built at runtime
// so static analysis does not read them as real credentials.
const planted = {
  modelAccess: ['not', 'a', 'real', 'model', 'value'].join('-'),
  deviceLock: ['not', 'a', 'real', 'lock', 'hash'].join('-'),
};

const storeKey = (id: string, scope: string | null = null): string => {
  const store = LOCAL_STORES.find((s) => s.id === id);
  const key = store?.key(scope);
  if (!key) throw new Error(`no storage key for registry store "${id}"`);
  return key;
};

function storageSnapshot(): string {
  const entries: string[] = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i) as string;
    entries.push(`${key}=${localStorage.getItem(key)}`);
  }
  return entries.sort().join('\n');
}

async function seedJournal(text = JOURNAL_TEXT): Promise<void> {
  writeJournalDraft(
    {
      ...emptyJournalDraft(),
      situation: text,
      automaticThought: 'It will not stop',
    },
    null,
  );
  await flushJournalDraftWrites(null);
}

function seedPrefs(): void {
  localStorage.setItem(
    storeKey('checkinReminder'),
    JSON.stringify({ enabled: true, time: '09:00' }),
  );
  localStorage.setItem(storeKey('toolbox'), JSON.stringify(['box-breathing']));
  // Never exported: secrets and the device lock.
  localStorage.setItem('psw_openrouter_key', planted.modelAccess);
  localStorage.setItem(
    storeKey('pinLock'),
    JSON.stringify({ v: 2, hash: planted.deviceLock }),
  );
}

const v2Payload = (parts: {
  local?: Record<string, unknown>;
  firestore?: Record<string, unknown[]>;
}) => ({
  schemaVersion: 2 as const,
  app: 'panic-support-website' as const,
  exportedAt: Date.now(),
  local: parts.local ?? {},
  firestore: parts.firestore ?? {},
});

function base64ToBytes(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}

function bytesToBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

/** Flip one ciphertext bit: still valid base64, no longer authentic. */
function flipCiphertext(ciphertext: string): string {
  const bytes = base64ToBytes(ciphertext);
  bytes[0] ^= 0xff;
  return bytesToBase64(bytes);
}

type Envelope = Awaited<ReturnType<typeof lockPayload>>;
const tamper = (envelope: Envelope, mutate: (copy: Envelope) => void) => {
  const copy = JSON.parse(JSON.stringify(envelope)) as Envelope;
  mutate(copy);
  return copy;
};

beforeAll(() => installFakeIndexedDb());

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  __resetActiveDataScopeForTests();
});

describe('secure export envelope', () => {
  it('round-trips: export → file → import restores identical data', async () => {
    await seedJournal();
    seedPrefs();
    const before = await exportUserDataV2(null);
    expect(before.local?.journalDraft).toEqual(
      expect.objectContaining({ situation: JOURNAL_TEXT }),
    );

    const envelope = await lockPayload(before, PASSPHRASE);
    const file = parseSecureFile(JSON.stringify(envelope));

    // Start from a wiped device so the restore has to do the work.
    await clearLocalData(null, { reason: 'wipe' });
    await clearMemoryCaches(null, 'wipe');
    expect(Object.keys((await exportUserDataV2(null)).local)).toEqual([]);

    const { payload, backup } = await openAndValidate(file, PASSPHRASE);
    expect(backup.local.journalDraft).toEqual(
      expect.objectContaining({ situation: JOURNAL_TEXT }),
    );
    expect(describeBackup(backup).localStores).toContain('journalDraft');

    const result = await importUserDataV2(null, payload, {});
    expect(result.localStores).toContain('journalDraft');
    expect(await readJournalDraftAsync(null)).toEqual(
      expect.objectContaining({ situation: JOURNAL_TEXT }),
    );

    const after = await exportUserDataV2(null);
    expect(after.local).toEqual(before.local);
  });

  it('writes no journal text, secrets or passphrase into the file bytes', async () => {
    await seedJournal();
    seedPrefs();
    // Device cache: registered, but never exported.
    localStorage.setItem(storeKey('latestArticlesCache'), '{"cached":true}');

    const envelope = await lockPayload(
      await exportUserDataV2(null),
      PASSPHRASE,
    );
    const bytes = JSON.stringify(envelope);

    expect(bytes).not.toContain(JOURNAL_TEXT);
    expect(bytes).not.toContain('It will not stop');
    expect(bytes).not.toContain(planted.modelAccess);
    expect(bytes).not.toContain(planted.deviceLock);
    // The payload is opaque: not even its JSON shape leaks.
    expect(bytes).not.toContain('schemaVersion');
    expect(bytes).not.toContain('journalDraft');
    expect(bytes).not.toContain(PASSPHRASE);

    // Inside the envelope the journal is present (it must be restorable),
    // but secrets, the lock and device caches are not.
    const payload = (await openPayload(envelope, PASSPHRASE)) as {
      local: Record<string, unknown>;
    };
    expect(payload.local).toHaveProperty('journalDraft');
    for (const id of [
      'openrouterKey',
      'pinLock',
      'latestArticlesCache',
      'pendingSync',
    ]) {
      expect(payload.local).not.toHaveProperty(id);
    }
    const plain = JSON.stringify(payload);
    expect(plain).not.toContain(planted.modelAccess);
    expect(plain).not.toContain(planted.deviceLock);
  });

  it('refuses a wrong passphrase and changes nothing', async () => {
    await seedJournal();
    seedPrefs();
    const envelope = await lockPayload(
      await exportUserDataV2(null),
      PASSPHRASE,
    );
    const before = storageSnapshot();

    await expect(
      openPayload(parseSecureFile(JSON.stringify(envelope)), 'not the phrase'),
    ).rejects.toMatchObject({ code: 'wrong-passphrase' });
    expect(storageSnapshot()).toBe(before);
  });

  it.each([
    [
      'ciphertext',
      (copy: Envelope) => {
        copy.ciphertext = flipCiphertext(copy.ciphertext);
      },
    ],
    [
      'iterations',
      (copy: Envelope) => {
        copy.kdf.iterations = 300_000;
      },
    ],
    [
      'salt',
      (copy: Envelope) => {
        const salt = base64ToBytes(copy.kdf.salt);
        salt[0] ^= 0xff;
        copy.kdf.salt = bytesToBase64(salt);
      },
    ],
    [
      'iv',
      (copy: Envelope) => {
        const iv = base64ToBytes(copy.cipher.iv);
        iv[0] ^= 0xff;
        copy.cipher.iv = bytesToBase64(iv);
      },
    ],
    [
      'createdAt',
      (copy: Envelope) => {
        copy.createdAt += 1_000;
      },
    ],
  ])(
    'refuses a changed %s (AES-GCM authentication)',
    async (_label, mutate) => {
      await seedJournal();
      seedPrefs();
      const envelope = await lockPayload(
        await exportUserDataV2(null),
        PASSPHRASE,
      );
      const before = storageSnapshot();

      await expect(
        openPayload(tamper(envelope, mutate), PASSPHRASE),
      ).rejects.toBeInstanceOf(SecureFileError);
      expect(storageSnapshot()).toBe(before);
    },
  );

  it.each([
    ['not JSON at all', 'this is not a backup'],
    ['an empty object', '{}'],
    ['a JSON null', 'null'],
    ['a truncated file', '{"format":"panic-support-secure-export","vers'],
  ])('fails calmly for %s', (_label, text) => {
    let caught: unknown;
    try {
      parseSecureFile(text);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(SecureFileError);
    const message = (caught as SecureFileError).message;
    expect(message).toMatch(/^[A-Z].*\.$/);
    expect(message).not.toMatch(/crypto|subtle|undefined|TypeError|JSON/i);
  });

  it.each([
    ['an older version', 0],
    ['a newer version', 99],
  ])(
    'refuses a file from %s without trying the passphrase',
    (_label, version) => {
      const file = {
        format: SECURE_FILE_FORMAT,
        version,
        app: 'panic-support-website',
        createdAt: 1,
        kdf: {
          name: 'PBKDF2',
          hash: 'SHA-256',
          iterations: 600_000,
          salt: 'AAAA',
        },
        cipher: { name: 'AES-GCM', iv: 'AAAA', tagBits: 128 },
        payload: 'json',
        ciphertext: 'AAAA',
      };
      expect(() => parseSecureFile(JSON.stringify(file))).toThrowError(
        /different version of this app/,
      );
    },
  );

  it('refuses a damaged envelope (missing or short fields)', async () => {
    const envelope = await lockPayload({ local: { toolbox: [] } }, PASSPHRASE);
    expect(envelope.format).toBe(SECURE_FILE_FORMAT);
    expect(envelope.version).toBe(SECURE_FILE_VERSION);
    const missingCiphertext = { ...envelope, ciphertext: undefined };
    const shortIv = { ...envelope, cipher: { ...envelope.cipher, iv: 'AAAA' } };
    expect(() =>
      parseSecureFile(JSON.stringify(missingCiphertext)),
    ).toThrowError(/incomplete or damaged/);
    expect(() => parseSecureFile(JSON.stringify(shortIv))).toThrowError(
      /incomplete or damaged/,
    );
  });

  it('rejects a validly-encrypted but poisoned payload and applies nothing', async () => {
    const poisoned = [
      v2Payload({
        firestore: {
          episodes: [
            { symptoms: 'not-a-list', intensity: 99, classification: 'maybe' },
          ],
        },
      }),
      v2Payload({ local: { unknownStore: { anything: true } } }),
      // Own "__proto__" key, the shape a hostile file would use.
      JSON.parse(
        '{"schemaVersion":2,"app":"panic-support-website","exportedAt":1,' +
          '"firestore":{},"local":{"toolbox":{"__proto__":{"polluted":true}}}}',
      ),
      v2Payload({ firestore: { notACollection: [] }, local: { toolbox: [] } }),
    ];
    const before = storageSnapshot();
    for (const payload of poisoned) {
      const file = await lockPayload(payload, PASSPHRASE);
      // Decryption succeeds (the file is authentic); validation does not.
      await expect(openAndValidate(file, PASSPHRASE)).rejects.toThrow(
        /Nothing was imported/,
      );
      await expect(importUserDataV2(null, payload, {})).rejects.toThrow(
        /Nothing was imported/,
      );
    }
    expect(storageSnapshot()).toBe(before);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('sanitizes poisoned rows inside an otherwise valid payload', async () => {
    const payload = v2Payload({
      local: {
        routineItems: [
          {
            id: 'keep',
            name: 'Medicine',
            type: 'medicine',
            times: ['08:00'],
            updatedAt: 10,
            injected: 'not a routine field',
          },
          {
            id: 'junk',
            name: 'Junk',
            type: 'medicine',
            times: ['25:00'],
            updatedAt: 10,
          },
        ],
      },
    });
    await importUserDataV2(null, payload, {});
    const items = await readRoutineItemsAsync(null);
    expect(items.map((item) => item.id)).toEqual(['keep']);
    expect(items[0]).not.toHaveProperty('injected');
  });

  it('describes what a backup will restore', async () => {
    const backup = validateBackup(
      v2Payload({
        firestore: {
          episodes: [
            { id: 'e1', symptoms: [], intensity: 3, classification: 'yes' },
          ],
          settings: [
            { id: 'openrouter', key: '[redacted]' },
            { id: 'language', language: 'bn' },
            { id: 'dataTombstones', wipedAt: 1 },
          ],
        },
        local: { toolbox: [] },
      }),
    );
    expect(describeBackup(backup)).toEqual({
      collections: { episodes: 1, settings: 1 },
      localStores: ['toolbox'],
      totalRecords: 2,
    });
  });

  it('knows when there is nothing to back up', () => {
    expect(payloadHasData(v2Payload({}))).toBe(false);
    expect(
      payloadHasData(
        v2Payload({
          firestore: {
            episodes: [
              { id: 'e1', symptoms: [], intensity: 1, classification: 'no' },
            ],
          },
        }),
      ),
    ).toBe(true);
    expect(payloadHasData(v2Payload({ local: { toolbox: [] } }))).toBe(true);
  });
});

describe('registry coverage', () => {
  // A store of a kind listed here is seeded below and must appear in the
  // export. A NEW kind fails this test loudly: teach secureExport (and this
  // list) how it is exported before shipping.
  const SEEDED_KINDS = new Set<LocalStoreKind>([
    'encrypted-checkins',
    'encrypted-contacts',
    'encrypted-support-messages',
    'encrypted-emergency-contacts',
    'encrypted-routine',
    'encrypted-coping-feedback',
    'encrypted-journal-draft',
    'encrypted-guest-safety-plan',
    'encrypted-calm-setup',
    'encrypted-tool-feedback',
    'encrypted-drama-reflections',
    'encrypted-toolbox',
    'encrypted-learning-progress',
    'json',
    'string',
    'boolean',
    'device-only',
    'active-slot',
  ]);

  it('includes every exportable registry store exactly once', async () => {
    const exportable = LOCAL_STORES.filter((store) => store.exportable);

    const uncovered = exportable
      .filter((store) => !SEEDED_KINDS.has(store.kind))
      .map((store) => `${store.id} (${store.kind})`);
    expect(uncovered).toEqual([]);

    // Seed every exportable store without knowing each module's row shape:
    // plain kinds get a value, encrypted kinds get an unreadable envelope so
    // the exporter still reports them (proving it reached the store).
    const unreadable = JSON.stringify({
      v: 1,
      iv: btoa('123456789012'),
      data: btoa('not the ciphertext of anything'),
    });
    for (const store of exportable) {
      switch (store.kind) {
        case 'json':
        case 'device-only':
          localStorage.setItem(store.key(null) as string, '{"seeded":true}');
          break;
        case 'string':
          localStorage.setItem(store.key(null) as string, 'seeded');
          break;
        case 'boolean':
          localStorage.setItem(store.key(null) as string, 'true');
          break;
        case 'active-slot':
          localStorage.setItem('psw_openrouter_model', 'seeded-model');
          break;
        case 'encrypted-journal-draft':
          await seedJournal('draft for the registry test');
          break;
        default:
          localStorage.setItem(store.key(null) as string, unreadable);
      }
    }

    const report = await exportLocalDataWithReport(null);
    const reached = new Set([
      ...Object.keys(report.data),
      ...report.failedStores,
    ]);
    const missed = exportable
      .filter((store) => !reached.has(store.id))
      .map((store) => `${store.id} (${store.kind})`);
    expect(missed).toEqual([]);
    // Each exportable store appears at most once in the export.
    expect(Object.keys(report.data).length).toBe(
      new Set(Object.keys(report.data)).size,
    );
    // The real encrypted store exported above is readable content.
    expect(report.data.journalDraft).toEqual(
      expect.objectContaining({ situation: 'draft for the registry test' }),
    );
  });
});

describe('plain-language labels', () => {
  it('covers every exportable store and every collection', () => {
    const unlabelledStores = LOCAL_STORES.filter(
      (store) => store.exportable && !LOCAL_STORE_LABEL_IDS.includes(store.id),
    ).map((store) => store.id);
    expect(unlabelledStores).toEqual([]);
    const unlabelledCollections = FIRESTORE_COLLECTIONS.filter(
      (name) => !COLLECTION_LABEL_IDS.includes(name),
    );
    expect(unlabelledCollections).toEqual([]);
  });

  it('counts in plain words and falls back to the raw id', () => {
    expect(collectionLabel('episodes', 1, 'en')).toBe('episode');
    expect(collectionLabel('episodes', 12, 'en')).toBe('episodes');
    expect(collectionLabel('episodes', 12, 'bn')).toBe('এপিসোড');
    expect(collectionLabel('mystery', 2, 'en')).toBe('mystery');
  });
});

describe('passphrase hint', () => {
  it('nudges towards long passphrases without pretending to judge them', () => {
    expect(passphraseStrength('')).toBe('empty');
    expect(passphraseStrength('short')).toBe('short');
    expect(passphraseStrength('twelve chars')).toBe('fair');
    expect(passphraseStrength('quiet harbour lantern 42')).toBe('strong');
    expect(passphraseStrength('Abcdefgh1234')).toBe('strong');
  });
});
