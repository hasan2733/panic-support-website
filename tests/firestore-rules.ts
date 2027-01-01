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
  collectionGroup,
  deleteDoc,
  deleteField,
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
  'consents',
  'prescriptions',
  'prescriptionProfile',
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
  if (col === 'consents') {
    return {
      id: 'ai-sharing-1',
      purpose: 'ai-sharing',
      scope: 'alice',
      policyVersion: 1,
      grantedAt: 1,
      revokedAt: null,
    };
  }
  if (col === 'prescriptions') {
    return {
      id: 'doc1',
      doctorName: 'Dr Example',
      specialty: '',
      hospital: '',
      visitDate: '2027-01-01',
      nextVisitDate: '',
      notes: '',
      status: 'active',
      attachmentLocalOnly: false,
      medicines: [],
      createdAt: 1,
      updatedAt: 1,
    };
  }
  if (col === 'prescriptionProfile') {
    return {
      fullName: 'Alice',
      ageText: '',
      bloodGroup: '',
      allergies: '',
      emergencyNote: '',
      updatedAt: 1,
    };
  }
  return { text: 'hello', createdAt: 1 };
}

function validDocId(col: string): string {
  if (col === 'plans') return 'safety-plan';
  if (col === 'copingCards') return 'default';
  if (col === 'consents') return 'ai-sharing-1';
  if (col === 'prescriptionProfile') return 'default';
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
      setDoc(
        userDoc(aliceDb, ALICE, 'thoughtRecords', 'doc1'),
        validDoc('thoughtRecords'),
      ),
    );

    const bobDb = verifiedDb(BOB);
    await assertFails(getDoc(userDoc(bobDb, ALICE, 'thoughtRecords', 'doc1')));
    await assertFails(
      getDocs(collection(bobDb, 'users', ALICE, 'thoughtRecords')),
    );
    await assertFails(
      setDoc(
        userDoc(bobDb, ALICE, 'thoughtRecords', 'doc2'),
        validDoc('thoughtRecords'),
      ),
    );
    await assertFails(
      updateDoc(userDoc(bobDb, ALICE, 'thoughtRecords', 'doc1'), { text: 'x' }),
    );
    await assertFails(
      deleteDoc(userDoc(bobDb, ALICE, 'thoughtRecords', 'doc1')),
    );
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
      setDoc(
        userDoc(githubDb, ALICE, 'moodLogs', 'doc1'),
        validDoc('moodLogs'),
      ),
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
      await assertFails(
        deleteDoc(userDoc(other, ALICE, 'routineItems', 'doc1')),
      );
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
        setDoc(userDoc(other, ALICE, 'copingFeedback', 'doc2'), {
          ...validDoc('copingFeedback'),
          id: 'doc2',
        }),
      );
      await assertFails(
        deleteDoc(userDoc(other, ALICE, 'copingFeedback', 'doc1')),
      );
    }
  });

  it('coping sync across two devices: same account, two contexts (#429)', async () => {
    // Two independent authenticated contexts for the same uid model
    // two devices signed into one account.
    const deviceA = verifiedDb(ALICE);
    const deviceB = verifiedDb(ALICE);
    const entry = (id: string, updatedAt: number) => ({
      ...validDoc('copingFeedback'),
      id,
      updatedAt,
    });
    // Device A writes a rating; device B reads it back.
    await assertSucceeds(
      setDoc(
        userDoc(deviceA, ALICE, 'copingFeedback', 'entry-a'),
        entry('entry-a', 10),
      ),
    );
    const seenByB = await assertSucceeds(
      getDoc(userDoc(deviceB, ALICE, 'copingFeedback', 'entry-a')),
    );
    expect(seenByB.data()).toMatchObject({ id: 'entry-a', helpful: 'yes' });
    // Device B writes its own; A lists both (merge surface).
    await assertSucceeds(
      setDoc(
        userDoc(deviceB, ALICE, 'copingFeedback', 'entry-b'),
        entry('entry-b', 11),
      ),
    );
    const listedByA = await assertSucceeds(
      getDocs(collection(deviceA, 'users', ALICE, 'copingFeedback')),
    );
    expect(listedByA.docs.map((d) => d.id).sort()).toEqual([
      'entry-a',
      'entry-b',
    ]);
    // Delete on B + tombstone doc in settings; A sees both effects.
    await assertSucceeds(
      deleteDoc(userDoc(deviceB, ALICE, 'copingFeedback', 'entry-a')),
    );
    await assertSucceeds(
      setDoc(userDoc(deviceB, ALICE, 'settings', 'deletedCopingFeedback'), {
        ids: { 'entry-a': 12 },
        updatedAt: 12,
      }),
    );
    const afterDelete = await assertSucceeds(
      getDoc(userDoc(deviceA, ALICE, 'copingFeedback', 'entry-a')),
    );
    expect(afterDelete.exists()).toBe(false);
    const tombstones = await assertSucceeds(
      getDoc(userDoc(deviceA, ALICE, 'settings', 'deletedCopingFeedback')),
    );
    expect(tombstones.data()).toMatchObject({ ids: { 'entry-a': 12 } });
    // A different account still cannot join the sync.
    await assertFails(
      getDocs(collection(verifiedDb(BOB), 'users', ALICE, 'copingFeedback')),
    );
  });

  it('chaos: concurrent two-device writes and duplicate delivery converge (#442)', async () => {
    const deviceA = verifiedDb(ALICE);
    const deviceB = verifiedDb(ALICE);
    const entry = (id: string, updatedAt: number) => ({
      ...validDoc('copingFeedback'),
      id,
      updatedAt,
    });
    // Concurrent writes of distinct entries from both devices.
    await Promise.all([
      assertSucceeds(
        setDoc(
          userDoc(deviceA, ALICE, 'copingFeedback', 'c1'),
          entry('c1', 20),
        ),
      ),
      assertSucceeds(
        setDoc(
          userDoc(deviceB, ALICE, 'copingFeedback', 'c2'),
          entry('c2', 21),
        ),
      ),
      assertSucceeds(
        setDoc(
          userDoc(deviceA, ALICE, 'copingFeedback', 'c3'),
          entry('c3', 22),
        ),
      ),
    ]);
    // Duplicate delivery of the same op is idempotent (replace).
    await assertSucceeds(
      setDoc(userDoc(deviceB, ALICE, 'copingFeedback', 'c1'), entry('c1', 20)),
    );
    await assertSucceeds(
      setDoc(userDoc(deviceB, ALICE, 'copingFeedback', 'c1'), entry('c1', 20)),
    );
    // Concurrent delete + tombstone while the other device lists.
    await Promise.all([
      assertSucceeds(
        deleteDoc(userDoc(deviceA, ALICE, 'copingFeedback', 'c2')),
      ),
      assertSucceeds(
        setDoc(userDoc(deviceA, ALICE, 'settings', 'deletedCopingFeedback'), {
          ids: { c2: 23 },
          updatedAt: 23,
        }),
      ),
      assertSucceeds(
        getDocs(collection(deviceB, 'users', ALICE, 'copingFeedback')),
      ),
    ]);
    const final = await assertSucceeds(
      getDocs(collection(deviceB, 'users', ALICE, 'copingFeedback')),
    );
    expect(final.docs.map((d) => d.id).sort()).toEqual(['c1', 'c3']);
    // Re-delivering the delete after convergence still succeeds.
    await assertSucceeds(
      deleteDoc(userDoc(deviceB, ALICE, 'copingFeedback', 'c2')),
    );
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
      await assertFails(setDoc(userDoc(db, ALICE, 'copingFeedback', id), data));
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

  it('consent ledger is owner-only and shape-validated', async () => {
    const db = verifiedDb(ALICE);
    await assertSucceeds(
      setDoc(userDoc(db, ALICE, 'consents', 'ai-sharing-1'), validDoc('consents')),
    );
    await assertFails(
      getDoc(userDoc(verifiedDb(BOB), ALICE, 'consents', 'ai-sharing-1')),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'consents', 'bad-purpose'), {
        ...validDoc('consents'),
        id: 'bad-purpose',
        purpose: 'everything',
      }),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'consents', 'mismatched-id'), {
        ...validDoc('consents'),
        id: 'ai-sharing-1',
      }),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'consents', 'free-text'), {
        ...validDoc('consents'),
        id: 'free-text',
        note: 'sensitive free text must not ride along',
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
    // Pause window (#499): valid dates accepted, overlong denied.
    await assertSucceeds(
      setDoc(userDoc(db, ALICE, 'routineItems', 'paused'), {
        ...item,
        pausedFrom: '2026-12-27',
        pausedUntil: '2026-12-29',
      }),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'routineItems', 'f'), {
        ...item,
        pausedUntil: 'x'.repeat(11),
      }),
    );
    // F38: stored zone + scheduleVersion accepted, bad versions denied.
    await assertSucceeds(
      setDoc(userDoc(db, ALICE, 'routineItems', 'zoned'), {
        ...item,
        timeZone: 'Asia/Dhaka',
        scheduleVersion: 2,
      }),
    );
    for (const [id, scheduleVersion] of [
      ['v0', 0],
      ['vfloat', 1.5],
      ['vstr', '2'],
    ] as const) {
      await assertFails(
        setDoc(userDoc(db, ALICE, 'routineItems', id), {
          ...item,
          scheduleVersion,
        }),
      );
    }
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
    collections: {
      dailyCheckins: { state: 'migrated', migrated: 1, remaining: 0 },
    },
  };
  const envelope = {
    createdAt: 1000,
    updatedAt: 1000,
    e2ee: {
      v: 1,
      alg: 'A256GCM',
      kid: 'abcDEF123_-xyz',
      iv: 'aXY',
      ct: 'Y2lwaGVy',
    },
  };

  it('accepts exact metadata + envelope, rejects plaintext downgrade and half-plaintext', async () => {
    const db = verifiedDb(ALICE);
    // Legacy plaintext still works before opt-in.
    await assertSucceeds(
      setDoc(
        userDoc(db, ALICE, 'dailyCheckins', '2026-12-27'),
        validDoc('dailyCheckins'),
      ),
    );
    await assertSucceeds(
      setDoc(userDoc(db, ALICE, 'settings', 'e2ee'), metadata),
    );
    await assertSucceeds(
      setDoc(userDoc(db, ALICE, 'dailyCheckins', '2026-12-28'), envelope),
    );
    // Plaintext write after opt-in is a downgrade: rejected.
    await assertFails(
      setDoc(
        userDoc(db, ALICE, 'dailyCheckins', '2026-12-29'),
        validDoc('dailyCheckins'),
      ),
    );
    // Plaintext beside an envelope: rejected.
    await assertFails(
      setDoc(userDoc(db, ALICE, 'dailyCheckins', '2026-12-30'), {
        ...envelope,
        note: 'x',
      }),
    );
    // Weak KDF parameters in metadata: rejected.
    await assertFails(
      setDoc(userDoc(db, ALICE, 'settings', 'e2ee'), {
        ...metadata,
        passphrase: { ...metadata.passphrase, iterations: 1000 },
      }),
    );
    // Delete while locked stays allowed.
    await assertSucceeds(
      deleteDoc(userDoc(db, ALICE, 'dailyCheckins', '2026-12-28')),
    );
    await assertSucceeds(deleteDoc(userDoc(db, ALICE, 'settings', 'e2ee')));
  });
});

describe('adminUsers/{uid}', () => {
  it('owner can write a valid summary; others cannot read it', async () => {
    const aliceDb = verifiedDb(ALICE);
    await assertSucceeds(
      setDoc(doc(aliceDb, 'adminUsers', ALICE), adminSummary(ALICE)),
    );
    await assertSucceeds(getDoc(doc(aliceDb, 'adminUsers', ALICE)));

    const bobDb = verifiedDb(BOB);
    await assertFails(getDoc(doc(bobDb, 'adminUsers', ALICE)));
    await assertFails(
      setDoc(doc(bobDb, 'adminUsers', ALICE), adminSummary(ALICE)),
    );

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
    await assertSucceeds(
      setDoc(doc(aliceDb, 'adminUsers', ALICE), adminSummary(ALICE)),
    );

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

/** Audited content write (#395): content + version + audit in one batch. */
async function auditedContentWrite(
  db: Firestore,
  id: string,
  data: Record<string, unknown>,
  uid: string,
  role: 'admin' | 'moderator',
  version: number,
  action = 'content.create',
): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, 'siteContent', id), { ...data, version });
  batch.set(doc(db, 'siteContent', id, 'versions', `v${version}`), {
    version,
    snapshot: {
      section: data.section,
      title: data.title,
      subtitle: data.subtitle,
      body: data.body,
      reference: data.reference,
      sourceUrl: data.sourceUrl,
      published: data.published,
    },
    savedAt: 100,
    savedBy: uid,
    savedByRole: role,
    savedByEmailHash: 'hash-1',
    reason: action === 'content.create' ? 'create' : 'update',
  });
  batch.set(doc(db, 'adminAuditLog', `content-${id}-v${version}`), {
    actorUid: uid,
    actorRole: role,
    actorEmailHash: 'hash-1',
    action,
    targetType: 'siteContent',
    targetId: id,
    targetLabel: String(data.title ?? id),
    timestamp: 100,
    version,
    diffSummary: [],
  });
  await batch.commit();
}

/** Audited content delete (#395): delete + audit in one batch. */
async function auditedContentDelete(
  db: Firestore,
  id: string,
  updatedAt: number,
  uid: string,
  role: 'admin' | 'moderator',
): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'siteContent', id));
  batch.set(doc(db, 'adminAuditLog', `content-${id}-delete-${updatedAt}`), {
    actorUid: uid,
    actorRole: role,
    actorEmailHash: 'hash-1',
    action: 'content.delete',
    targetType: 'siteContent',
    targetId: id,
    targetLabel: id,
    timestamp: 100,
    diffSummary: [],
  });
  await batch.commit();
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
    // Unaudited direct write is denied (#395); audited triple succeeds.
    await assertFails(
      setDoc(doc(adminDb, 'siteContent', 'note1'), siteContent('admin')),
    );
    await assertSucceeds(
      auditedContentWrite(
        adminDb,
        'note1',
        siteContent('admin'),
        'admin',
        'admin',
        1,
      ),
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
    await assertFails(deleteDoc(doc(adminDb, 'siteContent', 'note1')));
    await assertSucceeds(
      auditedContentDelete(adminDb, 'note1', 2, 'admin', 'admin'),
    );
  });
});

