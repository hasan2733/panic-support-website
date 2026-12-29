/**
 * Firestore security rules tests (#158).
 *
 * Run with `npm run test:rules`, which starts the Firestore emulator
 * (demo project only — no production data or real credentials) and runs
 * this file under vitest.rules.config.ts. The filename deliberately does
 * not match Vitest's default *.test.* pattern, so `npm test` (jsdom unit
 * tests) never tries to run these without an emulator.
 *
 * Coverage: signed-out, owner, another user, anonymous-auth, unknown
 * collections/paths, oversized documents, and invalid field shapes for
 * every private collection/path in firestore.rules, plus adminUsers,
 * siteContent, and the moderators/{email} role (moderator powers and
 * limits, unverified-email impersonation, admin appointment/removal).
 */
import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

let testEnv: RulesTestEnvironment;

const ALICE = 'alice';
const BOB = 'bob';

/** Collections firestore.rules currently allows under users/{uid}/. */
const KNOWN_COLLECTIONS = [
  'thoughtRecords',
  'episodes',
  'reflections',
  'practiceSessions',
  'favorites',
  'faithNotes',
  'chatMessages',
  'plans',
  'copingCards',
  'moodLogs',
  'sleepLogs',
  'settings',
  'exposureSteps',
  'routineItems',
  'routineLog',
  'copingFeedback',
] as const;

/** A minimal valid document for a collection (fixed-shape docs differ). */
function validDoc(col: string): Record<string, unknown> {
  if (col === 'plans') {
    return { title: 'Safety plan', body: 'Call a friend.', updatedAt: 1 };
  }
  if (col === 'copingCards') {
    return { title: 'Card', steps: 'Breathe.', updatedAt: 1 };
  }
  if (col === 'routineItems') {
    return {
      id: 'doc1',
      name: 'Morning tablet',
      type: 'medicine',
      times: ['08:00'],
      food: 'after',
      days: [],
      enabled: true,
      createdAt: 1,
      updatedAt: 1,
    };
  }
  if (col === 'routineLog') {
    return {
      id: 'doc1',
      itemId: 'item1',
      scheduledFor: '2026-12-27T08:00',
      status: 'taken',
      at: '2026-12-27T08:05:00.000Z',
    };
  }
  if (col === 'copingFeedback') {
    return {
      id: 'doc1',
      techniqueId: 'grounding-54321',
      kind: 'technique',
      distressBefore: null,
      distressAfter: null,
      helpful: 'yes',
      source: 'panic-adaptive',
      createdAt: 1,
      updatedAt: 1,
    };
  }
  return { text: 'hello', createdAt: 1 };
}

function validDocId(col: string): string {
  if (col === 'plans') return 'safety-plan';
  if (col === 'copingCards') return 'default';
  return 'doc1';
}

const userDoc = (db: Firestore, uid: string, col: string, id: string) =>
  doc(db, 'users', uid, col, id);

/**
 * rules-unit-testing contexts expose a compat Firestore handle; the
 * modular SDK functions accept it at runtime, but their types do not
 * line up, so cast in one place.
 */
function dbOf(ctx: { firestore: () => unknown }): Firestore {
  return ctx.firestore() as Firestore;
}

