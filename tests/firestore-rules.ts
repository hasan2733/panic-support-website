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
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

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