const MOD_UID = 'mod-uid';
const MOD_EMAIL = 'mod@example.com';
const OTHER_MOD_EMAIL = 'other-mod@example.com';

/** Verified-email moderator context (moderator doc seeded separately). */
function moderatorDb(
  email: string = MOD_EMAIL,
  uid: string = MOD_UID,
): Firestore {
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

    await assertFails(
      setDoc(doc(modDb, 'siteContent', 'mod-note'), siteContent(MOD_UID)),
    );
    await assertSucceeds(
      auditedContentWrite(
        modDb,
        'mod-note',
        siteContent(MOD_UID),
        MOD_UID,
        'moderator',
        1,
      ),
    );
    await assertSucceeds(
      auditedContentWrite(
        modDb,
        'mod-note',
        { ...siteContent(MOD_UID), title: 'Edited by moderator', updatedAt: 4 },
        MOD_UID,
        'moderator',
        2,
        'content.update',
      ),
    );
    await assertFails(deleteDoc(doc(modDb, 'siteContent', 'mod-note')));
    await assertSucceeds(
      auditedContentDelete(modDb, 'mod-note', 4, MOD_UID, 'moderator'),
    );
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
      auditedContentWrite(
        modDb,
        'case-note',
        siteContent(MOD_UID),
        MOD_UID,
        'moderator',
        1,
      ),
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
      auditedContentWrite(
        moderatorDb(),
        'note3',
        siteContent(MOD_UID),
        MOD_UID,
        'moderator',
        1,
      ),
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
    const {
      expiresAt: _e2,
      scopes: _s2,
      ...legacy
    } = moderatorDoc('new-mod@example.com');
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
    await assertFails(
      updateDoc(doc(adminDb(), 'adminAuditLog', 'a1'), { targetLabel: 'X' }),
    );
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
      sourceUrl:
        'https://jaintiapur.sylhet.gov.bd/pages/static-pages/6a358d2850a67beec2126b1b',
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
      sourceUrl:
        'https://jaintiapur.sylhet.gov.bd/pages/static-pages/6a358d2850a67beec2126b1b',
      verifiedOn: '2026-12-27',
      verifiedBy: 'maintainer-manual-check',
      verificationMethod: 'official-list',
      updatedAt: 200,
      updatedBy: MOD_UID,
    };

    const modDb = moderatorDb();
    await assertSucceeds(setDoc(doc(modDb, 'directoryReviews', 'r1'), review));
    // Direct override bypassing the review queue is denied (#395).
    await assertFails(
      setDoc(doc(modDb, 'directoryOverrides', 'helpline-bd-999'), override),
    );
    await assertSucceeds(
      getDoc(doc(verifiedDb(ALICE), 'directoryOverrides', 'helpline-bd-999')),
    );
    // Guest read is public (#394): crisis numbers must be consistent
    // for guests; guest write stays denied.
    await assertSucceeds(
      getDoc(doc(dbOf(testEnv.unauthenticatedContext()), 'directoryOverrides', 'helpline-bd-999')),
    );
    await assertFails(
      setDoc(doc(dbOf(testEnv.unauthenticatedContext()), 'directoryOverrides', 'helpline-bd-999'), override),
    );
    // Regular user denied review read/write and override write
    await assertFails(getDoc(doc(verifiedDb(ALICE), 'directoryReviews', 'r1')));
    await assertFails(
      setDoc(doc(verifiedDb(ALICE), 'directoryReviews', 'r2'), {
        ...review,
        createdBy: ALICE,
      }),
    );
    await assertFails(
      setDoc(doc(verifiedDb(ALICE), 'directoryOverrides', 'helpline-bd-999'), {
        ...override,
        updatedBy: ALICE,
      }),
    );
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
    // Approved review + override + deterministic audit in one batch.
    const approveBatch = writeBatch(modDb);
    approveBatch.set(doc(modDb, 'directoryReviews', 'r1'), resolved);
    approveBatch.set(
      doc(modDb, 'directoryOverrides', 'helpline-bd-999'),
      override,
    );
    approveBatch.set(
      doc(modDb, 'adminAuditLog', 'directory-override-helpline-bd-999-200'),
      {
        actorUid: MOD_UID,
        actorRole: 'moderator',
        actorEmailHash: 'hash-1',
        action: 'directory.review_approve',
        targetType: 'directoryReview',
        targetId: 'r1',
        targetLabel: 'National Emergency Service 999',
        timestamp: 200,
        diffSummary: [],
      },
    );
    await assertSucceeds(approveBatch.commit());
    // Resolved review cannot be reset to pending or re-decided
    await assertFails(
      setDoc(doc(modDb, 'directoryReviews', 'r1'), {
        ...review,
        updatedAt: 300,
      }),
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
    await assertFails(setDoc(doc(modDb, 'directoryReviews', 'r3'), resolved));
    // Moderator cannot delete reviews/overrides; admin can
    await assertFails(deleteDoc(doc(modDb, 'directoryReviews', 'r1')));
    await assertFails(
      deleteDoc(doc(modDb, 'directoryOverrides', 'helpline-bd-999')),
    );
    await assertSucceeds(deleteDoc(doc(adminDb(), 'directoryReviews', 'r1')));
    await assertFails(
      deleteDoc(doc(adminDb(), 'directoryOverrides', 'helpline-bd-999')),
    );
    // One Firestore instance for the whole batch: refs from separate
    // adminDb() contexts cannot be mixed in a single writeBatch.
    const admin = adminDb();
    const overrideDeleteBatch = writeBatch(admin);
    overrideDeleteBatch.delete(
      doc(admin, 'directoryOverrides', 'helpline-bd-999'),
    );
    overrideDeleteBatch.set(
      doc(
        admin,
        'adminAuditLog',
        'directory-override-helpline-bd-999-delete-200',
      ),
      {
        actorUid: 'admin',
        actorRole: 'admin',
        actorEmailHash: 'hash-1',
        action: 'directory.override_delete',
        targetType: 'directoryReview',
        targetId: 'helpline-bd-999',
        targetLabel: 'National Emergency Service 999',
        timestamp: 300,
        diffSummary: [],
      },
    );
    await assertSucceeds(overrideDeleteBatch.commit());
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

function communityRateLimit(
  uid: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    uid,
    lastPostAt: 0,
    lastCommentAt: 0,
    lastReportAt: 0,
    ...overrides,
  };
}

async function resetRateLimit(uid: string): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await deleteDoc(doc(dbOf(ctx), 'communityRateLimits', uid));
  });
}

/** Create a post plus the mandatory rate-limit document. */
async function writePost(
  db: Firestore,
  postId: string,
  data: Record<string, unknown>,
  uid: string,
  report?: { id: string; data: Record<string, unknown> },
  opts: { resetRate?: boolean } = {},
): Promise<void> {
  if (opts.resetRate !== false) await resetRateLimit(uid);
  const now = Date.now();
  const batch = writeBatch(db);
  batch.set(doc(db, 'communityPosts', postId), data);
  if (report) batch.set(doc(db, 'communityReports', report.id), report.data);
  batch.set(
    doc(db, 'communityRateLimits', uid),
    communityRateLimit(uid, {
      lastPostAt: now,
      ...(report ? { lastReportAt: now } : {}),
    }),
  );
  await batch.commit();
}

/** Seed an approved post through the rules as its author. */
async function seedApprovedPost(
  authorUid: string = ALICE,
  postId: string = 'p1',
): Promise<void> {
  await assertSucceeds(
    writePost(
      verifiedDb(authorUid),
      postId,
      communityPost(authorUid),
      authorUid,
    ),
  );
}

async function readPostCommentCount(postId: string): Promise<number> {
  let count = 0;
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const snap = await getDoc(doc(dbOf(ctx), 'communityPosts', postId));
    if (snap.exists()) count = Number(snap.data().commentCount ?? 0);
  });
  return count;
}

/** Create a comment plus the mandatory post comment-count update. */
async function writeComment(
  db: Firestore,
  postId: string,
  commentId: string,
  data: Record<string, unknown>,
  report?: { id: string; data: Record<string, unknown> },
  opts: { resetRate?: boolean } = {},
): Promise<void> {
  const uid = String(data.authorUid);
  if (opts.resetRate !== false) await resetRateLimit(uid);
  const now = Date.now();
  const count = await readPostCommentCount(postId);
  const batch = writeBatch(db);
  batch.set(doc(db, 'communityPosts', postId, 'comments', commentId), data);
  if (report) batch.set(doc(db, 'communityReports', report.id), report.data);
  batch.update(doc(db, 'communityPosts', postId), {
    commentCount: count + 1,
    lastCommentId: commentId,
    updatedAt: now,
  });
  batch.set(
    doc(db, 'communityRateLimits', uid),
    communityRateLimit(uid, {
      lastCommentAt: now,
      ...(report ? { lastReportAt: now } : {}),
    }),
  );
  await batch.commit();
}

/** Create a report plus the mandatory rate-limit document. */
async function writeReport(
  db: Firestore,
  reportId: string,
  data: Record<string, unknown>,
  uid: string,
  opts: { resetRate?: boolean; skipCounter?: boolean } = {},
): Promise<void> {
  if (opts.resetRate !== false) await resetRateLimit(uid);
  const batch = writeBatch(db);
  batch.set(doc(db, 'communityReports', reportId), data);
  // Distinct-reporter counter: +1 on the target in the same batch
  // (required by rules for someone else's approved content).
  if (!opts.skipCounter) {
    const targetType = String(data.targetType);
    const postId = String(data.postId);
    const targetId = String(data.targetId);
    let current = 0;
    let authorUid = '';
    let status = '';
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const ref =
        targetType === 'post'
          ? doc(dbOf(ctx), 'communityPosts', postId)
          : doc(dbOf(ctx), 'communityPosts', postId, 'comments', targetId);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        current = Number(snap.data().reportCount ?? 0);
        authorUid = String(snap.data().authorUid ?? '');
        status = String(snap.data().status ?? '');
      }
    });
    if (authorUid && authorUid !== uid && status === 'approved') {
      batch.update(
        targetType === 'post'
          ? doc(db, 'communityPosts', postId)
          : doc(db, 'communityPosts', postId, 'comments', targetId),
        {
          reportCount: current + 1,
          ...(targetType === 'post' ? { updatedAt: Date.now() } : {}),
        },
      );
    }
  }
  batch.set(
    doc(db, 'communityRateLimits', uid),
    communityRateLimit(uid, { lastReportAt: Date.now() }),
  );
  await batch.commit();
}

async function readVoteCounters(
  targetType: 'post' | 'comment',
  postId: string,
  targetId: string,
): Promise<{ upvotes: number; downvotes: number; voteScore: number }> {
  let counters = { upvotes: 0, downvotes: 0, voteScore: 0 };
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const ref =
      targetType === 'post'
        ? doc(dbOf(ctx), 'communityPosts', postId)
        : doc(dbOf(ctx), 'communityPosts', postId, 'comments', targetId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const d = snap.data();
      counters = {
        upvotes: Number(d.upvotes ?? 0),
        downvotes: Number(d.downvotes ?? 0),
        voteScore: Number(d.voteScore ?? 0),
      };
    }
  });
  return counters;
}

/** Write a vote plus the mandatory target counter update. */
async function writeVote(
  db: Firestore,
  voteId: string,
  data: Record<string, unknown>,
  targetType: 'post' | 'comment',
  postId: string,
  targetId: string,
  before = 0,
): Promise<void> {
  const current = await readVoteCounters(targetType, postId, targetId);
  const next = Number(data.value);
  const batch = writeBatch(db);
  batch.set(doc(db, 'communityVotes', voteId), data);
  batch.update(
    targetType === 'post'
      ? doc(db, 'communityPosts', postId)
      : doc(db, 'communityPosts', postId, 'comments', targetId),
    {
      upvotes: current.upvotes + (next === 1 ? 1 : 0) - (before === 1 ? 1 : 0),
      downvotes:
        current.downvotes + (next === -1 ? 1 : 0) - (before === -1 ? 1 : 0),
      voteScore: current.voteScore + next - before,
      ...(targetType === 'post' ? { updatedAt: Date.now() } : {}),
    },
  );
  await batch.commit();
}

/** Delete a vote plus the mandatory target counter update. */
async function deleteVote(
  db: Firestore,
  voteId: string,
  targetType: 'post' | 'comment',
  postId: string,
  targetId: string,
  oldValue: number,
): Promise<void> {
  const current = await readVoteCounters(targetType, postId, targetId);
  const batch = writeBatch(db);
  batch.delete(doc(db, 'communityVotes', voteId));
  batch.update(
    targetType === 'post'
      ? doc(db, 'communityPosts', postId)
      : doc(db, 'communityPosts', postId, 'comments', targetId),
    {
      upvotes: current.upvotes - (oldValue === 1 ? 1 : 0),
      downvotes: current.downvotes - (oldValue === -1 ? 1 : 0),
      voteScore: current.voteScore - oldValue,
      ...(targetType === 'post' ? { updatedAt: Date.now() } : {}),
    },
  );
  await batch.commit();
}