/** Verified email/password user context (rules require verification). */
function verifiedDb(uid: string): Firestore {
  return dbOf(
    testEnv.authenticatedContext(uid, {
      email: `${uid}@example.com`,
      email_verified: true,
      firebase: { sign_in_provider: 'password' },
    }),
  );
}

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-panic-support',
    firestore: {
      rules: readFileSync('firestore.rules', 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

describe('users/{uid}/{collection}/{document}', () => {
  it('owner can create, read, update, list and delete in every known collection', async () => {
    const db = verifiedDb(ALICE);
    for (const col of KNOWN_COLLECTIONS) {
      const ref = userDoc(db, ALICE, col, validDocId(col));
      await assertSucceeds(setDoc(ref, validDoc(col)));
      await assertSucceeds(getDoc(ref));
      await assertSucceeds(getDocs(collection(db, 'users', ALICE, col)));
      await assertSucceeds(setDoc(ref, validDoc(col)));
      await assertSucceeds(deleteDoc(ref));
    }
  });

  it('signed-out users cannot read or write private data', async () => {
    const aliceDb = verifiedDb(ALICE);
    const ref = userDoc(aliceDb, ALICE, 'episodes', 'doc1');
    await assertSucceeds(setDoc(ref, validDoc('episodes')));

    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertFails(getDoc(userDoc(anonDb, ALICE, 'episodes', 'doc1')));
    await assertFails(
      setDoc(userDoc(anonDb, ALICE, 'episodes', 'doc2'), validDoc('episodes')),
    );
    await assertFails(deleteDoc(userDoc(anonDb, ALICE, 'episodes', 'doc1')));
  });

  it("another signed-in user cannot read, write or delete someone else's data", async () => {
    const aliceDb = verifiedDb(ALICE);
    await assertSucceeds(
      setDoc(userDoc(aliceDb, ALICE, 'thoughtRecords', 'doc1'), validDoc('thoughtRecords')),
    );

    const bobDb = verifiedDb(BOB);
    await assertFails(getDoc(userDoc(bobDb, ALICE, 'thoughtRecords', 'doc1')));
    await assertFails(
      getDocs(collection(bobDb, 'users', ALICE, 'thoughtRecords')),
    );
    await assertFails(
      setDoc(userDoc(bobDb, ALICE, 'thoughtRecords', 'doc2'), validDoc('thoughtRecords')),
    );
    await assertFails(
      updateDoc(userDoc(bobDb, ALICE, 'thoughtRecords', 'doc1'), { text: 'x' }),
    );
    await assertFails(deleteDoc(userDoc(bobDb, ALICE, 'thoughtRecords', 'doc1')));
  });

  it('anonymous-auth and unverified email users cannot reach synced data', async () => {
    const anonDb = dbOf(
      testEnv.authenticatedContext(ALICE, { provider_id: 'anonymous' }),
    );
    await assertFails(
      setDoc(userDoc(anonDb, ALICE, 'moodLogs', 'doc1'), validDoc('moodLogs')),
    );

    const unverifiedDb = dbOf(
      testEnv.authenticatedContext(ALICE, {
        email: 'alice@example.com',
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      }),
    );
    await assertFails(
      setDoc(
        userDoc(unverifiedDb, ALICE, 'moodLogs', 'doc1'),
        validDoc('moodLogs'),
      ),
    );
    await assertFails(getDoc(userDoc(unverifiedDb, ALICE, 'moodLogs', 'doc1')));
  });

  it('github sign-in users can reach their own tree without verified email', async () => {
    const githubDb = dbOf(
      testEnv.authenticatedContext(ALICE, {
        email_verified: false,
        firebase: {
          sign_in_provider: 'github.com',
          identities: { 'github.com': ['12345'] },
        },
      }),
    );
    await assertSucceeds(
      setDoc(userDoc(githubDb, ALICE, 'moodLogs', 'doc1'), validDoc('moodLogs')),
    );
    await assertSucceeds(getDoc(userDoc(githubDb, ALICE, 'moodLogs', 'doc1')));
  });

  it('unknown collections and unknown paths are denied even for the owner', async () => {
    const db = verifiedDb(ALICE);
    await assertFails(
      setDoc(userDoc(db, ALICE, 'notACollection', 'doc1'), { text: 'x' }),
    );
    await assertFails(getDoc(userDoc(db, ALICE, 'notACollection', 'doc1')));
    await assertFails(setDoc(doc(db, 'users', ALICE), { text: 'x' }));
    await assertFails(setDoc(doc(db, 'randomTopLevel', 'doc1'), { text: 'x' }));
    await assertFails(
      setDoc(doc(db, 'users', ALICE, 'episodes', 'doc1', 'nested', 'deep'), {
        text: 'x',
      }),
    );
  });

  it('oversized documents and too many fields are denied', async () => {
    const db = verifiedDb(ALICE);
    await assertFails(
      setDoc(userDoc(db, ALICE, 'episodes', 'big'), {
        text: 'x'.repeat(300_000),
        createdAt: 1,
      }),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'chatMessages', 'big'), {
        role: 'user',
        content: 'x'.repeat(300_000),
        createdAt: 1,
      }),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'episodes', 'listy'), {
        symptoms: Array.from({ length: 101 }, (_, i) => `s${i}`),
        createdAt: 1,
      }),
    );
    const manyFields: Record<string, unknown> = { createdAt: 1 };
    for (let i = 0; i < 45; i += 1) manyFields[`field${i}`] = i;
    await assertFails(
      setDoc(userDoc(db, ALICE, 'episodes', 'wide'), manyFields),
    );
  });

  it('invalid createdAt shapes are denied', async () => {
    const db = verifiedDb(ALICE);
    await assertFails(
      setDoc(userDoc(db, ALICE, 'episodes', 'a'), { createdAt: 'yesterday' }),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'episodes', 'b'), { createdAt: 0 }),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'episodes', 'c'), { createdAt: -5 }),
    );
  });

  it('fixed-shape documents (safety plan, coping card) are validated', async () => {
    const db = verifiedDb(ALICE);
    // Wrong document id, extra field, oversized title, missing field.
    await assertFails(
      setDoc(userDoc(db, ALICE, 'plans', 'other-plan'), validDoc('plans')),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'plans', 'safety-plan'), {
        ...validDoc('plans'),
        extra: true,
      }),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'copingCards', 'default'), {
        title: 'x'.repeat(201),
        steps: 'Breathe.',
        updatedAt: 1,
      }),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'copingCards', 'default'), {
        title: 'Card',
        updatedAt: 1,
      }),
    );
  });

  it('settings documents are validated (openrouter, trustedContacts)', async () => {
    const db = verifiedDb(ALICE);
    await assertSucceeds(
      setDoc(userDoc(db, ALICE, 'settings', 'openrouter'), {
        key: 'test-key',
        model: 'test-model',
        updatedAt: 1,
      }),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'settings', 'openrouter'), {
        key: 'x'.repeat(501),
        model: 'm',
        updatedAt: 1,
      }),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'settings', 'trustedContacts'), {
        contacts: 'not-a-list',
        updatedAt: 1,
      }),
    );
    const tooManySettings: Record<string, unknown> = {};
    for (let i = 0; i < 25; i += 1) tooManySettings[`k${i}`] = i;
    await assertFails(
      setDoc(userDoc(db, ALICE, 'settings', 'misc'), tooManySettings),
    );
  });

  it('medicine/routine data is owner-only: admin and moderator cannot read it', async () => {
    const aliceDb = verifiedDb(ALICE);
    await assertSucceeds(
      setDoc(
        userDoc(aliceDb, ALICE, 'routineItems', 'doc1'),
        validDoc('routineItems'),
      ),
    );
    await assertSucceeds(
      setDoc(
        userDoc(aliceDb, ALICE, 'routineLog', 'doc1'),
        validDoc('routineLog'),
      ),
    );
    // Seed a moderator doc bypassing rules.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(dbOf(ctx), 'moderators', 'mod@example.com'), {
        email: 'mod@example.com',
        uid: '',
        displayName: '',
        appointedBy: 'admin',
        appointedAt: 3,
      });
    });
    const modDb = dbOf(
      testEnv.authenticatedContext('mod-uid', {
        email: 'mod@example.com',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      }),
    );
    const admin = dbOf(
      testEnv.authenticatedContext('admin', {
        email: 'hasan.tng33@gmail.com',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      }),
    );
    for (const other of [modDb, admin, verifiedDb(BOB)]) {
      await assertFails(getDoc(userDoc(other, ALICE, 'routineItems', 'doc1')));
      await assertFails(
        getDocs(collection(other, 'users', ALICE, 'routineItems')),
      );
      await assertFails(getDoc(userDoc(other, ALICE, 'routineLog', 'doc1')));
      await assertFails(
        setDoc(
          userDoc(other, ALICE, 'routineItems', 'doc2'),
          validDoc('routineItems'),
        ),
      );
      await assertFails(deleteDoc(userDoc(other, ALICE, 'routineItems', 'doc1')));
    }
  });

  it('coping feedback is owner-only: anon, unverified, other, admin and real moderator cannot reach it', async () => {
    const aliceDb = verifiedDb(ALICE);
    await assertSucceeds(
      setDoc(
        userDoc(aliceDb, ALICE, 'copingFeedback', 'doc1'),
        validDoc('copingFeedback'),
      ),
    );
    // Seed a real (unexpired, content-scoped) moderator grant.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(dbOf(ctx), 'moderators', 'mod@example.com'), {
        email: 'mod@example.com',
        uid: 'mod-uid',
        displayName: 'Mod',
        appointedBy: 'admin',
        appointedAt: 3,
        expiresAt: Timestamp.fromMillis(Date.now() + 86_400_000),
        scopes: ['content'],
      });
    });
    const modDb = dbOf(
      testEnv.authenticatedContext('mod-uid', {
        email: 'mod@example.com',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      }),
    );
    const admin = dbOf(
      testEnv.authenticatedContext('admin', {
        email: 'hasan.tng33@gmail.com',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      }),
    );
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    const unverifiedDb = dbOf(
      testEnv.authenticatedContext(ALICE, {
        email: 'alice@example.com',
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      }),
    );
    for (const other of [anonDb, unverifiedDb, verifiedDb(BOB), admin, modDb]) {
      await assertFails(
        getDoc(userDoc(other, ALICE, 'copingFeedback', 'doc1')),
      );
      await assertFails(
        getDocs(collection(other, 'users', ALICE, 'copingFeedback')),
      );
      await assertFails(
        setDoc(
          userDoc(other, ALICE, 'copingFeedback', 'doc2'),
          { ...validDoc('copingFeedback'), id: 'doc2' },
        ),
      );
      await assertFails(
        deleteDoc(userDoc(other, ALICE, 'copingFeedback', 'doc1')),
      );
    }
  });

  it('invalid coping feedback shapes are denied, valid variants allowed', async () => {
    const db = verifiedDb(ALICE);
    const good = validDoc('copingFeedback');
    // id/source optional (older/imported rows).
    const { id: _id, source: _src, ...noIdSource } = good;
    await assertSucceeds(
      setDoc(userDoc(db, ALICE, 'copingFeedback', 'legacy'), {
        ...noIdSource,
        distressBefore: 8,
        distressAfter: 5,
      }),
    );
    // Panic rating with real distress values.
    await assertSucceeds(
      setDoc(userDoc(db, ALICE, 'copingFeedback', 'panic1'), {
        ...good,
        id: 'panic1',
        techniqueId: 'slow-breathing',
        distressBefore: 9,
        distressAfter: 4,
        helpful: 'somewhat',
        source: 'panic',
      }),
    );
    const bad: [string, Record<string, unknown>][] = [
      ['a', { ...good, id: 'a', note: 'free text' }],
      ['b', { ...good, id: 'b', kind: 'game' }],
      ['c', { ...good, id: 'c', helpful: 'maybe' }],
      ['d', { ...good, id: 'd', source: 'spy' }],
      ['e', { ...good, id: 'e', techniqueId: 'Bad Id!' }],
      ['f', { ...good, id: 'f', source: 'practice', distressBefore: -1 }],
      ['g', { ...good, id: 'g', source: 'practice', distressAfter: 11 }],
      ['h', { ...good, id: 'h', source: 'practice', distressBefore: 5.5 }],
      ['i', { ...good, id: 'i', source: 'practice', distressBefore: '5' }],
      ['j', { ...good, id: 'not-j' }],
      // panic-adaptive must carry null distress + yes/no only.
      ['k', { ...good, id: 'k', distressBefore: 5 }],
      ['l', { ...good, id: 'l', helpful: 'somewhat' }],
      ['m', { ...good, id: 'm', helpful: null }],
      ['n', { ...good, id: 'n', createdAt: 0 }],
      ['o', { ...good, id: 'o', createdAt: 10, updatedAt: 5 }],
      // Partial merge-create: missing required fields.
      ['p', { techniqueId: 'box-breathing', kind: 'technique' }],
    ];
    for (const [id, data] of bad) {
      await assertFails(
        setDoc(userDoc(db, ALICE, 'copingFeedback', id), data),
      );
    }
    // Document id over 128 chars.
    const longId = 'x'.repeat(129);
    await assertFails(
      setDoc(userDoc(db, ALICE, 'copingFeedback', longId), {
        ...good,
        id: longId,
      }),
    );
  });

  it('invalid medicine/routine shapes are denied', async () => {
    const db = verifiedDb(ALICE);
    const item = validDoc('routineItems');
    await assertFails(
      setDoc(userDoc(db, ALICE, 'routineItems', 'a'), {
        ...item,
        name: 'x'.repeat(81),
      }),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'routineItems', 'b'), {
        ...item,
        type: 'prescription',
      }),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'routineItems', 'c'), { ...item, times: [] }),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'routineItems', 'd'), {
        ...item,
        note: 'x'.repeat(201),
      }),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'routineItems', 'e'), {
        ...item,
        extra: true,
      }),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'routineLog', 'a'), {
        ...validDoc('routineLog'),
        status: 'done',
      }),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'routineLog', 'b'), {
        ...validDoc('routineLog'),
        scheduledFor: 'x'.repeat(21),
      }),
    );
  });
});

function adminSummary(uid: string): Record<string, unknown> {
  return {
    uid,
    displayName: 'Alice',
    email: 'alice@example.com',
    provider: 'password',
    createdAt: 2,
    lastActiveAt: 2,
    stats: {
      episodes: 0,
      thoughtRecords: 0,
      practiceSessions: 0,
      moodLogs: 0,
      sleepLogs: 0,
      faithNotes: 0,
      reflections: 0,
    },
  };
}

describe('E2EE pilot rules (#331)', () => {
  const metadata = {
    v: 1,
    state: 'enabled',
    kid: 'abcDEF123_-xyz',
    createdAt: 1000,
    updatedAt: 1000,
    passphrase: {
      kdf: 'PBKDF2-HMAC-SHA-256',
      iterations: 600000,
      salt: 'c2FsdA',
      wrapAlg: 'A256GCM',
      iv: 'aXY',
      wrappedKey: 'd3JhcHBlZA',
    },
    recovery: {
      kdf: 'HKDF-SHA-256',
      salt: 'c2FsdA',
      wrapAlg: 'A256GCM',
      iv: 'aXY',
      wrappedKey: 'd3JhcHBlZA',
    },
    collections: { dailyCheckins: { state: 'migrated', migrated: 1, remaining: 0 } },
  };
  const envelope = {
    createdAt: 1000,
    updatedAt: 1000,
    e2ee: { v: 1, alg: 'A256GCM', kid: 'abcDEF123_-xyz', iv: 'aXY', ct: 'Y2lwaGVy' },
  };

  it('accepts exact metadata + envelope, rejects plaintext downgrade and half-plaintext', async () => {
    const db = verifiedDb(ALICE);
    // Legacy plaintext still works before opt-in.
    await assertSucceeds(
      setDoc(userDoc(db, ALICE, 'dailyCheckins', '2026-12-27'), validDoc('dailyCheckins')),
    );
    await assertSucceeds(setDoc(userDoc(db, ALICE, 'settings', 'e2ee'), metadata));
    await assertSucceeds(
      setDoc(userDoc(db, ALICE, 'dailyCheckins', '2026-12-28'), envelope),
    );
    // Plaintext write after opt-in is a downgrade: rejected.
    await assertFails(
      setDoc(userDoc(db, ALICE, 'dailyCheckins', '2026-12-29'), validDoc('dailyCheckins')),
    );
    // Plaintext beside an envelope: rejected.
    await assertFails(
      setDoc(userDoc(db, ALICE, 'dailyCheckins', '2026-12-30'), { ...envelope, note: 'x' }),
    );
    // Weak KDF parameters in metadata: rejected.
    await assertFails(
      setDoc(userDoc(db, ALICE, 'settings', 'e2ee'), {
        ...metadata,
        passphrase: { ...metadata.passphrase, iterations: 1000 },
      }),
    );
    // Delete while locked stays allowed.
    await assertSucceeds(deleteDoc(userDoc(db, ALICE, 'dailyCheckins', '2026-12-28')));
    await assertSucceeds(deleteDoc(userDoc(db, ALICE, 'settings', 'e2ee')));
  });
});

describe('adminUsers/{uid}', () => {
  it('owner can write a valid summary; others cannot read it', async () => {
    const aliceDb = verifiedDb(ALICE);
    await assertSucceeds(setDoc(doc(aliceDb, 'adminUsers', ALICE), adminSummary(ALICE)));
    await assertSucceeds(getDoc(doc(aliceDb, 'adminUsers', ALICE)));

    const bobDb = verifiedDb(BOB);
    await assertFails(getDoc(doc(bobDb, 'adminUsers', ALICE)));
    await assertFails(setDoc(doc(bobDb, 'adminUsers', ALICE), adminSummary(ALICE)));

    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertFails(getDoc(doc(anonDb, 'adminUsers', ALICE)));
  });

  it('invalid summaries are denied (uid mismatch, bad stats, extra field)', async () => {
    const aliceDb = verifiedDb(ALICE);
    await assertFails(
      setDoc(doc(aliceDb, 'adminUsers', ALICE), adminSummary(BOB)),
    );
    const badStats = adminSummary(ALICE);
    (badStats.stats as Record<string, unknown>).episodes = -1;
    await assertFails(setDoc(doc(aliceDb, 'adminUsers', ALICE), badStats));
    // Real activity counts can never be (re)introduced (F32/F19).
    const realStats = adminSummary(ALICE);
    (realStats.stats as Record<string, unknown>).faithNotes = 3;
    await assertFails(setDoc(doc(aliceDb, 'adminUsers', ALICE), realStats));
    // lastActiveAt may not claim activity after the join time.
    await assertFails(
      setDoc(doc(aliceDb, 'adminUsers', ALICE), {
        ...adminSummary(ALICE),
        lastActiveAt: 999,
      }),
    );
    // The minimal shape (no legacy placeholders) is accepted.
    const { lastActiveAt: _la, stats: _st, ...minimal } = adminSummary(ALICE);
    await assertSucceeds(setDoc(doc(aliceDb, 'adminUsers', ALICE), minimal));
    await assertFails(
      setDoc(doc(aliceDb, 'adminUsers', ALICE), {
        ...adminSummary(ALICE),
        role: 'admin',
      }),
    );
  });

  it('directory email is bound to the token email', async () => {
    const aliceDb = verifiedDb(ALICE); // token email alice@example.com
    // Someone else's email (e.g. the admin's) cannot be recorded.
    await assertFails(
      setDoc(doc(aliceDb, 'adminUsers', ALICE), {
        ...adminSummary(ALICE),
        email: 'hasan.tng33@gmail.com',
      }),
    );
    await assertFails(
      setDoc(doc(aliceDb, 'adminUsers', ALICE), {
        ...adminSummary(ALICE),
        email: 'bob@example.com',
      }),
    );
    // Own email (any case) and empty email are fine.
    await assertSucceeds(
      setDoc(doc(aliceDb, 'adminUsers', ALICE), {
        ...adminSummary(ALICE),
        email: 'Alice@Example.com',
      }),
    );
    await assertSucceeds(
      setDoc(doc(aliceDb, 'adminUsers', ALICE), {
        ...adminSummary(ALICE),
        email: '',
      }),
    );
    // A token with no email claim may not claim any address.
    const noEmailDb = dbOf(
      testEnv.authenticatedContext('carol', {
        email_verified: true,
        firebase: { sign_in_provider: 'github.com' },
      }),
    );
    await assertFails(
      setDoc(doc(noEmailDb, 'adminUsers', 'carol'), {
        ...adminSummary('carol'),
        email: 'carol@example.com',
        provider: 'github.com',
      }),
    );
    await assertSucceeds(
      setDoc(doc(noEmailDb, 'adminUsers', 'carol'), {
        ...adminSummary('carol'),
        email: '',
        provider: 'github.com',
      }),
    );
  });

  it('verified-email admin can read summaries; unverified cannot', async () => {
    const aliceDb = verifiedDb(ALICE);
    await assertSucceeds(setDoc(doc(aliceDb, 'adminUsers', ALICE), adminSummary(ALICE)));

    const adminDb = dbOf(
      testEnv.authenticatedContext('admin', {
        email: 'hasan.tng33@gmail.com',
        email_verified: true,
      }),
    );
    await assertSucceeds(getDoc(doc(adminDb, 'adminUsers', ALICE)));

    const unverifiedDb = dbOf(
      testEnv.authenticatedContext('mallory', {
        email: 'hasan.tng33@gmail.com',
        email_verified: false,
      }),
    );
    await assertFails(getDoc(doc(unverifiedDb, 'adminUsers', ALICE)));
  });
});

function siteContent(uid: string): Record<string, unknown> {
  return {
    section: 'general',
    title: 'Note',
    subtitle: '',
    body: 'Body text.',
    reference: '',
    sourceUrl: 'https://example.com/source',
    published: true,
    createdAt: 1,
    updatedAt: 2,
    updatedBy: uid,
  };
}

describe('siteContent/{id}', () => {
  it('verified signed-in users can read; signed-out cannot', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(dbOf(ctx), 'siteContent', 'note1'), siteContent('seed'));
    });
    const aliceDb = verifiedDb(ALICE);
    await assertSucceeds(getDoc(doc(aliceDb, 'siteContent', 'note1')));
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertFails(getDoc(doc(anonDb, 'siteContent', 'note1')));
  });

  it('drafts are hidden from verified users; admin/moderator can read them', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(dbOf(ctx), 'siteContent', 'published-note'), {
        ...siteContent('seed'),
        published: true,
      });
      await setDoc(doc(dbOf(ctx), 'siteContent', 'draft-note'), {
        ...siteContent('seed'),
        published: false,
      });
    });
    const aliceDb = verifiedDb(ALICE);
    await assertSucceeds(getDoc(doc(aliceDb, 'siteContent', 'published-note')));
    await assertFails(getDoc(doc(aliceDb, 'siteContent', 'draft-note')));
    // Whole-collection list is denied for regular users (rules are not
    // filters); the published-only query the client now uses succeeds.
    await assertFails(getDocs(collection(aliceDb, 'siteContent')));
    await assertSucceeds(
      getDocs(
        query(
          collection(aliceDb, 'siteContent'),
          where('published', '==', true),
        ),
      ),
    );
    // Authors still see drafts.
    await seedModerators(MOD_EMAIL);
    await assertSucceeds(
      getDoc(doc(moderatorDb(), 'siteContent', 'draft-note')),
    );
    await assertSucceeds(getDoc(doc(adminDb(), 'siteContent', 'draft-note')));
    await assertSucceeds(getDocs(collection(adminDb(), 'siteContent')));
  });

  it('non-admins cannot write site content, even with a valid shape', async () => {
    const aliceDb = verifiedDb(ALICE);
    await assertFails(
      setDoc(doc(aliceDb, 'siteContent', 'note1'), siteContent(ALICE)),
    );
  });

  it('github-owner admin can write valid content; invalid shapes denied', async () => {
    const adminDb = dbOf(
      testEnv.authenticatedContext('admin', {
        firebase: {
          sign_in_provider: 'github.com',
          identities: { 'github.com': ['155909255'] },
        },
      }),
    );
    await assertSucceeds(
      setDoc(doc(adminDb, 'siteContent', 'note1'), siteContent('admin')),
    );
    await assertFails(
      setDoc(doc(adminDb, 'siteContent', 'note2'), {
        ...siteContent('admin'),
        section: 'not-a-section',
      }),
    );
    await assertFails(
      setDoc(doc(adminDb, 'siteContent', 'note3'), {
        ...siteContent('admin'),
        sourceUrl: 'javascript:alert(1)',
      }),
    );
    await assertFails(
      setDoc(doc(adminDb, 'siteContent', 'note4'), siteContent(ALICE)),
    );
    await assertSucceeds(deleteDoc(doc(adminDb, 'siteContent', 'note1')));
  });
});

const MOD_UID = 'mod-uid';
const MOD_EMAIL = 'mod@example.com';
const OTHER_MOD_EMAIL = 'other-mod@example.com';

/** Verified-email moderator context (moderator doc seeded separately). */
function moderatorDb(email: string = MOD_EMAIL, uid: string = MOD_UID): Firestore {
  return dbOf(
    testEnv.authenticatedContext(uid, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: 'password' },
    }),
  );
}

/** Owner admin via verified owner email (uid 'admin'). */
function adminDb(): Firestore {
  return dbOf(
    testEnv.authenticatedContext('admin', {
      email: 'hasan.tng33@gmail.com',
      email_verified: true,
      firebase: { sign_in_provider: 'password' },
    }),
  );
}

function moderatorDoc(
  email: string,
  appointedBy = 'admin',
): Record<string, unknown> {
  return {
    email,
    uid: '',
    displayName: '',
    appointedBy,
    appointedAt: 3,
    expiresAt: Timestamp.fromMillis(Date.now() + 86_400_000),
    scopes: ['content'],
  };
}

/** Seed moderator docs bypassing rules, as if the admin appointed them. */
async function seedModerators(...emails: string[]): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    for (const email of emails) {
      await setDoc(doc(dbOf(ctx), 'moderators', email), moderatorDoc(email));
    }
  });
}