describe('communityPosts rules', () => {
  it('allows a verified member to create an approved post and guests to read it', async () => {
    const db = verifiedDb(ALICE);
    await assertSucceeds(writePost(db, 'p1', communityPost(ALICE), ALICE));
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertSucceeds(getDoc(doc(anonDb, 'communityPosts', 'p1')));
    await assertSucceeds(getDoc(doc(verifiedDb(BOB), 'communityPosts', 'p1')));
  });

  it('blocks signed-out and unverified creators', async () => {
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertFails(writePost(anonDb, 'p1', communityPost(ALICE), ALICE));
    const unverified = dbOf(
      testEnv.authenticatedContext(ALICE, {
        email: 'alice@example.com',
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      }),
    );
    await assertFails(writePost(unverified, 'p1', communityPost(ALICE), ALICE));
  });

  it('keeps pending posts private to their author, moderators and admin', async () => {
    const db = verifiedDb(ALICE);
    await assertSucceeds(
      writePost(
        db,
        'p1',
        { ...communityPost(ALICE), status: 'pending' },
        ALICE,
      ),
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
    await assertSucceeds(writePost(db, 'p1', communityPost(ALICE), ALICE));
    await assertSucceeds(
      writePost(
        db,
        'p2',
        { ...communityPost(ALICE), status: 'pending' },
        ALICE,
      ),
    );
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertFails(getDocs(collection(anonDb, 'communityPosts')));
    const approved = await assertSucceeds(
      getDocs(
        query(
          collection(anonDb, 'communityPosts'),
          where('status', '==', 'approved'),
        ),
      ),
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
      [
        'doctor-claim',
        communityPost(ALICE, { authorRoleSnapshot: 'verified_doctor' }),
      ],
      ['badge-on-member', communityPost(ALICE, { doctorBadgeId: ALICE })],
      ['email-handle', communityPost(ALICE, { authorHandle: 'a@b.com' })],
      ['bad-flags', communityPost(ALICE, { safetyFlags: ['unknown'] })],
      ['bad-created', communityPost(ALICE, { createdAt: 0 })],
      ['updated-before-created', communityPost(ALICE, { updatedAt: 99 })],
    ];
    for (const [id, data] of invalid) {
      await assertFails(writePost(db, id, data, ALICE));
    }
  });

  it('holds crisis/medical flags as pending and requires an open report in the same batch', async () => {
    const db = verifiedDb(ALICE);
    // A hold flag may never publish directly.
    await assertFails(
      writePost(
        db,
        'p-approved',
        { ...communityPost(ALICE), safetyFlags: ['crisis'] },
        ALICE,
      ),
    );
    // Pending alone is not enough: the moderation queue entry must exist.
    await assertFails(
      writePost(
        db,
        'p-no-report',
        {
          ...communityPost(ALICE),
          status: 'pending',
          safetyFlags: ['medication-dosage'],
        },
        ALICE,
      ),
    );
    // Pending + matching self-report is accepted atomically.
    await assertSucceeds(
      writePost(
        db,
        'p-held',
        {
          ...communityPost(ALICE),
          status: 'pending',
          safetyFlags: ['medication-dosage'],
        },
        ALICE,
        {
          id: 'post_p-held_alice',
          data: communityReport('post', 'p-held', 'p-held', ALICE, {
            reason: 'medical-advice',
            note: 'Auto-flagged: medication-dosage',
          }),
        },
      ),
    );
    // PII alone is a warning, not a hold: approved stays allowed.
    await assertSucceeds(
      writePost(
        db,
        'p-pii',
        { ...communityPost(ALICE), safetyFlags: ['pii-email'] },
        ALICE,
      ),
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
      writePost(doctorDb(true), 'p-doc', doctorPost, DOC_UID),
    );
    // Claim without a badge cannot claim the doctor role.
    await assertFails(
      writePost(
        doctorDb(true, 'no-badge'),
        'p-x',
        {
          ...communityPost('no-badge'),
          authorRoleSnapshot: 'verified_doctor',
          doctorBadgeId: 'no-badge',
        },
        'no-badge',
      ),
    );
    // Badge without the custom claim cannot claim the doctor role.
    await assertFails(writePost(doctorDb(false), 'p-y', doctorPost, DOC_UID));
    // Expired or revoked badges stop conferring the role.
    await seedDoctorBadge('expired-doc', 'verified', EXPIRED_TS);
    await assertFails(
      writePost(
        doctorDb(true, 'expired-doc'),
        'p-z',
        {
          ...communityPost('expired-doc'),
          authorRoleSnapshot: 'verified_doctor',
          doctorBadgeId: 'expired-doc',
        },
        'expired-doc',
      ),
    );
    await seedDoctorBadge('revoked-doc', 'revoked');
    await assertFails(
      writePost(
        doctorDb(true, 'revoked-doc'),
        'p-r',
        {
          ...communityPost('revoked-doc'),
          authorRoleSnapshot: 'verified_doctor',
          doctorBadgeId: 'revoked-doc',
        },
        'revoked-doc',
      ),
    );
  });

  it('lets moderators run the queue but not edit content, aggregates or revive removed posts', async () => {
    await seedModerators(MOD_EMAIL);
    await seedApprovedPost(ALICE, 'p1');
    const modDb = moderatorDb();
    await assertSucceeds(
      updateDoc(doc(modDb, 'communityPosts', 'p1'), { status: 'hidden' }),
    );
    await assertSucceeds(
      updateDoc(doc(modDb, 'communityPosts', 'p1'), { status: 'approved' }),
    );
    await assertSucceeds(
      updateDoc(doc(modDb, 'communityPosts', 'p1'), { locked: true }),
    );
    await assertSucceeds(
      updateDoc(doc(modDb, 'communityPosts', 'p1'), { locked: false }),
    );
    await assertSucceeds(
      updateDoc(doc(modDb, 'communityPosts', 'p1'), { status: 'removed' }),
    );
    // Removed content is admin-revivable only.
    await assertFails(
      updateDoc(doc(modDb, 'communityPosts', 'p1'), { status: 'approved' }),
    );
    await assertSucceeds(
      updateDoc(doc(adminDb(), 'communityPosts', 'p1'), { status: 'approved' }),
    );
    // Content, identity and aggregates are pinned during moderation.
    await assertFails(
      updateDoc(doc(modDb, 'communityPosts', 'p1'), { title: 'New title' }),
    );
    await assertFails(
      updateDoc(doc(modDb, 'communityPosts', 'p1'), { body: 'x'.repeat(20) }),
    );
    await assertFails(
      updateDoc(doc(modDb, 'communityPosts', 'p1'), { voteScore: 3 }),
    );
    await assertFails(
      updateDoc(doc(modDb, 'communityPosts', 'p1'), { authorUid: BOB }),
    );
    // Approved -> pending is not a valid transition.
    await assertFails(
      updateDoc(doc(modDb, 'communityPosts', 'p1'), { status: 'pending' }),
    );
    // Non-moderators cannot moderate at all.
    await assertFails(
      updateDoc(doc(verifiedDb(BOB), 'communityPosts', 'p1'), {
        status: 'hidden',
      }),
    );
  });

  it('hard delete is moderator/admin-only and always audited', async () => {
    await seedModerators(MOD_EMAIL);
    await seedApprovedPost(ALICE, 'p1');
    // Bare deletes fail for everyone: author, other user, moderator and
    // admin alike — deletion needs the paired moderation log.
    await assertFails(deleteDoc(doc(verifiedDb(BOB), 'communityPosts', 'p1')));
    await assertFails(deleteDoc(doc(verifiedDb(ALICE), 'communityPosts', 'p1')));
    await assertFails(deleteDoc(doc(moderatorDb(), 'communityPosts', 'p1')));
    await assertFails(deleteDoc(doc(adminDb(), 'communityPosts', 'p1')));
    // Moderator delete succeeds with the deterministic audit log.
    const modDb = moderatorDb();
    const modBatch = writeBatch(modDb);
    modBatch.delete(doc(modDb, 'communityPosts', 'p1'));
    modBatch.set(
      doc(modDb, 'moderationLogs', `delete_post_p1_${MOD_UID}`),
      moderationLog(MOD_UID, 'moderator', {
        action: 'delete',
        targetId: 'p1',
        nextStatus: 'deleted',
      }),
    );
    await assertSucceeds(modBatch.commit());
    // Admin delete likewise, with its own log.
    await seedApprovedPost(ALICE, 'p2');
    const admDb = adminDb();
    const admBatch = writeBatch(admDb);
    admBatch.delete(doc(admDb, 'communityPosts', 'p2'));
    admBatch.set(
      doc(admDb, 'moderationLogs', 'delete_post_p2_admin'),
      moderationLog('admin', 'admin', {
        action: 'delete',
        targetId: 'p2',
        nextStatus: 'deleted',
      }),
    );
    await assertSucceeds(admBatch.commit());
  });
});

describe('community comments rules', () => {
  it('allows verified replies on an approved, unlocked post only', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await assertSucceeds(
      writeComment(verifiedDb(BOB), 'p1', 'c1', communityComment(BOB)),
    );
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertFails(
      writeComment(anonDb, 'p1', 'c2', communityComment(ALICE)),
    );
    await assertFails(
      writeComment(verifiedDb(BOB), 'missing', 'c3', communityComment(BOB)),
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
        writeComment(verifiedDb(BOB), postId, 'cx', communityComment(BOB)),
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
      [
        'doctor-claim',
        communityComment(BOB, { authorRoleSnapshot: 'verified_doctor' }),
      ],
      ['badge', communityComment(BOB, { doctorBadgeId: BOB })],
      ['extra', communityComment(BOB, { extra: 1 })],
    ];
    for (const [id, data] of invalid) {
      await assertFails(writeComment(db, 'p1', id, data));
    }
    await seedDoctorBadge();
    await assertSucceeds(
      writeComment(
        doctorDb(true),
        'p1',
        'doc-c',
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
      writeComment(db, 'p1', 'c1', {
        ...communityComment(BOB),
        safetyFlags: ['crisis'],
      }),
    );
    await assertFails(
      writeComment(db, 'p1', 'c2', {
        ...communityComment(BOB),
        status: 'pending',
        safetyFlags: ['crisis'],
      }),
    );
    await assertSucceeds(
      writeComment(
        db,
        'p1',
        'c3',
        {
          ...communityComment(BOB),
          status: 'pending',
          safetyFlags: ['crisis'],
        },
        {
          id: 'comment_c3_bob',
          data: communityReport('comment', 'c3', 'p1', BOB, {
            reason: 'crisis-risk',
            note: 'Auto-flagged: crisis',
          }),
        },
      ),
    );
  });

  it('shows approved comments to guests and pending comments only to their author/moderators', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await assertSucceeds(
      writeComment(verifiedDb(BOB), 'p1', 'c1', communityComment(BOB)),
    );
    await assertSucceeds(
      writeComment(verifiedDb(BOB), 'p1', 'c2', {
        ...communityComment(BOB),
        status: 'pending',
      }),
    );
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertSucceeds(
      getDoc(doc(anonDb, 'communityPosts', 'p1', 'comments', 'c1')),
    );
    await assertFails(
      getDoc(doc(anonDb, 'communityPosts', 'p1', 'comments', 'c2')),
    );
    await assertSucceeds(
      getDoc(doc(verifiedDb(BOB), 'communityPosts', 'p1', 'comments', 'c2')),
    );
    await assertFails(
      getDoc(doc(verifiedDb(ALICE), 'communityPosts', 'p1', 'comments', 'c2')),
    );
    await seedModerators(MOD_EMAIL);
    await assertSucceeds(
      getDoc(doc(moderatorDb(), 'communityPosts', 'p1', 'comments', 'c2')),
    );
  });

  it('moderates comments without rewriting them', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await assertSucceeds(
      writeComment(verifiedDb(BOB), 'p1', 'c1', communityComment(BOB)),
    );
    await seedModerators(MOD_EMAIL);
    const modDb = moderatorDb();
    await assertSucceeds(
      updateDoc(doc(modDb, 'communityPosts', 'p1', 'comments', 'c1'), {
        status: 'hidden',
      }),
    );
    await assertSucceeds(
      updateDoc(doc(modDb, 'communityPosts', 'p1', 'comments', 'c1'), {
        status: 'approved',
      }),
    );
    await assertFails(
      updateDoc(doc(modDb, 'communityPosts', 'p1', 'comments', 'c1'), {
        body: 'rewritten',
      }),
    );
    await assertFails(
      updateDoc(doc(modDb, 'communityPosts', 'p1', 'comments', 'c1'), {
        voteScore: 2,
      }),
    );
    await assertFails(
      updateDoc(
        doc(verifiedDb(ALICE), 'communityPosts', 'p1', 'comments', 'c1'),
        {
          status: 'hidden',
        },
      ),
    );
  });
});