describe('moderators/{email} and moderator powers', () => {
  it('moderator cannot read adminUsers but can create/update/delete siteContent', async () => {
    await seedModerators(MOD_EMAIL);
    const aliceDb = verifiedDb(ALICE);
    await assertSucceeds(
      setDoc(doc(aliceDb, 'adminUsers', ALICE), adminSummary(ALICE)),
    );

    const modDb = moderatorDb();
    // Directory is admin-only (F32/F19): no member identity/activity.
    await assertFails(getDoc(doc(modDb, 'adminUsers', ALICE)));
    await assertFails(getDocs(collection(modDb, 'adminUsers')));

    await assertSucceeds(
      setDoc(doc(modDb, 'siteContent', 'mod-note'), siteContent(MOD_UID)),
    );
    await assertSucceeds(
      setDoc(doc(modDb, 'siteContent', 'mod-note'), {
        ...siteContent(MOD_UID),
        title: 'Edited by moderator',
        updatedAt: 4,
      }),
    );
    await assertSucceeds(deleteDoc(doc(modDb, 'siteContent', 'mod-note')));
  });

  it('moderator token email matching is case-insensitive', async () => {
    await seedModerators(MOD_EMAIL);
    const aliceDb = verifiedDb(ALICE);
    await assertSucceeds(
      setDoc(doc(aliceDb, 'adminUsers', ALICE), adminSummary(ALICE)),
    );
    const modDb = moderatorDb('Mod@Example.COM');
    await assertFails(getDoc(doc(modDb, 'adminUsers', ALICE)));
    await assertSucceeds(getDoc(doc(modDb, 'moderators', MOD_EMAIL)));
    await assertSucceeds(
      setDoc(doc(modDb, 'siteContent', 'case-note'), siteContent(MOD_UID)),
    );
  });

  it('moderator cannot manage moderators, delete adminUsers, or read private data', async () => {
    await seedModerators(MOD_EMAIL);
    const aliceDb = verifiedDb(ALICE);
    await assertSucceeds(
      setDoc(doc(aliceDb, 'adminUsers', ALICE), adminSummary(ALICE)),
    );
    await assertSucceeds(
      setDoc(userDoc(aliceDb, ALICE, 'episodes', 'doc1'), validDoc('episodes')),
    );

    const modDb = moderatorDb();
    // Cannot appoint a new moderator, edit own moderator doc, or remove one.
    await assertFails(
      setDoc(
        doc(modDb, 'moderators', 'friend@example.com'),
        moderatorDoc('friend@example.com', MOD_UID),
      ),
    );
    await assertFails(
      updateDoc(doc(modDb, 'moderators', MOD_EMAIL), { displayName: 'Me' }),
    );
    await assertFails(deleteDoc(doc(modDb, 'moderators', MOD_EMAIL)));
    // Cannot delete or rewrite another user's directory summary.
    await assertFails(deleteDoc(doc(modDb, 'adminUsers', ALICE)));
    await assertFails(
      updateDoc(doc(modDb, 'adminUsers', ALICE), { displayName: 'Hacked' }),
    );
    // Private user data stays owner-only, moderator or not.
    await assertFails(getDoc(userDoc(modDb, ALICE, 'episodes', 'doc1')));
    await assertFails(getDocs(collection(modDb, 'users', ALICE, 'episodes')));
  });

  it('unverified account with a moderator email gets no moderator powers', async () => {
    await seedModerators(MOD_EMAIL);
    const aliceDb = verifiedDb(ALICE);
    await assertSucceeds(
      setDoc(doc(aliceDb, 'adminUsers', ALICE), adminSummary(ALICE)),
    );

    const unverifiedDb = dbOf(
      testEnv.authenticatedContext('mallory', {
        email: MOD_EMAIL,
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      }),
    );
    await assertFails(getDoc(doc(unverifiedDb, 'adminUsers', ALICE)));
    await assertFails(
      setDoc(doc(unverifiedDb, 'siteContent', 'note1'), siteContent('mallory')),
    );
    await assertFails(getDoc(doc(unverifiedDb, 'moderators', MOD_EMAIL)));
  });

  it('normal verified user is denied moderator powers but can check own status', async () => {
    await seedModerators(MOD_EMAIL);
    const aliceDb = verifiedDb(ALICE);
    await assertSucceeds(
      setDoc(doc(aliceDb, 'adminUsers', ALICE), adminSummary(ALICE)),
    );

    const bobDb = verifiedDb(BOB);
    await assertFails(getDoc(doc(bobDb, 'adminUsers', ALICE)));
    await assertFails(
      setDoc(doc(bobDb, 'siteContent', 'note1'), siteContent(BOB)),
    );
    await assertFails(deleteDoc(doc(bobDb, 'adminUsers', ALICE)));
    // Cannot self-appoint.
    await assertFails(
      setDoc(
        doc(bobDb, 'moderators', 'bob@example.com'),
        moderatorDoc('bob@example.com', BOB),
      ),
    );
    // Reading own (absent) moderator doc succeeds: absent == not a
    // moderator, distinct from permission-denied (rules unpublished).
    const ownSnap = await assertSucceeds(
      getDoc(doc(bobDb, 'moderators', 'bob@example.com')),
    );
    if (ownSnap.exists()) {
      throw new Error('bob@example.com moderator doc should not exist');
    }
  });

  it('expired or out-of-scope moderator grants confer no powers', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(dbOf(ctx), 'moderators', MOD_EMAIL), {
        ...moderatorDoc(MOD_EMAIL),
        expiresAt: Timestamp.fromMillis(Date.now() - 60_000),
        scopes: ['content'],
      });
    });
    const expiredDb = moderatorDb();
    await assertFails(
      setDoc(doc(expiredDb, 'siteContent', 'note1'), siteContent(MOD_UID)),
    );
    // Own doc is still readable so the client can explain the expiry.
    await assertSucceeds(getDoc(doc(expiredDb, 'moderators', MOD_EMAIL)));

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(dbOf(ctx), 'moderators', MOD_EMAIL), {
        ...moderatorDoc(MOD_EMAIL),
        expiresAt: Timestamp.fromMillis(Date.now() + 86_400_000),
        scopes: ['something-else'],
      });
    });
    await assertFails(
      setDoc(doc(moderatorDb(), 'siteContent', 'note2'), siteContent(MOD_UID)),
    );

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(dbOf(ctx), 'moderators', MOD_EMAIL), {
        ...moderatorDoc(MOD_EMAIL),
        expiresAt: Timestamp.fromMillis(Date.now() + 86_400_000),
        scopes: ['content'],
      });
    });
    await assertSucceeds(
      setDoc(doc(moderatorDb(), 'siteContent', 'note3'), siteContent(MOD_UID)),
    );
  });

  it('admin can appoint/remove moderators and delete adminUsers; invalid moderator docs denied', async () => {
    const aliceDb = verifiedDb(ALICE);
    await assertSucceeds(
      setDoc(doc(aliceDb, 'adminUsers', ALICE), adminSummary(ALICE)),
    );

    const db = adminDb();
    await assertSucceeds(
      setDoc(doc(db, 'moderators', MOD_EMAIL), moderatorDoc(MOD_EMAIL)),
    );
    await assertSucceeds(getDocs(collection(db, 'moderators')));
    // Owner email can never be a moderator doc.
    await assertFails(
      setDoc(
        doc(db, 'moderators', 'hasan.tng33@gmail.com'),
        moderatorDoc('hasan.tng33@gmail.com'),
      ),
    );
    // email field must equal the (lowercase) document id.
    await assertFails(
      setDoc(
        doc(db, 'moderators', 'someone@example.com'),
        moderatorDoc('other@example.com'),
      ),
    );
    await assertFails(
      setDoc(
        doc(db, 'moderators', 'Upper@Example.com'),
        moderatorDoc('Upper@Example.com'),
      ),
    );
    // appointedBy must be the appointing admin's uid; no extra fields.
    await assertFails(
      setDoc(
        doc(db, 'moderators', 'someone@example.com'),
        moderatorDoc('someone@example.com', 'not-the-admin'),
      ),
    );
    await assertFails(
      setDoc(doc(db, 'moderators', 'someone@example.com'), {
        ...moderatorDoc('someone@example.com'),
        role: 'admin',
      }),
    );
    await assertSucceeds(deleteDoc(doc(db, 'moderators', MOD_EMAIL)));
    await assertSucceeds(deleteDoc(doc(db, 'adminUsers', ALICE)));
  });

  it('legacy grant without expiry/scopes confers no powers', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const { expiresAt: _e, scopes: _s, ...legacy } = moderatorDoc(MOD_EMAIL);
      await setDoc(doc(dbOf(ctx), 'moderators', MOD_EMAIL), legacy);
    });
    await assertFails(
      setDoc(doc(moderatorDb(), 'siteContent', 'note1'), siteContent(MOD_UID)),
    );
    // Admin cannot (re)create the legacy shape either.
    const { expiresAt: _e2, scopes: _s2, ...legacy } =
      moderatorDoc('new-mod@example.com');
    await assertFails(
      setDoc(doc(adminDb(), 'moderators', 'new-mod@example.com'), legacy),
    );
  });

  it('moderator can read own moderator doc but not others or the list', async () => {
    await seedModerators(MOD_EMAIL, OTHER_MOD_EMAIL);
    const modDb = moderatorDb();
    await assertSucceeds(getDoc(doc(modDb, 'moderators', MOD_EMAIL)));
    await assertFails(getDoc(doc(modDb, 'moderators', OTHER_MOD_EMAIL)));
    await assertFails(getDocs(collection(modDb, 'moderators')));
  });

  it('enforces immutable audit log with role-scoped reads (#382)', async () => {
    await seedModerators(MOD_EMAIL, OTHER_MOD_EMAIL);
    const otherModDb = dbOf(
      testEnv.authenticatedContext('other-mod-uid', {
        email: OTHER_MOD_EMAIL,
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      }),
    );

    const modAudit = {
      actorUid: MOD_UID,
      actorRole: 'moderator',
      actorEmailHash: 'hash-mod-1',
      action: 'content.update',
      targetType: 'siteContent',
      targetId: 'note1',
      targetLabel: 'Note 1',
      timestamp: 100,
      version: 2,
      diffSummary: [{ field: 'title', before: 'A', after: 'B' }],
    };

    const modDb = moderatorDb();
    await assertSucceeds(setDoc(doc(modDb, 'adminAuditLog', 'a1'), modAudit));
    // Directory review creation is audited too (#383 fix)
    const { version: _v, ...modAuditNoVersion } = modAudit;
    await assertSucceeds(
      setDoc(doc(modDb, 'adminAuditLog', 'a-review-create'), {
        ...modAuditNoVersion,
        action: 'directory.review_create',
        targetType: 'directoryReview',
        targetId: 'r1',
      }),
    );
    // Moderator cannot forge admin role or moderator-management actions
    await assertFails(
      setDoc(doc(modDb, 'adminAuditLog', 'a-forge'), {
        ...modAudit,
        actorRole: 'admin',
      }),
    );
    await assertFails(
      setDoc(doc(modDb, 'adminAuditLog', 'a-mod-action'), {
        ...modAudit,
        action: 'moderator.appoint',
      }),
    );
    // Moderator reads own audit entry, not another moderator's
    await assertSucceeds(getDoc(doc(modDb, 'adminAuditLog', 'a1')));
    await assertFails(getDoc(doc(otherModDb, 'adminAuditLog', 'a1')));
    await assertFails(getDocs(collection(otherModDb, 'adminAuditLog')));
    // Admin reads all
    await assertSucceeds(getDoc(doc(adminDb(), 'adminAuditLog', 'a1')));
    // Nobody (not even admin) can update or delete audit entries
    await assertFails(updateDoc(doc(adminDb(), 'adminAuditLog', 'a1'), { targetLabel: 'X' }));
    await assertFails(deleteDoc(doc(adminDb(), 'adminAuditLog', 'a1')));
    await assertFails(deleteDoc(doc(modDb, 'adminAuditLog', 'a1')));
    // Regular users cannot read or create audit entries
    await assertFails(getDoc(doc(verifiedDb(ALICE), 'adminAuditLog', 'a1')));
    await assertFails(
      setDoc(doc(verifiedDb(ALICE), 'adminAuditLog', 'a-alice'), {
        ...modAudit,
        actorUid: ALICE,
      }),
    );
  });

  it('enforces immutable siteContent version snapshots (#382)', async () => {
    await seedModerators(MOD_EMAIL);
    const ver = {
      version: 1,
      snapshot: {
        section: 'practice',
        title: 'Breath',
        subtitle: '',
        body: 'In 4 out 6',
        reference: '',
        sourceUrl: '',
        published: true,
      },
      savedAt: 100,
      savedBy: MOD_UID,
      savedByRole: 'moderator',
      savedByEmailHash: 'hash-mod-1',
      reason: 'create',
    };
    const modDb = moderatorDb();
    await assertSucceeds(
      setDoc(doc(modDb, 'siteContent', 'note1', 'versions', 'v1'), ver),
    );
    await assertSucceeds(
      getDoc(doc(adminDb(), 'siteContent', 'note1', 'versions', 'v1')),
    );
    // Moderator cannot stamp themselves 'admin' in version history
    await assertFails(
      setDoc(doc(modDb, 'siteContent', 'note1', 'versions', 'v2'), {
        ...ver,
        version: 2,
        savedByRole: 'admin',
      }),
    );
    // Doc id must match the version field (no v999 holding version 2)
    await assertFails(
      setDoc(doc(modDb, 'siteContent', 'note1', 'versions', 'v999'), {
        ...ver,
        version: 2,
      }),
    );
    // savedBy must be the caller (legacy baseline is stamped by the
    // editor capturing it, never by the original author)
    await assertFails(
      setDoc(doc(modDb, 'siteContent', 'note1', 'versions', 'v2'), {
        ...ver,
        version: 2,
        savedBy: 'someone-else',
      }),
    );
    await assertFails(
      updateDoc(doc(adminDb(), 'siteContent', 'note1', 'versions', 'v1'), {
        reason: 'update',
      }),
    );
    await assertFails(
      deleteDoc(doc(adminDb(), 'siteContent', 'note1', 'versions', 'v1')),
    );
    await assertFails(
      getDoc(doc(verifiedDb(ALICE), 'siteContent', 'note1', 'versions', 'v1')),
    );
  });

  it('restricts directoryReviews and directoryOverrides writes to admin/moderator (#383)', async () => {
    await seedModerators(MOD_EMAIL);
    const snap = {
      name: 'National Emergency Service 999',
      phone: '999',
      sourceName: 'BD Gov',
      sourceUrl: 'https://jaintiapur.sylhet.gov.bd/pages/static-pages/6a358d2850a67beec2126b1b',
      verifiedOn: '2026-12-26',
      verifiedBy: 'maintainer-manual-check',
      verificationMethod: 'official-list',
    };
    const review = {
      entryKind: 'helpline',
      entryId: 'bd-999',
      entryLabel: 'National Emergency Service 999',
      reason: 'stale',
      status: 'pending',
      verifiedSnapshot: snap,
      proposedSnapshot: { ...snap, verifiedOn: '2026-12-27' },
      diffFields: [],
      note: '',
      createdAt: 100,
      updatedAt: 100,
      createdBy: MOD_UID,
      reviewedBy: '',
      reviewedAt: 0,
    };
    const override = {
      entryKind: 'helpline',
      entryId: 'bd-999',
      phone: '999',
      sourceName: 'BD Gov',
      sourceUrl: 'https://jaintiapur.sylhet.gov.bd/pages/static-pages/6a358d2850a67beec2126b1b',
      verifiedOn: '2026-12-27',
      verifiedBy: 'maintainer-manual-check',
      verificationMethod: 'official-list',
      updatedAt: 200,
      updatedBy: MOD_UID,
    };

    const modDb = moderatorDb();
    await assertSucceeds(setDoc(doc(modDb, 'directoryReviews', 'r1'), review));
    await assertSucceeds(setDoc(doc(modDb, 'directoryOverrides', 'helpline-bd-999'), override));
    await assertSucceeds(getDoc(doc(verifiedDb(ALICE), 'directoryOverrides', 'helpline-bd-999')));
    // Regular user denied review read/write and override write
    await assertFails(getDoc(doc(verifiedDb(ALICE), 'directoryReviews', 'r1')));
    await assertFails(setDoc(doc(verifiedDb(ALICE), 'directoryReviews', 'r2'), { ...review, createdBy: ALICE }));
    await assertFails(setDoc(doc(verifiedDb(ALICE), 'directoryOverrides', 'helpline-bd-999'), { ...override, updatedBy: ALICE }));
    // Resolve is the only update: snapshots/identity pinned,
    // reviewer bound to the caller, decision cannot be rewritten.
    const resolved = {
      ...review,
      status: 'approved',
      note: 'checked',
      updatedAt: 200,
      reviewedBy: MOD_UID,
      reviewedAt: 200,
    };
    await assertFails(
      setDoc(doc(modDb, 'directoryReviews', 'r1'), {
        ...resolved,
        proposedSnapshot: { ...snap, phone: '01000000000' },
      }),
    );
    await assertFails(
      setDoc(doc(modDb, 'directoryReviews', 'r1'), {
        ...resolved,
        reviewedBy: 'someone-else',
      }),
    );
    await assertFails(
      setDoc(doc(modDb, 'directoryReviews', 'r1'), {
        ...review,
        updatedAt: 200,
      }),
    );
    await assertSucceeds(setDoc(doc(modDb, 'directoryReviews', 'r1'), resolved));
    // Resolved review cannot be reset to pending or re-decided
    await assertFails(
      setDoc(doc(modDb, 'directoryReviews', 'r1'), { ...review, updatedAt: 300 }),
    );
    await assertFails(
      setDoc(doc(modDb, 'directoryReviews', 'r1'), {
        ...resolved,
        status: 'rejected',
        updatedAt: 300,
        reviewedAt: 300,
      }),
    );
    // Creating an already-resolved review is denied
    await assertFails(
      setDoc(doc(modDb, 'directoryReviews', 'r3'), resolved),
    );
    // Moderator cannot delete reviews/overrides; admin can
    await assertFails(deleteDoc(doc(modDb, 'directoryReviews', 'r1')));
    await assertFails(deleteDoc(doc(modDb, 'directoryOverrides', 'helpline-bd-999')));
    await assertSucceeds(deleteDoc(doc(adminDb(), 'directoryReviews', 'r1')));
    await assertSucceeds(deleteDoc(doc(adminDb(), 'directoryOverrides', 'helpline-bd-999')));
  });
});