describe('community votes rules', () => {
  it('enforces deterministic one-per-user votes on approved content', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await assertSucceeds(
      writeVote(
        verifiedDb(BOB),
        'post_p1_bob',
        communityVote('post', 'p1', 'p1', BOB),
        'post',
        'p1',
        'p1',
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
      writeVote(
        bobDb,
        'post_p2_bob',
        communityVote('post', 'p2', 'p2', BOB),
        'post',
        'p2',
        'p2',
      ),
    );
    // Doc id must encode target + caller.
    await assertFails(
      writeVote(
        bobDb,
        'post_p1_alice',
        communityVote('post', 'p1', 'p1', BOB),
        'post',
        'p1',
        'p1',
      ),
    );
    // Value must be 1 or -1.
    await assertFails(
      writeVote(
        bobDb,
        'post_p1_bob',
        communityVote('post', 'p1', 'p1', BOB, { value: 0 }),
        'post',
        'p1',
        'p1',
      ),
    );
    // Cannot vote on pending content.
    await assertFails(
      writeVote(
        bobDb,
        'post_pending1_bob',
        communityVote('post', 'pending1', 'pending1', BOB),
        'post',
        'pending1',
        'pending1',
      ),
    );
    // Missing target.
    await assertFails(
      writeVote(
        bobDb,
        'post_missing_bob',
        communityVote('post', 'missing', 'missing', BOB),
        'post',
        'missing',
        'missing',
      ),
    );
  });

  it('allows changing and removing only your own vote', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await assertSucceeds(
      writeVote(
        verifiedDb(BOB),
        'post_p1_bob',
        communityVote('post', 'p1', 'p1', BOB),
        'post',
        'p1',
        'p1',
      ),
    );
    const bobDb = verifiedDb(BOB);
    await assertSucceeds(
      writeVote(
        bobDb,
        'post_p1_bob',
        communityVote('post', 'p1', 'p1', BOB, { value: -1, updatedAt: 200 }),
        'post',
        'p1',
        'p1',
        1,
      ),
    );
    await assertFails(
      updateDoc(doc(bobDb, 'communityVotes', 'post_p1_bob'), {
        targetId: 'p2',
      }),
    );
    await assertFails(
      updateDoc(doc(verifiedDb(ALICE), 'communityVotes', 'post_p1_bob'), {
        value: 1,
      }),
    );
    await assertFails(
      deleteDoc(doc(verifiedDb(ALICE), 'communityVotes', 'post_p1_bob')),
    );
    await assertSucceeds(
      deleteVote(bobDb, 'post_p1_bob', 'post', 'p1', 'p1', -1),
    );
  });

  it('validates comment votes against an approved parent post', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await assertSucceeds(
      writeComment(verifiedDb(ALICE), 'p1', 'c1', communityComment(ALICE)),
    );
    await assertSucceeds(
      writeVote(
        verifiedDb(BOB),
        'comment_c1_bob',
        communityVote('comment', 'c1', 'p1', BOB),
        'comment',
        'p1',
        'c1',
      ),
    );
    // Self-vote on a comment.
    await assertFails(
      writeVote(
        verifiedDb(ALICE),
        'comment_c1_alice',
        communityVote('comment', 'c1', 'p1', ALICE),
        'comment',
        'p1',
        'c1',
      ),
    );
    // Parent hidden: no new comment votes.
    await assertSucceeds(
      deleteVote(verifiedDb(BOB), 'comment_c1_bob', 'comment', 'p1', 'c1', 1),
    );
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(dbOf(ctx), 'communityPosts', 'p1'), {
        status: 'hidden',
      });
    });
    await assertFails(
      writeVote(
        verifiedDb(BOB),
        'comment_c1_bob',
        communityVote('comment', 'c1', 'p1', BOB),
        'comment',
        'p1',
        'c1',
      ),
    );
  });
});

describe('community hardening rules', () => {
  it('rejects aggregate tampering and votes without a counter update', async () => {
    await seedApprovedPost(ALICE, 'p1');
    const bobDb = verifiedDb(BOB);
    // Direct counter inflation without a vote is rejected.
    await assertFails(
      updateDoc(doc(bobDb, 'communityPosts', 'p1'), {
        upvotes: 1,
        voteScore: 1,
      }),
    );
    // A vote without the target counter update is rejected.
    await assertFails(
      setDoc(
        doc(bobDb, 'communityVotes', 'post_p1_bob'),
        communityVote('post', 'p1', 'p1', BOB),
      ),
    );
    // A vote with the wrong counter delta is rejected.
    const batch = writeBatch(bobDb);
    batch.set(
      doc(bobDb, 'communityVotes', 'post_p1_bob'),
      communityVote('post', 'p1', 'p1', BOB),
    );
    batch.update(doc(bobDb, 'communityPosts', 'p1'), {
      upvotes: 2,
      downvotes: 0,
      voteScore: 2,
      updatedAt: Date.now(),
    });
    await assertFails(batch.commit());
    // The honest pair succeeds and produces the exact counters.
    await assertSucceeds(
      writeVote(
        bobDb,
        'post_p1_bob',
        communityVote('post', 'p1', 'p1', BOB),
        'post',
        'p1',
        'p1',
      ),
    );
    const post = await assertSucceeds(
      getDoc(doc(bobDb, 'communityPosts', 'p1')),
    );
    expect(post.data()).toMatchObject({
      upvotes: 1,
      downvotes: 0,
      voteScore: 1,
    });
  });

  it('requires the post comment-count update for comment create and delete', async () => {
    await seedApprovedPost(ALICE, 'p1');
    const bobDb = verifiedDb(BOB);
    // Comment without the post counter update is rejected.
    await assertFails(
      setDoc(
        doc(bobDb, 'communityPosts', 'p1', 'comments', 'c1'),
        communityComment(BOB),
      ),
    );
    // The honest comment create increments the post count.
    await assertSucceeds(
      writeComment(bobDb, 'p1', 'c1', communityComment(BOB)),
    );
    let post = await assertSucceeds(getDoc(doc(bobDb, 'communityPosts', 'p1')));
    expect(post.data()).toMatchObject({ commentCount: 1, lastCommentId: 'c1' });
    // Deleting without decrementing the post is rejected, and the
    // comment author can no longer hard-delete at all (mod/admin only).
    await assertFails(
      deleteDoc(doc(bobDb, 'communityPosts', 'p1', 'comments', 'c1')),
    );
    const authorBatch = writeBatch(bobDb);
    authorBatch.delete(doc(bobDb, 'communityPosts', 'p1', 'comments', 'c1'));
    authorBatch.update(doc(bobDb, 'communityPosts', 'p1'), {
      commentCount: 0,
      lastCommentId: 'c1',
      updatedAt: Date.now(),
    });
    await assertFails(authorBatch.commit());
    // The honest moderator delete decrements it and writes the audit log.
    await seedModerators(MOD_EMAIL);
    const modDb = moderatorDb();
    const batch = writeBatch(modDb);
    batch.delete(doc(modDb, 'communityPosts', 'p1', 'comments', 'c1'));
    batch.update(doc(modDb, 'communityPosts', 'p1'), {
      commentCount: 0,
      lastCommentId: 'c1',
      updatedAt: Date.now(),
    });
    batch.set(
      doc(modDb, 'moderationLogs', `delete_comment_c1_${MOD_UID}`),
      moderationLog(MOD_UID, 'moderator', {
        targetType: 'comment',
        targetId: 'c1',
        action: 'delete',
        nextStatus: 'deleted',
      }),
    );
    await assertSucceeds(batch.commit());
    post = await assertSucceeds(getDoc(doc(bobDb, 'communityPosts', 'p1')));
    expect(post.data()).toMatchObject({ commentCount: 0 });
  });

  it('rejects content writes that omit or backdate the rate-limit document', async () => {
    // Post without a rate-limit document.
    await assertFails(
      setDoc(
        doc(verifiedDb(ALICE), 'communityPosts', 'p1'),
        communityPost(ALICE),
      ),
    );
    // Backdated rate-limit document is not fresh.
    const aliceDb = verifiedDb(ALICE);
    const backdated = writeBatch(aliceDb);
    backdated.set(doc(aliceDb, 'communityPosts', 'p1'), communityPost(ALICE));
    backdated.set(
      doc(aliceDb, 'communityRateLimits', ALICE),
      communityRateLimit(ALICE, { lastPostAt: Date.now() - 120_000 }),
    );
    await assertFails(backdated.commit());
    // A future timestamp beyond the allowed skew is rejected.
    const future = writeBatch(aliceDb);
    future.set(doc(aliceDb, 'communityPosts', 'p2'), communityPost(ALICE));
    future.set(
      doc(aliceDb, 'communityRateLimits', ALICE),
      communityRateLimit(ALICE, { lastPostAt: Date.now() + 60_000 }),
    );
    await assertFails(future.commit());
  });

  it('enforces the cooldown and blocks resetting it backwards', async () => {
    await seedApprovedPost(ALICE, 'p1');
    // A second post within the cooldown is rejected.
    await assertFails(
      writePost(
        verifiedDb(ALICE),
        'p2',
        communityPost(ALICE),
        ALICE,
        undefined,
        { resetRate: false },
      ),
    );
    // Resetting the rate-limit timestamp is rejected.
    await assertFails(
      updateDoc(doc(verifiedDb(ALICE), 'communityRateLimits', ALICE), {
        lastPostAt: 0,
      }),
    );
    // Another user cannot write Alice's rate-limit document.
    await assertFails(
      setDoc(
        doc(verifiedDb(BOB), 'communityRateLimits', ALICE),
        communityRateLimit(ALICE, { lastPostAt: Date.now() }),
      ),
    );
    // A comment without its rate-limit document is rejected.
    await assertFails(
      setDoc(
        doc(verifiedDb(BOB), 'communityPosts', 'p1', 'comments', 'c1'),
        communityComment(BOB),
      ),
    );
  });

  it('covers the full moderation transition matrix and audit log', async () => {
    await seedModerators(MOD_EMAIL);
    await seedApprovedPost(ALICE, 'p1');
    const modDb = moderatorDb();
    await assertSucceeds(
      updateDoc(doc(modDb, 'communityPosts', 'p1'), { status: 'hidden' }),
    );
    await assertSucceeds(
      updateDoc(doc(modDb, 'communityPosts', 'p1'), { status: 'approved' }),
    );
    await assertSucceeds(
      updateDoc(doc(modDb, 'communityPosts', 'p1'), { status: 'removed' }),
    );
    await assertFails(
      updateDoc(doc(modDb, 'communityPosts', 'p1'), { status: 'approved' }),
    );
    await assertSucceeds(
      updateDoc(doc(adminDb(), 'communityPosts', 'p1'), { status: 'approved' }),
    );
    await assertSucceeds(
      updateDoc(doc(modDb, 'communityPosts', 'p1'), { locked: true }),
    );
    await assertSucceeds(
      updateDoc(doc(modDb, 'communityPosts', 'p1'), { locked: false }),
    );
    // Audit entries are append-only and actor-bound.
    await assertSucceeds(
      setDoc(
        doc(modDb, 'moderationLogs', 'l1'),
        moderationLog(MOD_UID, 'moderator'),
      ),
    );
    await assertFails(
      updateDoc(doc(modDb, 'moderationLogs', 'l1'), { action: 'approve' }),
    );
    await assertFails(
      setDoc(
        doc(modDb, 'moderationLogs', 'l2'),
        moderationLog(ALICE, 'moderator'),
      ),
    );
  });
});

describe('community reports rules', () => {
  it('dedupes reports by reporter+target and restricts reads', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await assertSucceeds(
      writeReport(
        verifiedDb(BOB),
        'post_p1_bob',
        communityReport('post', 'p1', 'p1', BOB),
        BOB,
      ),
    );
    // A second report from the same user cannot create or overwrite.
    await assertFails(
      writeReport(
        verifiedDb(BOB),
        'post_p1_bob',
        communityReport('post', 'p1', 'p1', BOB, { reason: 'harassment' }),
        BOB,
      ),
    );
    await assertSucceeds(
      getDoc(doc(verifiedDb(BOB), 'communityReports', 'post_p1_bob')),
    );
    await assertFails(
      getDoc(doc(verifiedDb(ALICE), 'communityReports', 'post_p1_bob')),
    );
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertFails(getDoc(doc(anonDb, 'communityReports', 'post_p1_bob')));
    await seedModerators(MOD_EMAIL);
    await assertSucceeds(
      getDoc(doc(moderatorDb(), 'communityReports', 'post_p1_bob')),
    );
    await assertSucceeds(
      getDoc(doc(adminDb(), 'communityReports', 'post_p1_bob')),
    );
  });

  it('validates report target, reason and note, and requires the matching id', async () => {
    await seedApprovedPost(ALICE, 'p1');
    const bobDb = verifiedDb(BOB);
    await assertFails(
      writeReport(
        bobDb,
        'post_missing_bob',
        communityReport('post', 'missing', 'missing', BOB),
        BOB,
      ),
    );
    await assertFails(
      writeReport(
        bobDb,
        'post_p1_bob',
        communityReport('post', 'p1', 'p1', BOB, { reason: 'nope' }),
        BOB,
      ),
    );
    await assertFails(
      writeReport(
        bobDb,
        'post_p1_bob',
        communityReport('post', 'p1', 'p1', BOB, { note: 'x'.repeat(401) }),
        BOB,
      ),
    );
    await assertFails(
      writeReport(
        bobDb,
        'wrong-id',
        communityReport('post', 'p1', 'p1', BOB),
        BOB,
      ),
    );
    await assertFails(
      writeReport(
        bobDb,
        'post_p1_bob',
        communityReport('post', 'p1', 'p1', ALICE),
        BOB,
      ),
    );
  });

  it('lets moderators resolve without rewriting, and only admins delete', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await assertSucceeds(
      writeReport(
        verifiedDb(BOB),
        'post_p1_bob',
        communityReport('post', 'p1', 'p1', BOB),
        BOB,
      ),
    );
    await seedModerators(MOD_EMAIL);
    const modDb = moderatorDb();
    await assertFails(
      updateDoc(doc(modDb, 'communityReports', 'post_p1_bob'), {
        status: 'resolved',
        reason: 'other',
        triagedBy: MOD_UID,
        triagedAt: 200,
      }),
    );
    // Status-only triage without the actor stamp is denied.
    await assertFails(
      updateDoc(doc(modDb, 'communityReports', 'post_p1_bob'), {
        status: 'resolved',
      }),
    );
    await assertSucceeds(
      updateDoc(doc(modDb, 'communityReports', 'post_p1_bob'), {
        status: 'triaged',
        triagedBy: MOD_UID,
        triagedAt: 200,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(modDb, 'communityReports', 'post_p1_bob'), {
        status: 'resolved',
        triagedBy: MOD_UID,
        triagedAt: 300,
        resolutionNote: 'done',
      }),
    );
    // Resolved is terminal.
    await assertFails(
      updateDoc(doc(modDb, 'communityReports', 'post_p1_bob'), {
        status: 'open',
        triagedBy: MOD_UID,
        triagedAt: 400,
      }),
    );
    // Reporter cannot resolve their own report.
    await assertFails(
      updateDoc(doc(verifiedDb(BOB), 'communityReports', 'post_p1_bob'), {
        status: 'resolved',
        triagedBy: BOB,
        triagedAt: 200,
      }),
    );
    await assertFails(deleteDoc(doc(modDb, 'communityReports', 'post_p1_bob')));
    await assertSucceeds(
      deleteDoc(doc(adminDb(), 'communityReports', 'post_p1_bob')),
    );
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
      setDoc(
        doc(adminDb(), 'doctorBadges', 'x'),
        doctorBadgeDoc('verified', EXPIRED_TS),
      ),
    );
    // A revoked badge may keep a past expiry.
    await assertSucceeds(
      setDoc(
        doc(adminDb(), 'doctorBadges', 'y'),
        doctorBadgeDoc('revoked', EXPIRED_TS),
      ),
    );
    // Admin can revoke, but nobody deletes the public provenance record.
    await assertSucceeds(
      updateDoc(doc(adminDb(), 'doctorBadges', DOC_UID), { status: 'revoked' }),
    );
    await assertFails(
      deleteDoc(doc(verifiedDb(ALICE), 'doctorBadges', DOC_UID)),
    );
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
      setDoc(
        doc(adminDb(), 'moderationLogs', 'l2'),
        moderationLog('admin', 'admin', {
          targetType: 'doctor-badge',
          targetId: DOC_UID,
          action: 'verify-doctor',
          previousStatus: 'unverified',
          nextStatus: 'verified',
        }),
      ),
    );
    await assertFails(
      setDoc(doc(modDb, 'moderationLogs', 'l3'), moderationLog('someone-else')),
    );
    await assertFails(
      setDoc(
        doc(modDb, 'moderationLogs', 'l4'),
        moderationLog(MOD_UID, 'admin'),
      ),
    );
    await assertFails(
      setDoc(
        doc(modDb, 'moderationLogs', 'l5'),
        moderationLog(MOD_UID, 'moderator', {
          action: 'verify-doctor',
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(modDb, 'moderationLogs', 'l6'),
        moderationLog(MOD_UID, 'moderator', {
          targetType: 'doctor-badge',
          action: 'verify-doctor',
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(modDb, 'moderationLogs', 'l7'),
        moderationLog(MOD_UID, 'moderator', {
          action: 'shout',
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(verifiedDb(ALICE), 'moderationLogs', 'l8'),
        moderationLog(ALICE),
      ),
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
      updateDoc(doc(adminDb(), 'moderationLogs', 'l1'), {
        reason: 'rewritten',
      }),
    );
    await assertFails(deleteDoc(doc(adminDb(), 'moderationLogs', 'l1')));
    await assertFails(deleteDoc(doc(modDb, 'moderationLogs', 'l1')));
  });
});

describe('community slice C: settings, restrictions, appeals, doctor requests, saves', () => {
  async function seedDoc(
    path: string[],
    data: Record<string, unknown>,
  ): Promise<void> {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(dbOf(ctx), path[0], ...path.slice(1)), data);
    });
  }
  function unverifiedDb(uid: string): Firestore {
    return dbOf(
      testEnv.authenticatedContext(uid, {
        email: `${uid}@example.com`,
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      }),
    );
  }
  const settingsConfig = (overrides: Record<string, unknown> = {}) => ({
    postingPaused: false,
    preModeration: false,
    autoHideThreshold: 3,
    updatedAt: 100,
    updatedBy: 'admin',
    ...overrides,
  });
  const settingsPublic = (overrides: Record<string, unknown> = {}) => ({
    postingPaused: false,
    preModeration: false,
    updatedAt: 100,
    ...overrides,
  });
  async function writeSettings(
    db: Firestore,
    config: Record<string, unknown>,
    publicDoc?: Record<string, unknown>,
  ): Promise<void> {
    const batch = writeBatch(db);
    batch.set(doc(db, 'communitySettings', 'config'), config);
    if (publicDoc) batch.set(doc(db, 'communitySettings', 'public'), publicDoc);
    await batch.commit();
  }
  const restrictionDoc = (
    uid: string,
    overrides: Record<string, unknown> = {},
  ) => ({
    uid,
    kind: 'muted',
    status: 'active',
    reason: 'spam',
    createdBy: 'admin',
    createdAt: 100,
    updatedAt: 100,
    expiresAt: 0,
    ...overrides,
  });

  it('settings: public banner for guests, config mod/admin, paired admin writes only', async () => {
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertSucceeds(getDoc(doc(anonDb, 'communitySettings', 'public')));
    await assertFails(getDoc(doc(anonDb, 'communitySettings', 'config')));
    await assertFails(
      getDoc(doc(verifiedDb(ALICE), 'communitySettings', 'config')),
    );
    await assertFails(
      getDoc(doc(unverifiedDb(ALICE), 'communitySettings', 'config')),
    );
    await seedModerators(MOD_EMAIL);
    await assertSucceeds(
      getDoc(doc(moderatorDb(), 'communitySettings', 'config')),
    );
    await assertSucceeds(getDoc(doc(adminDb(), 'communitySettings', 'config')));
    // Unpaired or mismatched writes are denied, even for admin.
    await assertFails(
      writeSettings(adminDb(), settingsConfig({ postingPaused: true })),
    );
    await assertFails(
      writeSettings(
        adminDb(),
        settingsConfig({ postingPaused: true }),
        settingsPublic({ postingPaused: false }),
      ),
    );
    await assertFails(
      writeSettings(
        moderatorDb(),
        settingsConfig({ updatedBy: MOD_UID }),
        settingsPublic(),
      ),
    );
    await assertFails(
      writeSettings(
        verifiedDb(ALICE),
        settingsConfig({ updatedBy: ALICE }),
        settingsPublic(),
      ),
    );
    await assertFails(
      writeSettings(
        adminDb(),
        settingsConfig({ autoHideThreshold: 0 }),
        settingsPublic(),
      ),
    );
    await assertSucceeds(
      writeSettings(
        adminDb(),
        settingsConfig({ postingPaused: true, autoHideThreshold: 5 }),
        settingsPublic({ postingPaused: true }),
      ),
    );
    const banner = await assertSucceeds(
      getDoc(doc(anonDb, 'communitySettings', 'public')),
    );
    expect(banner.data()).toMatchObject({ postingPaused: true });
    expect(banner.data()).not.toHaveProperty('autoHideThreshold');
    await assertFails(deleteDoc(doc(adminDb(), 'communitySettings', 'config')));
    await assertFails(
      setDoc(doc(adminDb(), 'communitySettings', 'other'), settingsPublic()),
    );
  });

  it('posting-paused blocks members, not moderators; pre-moderation forces pending', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await seedDoc(
      ['communitySettings', 'config'],
      settingsConfig({ postingPaused: true }),
    );
    await seedDoc(
      ['communitySettings', 'public'],
      settingsPublic({ postingPaused: true }),
    );
    await assertFails(
      writePost(verifiedDb(BOB), 'p2', communityPost(BOB), BOB),
    );
    await assertFails(
      writeComment(verifiedDb(BOB), 'p1', 'c1', communityComment(BOB)),
    );
    await seedModerators(MOD_EMAIL);
    await assertSucceeds(
      writePost(moderatorDb(), 'p3', communityPost(MOD_UID), MOD_UID),
    );
    // Pre-moderation: calm member content must land pending.
    await seedDoc(
      ['communitySettings', 'config'],
      settingsConfig({ preModeration: true }),
    );
    await seedDoc(
      ['communitySettings', 'public'],
      settingsPublic({ preModeration: true }),
    );
    await assertFails(
      writePost(verifiedDb(BOB), 'p4', communityPost(BOB), BOB),
    );
    await assertSucceeds(
      writePost(
        verifiedDb(BOB),
        'p5',
        communityPost(BOB, { status: 'pending' }),
        BOB,
      ),
    );
    await assertSucceeds(
      writePost(moderatorDb(), 'p6', communityPost(MOD_UID), MOD_UID),
    );
  });

  it('restrictions: admin-only create/revoke, own+mod read, muted/banned blocked', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await seedModerators(MOD_EMAIL);
    await assertFails(
      setDoc(
        doc(moderatorDb(), 'communityRestrictions', BOB),
        restrictionDoc(BOB, { createdBy: MOD_UID }),
      ),
    );
    await assertFails(
      setDoc(
        doc(verifiedDb(ALICE), 'communityRestrictions', BOB),
        restrictionDoc(BOB, { createdBy: ALICE }),
      ),
    );
    await assertFails(
      setDoc(
        doc(adminDb(), 'communityRestrictions', 'admin'),
        restrictionDoc('admin'),
      ),
    );
    await assertSucceeds(
      setDoc(doc(adminDb(), 'communityRestrictions', BOB), restrictionDoc(BOB)),
    );
    await assertSucceeds(
      getDoc(doc(verifiedDb(BOB), 'communityRestrictions', BOB)),
    );
    await assertFails(
      getDoc(doc(verifiedDb(ALICE), 'communityRestrictions', BOB)),
    );
    await assertFails(
      getDoc(doc(unverifiedDb(BOB), 'communityRestrictions', BOB)),
    );
    await assertSucceeds(
      getDoc(doc(moderatorDb(), 'communityRestrictions', BOB)),
    );
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertFails(getDoc(doc(anonDb, 'communityRestrictions', BOB)));
    // Muted: no post, comment or vote; reporting still allowed.
    await assertFails(
      writePost(verifiedDb(BOB), 'p2', communityPost(BOB), BOB),
    );
    await assertFails(
      writeComment(verifiedDb(BOB), 'p1', 'c1', communityComment(BOB)),
    );
    await assertFails(
      writeVote(
        verifiedDb(BOB),
        'post_p1_bob',
        communityVote('post', 'p1', 'p1', BOB),
        'post',
        'p1',
        'p1',
      ),
    );
    await assertSucceeds(
      writeReport(
        verifiedDb(BOB),
        'post_p1_bob',
        communityReport('post', 'p1', 'p1', BOB),
        BOB,
      ),
    );
    // Banned: reporting, saves and doctor requests also blocked.
    await assertSucceeds(
      updateDoc(doc(adminDb(), 'communityRestrictions', BOB), {
        kind: 'banned',
        updatedAt: 200,
      }),
    );
    await seedApprovedPost(ALICE, 'p9');
    await assertFails(
      writeReport(
        verifiedDb(BOB),
        'post_p9_bob',
        communityReport('post', 'p9', 'p9', BOB),
        BOB,
      ),
    );
    await assertFails(
      setDoc(doc(verifiedDb(BOB), 'communitySaves', 'bob_p1'), {
        uid: BOB,
        postId: 'p1',
        createdAt: 100,
      }),
    );
    // Revoke is an update, never a delete; posting works again after.
    await assertFails(deleteDoc(doc(adminDb(), 'communityRestrictions', BOB)));
    await assertFails(
      updateDoc(doc(moderatorDb(), 'communityRestrictions', BOB), {
        status: 'revoked',
        updatedAt: 300,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(adminDb(), 'communityRestrictions', BOB), {
        status: 'revoked',
        updatedAt: 300,
      }),
    );
    await assertSucceeds(
      writePost(verifiedDb(BOB), 'p3', communityPost(BOB), BOB),
    );
    // Expired restrictions confer nothing.
    await seedDoc(
      ['communityRestrictions', BOB],
      restrictionDoc(BOB, { expiresAt: 1 }),
    );
    await assertSucceeds(
      writePost(verifiedDb(BOB), 'p4', communityPost(BOB), BOB),
    );
  });

  it('appeals: banned user creates own, admin reviews, moderator cannot read', async () => {
    await seedDoc(
      ['communityRestrictions', BOB],
      restrictionDoc(BOB, { kind: 'banned' }),
    );
    await seedModerators(MOD_EMAIL);
    const appeal = {
      uid: BOB,
      restrictionKind: 'banned',
      message: 'Please review my ban, I understand now.',
      status: 'pending',
      createdAt: 100,
      updatedAt: 100,
      reviewedBy: '',
      reviewedAt: 0,
      reviewNote: '',
    };
    await assertFails(
      setDoc(doc(verifiedDb(ALICE), 'communityAppeals', BOB), appeal),
    );
    await assertFails(
      setDoc(doc(unverifiedDb(BOB), 'communityAppeals', BOB), appeal),
    );
    await assertSucceeds(
      setDoc(doc(verifiedDb(BOB), 'communityAppeals', BOB), appeal),
    );
    await assertSucceeds(getDoc(doc(verifiedDb(BOB), 'communityAppeals', BOB)));
    await assertFails(getDoc(doc(moderatorDb(), 'communityAppeals', BOB)));
    await assertFails(getDoc(doc(verifiedDb(ALICE), 'communityAppeals', BOB)));
    await assertSucceeds(getDoc(doc(adminDb(), 'communityAppeals', BOB)));
    await assertFails(
      updateDoc(doc(moderatorDb(), 'communityAppeals', BOB), {
        status: 'approved',
        reviewedBy: MOD_UID,
        reviewedAt: 200,
        updatedAt: 200,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(adminDb(), 'communityAppeals', BOB), {
        status: 'rejected',
        reviewedBy: 'admin',
        reviewedAt: 200,
        reviewNote: 'not yet',
        updatedAt: 200,
      }),
    );
    // Resubmit after rejection, then admin approves + revokes in one batch.
    await assertSucceeds(
      setDoc(doc(verifiedDb(BOB), 'communityAppeals', BOB), {
        ...appeal,
        message: 'Second appeal with more context here.',
        updatedAt: 300,
      }),
    );
    const admin = adminDb();
    const batch = writeBatch(admin);
    batch.update(doc(admin, 'communityAppeals', BOB), {
      status: 'approved',
      reviewedBy: 'admin',
      reviewedAt: 400,
      updatedAt: 400,
    });
    batch.update(doc(admin, 'communityRestrictions', BOB), {
      status: 'revoked',
      updatedAt: 400,
    });
    await assertSucceeds(batch.commit());
    await assertFails(deleteDoc(doc(adminDb(), 'communityAppeals', BOB)));
  });

  it('doctor requests: own create, admin review only, badge stays admin-only', async () => {
    await seedModerators(MOD_EMAIL);
    const request = {
      uid: BOB,
      displayName: 'Dr. Bob',
      specialty: 'Psychiatry',
      registryLabel: 'BMDC-9',
      note: 'Registry entry attached offline.',
      status: 'pending',
      createdAt: 100,
      updatedAt: 100,
      reviewedBy: '',
      reviewedAt: 0,
      reviewNote: '',
    };
    await assertFails(
      setDoc(
        doc(verifiedDb(ALICE), 'doctorVerificationRequests', BOB),
        request,
      ),
    );
    await assertSucceeds(
      setDoc(doc(verifiedDb(BOB), 'doctorVerificationRequests', BOB), request),
    );
    await assertFails(
      getDoc(doc(moderatorDb(), 'doctorVerificationRequests', BOB)),
    );
    await assertSucceeds(
      getDoc(doc(verifiedDb(BOB), 'doctorVerificationRequests', BOB)),
    );
    await assertSucceeds(
      getDoc(doc(adminDb(), 'doctorVerificationRequests', BOB)),
    );
    await assertFails(
      updateDoc(doc(moderatorDb(), 'doctorVerificationRequests', BOB), {
        status: 'approved',
        reviewedBy: MOD_UID,
        reviewedAt: 200,
        updatedAt: 200,
      }),
    );
    await assertFails(
      setDoc(doc(moderatorDb(), 'doctorBadges', BOB), doctorBadgeDoc()),
    );
    await assertSucceeds(
      updateDoc(doc(adminDb(), 'doctorVerificationRequests', BOB), {
        status: 'rejected',
        reviewedBy: 'admin',
        reviewedAt: 200,
        updatedAt: 200,
      }),
    );
    await assertSucceeds(
      setDoc(doc(verifiedDb(BOB), 'doctorVerificationRequests', BOB), {
        ...request,
        note: 'Updated registry details here.',
        updatedAt: 300,
      }),
    );
    const admin = adminDb();
    const batch = writeBatch(admin);
    batch.update(doc(admin, 'doctorVerificationRequests', BOB), {
      status: 'approved',
      reviewedBy: 'admin',
      reviewedAt: 400,
      updatedAt: 400,
    });
    batch.set(doc(admin, 'doctorBadges', BOB), doctorBadgeDoc());
    await assertSucceeds(batch.commit());
  });

  it('saves: owner-only bookmarks on approved or own content', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await seedDoc(
      ['communityPosts', 'p2'],
      communityPost(ALICE, { status: 'pending' }),
    );
    const save = { uid: BOB, postId: 'p1', createdAt: 100 };
    await assertSucceeds(
      setDoc(doc(verifiedDb(BOB), 'communitySaves', 'bob_p1'), save),
    );
    await assertSucceeds(
      getDoc(doc(verifiedDb(BOB), 'communitySaves', 'bob_p1')),
    );
    await assertFails(
      getDoc(doc(verifiedDb(ALICE), 'communitySaves', 'bob_p1')),
    );
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertFails(getDoc(doc(anonDb, 'communitySaves', 'bob_p1')));
    await assertFails(
      setDoc(doc(verifiedDb(BOB), 'communitySaves', 'bob_p2'), {
        ...save,
        postId: 'p2',
      }),
    );
    await assertFails(
      setDoc(doc(verifiedDb(ALICE), 'communitySaves', 'bob_p9'), save),
    );
    await assertFails(
      updateDoc(doc(verifiedDb(BOB), 'communitySaves', 'bob_p1'), {
        createdAt: 200,
      }),
    );
    await assertFails(
      deleteDoc(doc(verifiedDb(ALICE), 'communitySaves', 'bob_p1')),
    );
    await assertSucceeds(
      deleteDoc(doc(verifiedDb(BOB), 'communitySaves', 'bob_p1')),
    );
  });
});