// =============================================================
// Community production backend (docs/COMMUNITY_DESIGN.md)
// =============================================================

const DOC_UID = 'doctor-uid';
const FUTURE_TS = Timestamp.fromMillis(4_102_444_800_000); // 2100-01-01
const EXPIRED_TS = Timestamp.fromMillis(1);

function doctorDb(claim: boolean, uid: string = DOC_UID): Firestore {
  return dbOf(
    testEnv.authenticatedContext(uid, {
      email: `${uid}@example.com`,
      email_verified: true,
      verifiedDoctor: claim,
      firebase: { sign_in_provider: 'password' },
    }),
  );
}

function doctorBadgeDoc(
  status: 'verified' | 'revoked' | 'expired' = 'verified',
  expiresAt: Timestamp = FUTURE_TS,
): Record<string, unknown> {
  return {
    displayName: 'Dr. Verified',
    specialty: 'Psychiatry',
    registryLabel: 'BMDC A-12345',
    status,
    verifiedAt: Timestamp.fromMillis(0),
    expiresAt,
    verifiedByUid: 'admin',
    auditNote: 'Offline BMDC registry check',
  };
}

async function seedDoctorBadge(
  uid: string = DOC_UID,
  status: 'verified' | 'revoked' | 'expired' = 'verified',
  expiresAt: Timestamp = FUTURE_TS,
): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(
      doc(dbOf(ctx), 'doctorBadges', uid),
      doctorBadgeDoc(status, expiresAt),
    );
  });
}

function communityPost(
  authorUid: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    authorUid,
    authorHandle: 'QuietLeaf',
    authorRoleSnapshot: 'member',
    topic: 'coping',
    title: 'A calm post title',
    body: 'This is a calm body with enough length.',
    status: 'approved',
    locked: false,
    safetyFlags: [],
    voteScore: 0,
    upvotes: 0,
    downvotes: 0,
    commentCount: 0,
    createdAt: 100,
    updatedAt: 100,
    ...overrides,
  };
}

function communityComment(
  authorUid: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    authorUid,
    authorHandle: 'QuietLeaf',
    authorRoleSnapshot: 'member',
    body: 'A calm reply.',
    status: 'approved',
    safetyFlags: [],
    voteScore: 0,
    upvotes: 0,
    downvotes: 0,
    createdAt: 100,
    ...overrides,
  };
}

function communityVote(
  targetType: 'post' | 'comment',
  targetId: string,
  postId: string,
  uid: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    targetType,
    targetId,
    postId,
    uid,
    value: 1,
    updatedAt: 100,
    ...overrides,
  };
}

function communityReport(
  targetType: 'post' | 'comment',
  targetId: string,
  postId: string,
  reporterUid: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    targetType,
    targetId,
    postId,
    reporterUid,
    reason: 'spam',
    note: '',
    status: 'open',
    createdAt: 100,
    ...overrides,
  };
}

function moderationLog(
  actorUid: string,
  actorRole: 'moderator' | 'admin' = 'moderator',
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    actorUid,
    actorRole,
    targetType: 'post',
    targetId: 'p1',
    action: 'hide',
    previousStatus: 'approved',
    nextStatus: 'hidden',
    reason: 'Contains unreviewed medical advice',
    createdAt: 100,
    ...overrides,
  };
}

/** Seed an approved post through the rules as its author. */
async function seedApprovedPost(
  authorUid: string = ALICE,
  postId: string = 'p1',
): Promise<void> {
  await assertSucceeds(
    setDoc(doc(verifiedDb(authorUid), 'communityPosts', postId), communityPost(authorUid)),
  );
}

describe('communityPosts rules', () => {
  it('allows a verified member to create an approved post and guests to read it', async () => {
    const db = verifiedDb(ALICE);
    await assertSucceeds(
      setDoc(doc(db, 'communityPosts', 'p1'), communityPost(ALICE)),
    );
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertSucceeds(getDoc(doc(anonDb, 'communityPosts', 'p1')));
    await assertSucceeds(getDoc(doc(verifiedDb(BOB), 'communityPosts', 'p1')));
  });

  it('blocks signed-out and unverified creators', async () => {
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertFails(
      setDoc(doc(anonDb, 'communityPosts', 'p1'), communityPost(ALICE)),
    );
    const unverified = dbOf(
      testEnv.authenticatedContext(ALICE, {
        email: 'alice@example.com',
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      }),
    );
    await assertFails(
      setDoc(doc(unverified, 'communityPosts', 'p1'), communityPost(ALICE)),
    );
  });

  it('keeps pending posts private to their author, moderators and admin', async () => {
    const db = verifiedDb(ALICE);
    await assertSucceeds(
      setDoc(doc(db, 'communityPosts', 'p1'), {
        ...communityPost(ALICE),
        status: 'pending',
      }),
    );
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertFails(getDoc(doc(anonDb, 'communityPosts', 'p1')));
    await assertFails(getDoc(doc(verifiedDb(BOB), 'communityPosts', 'p1')));
    await assertSucceeds(getDoc(doc(db, 'communityPosts', 'p1')));
    await seedModerators(MOD_EMAIL);
    await assertSucceeds(getDoc(doc(moderatorDb(), 'communityPosts', 'p1')));
    await assertSucceeds(getDoc(doc(adminDb(), 'communityPosts', 'p1')));
  });

  it('requires filtered queries for guests and allows full scans for moderators', async () => {
    const db = verifiedDb(ALICE);
    await assertSucceeds(
      setDoc(doc(db, 'communityPosts', 'p1'), communityPost(ALICE)),
    );
    await assertSucceeds(
      setDoc(doc(db, 'communityPosts', 'p2'), {
        ...communityPost(ALICE),
        status: 'pending',
      }),
    );
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertFails(getDocs(collection(anonDb, 'communityPosts')));
    const approved = await assertSucceeds(
      getDocs(query(collection(anonDb, 'communityPosts'), where('status', '==', 'approved'))),
    );
    expect(approved.size).toBe(1);
    await seedModerators(MOD_EMAIL);
    const all = await assertSucceeds(
      getDocs(collection(moderatorDb(), 'communityPosts')),
    );
    expect(all.size).toBe(2);
  });

  it('validates shape, lengths, enums, author binding and zeroed aggregates', async () => {
    const db = verifiedDb(ALICE);
    const invalid: Array<[string, Record<string, unknown>]> = [
      ['short-title', communityPost(ALICE, { title: 'abc' })],
      ['long-title', communityPost(ALICE, { title: 'x'.repeat(121) })],
      ['short-body', communityPost(ALICE, { body: 'too short' })],
      ['long-body', communityPost(ALICE, { body: 'x'.repeat(2001) })],
      ['bad-topic', communityPost(ALICE, { topic: 'politics' })],
      ['bad-status', communityPost(ALICE, { status: 'hidden' })],
      ['locked', communityPost(ALICE, { locked: true })],
      ['votes', communityPost(ALICE, { voteScore: 1 })],
      ['upvotes', communityPost(ALICE, { upvotes: 1 })],
      ['downvotes', communityPost(ALICE, { downvotes: 1 })],
      ['comments', communityPost(ALICE, { commentCount: 1 })],
      ['extra', communityPost(ALICE, { extra: true })],
      ['other-author', communityPost(BOB)],
      ['doctor-claim', communityPost(ALICE, { authorRoleSnapshot: 'verified_doctor' })],
      ['badge-on-member', communityPost(ALICE, { doctorBadgeId: ALICE })],
      ['email-handle', communityPost(ALICE, { authorHandle: 'a@b.com' })],
      ['bad-flags', communityPost(ALICE, { safetyFlags: ['unknown'] })],
      ['bad-created', communityPost(ALICE, { createdAt: 0 })],
      ['updated-before-created', communityPost(ALICE, { updatedAt: 99 })],
    ];
    for (const [id, data] of invalid) {
      await assertFails(setDoc(doc(db, 'communityPosts', id), data));
    }
  });

  it('holds crisis/medical flags as pending and requires an open report in the same batch', async () => {
    const db = verifiedDb(ALICE);
    // A hold flag may never publish directly.
    await assertFails(
      setDoc(doc(db, 'communityPosts', 'p-approved'), {
        ...communityPost(ALICE),
        safetyFlags: ['crisis'],
      }),
    );
    // Pending alone is not enough: the moderation queue entry must exist.
    await assertFails(
      setDoc(doc(db, 'communityPosts', 'p-no-report'), {
        ...communityPost(ALICE),
        status: 'pending',
        safetyFlags: ['medication-dosage'],
      }),
    );
    // Pending + matching self-report is accepted atomically.
    const batch = writeBatch(db);
    batch.set(doc(db, 'communityPosts', 'p-held'), {
      ...communityPost(ALICE),
      status: 'pending',
      safetyFlags: ['medication-dosage'],
    });
    batch.set(
      doc(db, 'communityReports', 'post_p-held_alice'),
      communityReport('post', 'p-held', 'p-held', ALICE, {
        reason: 'medical-advice',
        note: 'Auto-flagged: medication-dosage',
      }),
    );
    await assertSucceeds(batch.commit());
    // PII alone is a warning, not a hold: approved stays allowed.
    await assertSucceeds(
      setDoc(doc(db, 'communityPosts', 'p-pii'), {
        ...communityPost(ALICE),
        safetyFlags: ['pii-email'],
      }),
    );
  });

  it('binds verified_doctor posts to the custom claim and an active badge', async () => {
    await seedDoctorBadge();
    const doctorPost = {
      ...communityPost(DOC_UID),
      authorRoleSnapshot: 'verified_doctor',
      doctorBadgeId: DOC_UID,
    };
    await assertSucceeds(
      setDoc(doc(doctorDb(true), 'communityPosts', 'p-doc'), doctorPost),
    );
    // Claim without a badge cannot claim the doctor role.
    await assertFails(
      setDoc(doc(doctorDb(true, 'no-badge'), 'communityPosts', 'p-x'), {
        ...communityPost('no-badge'),
        authorRoleSnapshot: 'verified_doctor',
        doctorBadgeId: 'no-badge',
      }),
    );
    // Badge without the custom claim cannot claim the doctor role.
    await assertFails(
      setDoc(doc(doctorDb(false), 'communityPosts', 'p-y'), doctorPost),
    );
    // Expired or revoked badges stop conferring the role.
    await seedDoctorBadge('expired-doc', 'verified', EXPIRED_TS);
    await assertFails(
      setDoc(doc(doctorDb(true, 'expired-doc'), 'communityPosts', 'p-z'), {
        ...communityPost('expired-doc'),
        authorRoleSnapshot: 'verified_doctor',
        doctorBadgeId: 'expired-doc',
      }),
    );
    await seedDoctorBadge('revoked-doc', 'revoked');
    await assertFails(
      setDoc(doc(doctorDb(true, 'revoked-doc'), 'communityPosts', 'p-r'), {
        ...communityPost('revoked-doc'),
        authorRoleSnapshot: 'verified_doctor',
        doctorBadgeId: 'revoked-doc',
      }),
    );
  });

  it('lets moderators run the queue but not edit content, aggregates or revive removed posts', async () => {
    await seedModerators(MOD_EMAIL);
    await seedApprovedPost(ALICE, 'p1');
    const modDb = moderatorDb();
    await assertSucceeds(updateDoc(doc(modDb, 'communityPosts', 'p1'), { status: 'hidden' }));
    await assertSucceeds(updateDoc(doc(modDb, 'communityPosts', 'p1'), { status: 'approved' }));
    await assertSucceeds(updateDoc(doc(modDb, 'communityPosts', 'p1'), { locked: true }));
    await assertSucceeds(updateDoc(doc(modDb, 'communityPosts', 'p1'), { locked: false }));
    await assertSucceeds(updateDoc(doc(modDb, 'communityPosts', 'p1'), { status: 'removed' }));
    // Removed content is admin-revivable only.
    await assertFails(updateDoc(doc(modDb, 'communityPosts', 'p1'), { status: 'approved' }));
    await assertSucceeds(
      updateDoc(doc(adminDb(), 'communityPosts', 'p1'), { status: 'approved' }),
    );
    // Content, identity and aggregates are pinned during moderation.
    await assertFails(updateDoc(doc(modDb, 'communityPosts', 'p1'), { title: 'New title' }));
    await assertFails(updateDoc(doc(modDb, 'communityPosts', 'p1'), { body: 'x'.repeat(20) }));
    await assertFails(updateDoc(doc(modDb, 'communityPosts', 'p1'), { voteScore: 3 }));
    await assertFails(updateDoc(doc(modDb, 'communityPosts', 'p1'), { authorUid: BOB }));
    // Approved -> pending is not a valid transition.
    await assertFails(updateDoc(doc(modDb, 'communityPosts', 'p1'), { status: 'pending' }));
    // Non-moderators cannot moderate at all.
    await assertFails(updateDoc(doc(verifiedDb(BOB), 'communityPosts', 'p1'), { status: 'hidden' }));
  });

  it('lets the author or admin delete, but not another user or a moderator', async () => {
    await seedModerators(MOD_EMAIL);
    await seedApprovedPost(ALICE, 'p1');
    await assertFails(deleteDoc(doc(verifiedDb(BOB), 'communityPosts', 'p1')));
    await assertFails(deleteDoc(doc(moderatorDb(), 'communityPosts', 'p1')));
    await assertSucceeds(deleteDoc(doc(verifiedDb(ALICE), 'communityPosts', 'p1')));
    await seedApprovedPost(ALICE, 'p2');
    await assertSucceeds(deleteDoc(doc(adminDb(), 'communityPosts', 'p2')));
  });
});