describe('community slice C: edits, pin, report counter, auto-hide, queue, log', () => {
  async function seedDoc(
    path: string[],
    data: Record<string, unknown>,
  ): Promise<void> {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(dbOf(ctx), path[0], ...path.slice(1)), data);
    });
  }

  it('author edits own post/comment; status and counters cannot change', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await assertSucceeds(
      writeComment(verifiedDb(ALICE), 'p1', 'c1', communityComment(ALICE)),
    );
    const aliceDb = verifiedDb(ALICE);
    // writeComment stamped the post updatedAt with Date.now(); edits must
    // stay monotonic (rules require updatedAt >= previous updatedAt).
    const editNow = Date.now() + 1000;
    await assertSucceeds(
      updateDoc(doc(aliceDb, 'communityPosts', 'p1'), {
        title: 'An edited calm title',
        body: 'An edited calm body with enough length.',
        editedAt: editNow,
        updatedAt: editNow,
      }),
    );
    await assertFails(
      updateDoc(doc(verifiedDb(BOB), 'communityPosts', 'p1'), {
        title: 'Hijacked title here',
        editedAt: editNow + 100,
        updatedAt: editNow + 100,
      }),
    );
    await assertFails(
      updateDoc(doc(aliceDb, 'communityPosts', 'p1'), {
        status: 'hidden',
        editedAt: editNow + 100,
        updatedAt: editNow + 100,
      }),
    );
    await assertFails(
      updateDoc(doc(aliceDb, 'communityPosts', 'p1'), {
        upvotes: 99,
        editedAt: editNow + 100,
        updatedAt: editNow + 100,
      }),
    );
    await assertFails(
      updateDoc(doc(aliceDb, 'communityPosts', 'p1'), {
        pinned: true,
        editedAt: editNow + 100,
        updatedAt: editNow + 100,
      }),
    );
    // A crisis-flag edit cannot stay approved.
    await assertFails(
      updateDoc(doc(aliceDb, 'communityPosts', 'p1'), {
        body: 'Edited body that now carries a crisis flag.',
        safetyFlags: ['crisis'],
        editedAt: editNow + 100,
        updatedAt: editNow + 100,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(aliceDb, 'communityPosts', 'p1', 'comments', 'c1'), {
        body: 'An edited calm reply.',
        editedAt: 200,
      }),
    );
    await assertFails(
      updateDoc(
        doc(verifiedDb(BOB), 'communityPosts', 'p1', 'comments', 'c1'),
        {
          body: 'Hijacked reply.',
          editedAt: 300,
        },
      ),
    );
    // Locked posts cannot be edited by their author.
    await seedModerators(MOD_EMAIL);
    await assertSucceeds(
      updateDoc(doc(moderatorDb(), 'communityPosts', 'p1'), { locked: true }),
    );
    await assertFails(
      updateDoc(doc(aliceDb, 'communityPosts', 'p1'), {
        title: 'Edit while locked title',
        editedAt: editNow + 200,
        updatedAt: editNow + 200,
      }),
    );
  });

  it('pin/unpin and lock are moderator/admin only', async () => {
    await seedApprovedPost(ALICE, 'p1');
    await assertFails(
      updateDoc(doc(verifiedDb(ALICE), 'communityPosts', 'p1'), {
        pinned: true,
        pinnedAt: 200,
      }),
    );
    await assertFails(
      updateDoc(doc(verifiedDb(BOB), 'communityPosts', 'p1'), {
        pinned: true,
        pinnedAt: 200,
      }),
    );
    await seedModerators(MOD_EMAIL);
    await assertSucceeds(
      updateDoc(doc(moderatorDb(), 'communityPosts', 'p1'), {
        pinned: true,
        pinnedAt: 200,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(adminDb(), 'communityPosts', 'p1'), {
        pinned: false,
        pinnedAt: 0,
      }),
    );
    // Moderator pin cannot smuggle a counter change.
    await assertFails(
      updateDoc(doc(moderatorDb(), 'communityPosts', 'p1'), {
        pinned: true,
        pinnedAt: 300,
        upvotes: 50,
      }),
    );
  });

  it('distinct-reporter counter is mandatory, unforgable, and auto-hides at threshold', async () => {
    await seedApprovedPost(ALICE, 'p1');
    // Report without the counter update is denied.
    await assertFails(
      writeReport(
        verifiedDb(BOB),
        'post_p1_bob',
        communityReport('post', 'p1', 'p1', BOB),
        BOB,
        { skipCounter: true },
      ),
    );
    // Forged counter jump is denied.
    const bobDb = verifiedDb(BOB);
    await resetRateLimit(BOB);
    const forged = writeBatch(bobDb);
    forged.set(
      doc(bobDb, 'communityReports', 'post_p1_bob'),
      communityReport('post', 'p1', 'p1', BOB),
    );
    forged.update(doc(bobDb, 'communityPosts', 'p1'), {
      reportCount: 99,
      updatedAt: Date.now(),
    });
    forged.set(
      doc(bobDb, 'communityRateLimits', BOB),
      communityRateLimit(BOB, { lastReportAt: Date.now() }),
    );
    await assertFails(forged.commit());
    // Counter alone, without a report, is denied.
    await assertFails(
      updateDoc(doc(bobDb, 'communityPosts', 'p1'), {
        reportCount: 1,
        updatedAt: Date.now(),
      }),
    );
    await assertSucceeds(
      writeReport(
        bobDb,
        'post_p1_bob',
        communityReport('post', 'p1', 'p1', BOB),
        BOB,
      ),
    );
    // Auto-hide before the default threshold (3) is denied.
    await assertFails(
      updateDoc(doc(bobDb, 'communityPosts', 'p1'), {
        status: 'hidden',
        updatedAt: Date.now(),
      }),
    );
    for (const reporter of ['carol', 'dave']) {
      await assertSucceeds(
        writeReport(
          verifiedDb(reporter),
          `post_p1_${reporter}`,
          communityReport('post', 'p1', 'p1', reporter),
          reporter,
        ),
      );
    }
    // A non-reporter cannot auto-hide; a reporter can at threshold.
    await assertFails(
      updateDoc(doc(verifiedDb('erin'), 'communityPosts', 'p1'), {
        status: 'hidden',
        updatedAt: Date.now(),
      }),
    );
    await assertSucceeds(
      updateDoc(doc(bobDb, 'communityPosts', 'p1'), {
        status: 'hidden',
        updatedAt: Date.now(),
      }),
    );
    // Hidden content: guest/other denied, author/mod/admin allowed.
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertFails(getDoc(doc(anonDb, 'communityPosts', 'p1')));
    await assertFails(getDoc(doc(verifiedDb('erin'), 'communityPosts', 'p1')));
    await assertSucceeds(
      getDoc(doc(verifiedDb(ALICE), 'communityPosts', 'p1')),
    );
    await seedModerators(MOD_EMAIL);
    await assertSucceeds(getDoc(doc(moderatorDb(), 'communityPosts', 'p1')));
    await assertSucceeds(getDoc(doc(adminDb(), 'communityPosts', 'p1')));
    await assertSucceeds(
      updateDoc(doc(moderatorDb(), 'communityPosts', 'p1'), {
        status: 'approved',
      }),
    );
  });

  it('no votes on crisis-flagged or own content; counters cannot be forged', async () => {
    await seedDoc(
      ['communityPosts', 'p1'],
      communityPost(ALICE, { safetyFlags: ['crisis'] }),
    );
    await assertFails(
      writeVote(
        verifiedDb(BOB),
        'post_p1_bob',
        communityVote('post', 'p1', 'p1', BOB),
        'post',
        'p1',
        'p1',
      ),
    );
    await seedApprovedPost(ALICE, 'p2');
    await assertFails(
      writeVote(
        verifiedDb(ALICE),
        'post_p2_alice',
        communityVote('post', 'p2', 'p2', ALICE),
        'post',
        'p2',
        'p2',
      ),
    );
    await assertFails(
      updateDoc(doc(verifiedDb(ALICE), 'communityPosts', 'p2'), {
        upvotes: 10,
        voteScore: 10,
        updatedAt: Date.now(),
      }),
    );
    await assertFails(
      updateDoc(doc(verifiedDb(BOB), 'communityPosts', 'p2'), {
        upvotes: 10,
        voteScore: 10,
        updatedAt: Date.now(),
      }),
    );
  });

  it('moderation queue reads: pending/crisis/reported for mod+admin only', async () => {
    await seedDoc(
      ['communityPosts', 'p1'],
      communityPost(ALICE, { status: 'pending', safetyFlags: ['crisis'] }),
    );
    await seedDoc(
      ['communityPosts', 'p2'],
      communityPost(ALICE, { status: 'hidden', reportCount: 4 }),
    );
    await seedApprovedPost(ALICE, 'p3');
    await seedDoc(
      ['communityPosts', 'p3', 'comments', 'c1'],
      communityComment(BOB, { status: 'pending', safetyFlags: ['crisis'] }),
    );
    await seedModerators(MOD_EMAIL);
    const queueQuery = (db: Firestore) =>
      getDocs(
        query(
          collection(db, 'communityPosts'),
          where('status', 'in', ['pending', 'hidden']),
        ),
      );
    const modQueue = await assertSucceeds(queueQuery(moderatorDb()));
    expect(modQueue.size).toBe(2);
    await assertSucceeds(queueQuery(adminDb()));
    await assertFails(queueQuery(verifiedDb(BOB)));
    const anonDb = dbOf(testEnv.unauthenticatedContext());
    await assertFails(queueQuery(anonDb));
    const commentQueue = (db: Firestore) =>
      getDocs(
        query(
          collectionGroup(db, 'comments'),
          where('status', '==', 'pending'),
        ),
      );
    const modComments = await assertSucceeds(commentQueue(moderatorDb()));
    expect(modComments.size).toBe(1);
    await assertFails(commentQueue(verifiedDb(ALICE)));
    await assertFails(commentQueue(anonDb));
    // Held comment itself: author/mod/admin only.
    await assertFails(
      getDoc(doc(anonDb, 'communityPosts', 'p3', 'comments', 'c1')),
    );
    await assertFails(
      getDoc(doc(verifiedDb(ALICE), 'communityPosts', 'p3', 'comments', 'c1')),
    );
    await assertSucceeds(
      getDoc(doc(verifiedDb(BOB), 'communityPosts', 'p3', 'comments', 'c1')),
    );
    await assertSucceeds(
      getDoc(doc(moderatorDb(), 'communityPosts', 'p3', 'comments', 'c1')),
    );
  });

  it('moderation log: new actions actor-bound, admin-only powers, append-only', async () => {
    await seedModerators(MOD_EMAIL);
    const modDb = moderatorDb();
    await assertSucceeds(
      setDoc(
        doc(modDb, 'moderationLogs', 'l1'),
        moderationLog(MOD_UID, 'moderator', {
          action: 'pin',
          previousStatus: 'false',
          nextStatus: 'true',
        }),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(modDb, 'moderationLogs', 'l2'),
        moderationLog(MOD_UID, 'moderator', {
          targetType: 'report',
          targetId: 'post_p1_bob',
          action: 'report-triage',
          previousStatus: 'open',
          nextStatus: 'triaged',
        }),
      ),
    );
    // Moderators cannot log admin-only powers.
    for (const [id, overrides] of [
      ['l3', { targetType: 'user', targetId: BOB, action: 'restrict' }],
      [
        'l4',
        {
          targetType: 'settings',
          targetId: 'config',
          action: 'settings-update',
        },
      ],
      ['l5', { targetType: 'appeal', targetId: BOB, action: 'appeal-approve' }],
      [
        'l6',
        {
          targetType: 'doctor-request',
          targetId: BOB,
          action: 'doctor-request-approve',
        },
      ],
    ] as Array<[string, Record<string, unknown>]>) {
      await assertFails(
        setDoc(
          doc(modDb, 'moderationLogs', id),
          moderationLog(MOD_UID, 'moderator', overrides),
        ),
      );
    }
    await assertSucceeds(
      setDoc(
        doc(adminDb(), 'moderationLogs', 'l7'),
        moderationLog('admin', 'admin', {
          targetType: 'user',
          targetId: BOB,
          action: 'restrict',
          previousStatus: 'none',
          nextStatus: 'muted:active',
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(verifiedDb(ALICE), 'moderationLogs', 'l8'),
        moderationLog(ALICE, 'moderator'),
      ),
    );
    await assertFails(
      updateDoc(doc(adminDb(), 'moderationLogs', 'l7'), { reason: 'x' }),
    );
    await assertFails(deleteDoc(doc(adminDb(), 'moderationLogs', 'l7')));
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
      setDoc(doc(db, 'communityVotes', 'post_p1_alice', 'nested', 'x'), {
        value: 1,
      }),
    );
    await assertFails(setDoc(doc(db, 'communityBadges', 'x'), { value: 1 }));
  });
});

describe('roleProfiles/{uid} (role sign-in)', () => {
  const PATIENT = 'patient1';
  const DOCTOR = 'doctor1';
  const PSYCH = 'psych1';

  function roleProfile(
    uid: string,
    overrides: Record<string, unknown> = {},
  ): Record<string, unknown> {
    return {
      uid,
      role: 'doctor',
      verificationStatus: 'pending',
      displayName: 'Dr. Example',
      specialty: 'Psychiatry',
      qualification: 'MBBS, FCPS',
      createdAt: 1000,
      updatedAt: 1000,
      ...overrides,
    };
  }

  const patientProfile = (uid: string) =>
    roleProfile(uid, {
      role: 'patient',
      verificationStatus: 'not_required',
      displayName: 'Pat Example',
      specialty: '',
      qualification: '',
    });

  async function seedRoleProfile(
    uid: string,
    overrides: Record<string, unknown> = {},
  ): Promise<void> {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(dbOf(ctx), 'roleProfiles', uid), roleProfile(uid, overrides));
    });
  }

  it('owner creates own profile: patient not_required, doctor/psychologist pending', async () => {
    await assertSucceeds(
      setDoc(doc(verifiedDb(PATIENT), 'roleProfiles', PATIENT), patientProfile(PATIENT)),
    );
    await assertSucceeds(
      setDoc(doc(verifiedDb(DOCTOR), 'roleProfiles', DOCTOR), roleProfile(DOCTOR)),
    );
    await assertSucceeds(
      setDoc(
        doc(verifiedDb(PSYCH), 'roleProfiles', PSYCH),
        roleProfile(PSYCH, { role: 'psychologist', specialty: 'Clinical psychology' }),
      ),
    );
    const own = await assertSucceeds(
      getDoc(doc(verifiedDb(DOCTOR), 'roleProfiles', DOCTOR)),
    );
    expect(own.data()).toMatchObject({ role: 'doctor', verificationStatus: 'pending' });
    // Absent own profile reads as absent (client offers role selection).
    const absent = await assertSucceeds(
      getDoc(doc(verifiedDb(BOB), 'roleProfiles', BOB)),
    );
    expect(absent.exists()).toBe(false);
  });

  it('create cannot self-verify, forge a stamp, or break role/status pairing', async () => {
    const db = verifiedDb(DOCTOR);
    const ref = doc(db, 'roleProfiles', DOCTOR);
    // Directly verified / rejected / not_required professional.
    await assertFails(
      setDoc(ref, roleProfile(DOCTOR, {
        verificationStatus: 'verified', verifiedBy: 'admin', verifiedAt: 1000,
      })),
    );
    await assertFails(
      setDoc(ref, roleProfile(DOCTOR, {
        verificationStatus: 'rejected', verifiedBy: 'admin', verifiedAt: 1000,
      })),
    );
    await assertFails(
      setDoc(ref, roleProfile(DOCTOR, { verificationStatus: 'not_required' })),
    );
    // Forged review stamp on a pending profile.
    await assertFails(setDoc(ref, roleProfile(DOCTOR, { verifiedBy: 'admin' })));
    await assertFails(setDoc(ref, roleProfile(DOCTOR, { verifiedAt: 1000 })));
    await assertFails(setDoc(ref, roleProfile(DOCTOR, { rejectionNote: 'ok' })));
    // Patient claiming a professional status.
    const patDb = verifiedDb(PATIENT);
    await assertFails(
      setDoc(doc(patDb, 'roleProfiles', PATIENT), {
        ...patientProfile(PATIENT), verificationStatus: 'pending',
      }),
    );
    await assertFails(
      setDoc(doc(patDb, 'roleProfiles', PATIENT), {
        ...patientProfile(PATIENT),
        verificationStatus: 'verified', verifiedBy: 'admin', verifiedAt: 1000,
      }),
    );
    // Invalid role/status, uid mismatch, extra/missing fields, oversized text.
    await assertFails(setDoc(ref, roleProfile(DOCTOR, { role: 'admin' })));
    await assertFails(setDoc(ref, roleProfile(DOCTOR, { verificationStatus: 'approved' })));
    await assertFails(setDoc(ref, roleProfile(BOB)));
    await assertFails(setDoc(ref, roleProfile(DOCTOR, { isAdmin: true })));
    const { specialty: _s, ...missingSpecialty } = roleProfile(DOCTOR);
    await assertFails(setDoc(ref, missingSpecialty));
    await assertFails(setDoc(ref, roleProfile(DOCTOR, { displayName: 'x'.repeat(121) })));
    await assertFails(setDoc(ref, roleProfile(DOCTOR, { specialty: 'x'.repeat(121) })));
    await assertFails(setDoc(ref, roleProfile(DOCTOR, { qualification: 'x'.repeat(301) })));
    // Insane timestamps: zero, wrong type, updated before created, far future.
    await assertFails(setDoc(ref, roleProfile(DOCTOR, { createdAt: 0 })));
    await assertFails(setDoc(ref, roleProfile(DOCTOR, { createdAt: 'now' })));
    await assertFails(setDoc(ref, roleProfile(DOCTOR, { updatedAt: 999 })));
    const future = Date.now() + 7 * 86_400_000;
    await assertFails(
      setDoc(ref, roleProfile(DOCTOR, { createdAt: future, updatedAt: future })),
    );
    // Nobody else creates it: other user, signed-out, unverified owner, admin.
    await assertFails(
      setDoc(doc(verifiedDb(BOB), 'roleProfiles', DOCTOR), roleProfile(DOCTOR)),
    );
    await assertFails(
      setDoc(
        doc(dbOf(testEnv.unauthenticatedContext()), 'roleProfiles', DOCTOR),
        roleProfile(DOCTOR),
      ),
    );
    const unverifiedDb = dbOf(
      testEnv.authenticatedContext(DOCTOR, {
        email: 'doctor1@example.com',
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      }),
    );
    await assertFails(setDoc(doc(unverifiedDb, 'roleProfiles', DOCTOR), roleProfile(DOCTOR)));
    await assertFails(
      setDoc(doc(adminDb(), 'roleProfiles', DOCTOR), roleProfile(DOCTOR)),
    );
  });

  it('read is owner + admin only (verification queue); no public/other/moderator read', async () => {
    await seedModerators(MOD_EMAIL);
    await assertSucceeds(
      setDoc(doc(verifiedDb(DOCTOR), 'roleProfiles', DOCTOR), roleProfile(DOCTOR)),
    );
    await assertSucceeds(getDoc(doc(adminDb(), 'roleProfiles', DOCTOR)));
    const queue = await assertSucceeds(
      getDocs(collection(adminDb(), 'roleProfiles')),
    );
    expect(queue.docs.map((d) => d.id)).toEqual([DOCTOR]);

    const anonDb = dbOf(testEnv.unauthenticatedContext());
    for (const other of [verifiedDb(PATIENT), verifiedDb(BOB), anonDb, moderatorDb()]) {
      await assertFails(getDoc(doc(other, 'roleProfiles', DOCTOR)));
      await assertFails(getDocs(collection(other, 'roleProfiles')));
    }
    // Even the owner cannot list the whole queue.
    await assertFails(getDocs(collection(verifiedDb(DOCTOR), 'roleProfiles')));
  });

  it('owner edits displayName/specialty/qualification only; role and status are immutable', async () => {
    const db = verifiedDb(DOCTOR);
    await assertSucceeds(setDoc(doc(db, 'roleProfiles', DOCTOR), roleProfile(DOCTOR)));
    await assertSucceeds(
      updateDoc(doc(db, 'roleProfiles', DOCTOR), {
        specialty: 'Child psychiatry', qualification: 'MBBS, MD', updatedAt: 2000,
      }),
    );
    // Full-doc replace touching only editable fields also works.
    await assertSucceeds(
      setDoc(doc(db, 'roleProfiles', DOCTOR), roleProfile(DOCTOR, {
        specialty: 'Child psychiatry', qualification: 'MBBS, MD',
        displayName: 'Dr. Renamed', updatedAt: 2001,
      })),
    );
    // No self-verify, no role change, no stamp forgery, no identity rewrite.
    await assertFails(
      updateDoc(doc(db, 'roleProfiles', DOCTOR), {
        verificationStatus: 'verified', verifiedBy: 'admin', verifiedAt: 2002, updatedAt: 2002,
      }),
    );
    await assertFails(
      updateDoc(doc(db, 'roleProfiles', DOCTOR), { role: 'psychologist', updatedAt: 2002 }),
    );
    await assertFails(
      updateDoc(doc(db, 'roleProfiles', DOCTOR), { verifiedBy: 'admin', updatedAt: 2002 }),
    );
    await assertFails(
      updateDoc(doc(db, 'roleProfiles', DOCTOR), { uid: BOB, updatedAt: 2002 }),
    );
    await assertFails(
      updateDoc(doc(db, 'roleProfiles', DOCTOR), { createdAt: 5, updatedAt: 2002 }),
    );
    await assertFails(
      updateDoc(doc(db, 'roleProfiles', DOCTOR), { specialty: 'X', updatedAt: 1999 }),
    );
    await assertFails(
      updateDoc(doc(db, 'roleProfiles', DOCTOR), { note: 'extra', updatedAt: 2002 }),
    );
    // Patient cannot escalate to doctor (even landing in pending).
    const patDb = verifiedDb(PATIENT);
    await assertSucceeds(
      setDoc(doc(patDb, 'roleProfiles', PATIENT), patientProfile(PATIENT)),
    );
    await assertFails(
      updateDoc(doc(patDb, 'roleProfiles', PATIENT), {
        role: 'doctor', verificationStatus: 'pending',
        specialty: 'Psychiatry', qualification: 'MBBS', updatedAt: 2000,
      }),
    );
    // Rejected professional cannot self-reset to pending.
    await seedRoleProfile(PSYCH, {
      role: 'psychologist', verificationStatus: 'rejected',
      verifiedBy: 'admin', verifiedAt: 1500, rejectionNote: 'Registry not found.',
      updatedAt: 1500,
    });
    await assertFails(
      updateDoc(doc(verifiedDb(PSYCH), 'roleProfiles', PSYCH), {
        verificationStatus: 'pending',
        verifiedBy: deleteField(), verifiedAt: deleteField(),
        rejectionNote: deleteField(), updatedAt: 2000,
      }),
    );
    // Verified professional may still edit specialty, but not shed the stamp.
    await seedRoleProfile(DOCTOR, {
      verificationStatus: 'verified', verifiedBy: 'admin', verifiedAt: 1500,
      updatedAt: 1500,
    });
    await assertSucceeds(
      updateDoc(doc(db, 'roleProfiles', DOCTOR), {
        specialty: 'Addiction psychiatry', updatedAt: 2000,
      }),
    );
    await assertFails(
      updateDoc(doc(db, 'roleProfiles', DOCTOR), {
        verificationStatus: 'pending',
        verifiedBy: deleteField(), verifiedAt: deleteField(), updatedAt: 2001,
      }),
    );
    await assertFails(
      setDoc(doc(db, 'roleProfiles', DOCTOR), roleProfile(DOCTOR, { updatedAt: 2001 })),
    );
  });

  it('admin verifies/rejects with own stamp, corrects role, resets; moderator cannot', async () => {
    await seedModerators(MOD_EMAIL);
    await assertSucceeds(
      setDoc(doc(verifiedDb(DOCTOR), 'roleProfiles', DOCTOR), roleProfile(DOCTOR)),
    );
    const admin = adminDb();
    // Stamp must be the deciding admin's uid, and must be present.
    await assertFails(
      updateDoc(doc(admin, 'roleProfiles', DOCTOR), {
        verificationStatus: 'verified', verifiedBy: 'someone-else',
        verifiedAt: 2000, updatedAt: 2000,
      }),
    );
    await assertFails(
      updateDoc(doc(admin, 'roleProfiles', DOCTOR), {
        verificationStatus: 'verified', updatedAt: 2000,
      }),
    );
    // Moderator / other user cannot verify.
    await assertFails(
      updateDoc(doc(moderatorDb(), 'roleProfiles', DOCTOR), {
        verificationStatus: 'verified', verifiedBy: MOD_UID,
        verifiedAt: 2000, updatedAt: 2000,
      }),
    );
    await assertFails(
      updateDoc(doc(verifiedDb(BOB), 'roleProfiles', DOCTOR), {
        verificationStatus: 'verified', verifiedBy: BOB,
        verifiedAt: 2000, updatedAt: 2000,
      }),
    );
    // A verified profile may not carry a (non-empty) rejection note.
    await assertFails(
      updateDoc(doc(admin, 'roleProfiles', DOCTOR), {
        verificationStatus: 'verified', verifiedBy: 'admin',
        verifiedAt: 2000, updatedAt: 2000, rejectionNote: 'stale note',
      }),
    );
    // Admin verifies (approve payload clears the note with '');
    // owner then sees verified + stamp.
    await assertSucceeds(
      updateDoc(doc(admin, 'roleProfiles', DOCTOR), {
        verificationStatus: 'verified', verifiedBy: 'admin',
        verifiedAt: 2000, updatedAt: 2000, rejectionNote: '',
      }),
    );
    const seen = await assertSucceeds(
      getDoc(doc(verifiedDb(DOCTOR), 'roleProfiles', DOCTOR)),
    );
    expect(seen.data()).toMatchObject({
      verificationStatus: 'verified', verifiedBy: 'admin', verifiedAt: 2000,
    });
    // Role-only correction keeps the original stamp.
    await assertSucceeds(
      updateDoc(doc(admin, 'roleProfiles', DOCTOR), {
        role: 'psychologist', updatedAt: 2001,
      }),
    );
    // Admin rejects a pending psychologist with a note, then resets to
    // pending (stamp + note cleared), then verifies on re-review.
    await assertSucceeds(
      setDoc(
        doc(verifiedDb(PSYCH), 'roleProfiles', PSYCH),
        roleProfile(PSYCH, { role: 'psychologist' }),
      ),
    );
    await assertSucceeds(
      updateDoc(doc(admin, 'roleProfiles', PSYCH), {
        verificationStatus: 'rejected', verifiedBy: 'admin', verifiedAt: 2000,
        rejectionNote: 'Registry entry not found.', updatedAt: 2000,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(admin, 'roleProfiles', PSYCH), {
        verificationStatus: 'pending',
        verifiedBy: deleteField(), verifiedAt: deleteField(),
        rejectionNote: deleteField(), updatedAt: 2001,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(admin, 'roleProfiles', PSYCH), {
        verificationStatus: 'verified', verifiedBy: 'admin',
        verifiedAt: 2002, updatedAt: 2002,
      }),
    );
    // Admin corrects a patient to doctor: lands pending, never verified.
    await assertSucceeds(
      setDoc(doc(verifiedDb(PATIENT), 'roleProfiles', PATIENT), patientProfile(PATIENT)),
    );
    await assertSucceeds(
      updateDoc(doc(admin, 'roleProfiles', PATIENT), {
        role: 'doctor', verificationStatus: 'pending', updatedAt: 2000,
      }),
    );
    // Admin corrects a verified professional back to patient: stamp cleared.
    await assertSucceeds(
      updateDoc(doc(admin, 'roleProfiles', DOCTOR), {
        role: 'patient', verificationStatus: 'not_required',
        verifiedBy: deleteField(), verifiedAt: deleteField(), updatedAt: 2002,
      }),
    );
    // Admin may not rewrite identity or profile text.
    await assertFails(
      updateDoc(doc(admin, 'roleProfiles', PSYCH), { uid: BOB, updatedAt: 2003 }),
    );
    await assertFails(
      updateDoc(doc(admin, 'roleProfiles', PSYCH), { createdAt: 5, updatedAt: 2003 }),
    );
    await assertFails(
      updateDoc(doc(admin, 'roleProfiles', PSYCH), {
        displayName: 'Renamed by admin', updatedAt: 2003,
      }),
    );
  });

  it('delete is admin-only: owner cannot delete + recreate to shed a decision', async () => {
    await seedRoleProfile(DOCTOR, {
      verificationStatus: 'rejected', verifiedBy: 'admin', verifiedAt: 1500,
      rejectionNote: 'Registry not found.', updatedAt: 1500,
    });
    await assertFails(deleteDoc(doc(verifiedDb(DOCTOR), 'roleProfiles', DOCTOR)));
    await assertFails(deleteDoc(doc(verifiedDb(BOB), 'roleProfiles', DOCTOR)));
    await assertFails(
      deleteDoc(doc(dbOf(testEnv.unauthenticatedContext()), 'roleProfiles', DOCTOR)),
    );
    await assertSucceeds(deleteDoc(doc(adminDb(), 'roleProfiles', DOCTOR)));
  });

  it('verified doctor/psychologist cannot read another user\'s private journal/health docs', async () => {
    // Patient private tree across journal + health collections.
    const privateCollections = [
      'thoughtRecords', 'episodes', 'reflections', 'moodLogs',
      'sleepLogs', 'dailyCheckins', 'routineItems', 'chatMessages',
    ];
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = dbOf(ctx);
      for (const col of privateCollections) {
        await setDoc(doc(db, 'users', PATIENT, col, 'doc1'), {
          text: 'private', createdAt: 1000,
        });
      }
      // Verified role profiles for both professionals...
      await setDoc(doc(db, 'roleProfiles', DOCTOR), roleProfile(DOCTOR, {
        verificationStatus: 'verified', verifiedBy: 'admin', verifiedAt: 1500,
        updatedAt: 1500,
      }));
      await setDoc(doc(db, 'roleProfiles', PSYCH), roleProfile(PSYCH, {
        role: 'psychologist', verificationStatus: 'verified',
        verifiedBy: 'admin', verifiedAt: 1500, updatedAt: 1500,
      }));
      // ...and an active community doctor badge for the doctor, the
      // strongest professional credential the rules recognise.
      await setDoc(doc(db, 'doctorBadges', DOCTOR), {
        displayName: 'Dr. Example',
        specialty: 'Psychiatry',
        registryLabel: 'BMDC-1',
        status: 'verified',
        verifiedAt: Timestamp.fromMillis(Date.now() - 86_400_000),
        expiresAt: Timestamp.fromMillis(Date.now() + 86_400_000),
        verifiedByUid: 'admin',
        auditNote: '',
      });
    });
    const doctorDb = dbOf(
      testEnv.authenticatedContext(DOCTOR, {
        email: 'doctor1@example.com',
        email_verified: true,
        verifiedDoctor: true,
        firebase: { sign_in_provider: 'password' },
      }),
    );
    const psychDb = verifiedDb(PSYCH);
    for (const pro of [doctorDb, psychDb]) {
      for (const col of privateCollections) {
        await assertFails(getDoc(userDoc(pro, PATIENT, col, 'doc1')));
        await assertFails(getDocs(collection(pro, 'users', PATIENT, col)));
        await assertFails(
          setDoc(userDoc(pro, PATIENT, col, 'doc2'), { text: 'x', createdAt: 1 }),
        );
        await assertFails(deleteDoc(userDoc(pro, PATIENT, col, 'doc1')));
      }
      // Nor each other's role profile.
      await assertFails(getDoc(doc(pro, 'roleProfiles', PATIENT)));
    }
    // Admin likewise has no private-tree read; the patient still does.
    await assertFails(getDoc(userDoc(adminDb(), PATIENT, 'thoughtRecords', 'doc1')));
    await assertSucceeds(
      getDoc(userDoc(verifiedDb(PATIENT), PATIENT, 'thoughtRecords', 'doc1')),
    );
  });
});