describe('community comments rules', () => {
  it('allows verified replies on an approved, unlocked post only', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await assertSucceeds(
      setDoc(
        doc(verifiedDb(BOB), 'communityPosts', 'p1', 'comments', 'c1'),
        communityComment(BOB),
      ),
    );
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertFails(
      setDoc(doc(anonDb, 'communityPosts', 'p1', 'comments', 'c2'), communityComment(ALICE)),
    );
    await assertFails(
      setDoc(doc(verifiedDb(BOB), 'communityPosts', 'missing', 'comments', 'c3'), communityComment(BOB)),
    );
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(dbOf(ctx), 'communityPosts', 'pending1'), {
        ...communityPost(ALICE),
        status: 'pending',
      });
      await setDoc(doc(dbOf(ctx), 'communityPosts', 'locked1'), {
        ...communityPost(ALICE),
        locked: true,
      });
      await setDoc(doc(dbOf(ctx), 'communityPosts', 'hidden1'), {
        ...communityPost(ALICE),
        status: 'hidden',
      });
    });
    for (const postId of ['pending1', 'locked1', 'hidden1']) {
      await assertFails(
        setDoc(
          doc(verifiedDb(BOB), 'communityPosts', postId, 'comments', 'cx'),
          communityComment(BOB),
        ),
      );
    }
  });

  it('validates comment shape and blocks self-claimed doctor replies', async () => {
    await seedApprovedPost(ALICE, 'p1');
    const db = verifiedDb(BOB);
    const invalid: Array<[string, Record<string, unknown>]> = [
      ['short', communityComment(BOB, { body: 'x' })],
      ['long', communityComment(BOB, { body: 'x'.repeat(1001) })],
      ['status', communityComment(BOB, { status: 'hidden' })],
      ['votes', communityComment(BOB, { voteScore: 1 })],
      ['other-author', communityComment(ALICE)],
      ['doctor-claim', communityComment(BOB, { authorRoleSnapshot: 'verified_doctor' })],
      ['badge', communityComment(BOB, { doctorBadgeId: BOB })],
      ['extra', communityComment(BOB, { extra: 1 })],
    ];
    for (const [id, data] of invalid) {
      await assertFails(
        setDoc(doc(db, 'communityPosts', 'p1', 'comments', id), data),
      );
    }
    await seedDoctorBadge();
    await assertSucceeds(
      setDoc(
        doc(doctorDb(true), 'communityPosts', 'p1', 'comments', 'doc-c'),
        communityComment(DOC_UID, {
          authorRoleSnapshot: 'verified_doctor',
          doctorBadgeId: DOC_UID,
        }),
      ),
    );
  });

  it('holds unsafe replies as pending with a matching report', async () => {
    await seedApprovedPost(ALICE, 'p1');
    const db = verifiedDb(BOB);
    await assertFails(
      setDoc(doc(db, 'communityPosts', 'p1', 'comments', 'c1'), {
        ...communityComment(BOB),
        safetyFlags: ['crisis'],
      }),
    );
    await assertFails(
      setDoc(doc(db, 'communityPosts', 'p1', 'comments', 'c2'), {
        ...communityComment(BOB),
        status: 'pending',
        safetyFlags: ['crisis'],
      }),
    );
    const batch = writeBatch(db);
    batch.set(doc(db, 'communityPosts', 'p1', 'comments', 'c3'), {
      ...communityComment(BOB),
      status: 'pending',
      safetyFlags: ['crisis'],
    });
    batch.set(
      doc(db, 'communityReports', 'comment_c3_bob'),
      communityReport('comment', 'c3', 'p1', BOB, {
        reason: 'crisis-risk',
        note: 'Auto-flagged: crisis',
      }),
    );
    await assertSucceeds(batch.commit());
  });

  it('shows approved comments to guests and pending comments only to their author/moderators', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await assertSucceeds(
      setDoc(
        doc(verifiedDb(BOB), 'communityPosts', 'p1', 'comments', 'c1'),
        communityComment(BOB),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(verifiedDb(BOB), 'communityPosts', 'p1', 'comments', 'c2'),
        { ...communityComment(BOB), status: 'pending' },
      ),
    );
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertSucceeds(getDoc(doc(anonDb, 'communityPosts', 'p1', 'comments', 'c1')));
    await assertFails(getDoc(doc(anonDb, 'communityPosts', 'p1', 'comments', 'c2')));
    await assertSucceeds(getDoc(doc(verifiedDb(BOB), 'communityPosts', 'p1', 'comments', 'c2')));
    await assertFails(getDoc(doc(verifiedDb(ALICE), 'communityPosts', 'p1', 'comments', 'c2')));
    await seedModerators(MOD_EMAIL);
    await assertSucceeds(
      getDoc(doc(moderatorDb(), 'communityPosts', 'p1', 'comments', 'c2')),
    );
  });

  it('moderates comments without rewriting them', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await assertSucceeds(
      setDoc(
        doc(verifiedDb(BOB), 'communityPosts', 'p1', 'comments', 'c1'),
        communityComment(BOB),
      ),
    );
    await seedModerators(MOD_EMAIL);
    const modDb = moderatorDb();
    await assertSucceeds(
      updateDoc(doc(modDb, 'communityPosts', 'p1', 'comments', 'c1'), { status: 'hidden' }),
    );
    await assertSucceeds(
      updateDoc(doc(modDb, 'communityPosts', 'p1', 'comments', 'c1'), { status: 'approved' }),
    );
    await assertFails(
      updateDoc(doc(modDb, 'communityPosts', 'p1', 'comments', 'c1'), { body: 'rewritten' }),
    );
    await assertFails(
      updateDoc(doc(modDb, 'communityPosts', 'p1', 'comments', 'c1'), { voteScore: 2 }),
    );
    await assertFails(
      updateDoc(doc(verifiedDb(ALICE), 'communityPosts', 'p1', 'comments', 'c1'), {
        status: 'hidden',
      }),
    );
  });
});

describe('community votes rules', () => {
  it('enforces deterministic one-per-user votes on approved content', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await assertSucceeds(
      setDoc(
        doc(verifiedDb(BOB), 'communityVotes', 'post_p1_bob'),
        communityVote('post', 'p1', 'p1', BOB),
      ),
    );
    await assertSucceeds(
      getDoc(doc(verifiedDb(BOB), 'communityVotes', 'post_p1_bob')),
    );
    await assertFails(
      getDoc(doc(verifiedDb(ALICE), 'communityVotes', 'post_p1_bob')),
    );
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertFails(getDoc(doc(anonDb, 'communityVotes', 'post_p1_bob')));
  });

  it('rejects self-votes, wrong ids, invalid values and unapproved targets', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await seedApprovedPost(BOB, 'p2');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(dbOf(ctx), 'communityPosts', 'pending1'), {
        ...communityPost(ALICE),
        status: 'pending',
      });
    });
    const bobDb = verifiedDb(BOB);
    // Self-vote.
    await assertFails(
      setDoc(doc(bobDb, 'communityVotes', 'post_p2_bob'), communityVote('post', 'p2', 'p2', BOB)),
    );
    // Doc id must encode target + caller.
    await assertFails(
      setDoc(doc(bobDb, 'communityVotes', 'post_p1_alice'), communityVote('post', 'p1', 'p1', BOB)),
    );
    // Value must be 1 or -1.
    await assertFails(
      setDoc(doc(bobDb, 'communityVotes', 'post_p1_bob'), communityVote('post', 'p1', 'p1', BOB, { value: 0 })),
    );
    // Cannot vote on pending content.
    await assertFails(
      setDoc(doc(bobDb, 'communityVotes', 'post_pending1_bob'), communityVote('post', 'pending1', 'pending1', BOB)),
    );
    // Missing target.
    await assertFails(
      setDoc(doc(bobDb, 'communityVotes', 'post_missing_bob'), communityVote('post', 'missing', 'missing', BOB)),
    );
  });

  it('allows changing and removing only your own vote', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await assertSucceeds(
      setDoc(
        doc(verifiedDb(BOB), 'communityVotes', 'post_p1_bob'),
        communityVote('post', 'p1', 'p1', BOB),
      ),
    );
    const bobDb = verifiedDb(BOB);
    await assertSucceeds(
      updateDoc(doc(bobDb, 'communityVotes', 'post_p1_bob'), { value: -1, updatedAt: 200 }),
    );
    await assertFails(
      updateDoc(doc(bobDb, 'communityVotes', 'post_p1_bob'), { targetId: 'p2' }),
    );
    await assertFails(
      updateDoc(doc(verifiedDb(ALICE), 'communityVotes', 'post_p1_bob'), { value: 1 }),
    );
    await assertFails(deleteDoc(doc(verifiedDb(ALICE), 'communityVotes', 'post_p1_bob')));
    await assertSucceeds(deleteDoc(doc(bobDb, 'communityVotes', 'post_p1_bob')));
  });

  it('validates comment votes against an approved parent post', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await assertSucceeds(
      setDoc(
        doc(verifiedDb(ALICE), 'communityPosts', 'p1', 'comments', 'c1'),
        communityComment(ALICE),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(verifiedDb(BOB), 'communityVotes', 'comment_c1_bob'),
        communityVote('comment', 'c1', 'p1', BOB),
      ),
    );
    // Self-vote on a comment.
    await assertFails(
      setDoc(
        doc(verifiedDb(ALICE), 'communityVotes', 'comment_c1_alice'),
        communityVote('comment', 'c1', 'p1', ALICE),
      ),
    );
    // Parent hidden: no new comment votes.
    await assertSucceeds(
      deleteDoc(doc(verifiedDb(BOB), 'communityVotes', 'comment_c1_bob')),
    );
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(dbOf(ctx), 'communityPosts', 'p1'), { status: 'hidden' });
    });
    await assertFails(
      setDoc(
        doc(verifiedDb(BOB), 'communityVotes', 'comment_c1_bob'),
        communityVote('comment', 'c1', 'p1', BOB),
      ),
    );
  });
});

describe('community reports rules', () => {
  it('dedupes reports by reporter+target and restricts reads', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await assertSucceeds(
      setDoc(
        doc(verifiedDb(BOB), 'communityReports', 'post_p1_bob'),
        communityReport('post', 'p1', 'p1', BOB),
      ),
    );
    // A second report from the same user cannot create or overwrite.
    await assertFails(
      setDoc(
        doc(verifiedDb(BOB), 'communityReports', 'post_p1_bob'),
        communityReport('post', 'p1', 'p1', BOB, { reason: 'harassment' }),
      ),
    );
    await assertSucceeds(getDoc(doc(verifiedDb(BOB), 'communityReports', 'post_p1_bob')));
    await assertFails(getDoc(doc(verifiedDb(ALICE), 'communityReports', 'post_p1_bob')));
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertFails(getDoc(doc(anonDb, 'communityReports', 'post_p1_bob')));
    await seedModerators(MOD_EMAIL);
    await assertSucceeds(getDoc(doc(moderatorDb(), 'communityReports', 'post_p1_bob')));
    await assertSucceeds(getDoc(doc(adminDb(), 'communityReports', 'post_p1_bob')));
  });

  it('validates report target, reason and note, and requires the matching id', async () => {
    await seedApprovedPost(ALICE, 'p1');
    const bobDb = verifiedDb(BOB);
    await assertFails(
      setDoc(doc(bobDb, 'communityReports', 'post_missing_bob'), communityReport('post', 'missing', 'missing', BOB)),
    );
    await assertFails(
      setDoc(doc(bobDb, 'communityReports', 'post_p1_bob'), communityReport('post', 'p1', 'p1', BOB, { reason: 'nope' })),
    );
    await assertFails(
      setDoc(doc(bobDb, 'communityReports', 'post_p1_bob'), communityReport('post', 'p1', 'p1', BOB, { note: 'x'.repeat(401) })),
    );
    await assertFails(
      setDoc(doc(bobDb, 'communityReports', 'wrong-id'), communityReport('post', 'p1', 'p1', BOB)),
    );
    await assertFails(
      setDoc(doc(bobDb, 'communityReports', 'post_p1_bob'), communityReport('post', 'p1', 'p1', ALICE)),
    );
  });

  it('lets moderators resolve without rewriting, and only admins delete', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await assertSucceeds(
      setDoc(
        doc(verifiedDb(BOB), 'communityReports', 'post_p1_bob'),
        communityReport('post', 'p1', 'p1', BOB),
      ),
    );
    await seedModerators(MOD_EMAIL);
    const modDb = moderatorDb();
    await assertFails(
      updateDoc(doc(modDb, 'communityReports', 'post_p1_bob'), { status: 'resolved', reason: 'other' }),
    );
    await assertSucceeds(
      updateDoc(doc(modDb, 'communityReports', 'post_p1_bob'), { status: 'resolved' }),
    );
    // Resolved is terminal.
    await assertFails(
      updateDoc(doc(modDb, 'communityReports', 'post_p1_bob'), { status: 'open' }),
    );
    // Reporter cannot resolve their own report.
    await assertFails(
      updateDoc(doc(verifiedDb(BOB), 'communityReports', 'post_p1_bob'), { status: 'resolved' }),
    );
    await assertFails(deleteDoc(doc(modDb, 'communityReports', 'post_p1_bob')));
    await assertSucceeds(deleteDoc(doc(adminDb(), 'communityReports', 'post_p1_bob')));
  });
});

describe('doctorBadges rules', () => {
  it('is publicly readable and writable only by the admin with a valid schema', async () => {
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertSucceeds(
      setDoc(doc(adminDb(), 'doctorBadges', DOC_UID), doctorBadgeDoc()),
    );
    await assertSucceeds(getDoc(doc(anonDb, 'doctorBadges', DOC_UID)));
    // Only the admin may write.
    await assertFails(
      setDoc(doc(verifiedDb(ALICE), 'doctorBadges', 'x'), doctorBadgeDoc()),
    );
    await assertFails(
      setDoc(doc(adminDb(), 'doctorBadges', 'x'), {
        ...doctorBadgeDoc(),
        verifiedByUid: 'someone-else',
      }),
    );
    await assertFails(
      setDoc(doc(adminDb(), 'doctorBadges', 'x'), {
        ...doctorBadgeDoc(),
        status: 'pending',
      }),
    );
    // An active badge may not already be expired.
    await assertFails(
      setDoc(doc(adminDb(), 'doctorBadges', 'x'), doctorBadgeDoc('verified', EXPIRED_TS)),
    );
    // A revoked badge may keep a past expiry.
    await assertSucceeds(
      setDoc(doc(adminDb(), 'doctorBadges', 'y'), doctorBadgeDoc('revoked', EXPIRED_TS)),
    );
    // Admin can revoke, but nobody deletes the public provenance record.
    await assertSucceeds(
      updateDoc(doc(adminDb(), 'doctorBadges', DOC_UID), { status: 'revoked' }),
    );
    await assertFails(deleteDoc(doc(verifiedDb(ALICE), 'doctorBadges', DOC_UID)));
    await assertFails(deleteDoc(doc(adminDb(), 'doctorBadges', DOC_UID)));
  });
});

describe('moderationLogs rules', () => {
  it('accepts actor-bound moderator and admin entries, and rejects forged roles', async () => {
    await seedModerators(MOD_EMAIL);
    const modDb = moderatorDb();
    await assertSucceeds(
      setDoc(doc(modDb, 'moderationLogs', 'l1'), moderationLog(MOD_UID)),
    );
    await assertSucceeds(
      setDoc(doc(adminDb(), 'moderationLogs', 'l2'), moderationLog('admin', 'admin', {
        targetType: 'doctor-badge',
        targetId: DOC_UID,
        action: 'verify-doctor',
        previousStatus: 'unverified',
        nextStatus: 'verified',
      })),
    );
    await assertFails(
      setDoc(doc(modDb, 'moderationLogs', 'l3'), moderationLog('someone-else')),
    );
    await assertFails(
      setDoc(doc(modDb, 'moderationLogs', 'l4'), moderationLog(MOD_UID, 'admin')),
    );
    await assertFails(
      setDoc(doc(modDb, 'moderationLogs', 'l5'), moderationLog(MOD_UID, 'moderator', {
        action: 'verify-doctor',
      })),
    );
    await assertFails(
      setDoc(doc(modDb, 'moderationLogs', 'l6'), moderationLog(MOD_UID, 'moderator', {
        targetType: 'doctor-badge',
        action: 'verify-doctor',
      })),
    );
    await assertFails(
      setDoc(doc(modDb, 'moderationLogs', 'l7'), moderationLog(MOD_UID, 'moderator', {
        action: 'shout',
      })),
    );
    await assertFails(
      setDoc(doc(verifiedDb(ALICE), 'moderationLogs', 'l8'), moderationLog(ALICE)),
    );
  });

  it('is append-only and scopes reads to the actor, moderator owner and admin', async () => {
    await seedModerators(MOD_EMAIL, OTHER_MOD_EMAIL);
    const modDb = moderatorDb();
    await assertSucceeds(
      setDoc(doc(modDb, 'moderationLogs', 'l1'), moderationLog(MOD_UID)),
    );
    await assertSucceeds(getDoc(doc(modDb, 'moderationLogs', 'l1')));
    const otherModDb = moderatorDb(OTHER_MOD_EMAIL, 'other-mod-uid');
    await assertFails(getDoc(doc(otherModDb, 'moderationLogs', 'l1')));
    await assertFails(getDocs(collection(otherModDb, 'moderationLogs')));
    await assertSucceeds(getDoc(doc(adminDb(), 'moderationLogs', 'l1')));
    await assertSucceeds(getDocs(collection(adminDb(), 'moderationLogs')));
    await assertFails(getDoc(doc(verifiedDb(ALICE), 'moderationLogs', 'l1')));
    // Nobody can edit or delete audit records.
    await assertFails(
      updateDoc(doc(adminDb(), 'moderationLogs', 'l1'), { reason: 'rewritten' }),
    );
    await assertFails(deleteDoc(doc(adminDb(), 'moderationLogs', 'l1')));
    await assertFails(deleteDoc(doc(modDb, 'moderationLogs', 'l1')));
  });
});

describe('community unknown paths', () => {
  it('denies unknown subcollections and top-level collections', async () => {
    await seedApprovedPost(ALICE, 'p1');
    const db = verifiedDb(ALICE);
    await assertFails(
      setDoc(doc(db, 'communityPosts', 'p1', 'reactions', 'r1'), { value: 1 }),
    );
    await assertFails(
      setDoc(doc(db, 'communityVotes', 'post_p1_alice', 'nested', 'x'), { value: 1 }),
    );
    await assertFails(setDoc(doc(db, 'communityBadges', 'x'), { value: 1 }));
  });
});