describe('prescription vault (users/{uid}/prescriptions)', () => {
  it('is owner-only: other patient, doctor/psychologist accounts, admin, moderator, anon and unverified cannot read or write', async () => {
    const aliceDb = verifiedDb(ALICE);
    await assertSucceeds(
      setDoc(userDoc(aliceDb, ALICE, 'prescriptions', 'doc1'), validDoc('prescriptions')),
    );
    await assertSucceeds(
      setDoc(
        userDoc(aliceDb, ALICE, 'prescriptionProfile', 'default'),
        validDoc('prescriptionProfile'),
      ),
    );
    await assertSucceeds(getDoc(userDoc(aliceDb, ALICE, 'prescriptions', 'doc1')));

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
    // BOB stands in for any other verified account, including a
    // doctor/psychologist role account: roleProfiles grant no read
    // path into another user's private tree.
    for (const other of [anonDb, unverifiedDb, verifiedDb(BOB), admin]) {
      await assertFails(getDoc(userDoc(other, ALICE, 'prescriptions', 'doc1')));
      await assertFails(getDocs(collection(other, 'users', ALICE, 'prescriptions')));
      await assertFails(
        getDoc(userDoc(other, ALICE, 'prescriptionProfile', 'default')),
      );
      await assertFails(
        setDoc(userDoc(other, ALICE, 'prescriptions', 'doc2'), {
          ...validDoc('prescriptions'),
          id: 'doc2',
        }),
      );
      await assertFails(deleteDoc(userDoc(other, ALICE, 'prescriptions', 'doc1')));
    }
  });

  it('rejects oversized attachments, bad status and non-default profile docs', async () => {
    const db = verifiedDb(ALICE);
    await assertFails(
      setDoc(userDoc(db, ALICE, 'prescriptions', 'big'), {
        ...validDoc('prescriptions'),
        id: 'big',
        attachment: {
          name: 'rx.jpg',
          mimeType: 'image/jpeg',
          size: 900000,
          dataUrl: 'x'.repeat(700001),
        },
      }),
    );
    await assertFails(
      setDoc(userDoc(db, ALICE, 'prescriptions', 'bad'), {
        ...validDoc('prescriptions'),
        id: 'bad',
        status: 'deleted',
      }),
    );
    await assertFails(
      setDoc(
        userDoc(db, ALICE, 'prescriptionProfile', 'other'),
        validDoc('prescriptionProfile'),
      ),
    );
  });
});
