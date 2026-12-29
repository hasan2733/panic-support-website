/**
 * Community Firestore data-layer tests against the real rules (#158).
 * Run with `npm run test:rules` (starts the emulator).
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
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  CommunityComment,
  CommunityPost,
  DoctorVerification,
  ModerationActionLog,
} from '../src/features/community/communityTypes';
import {
  addModerationNote,
  createCommunityComment,
  createCommunityPost,
  createCommunityReport,
  deleteCommunityComment,
  deleteCommunityPost,
  editCommunityComment,
  editCommunityPost,
  fetchMyRestriction,
  fetchPublicCommunitySettings,
  moderateCommunityComment,
  moderateCommunityPost,
  resolveCommunityReport,
  reviewCommunityAppeal,
  reviewDoctorVerificationRequest,
  revokeCommunityRestriction,
  saveCommunityPost,
  setCommunityRestriction,
  setCommunityVote,
  submitCommunityAppeal,
  submitDoctorVerificationRequest,
  subscribeCommunityComments,
  subscribeCommunityPosts,
  subscribeCommunitySaves,
  subscribeDoctorBadges,
  subscribeModerationLogs,
  subscribeModerationNotes,
  subscribeModerationQueue,
  triageCommunityReport,
  unsaveCommunityPost,
  updateCommunitySettings,
  upsertCommunityDoctorBadge,
  type CommunitySave,
  type ModerationNote,
  type CommunityViewer,
  type ModerationQueue,
} from '../src/features/community/communityFirestore';

const ADMIN_UID = 'admin-1';
const ADMIN_EMAIL = 'hasan.tng33@gmail.com';
const MOD_UID = 'mod-1';
const MOD_EMAIL = 'mod@example.com';
const MOD2_UID = 'mod-2';
const MOD2_EMAIL = 'mod2@example.com';
const DOC_UID = 'doctor-1';
const DOC_EMAIL = 'doctor@example.com';
const FUTURE = new Date(2100, 0, 1);

const MEMBER: CommunityViewer = {
  uid: 'member-1',
  role: 'member',
  canWrite: true,
};
const OTHER: CommunityViewer = {
  uid: 'member-2',
  role: 'member',
  canWrite: true,
};
const DOCTOR: CommunityViewer = {
  uid: DOC_UID,
  role: 'verified_doctor',
  canWrite: true,
  isVerifiedDoctor: true,
};
const MOD: CommunityViewer = {
  uid: MOD_UID,
  role: 'moderator',
  canWrite: true,
};
const ADMIN: CommunityViewer = {
  uid: ADMIN_UID,
  role: 'admin',
  canWrite: true,
};

const CALM_POST = {
  topic: 'coping' as const,
  title: 'Evening walk helped calm my pulse',
  body: 'Walking slowly for ten minutes after tea eased my restlessness.',
  authorHandle: 'CalmPeer',
};
const CRISIS_POST = {
  topic: 'support' as const,
  title: 'ami morte chai right now',
  body: 'I cannot keep going and want to die tonight.',
  authorHandle: 'CalmPeer',
};

let testEnv: RulesTestEnvironment;

function memberDb(uid = 'member-1'): Firestore {
  return testEnv
    .authenticatedContext(uid, {
      email: `${uid}@example.com`,
      email_verified: true,
    })
    .firestore() as unknown as Firestore;
}

function doctorDb(): Firestore {
  return testEnv
    .authenticatedContext(DOC_UID, {
      email: DOC_EMAIL,
      email_verified: true,
      verifiedDoctor: true,
    })
    .firestore() as unknown as Firestore;
}

function modDb(uid = MOD_UID, email = MOD_EMAIL): Firestore {
  return testEnv
    .authenticatedContext(uid, { email, email_verified: true })
    .firestore() as unknown as Firestore;
}

function adminDb(): Firestore {
  return testEnv
    .authenticatedContext(ADMIN_UID, {
      email: ADMIN_EMAIL,
      email_verified: true,
    })
    .firestore() as unknown as Firestore;
}

function guestDb(): Firestore {
  return testEnv.unauthenticatedContext().firestore() as unknown as Firestore;
}

async function seed(fn: (db: Firestore) => Promise<void>): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await fn(ctx.firestore() as unknown as Firestore);
  });
}

async function resetRateLimits(uid: string): Promise<void> {
  await seed(async (db) => {
    await setDoc(doc(db, 'communityRateLimits', uid), {
      uid,
      lastPostAt: 0,
      lastCommentAt: 0,
      lastReportAt: 0,
    });
  });
}

async function seedModerator(uid = MOD_UID, email = MOD_EMAIL): Promise<void> {
  await seed(async (db) => {
    await setDoc(doc(db, 'moderators', email), {
      email,
      uid,
      displayName: 'Moderator',
      appointedBy: ADMIN_UID,
      appointedAt: Date.now(),
      expiresAt: Timestamp.fromDate(FUTURE),
      scopes: ['content'],
    });
  });
}

async function seedDoctorBadge(uid = DOC_UID): Promise<void> {
  await seed(async (db) => {
    await setDoc(doc(db, 'doctorBadges', uid), {
      displayName: 'Dr. Test',
      specialty: 'Psychiatry',
      registryLabel: 'BMDC-1',
      status: 'verified',
      verifiedAt: Timestamp.fromMillis(Date.now() - 1000),
      expiresAt: Timestamp.fromDate(FUTURE),
      verifiedByUid: ADMIN_UID,
      auditNote: 'seed',
    });
  });
}

function waitFor<T>(
  subscribe: (cb: (value: T) => void) => () => void,
  predicate: (value: T) => boolean,
  timeoutMs = 8000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let unsub: () => void = () => {};
    const timer = setTimeout(() => {
      unsub();
      reject(new Error('timed out waiting for a snapshot'));
    }, timeoutMs);
    unsub = subscribe((value) => {
      if (!predicate(value)) return;
      clearTimeout(timer);
      unsub();
      resolve(value);
    });
  });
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

describe('community post writes', () => {
  it('publishes calm member posts and lets guests read approved posts', async () => {
    const db = memberDb();
    const result = await createCommunityPost(db, MEMBER, CALM_POST);
    expect(result.held).toBe(false);

    const snap = await getDoc(doc(db, 'communityPosts', result.id));
    expect(snap.exists()).toBe(true);
    expect(snap.data()).toMatchObject({
      authorUid: MEMBER.uid,
      authorRoleSnapshot: 'member',
      status: 'approved',
      voteScore: 0,
    });
    await assertSucceeds(getDoc(doc(guestDb(), 'communityPosts', result.id)));
  });

  it('holds crisis posts, hides them from guests, and writes the report atomically', async () => {
    const db = memberDb();
    const result = await createCommunityPost(db, MEMBER, CRISIS_POST);
    expect(result.held).toBe(true);

    const snap = await getDoc(doc(db, 'communityPosts', result.id));
    expect(snap.data()?.status).toBe('pending');
    expect(snap.data()?.safetyFlags).toContain('crisis');
    await assertFails(getDoc(doc(guestDb(), 'communityPosts', result.id)));

    const report = await getDoc(
      doc(db, 'communityReports', `post_${result.id}_${MEMBER.uid}`),
    );
    expect(report.data()).toMatchObject({
      reason: 'crisis-risk',
      status: 'open',
      reporterUid: MEMBER.uid,
    });
    await assertFails(
      getDoc(
        doc(
          memberDb('member-2'),
          'communityReports',
          `post_${result.id}_${MEMBER.uid}`,
        ),
      ),
    );
  });

  it('requires both the verifiedDoctor claim and an active badge', async () => {
    await seedDoctorBadge();
    const result = await createCommunityPost(doctorDb(), DOCTOR, CALM_POST);
    const snap = await getDoc(doc(guestDb(), 'communityPosts', result.id));
    expect(snap.data()?.authorRoleSnapshot).toBe('verified_doctor');
    expect(snap.data()?.doctorBadgeId).toBe(DOC_UID);

    const claimOnlyDb = testEnv
      .authenticatedContext('doctor-2', {
        email: 'doctor2@example.com',
        email_verified: true,
        verifiedDoctor: true,
      })
      .firestore() as unknown as Firestore;
    const claimOnly: CommunityViewer = {
      uid: 'doctor-2',
      role: 'member',
      canWrite: true,
      isVerifiedDoctor: false,
    };
    const claimOnlyPost = await createCommunityPost(
      claimOnlyDb,
      claimOnly,
      CALM_POST,
    );
    const claimOnlySnap = await getDoc(
      doc(claimOnlyDb, 'communityPosts', claimOnlyPost.id),
    );
    expect(claimOnlySnap.data()?.authorRoleSnapshot).toBe('member');
  });
});

describe('community comment writes', () => {
  it('publishes calm comments and holds crisis comments with a report', async () => {
    const post = await createCommunityPost(memberDb(), MEMBER, CALM_POST);

    const comment = await createCommunityComment(
      memberDb('member-2'),
      OTHER,
      post.id,
      {
        body: 'This helped me too.',
        authorHandle: 'OtherPeer',
      },
    );
    expect(comment.held).toBe(false);
    await assertSucceeds(
      getDoc(doc(guestDb(), 'communityPosts', post.id, 'comments', comment.id)),
    );

    const held = await createCommunityComment(memberDb(), MEMBER, post.id, {
      body: 'ami morte chai right now',
      authorHandle: 'CalmPeer',
    });
    expect(held.held).toBe(true);
    const heldSnap = await getDoc(
      doc(memberDb(), 'communityPosts', post.id, 'comments', held.id),
    );
    expect(heldSnap.data()?.status).toBe('pending');
    await assertFails(
      getDoc(doc(guestDb(), 'communityPosts', post.id, 'comments', held.id)),
    );
    const report = await getDoc(
      doc(memberDb(), 'communityReports', `comment_${held.id}_${MEMBER.uid}`),
    );
    expect(report.data()?.reason).toBe('crisis-risk');
  });
});

describe('community votes', () => {
  it('stores one deterministic vote per user, allows clearing it, and blocks self-votes', async () => {
    const post = await createCommunityPost(memberDb(), MEMBER, CALM_POST);
    const voterDb = memberDb('member-2');

    await setCommunityVote(
      voterDb,
      OTHER,
      'post',
      post.id,
      post.id,
      1,
      undefined,
    );
    const vote = await getDoc(
      doc(voterDb, 'communityVotes', `post_${post.id}_${OTHER.uid}`),
    );
    expect(vote.data()?.value).toBe(1);
    await assertFails(
      getDoc(doc(memberDb(), 'communityVotes', `post_${post.id}_${OTHER.uid}`)),
    );

    await setCommunityVote(voterDb, OTHER, 'post', post.id, post.id, 1, 1);
    const cleared = await getDocs(
      query(
        collection(voterDb, 'communityVotes'),
        where('uid', '==', OTHER.uid),
      ),
    );
    expect(cleared.empty).toBe(true);

    await expect(
      setCommunityVote(
        memberDb(),
        MEMBER,
        'post',
        post.id,
        post.id,
        1,
        undefined,
      ),
    ).rejects.toThrow();
  });

  it('maintains post and comment counters atomically', async () => {
    const post = await createCommunityPost(memberDb(), MEMBER, CALM_POST);
    const voterDb = memberDb('member-2');

    await setCommunityVote(
      voterDb,
      OTHER,
      'post',
      post.id,
      post.id,
      1,
      undefined,
    );
    let snap = await getDoc(doc(memberDb(), 'communityPosts', post.id));
    expect(snap.data()).toMatchObject({
      upvotes: 1,
      downvotes: 0,
      voteScore: 1,
    });

    await setCommunityVote(voterDb, OTHER, 'post', post.id, post.id, -1, 1);
    snap = await getDoc(doc(memberDb(), 'communityPosts', post.id));
    expect(snap.data()).toMatchObject({
      upvotes: 0,
      downvotes: 1,
      voteScore: -1,
    });

    await setCommunityVote(voterDb, OTHER, 'post', post.id, post.id, -1, -1);
    snap = await getDoc(doc(memberDb(), 'communityPosts', post.id));
    expect(snap.data()).toMatchObject({
      upvotes: 0,
      downvotes: 0,
      voteScore: 0,
    });

    const comment = await createCommunityComment(memberDb(), MEMBER, post.id, {
      body: 'A calm reply.',
      authorHandle: 'CalmPeer',
    });
    await setCommunityVote(
      voterDb,
      OTHER,
      'comment',
      post.id,
      comment.id,
      1,
      undefined,
    );
    const commentSnap = await getDoc(
      doc(memberDb(), 'communityPosts', post.id, 'comments', comment.id),
    );
    expect(commentSnap.data()).toMatchObject({
      upvotes: 1,
      downvotes: 0,
      voteScore: 1,
    });
  });
});

describe('community reports', () => {
  it('dedupes one report per reporter/target and exposes it to moderators', async () => {
    const post = await createCommunityPost(memberDb(), MEMBER, CALM_POST);
    const reporterDb = memberDb('member-2');

    const first = await createCommunityReport(
      reporterDb,
      OTHER,
      'post',
      post.id,
      post.id,
      'spam',
      'spammy',
    );
    expect(first.duplicate).toBe(false);
    const second = await createCommunityReport(
      reporterDb,
      OTHER,
      'post',
      post.id,
      post.id,
      'spam',
      'again',
    );
    expect(second.duplicate).toBe(true);

    await assertFails(
      getDoc(
        doc(memberDb(), 'communityReports', `post_${post.id}_${OTHER.uid}`),
      ),
    );
    await seedModerator();
    await assertSucceeds(
      getDoc(doc(modDb(), 'communityReports', `post_${post.id}_${OTHER.uid}`)),
    );
  });

  it('lets a moderator resolve a report', async () => {
    await seedModerator();
    const post = await createCommunityPost(memberDb(), MEMBER, CALM_POST);
    const reporterDb = memberDb('member-2');
    await createCommunityReport(
      reporterDb,
      OTHER,
      'post',
      post.id,
      post.id,
      'spam',
      'spam',
    );
    const reportId = `post_${post.id}_${OTHER.uid}`;
    await resolveCommunityReport(modDb(), MOD, reportId);
    const snap = await getDoc(doc(modDb(), 'communityReports', reportId));
    expect(snap.data()?.status).toBe('resolved');
  });
});

describe('community moderation', () => {
  it('approves a held post, logs the action, and hides it again as admin', async () => {
    await seedModerator();
    const post = await createCommunityPost(memberDb(), MEMBER, CRISIS_POST);
    expect(post.held).toBe(true);

    await assertSucceeds(getDoc(doc(modDb(), 'communityPosts', post.id)));
    await moderateCommunityPost(
      modDb(),
      MOD,
      post.id,
      'approve',
      'Reviewed and safe',
    );
    await assertSucceeds(getDoc(doc(guestDb(), 'communityPosts', post.id)));

    const logs = await getDocs(
      query(
        collection(modDb(), 'moderationLogs'),
        where('actorUid', '==', MOD.uid),
        where('targetId', '==', post.id),
      ),
    );
    expect(logs.size).toBe(1);
    expect(logs.docs[0].data()).toMatchObject({
      actorRole: 'moderator',
      action: 'approve',
      previousStatus: 'pending',
      nextStatus: 'approved',
    });

    await seedModerator(MOD2_UID, MOD2_EMAIL);
    await assertFails(
      getDoc(
        doc(modDb(MOD2_UID, MOD2_EMAIL), 'moderationLogs', logs.docs[0].id),
      ),
    );

    await moderateCommunityPost(
      adminDb(),
      ADMIN,
      post.id,
      'hide',
      'Admin hide',
    );
    await assertFails(getDoc(doc(guestDb(), 'communityPosts', post.id)));

    await expect(
      moderateCommunityPost(memberDb(), MEMBER, post.id, 'hide', 'no'),
    ).rejects.toThrow();
  });

  it('moderates pending comments', async () => {
    await seedModerator();
    const post = await createCommunityPost(memberDb(), MEMBER, CALM_POST);
    const comment = await createCommunityComment(memberDb(), MEMBER, post.id, {
      body: 'ami morte chai right now',
      authorHandle: 'CalmPeer',
    });
    expect(comment.held).toBe(true);

    await moderateCommunityComment(
      modDb(),
      MOD,
      post.id,
      comment.id,
      'approve',
      'Safe after review',
    );
    await assertSucceeds(
      getDoc(doc(guestDb(), 'communityPosts', post.id, 'comments', comment.id)),
    );
  });
});

describe('community doctor badges', () => {
  it('lets the owner admin verify and revoke a badge with an audit log', async () => {
    const admin = adminDb();
    await upsertCommunityDoctorBadge(admin, ADMIN, {
      uid: 'doctor-2',
      displayName: 'Dr. B',
      specialty: 'General practice',
      registryLabel: 'BMDC-2',
      status: 'verified',
      expiresAt: new Date(Date.now() + 365 * 86_400_000),
      auditNote: 'Checked offline',
    });
    const badge = await getDoc(doc(guestDb(), 'doctorBadges', 'doctor-2'));
    expect(badge.data()).toMatchObject({
      status: 'verified',
      verifiedByUid: ADMIN_UID,
    });

    const logs = await getDocs(
      query(
        collection(admin, 'moderationLogs'),
        where('targetId', '==', 'doctor-2'),
      ),
    );
    expect(logs.size).toBe(1);
    expect(logs.docs[0].data()).toMatchObject({
      actorRole: 'admin',
      action: 'verify-doctor',
      targetType: 'doctor-badge',
    });

    await upsertCommunityDoctorBadge(admin, ADMIN, {
      uid: 'doctor-2',
      displayName: 'Dr. B',
      specialty: 'General practice',
      registryLabel: 'BMDC-2',
      status: 'revoked',
      expiresAt: new Date(Date.now() + 365 * 86_400_000),
      auditNote: 'Revoked',
    });
    const revoked = await getDoc(doc(guestDb(), 'doctorBadges', 'doctor-2'));
    expect(revoked.data()?.status).toBe('revoked');

    await expect(
      upsertCommunityDoctorBadge(modDb(), MOD, {
        uid: 'doctor-3',
        displayName: 'Dr. C',
        specialty: 'GP',
        registryLabel: 'BMDC-3',
        status: 'verified',
        expiresAt: new Date(Date.now() + 365 * 86_400_000),
        auditNote: 'no',
      }),
    ).rejects.toThrow();
  });
});

describe('community deletes', () => {
  it('hard delete is moderator/admin-only and always audited', async () => {
    await seedModerator();
    const post = await createCommunityPost(memberDb(), MEMBER, CALM_POST);
    // Author and other members cannot hard-delete live content.
    await expect(
      deleteCommunityPost(memberDb(), MEMBER, post.id),
    ).rejects.toThrow();
    await expect(
      deleteCommunityPost(memberDb('member-2'), OTHER, post.id),
    ).rejects.toThrow();
    // Even a moderator cannot delete without the paired log doc.
    await assertFails(deleteDoc(doc(modDb(), 'communityPosts', post.id)));
    // Moderator delete via the API writes the deterministic log.
    await deleteCommunityPost(modDb(), MOD, post.id, 'spam cleanup');
    await assertFails(getDoc(doc(guestDb(), 'communityPosts', post.id)));
    const log = await getDoc(
      doc(adminDb(), 'moderationLogs', `delete_post_${post.id}_${MOD_UID}`),
    );
    expect(log.data()).toMatchObject({
      actorUid: MOD_UID,
      action: 'delete',
      targetType: 'post',
      targetId: post.id,
      nextStatus: 'deleted',
      reason: 'spam cleanup',
    });

    await resetRateLimits(MEMBER.uid);
    const post2 = await createCommunityPost(memberDb(), MEMBER, CALM_POST);
    const comment = await createCommunityComment(memberDb(), MEMBER, post2.id, {
      body: 'A calm reply.',
      authorHandle: 'CalmPeer',
    });
    await expect(
      deleteCommunityComment(memberDb(), MEMBER, post2.id, comment.id),
    ).rejects.toThrow();
    await deleteCommunityComment(adminDb(), ADMIN, post2.id, comment.id);
    await assertFails(
      getDoc(
        doc(guestDb(), 'communityPosts', post2.id, 'comments', comment.id),
      ),
    );
    const commentLog = await getDoc(
      doc(
        adminDb(),
        'moderationLogs',
        `delete_comment_${comment.id}_${ADMIN_UID}`,
      ),
    );
    expect(commentLog.data()).toMatchObject({
      action: 'delete',
      targetType: 'comment',
      targetId: comment.id,
    });
  });
});

describe('community hardening', () => {
  it('enforces per-account post, comment and report cooldowns', async () => {
    const post = await createCommunityPost(memberDb(), MEMBER, CALM_POST);
    await expect(
      createCommunityPost(memberDb(), MEMBER, CALM_POST),
    ).rejects.toMatchObject({ code: 'rate-limited' });
    await resetRateLimits(MEMBER.uid);
    const post2 = await createCommunityPost(memberDb(), MEMBER, CALM_POST);
    expect(post2.id).not.toBe(post.id);

    const comment = await createCommunityComment(memberDb(), MEMBER, post2.id, {
      body: 'A calm reply.',
      authorHandle: 'CalmPeer',
    });
    await expect(
      createCommunityComment(memberDb(), MEMBER, post2.id, {
        body: 'Another calm reply.',
        authorHandle: 'CalmPeer',
      }),
    ).rejects.toMatchObject({ code: 'rate-limited' });
    await resetRateLimits(MEMBER.uid);
    const comment2 = await createCommunityComment(
      memberDb(),
      MEMBER,
      post2.id,
      {
        body: 'A third calm reply.',
        authorHandle: 'CalmPeer',
      },
    );
    expect(comment2.id).not.toBe(comment.id);

    const reporterDb = memberDb('member-2');
    const firstReport = await createCommunityReport(
      reporterDb,
      OTHER,
      'post',
      post2.id,
      post2.id,
      'spam',
      '',
    );
    expect(firstReport.duplicate).toBe(false);
    await expect(
      createCommunityReport(
        reporterDb,
        OTHER,
        'post',
        post.id,
        post.id,
        'spam',
        '',
      ),
    ).rejects.toMatchObject({ code: 'rate-limited' });
    await resetRateLimits(OTHER.uid);
    const secondReport = await createCommunityReport(
      reporterDb,
      OTHER,
      'post',
      post.id,
      post.id,
      'spam',
      '',
    );
    expect(secondReport.duplicate).toBe(false);
  });

  it('maintains the post comment count through create and delete', async () => {
    const post = await createCommunityPost(memberDb(), MEMBER, CALM_POST);
    let snap = await getDoc(doc(memberDb(), 'communityPosts', post.id));
    expect(snap.data()?.commentCount).toBe(0);
    const comment = await createCommunityComment(memberDb(), MEMBER, post.id, {
      body: 'A calm reply.',
      authorHandle: 'CalmPeer',
    });
    snap = await getDoc(doc(memberDb(), 'communityPosts', post.id));
    expect(snap.data()?.commentCount).toBe(1);
    expect(snap.data()?.lastCommentId).toBe(comment.id);
    await seedModerator();
    await deleteCommunityComment(modDb(), MOD, post.id, comment.id);
    snap = await getDoc(doc(memberDb(), 'communityPosts', post.id));
    expect(snap.data()?.commentCount).toBe(0);
  });

  it('covers every post and comment moderation transition with audit logs', async () => {
    await seedModerator();
    const post = await createCommunityPost(memberDb(), MEMBER, CRISIS_POST);
    expect(post.held).toBe(true);
    await moderateCommunityPost(modDb(), MOD, post.id, 'approve', 'Reviewed');
    await moderateCommunityPost(modDb(), MOD, post.id, 'hide', 'Hide');
    await moderateCommunityPost(modDb(), MOD, post.id, 'approve', 'Restore');
    await moderateCommunityPost(modDb(), MOD, post.id, 'lock', 'Lock');
    await moderateCommunityPost(modDb(), MOD, post.id, 'unlock', 'Unlock');
    await moderateCommunityPost(modDb(), MOD, post.id, 'remove', 'Remove');
    await expect(
      moderateCommunityPost(modDb(), MOD, post.id, 'approve', 'No'),
    ).rejects.toThrow();
    await moderateCommunityPost(
      adminDb(),
      ADMIN,
      post.id,
      'approve',
      'Admin restore',
    );

    const comment = await createCommunityComment(memberDb(), MEMBER, post.id, {
      body: 'ami morte chai right now',
      authorHandle: 'CalmPeer',
    });
    expect(comment.held).toBe(true);
    await moderateCommunityComment(
      modDb(),
      MOD,
      post.id,
      comment.id,
      'approve',
      'Reviewed',
    );
    await moderateCommunityComment(
      modDb(),
      MOD,
      post.id,
      comment.id,
      'hide',
      'Hide',
    );
    await moderateCommunityComment(
      modDb(),
      MOD,
      post.id,
      comment.id,
      'approve',
      'Restore',
    );
    await moderateCommunityComment(
      modDb(),
      MOD,
      post.id,
      comment.id,
      'remove',
      'Remove',
    );
    await expect(
      moderateCommunityComment(
        modDb(),
        MOD,
        post.id,
        comment.id,
        'approve',
        'No',
      ),
    ).rejects.toThrow();
    await moderateCommunityComment(
      adminDb(),
      ADMIN,
      post.id,
      comment.id,
      'approve',
      'Admin restore',
    );

    const postLogs = await getDocs(
      query(
        collection(adminDb(), 'moderationLogs'),
        where('targetId', '==', post.id),
      ),
    );
    expect(postLogs.size).toBeGreaterThanOrEqual(7);
    const commentLogs = await getDocs(
      query(
        collection(adminDb(), 'moderationLogs'),
        where('targetId', '==', comment.id),
      ),
    );
    expect(commentLogs.size).toBeGreaterThanOrEqual(5);
  });
});

describe('community subscriptions', () => {
  it('streams approved posts to members and own pending posts to their author', async () => {
    const approved = await createCommunityPost(memberDb(), MEMBER, CALM_POST);
    await resetRateLimits(MEMBER.uid);
    const pending = await createCommunityPost(memberDb(), MEMBER, CRISIS_POST);

    const otherView = await waitFor<CommunityPost[]>(
      (cb) => subscribeCommunityPosts(memberDb('member-2'), OTHER, cb),
      (posts) => posts.some((post) => post.id === approved.id),
    );
    expect(otherView.some((post) => post.id === approved.id)).toBe(true);
    expect(otherView.some((post) => post.id === pending.id)).toBe(false);

    const ownView = await waitFor<CommunityPost[]>(
      (cb) => subscribeCommunityPosts(memberDb(), MEMBER, cb),
      (posts) => posts.some((post) => post.id === pending.id),
    );
    expect(ownView.some((post) => post.id === approved.id)).toBe(true);
  });

  it('streams comments, doctor badges, and moderator audit logs', async () => {
    const post = await createCommunityPost(memberDb(), MEMBER, CALM_POST);
    const comment = await createCommunityComment(
      memberDb('member-2'),
      OTHER,
      post.id,
      {
        body: 'Thanks for sharing.',
        authorHandle: 'OtherPeer',
      },
    );
    const comments = await waitFor<CommunityComment[]>(
      (cb) =>
        subscribeCommunityComments(memberDb('member-2'), OTHER, post.id, cb),
      (list) => list.some((item) => item.id === comment.id),
    );
    expect(comments).toHaveLength(1);

    await seedDoctorBadge();
    const badges = await waitFor<Record<string, DoctorVerification>>(
      (cb) => subscribeDoctorBadges(guestDb(), cb),
      (map) => Boolean(map[DOC_UID]),
    );
    expect(badges[DOC_UID].status).toBe('verified');

    await seedModerator();
    await resetRateLimits(MEMBER.uid);
    const pending = await createCommunityPost(memberDb(), MEMBER, CRISIS_POST);
    await moderateCommunityPost(modDb(), MOD, pending.id, 'approve', 'ok');
    const logs = await waitFor<ModerationActionLog[]>(
      (cb) => subscribeModerationLogs(modDb(), MOD, cb),
      (list) => list.some((log) => log.targetId === pending.id),
    );
    expect(logs.find((log) => log.targetId === pending.id)?.action).toBe(
      'approve',
    );
  });
});

describe('community slice C client APIs', () => {
  it('admin settings pause posting and pre-moderate; banner is guest-readable', async () => {
    await seedModerator();
    await updateCommunitySettings(adminDb(), ADMIN, {
      postingPaused: true,
      preModeration: false,
      autoHideThreshold: 3,
    });
    expect(await fetchPublicCommunitySettings(guestDb())).toMatchObject({
      postingPaused: true,
    });
    await expect(
      createCommunityPost(memberDb(), MEMBER, CALM_POST),
    ).rejects.toMatchObject({
      code: 'posting-paused',
    });
    const modPost = await createCommunityPost(modDb(), MOD, CALM_POST);
    expect(modPost.held).toBe(false);
    await expect(
      updateCommunitySettings(modDb(), MOD, {
        postingPaused: false,
        preModeration: false,
        autoHideThreshold: 3,
      }),
    ).rejects.toThrow();
    await updateCommunitySettings(adminDb(), ADMIN, {
      postingPaused: false,
      preModeration: true,
      autoHideThreshold: 3,
    });
    const queued = await createCommunityPost(memberDb(), MEMBER, CALM_POST);
    expect(queued.preModerated).toBe(true);
    expect(queued.held).toBe(false);
    await assertFails(getDoc(doc(guestDb(), 'communityPosts', queued.id)));
    await assertSucceeds(getDoc(doc(modDb(), 'communityPosts', queued.id)));
  });

  it('restriction blocks writes, appeal approval revokes it', async () => {
    await setCommunityRestriction(adminDb(), ADMIN, {
      uid: MEMBER.uid,
      kind: 'banned',
      reason: 'repeated spam',
      expiresAt: 0,
    });
    expect(await fetchMyRestriction(memberDb(), MEMBER)).toMatchObject({
      kind: 'banned',
      status: 'active',
    });
    await expect(
      createCommunityPost(memberDb(), MEMBER, CALM_POST),
    ).rejects.toMatchObject({
      code: 'banned',
    });
    await expect(
      setCommunityRestriction(modDb(), MOD, {
        uid: OTHER.uid,
        kind: 'muted',
        reason: 'x',
        expiresAt: 0,
      }),
    ).rejects.toThrow();
    await submitCommunityAppeal(
      memberDb(),
      MEMBER,
      'banned',
      'Please review, I will follow the rules now.',
    );
    await reviewCommunityAppeal(adminDb(), ADMIN, MEMBER.uid, 'approved', 'ok');
    expect(await fetchMyRestriction(memberDb(), MEMBER)).toMatchObject({
      status: 'revoked',
    });
    const post = await createCommunityPost(memberDb(), MEMBER, CALM_POST);
    expect(post.id).toBeTruthy();
    await setCommunityRestriction(adminDb(), ADMIN, {
      uid: OTHER.uid,
      kind: 'muted',
      reason: 'spam',
      expiresAt: 0,
    });
    await revokeCommunityRestriction(adminDb(), ADMIN, OTHER.uid, 'served');
    expect(await fetchMyRestriction(memberDb('member-2'), OTHER)).toMatchObject(
      {
        status: 'revoked',
      },
    );
  });

  it('doctor request approval grants the badge; moderator cannot review', async () => {
    await seedModerator();
    await submitDoctorVerificationRequest(memberDb(), MEMBER, {
      displayName: 'Dr. Member',
      specialty: 'Psychiatry',
      registryLabel: 'BMDC-42',
      note: 'Registry details shared offline.',
    });
    await expect(
      reviewDoctorVerificationRequest(
        modDb(),
        MOD,
        MEMBER.uid,
        'approved',
        '',
        {
          displayName: 'Dr. Member',
          specialty: 'Psychiatry',
          registryLabel: 'BMDC-42',
          expiresAt: FUTURE,
          auditNote: 'checked',
        },
      ),
    ).rejects.toThrow();
    await reviewDoctorVerificationRequest(
      adminDb(),
      ADMIN,
      MEMBER.uid,
      'approved',
      'ok',
      {
        displayName: 'Dr. Member',
        specialty: 'Psychiatry',
        registryLabel: 'BMDC-42',
        expiresAt: FUTURE,
        auditNote: 'checked',
      },
    );
    const badge = await getDoc(doc(guestDb(), 'doctorBadges', MEMBER.uid));
    expect(badge.data()).toMatchObject({ status: 'verified' });
    const request = await getDoc(
      doc(adminDb(), 'doctorVerificationRequests', MEMBER.uid),
    );
    expect(request.data()).toMatchObject({ status: 'approved' });
  });

  it('saves, author edits and pin work through the client APIs', async () => {
    await seedModerator();
    const post = await createCommunityPost(memberDb(), MEMBER, CALM_POST);
    const comment = await createCommunityComment(memberDb(), MEMBER, post.id, {
      body: 'A calm reply to edit later.',
      authorHandle: 'CalmPeer',
    });
    await saveCommunityPost(memberDb('member-2'), OTHER, post.id);
    const saves = await waitFor<CommunitySave[]>(
      (cb) => subscribeCommunitySaves(memberDb('member-2'), OTHER, cb),
      (list) => list.some((save) => save.postId === post.id),
    );
    expect(saves).toHaveLength(1);
    await unsaveCommunityPost(memberDb('member-2'), OTHER, post.id);
    await editCommunityPost(memberDb(), MEMBER, post.id, {
      topic: 'coping',
      title: 'Evening walk helped, edited',
      body: 'Walking slowly for ten minutes after tea eased my restlessness.',
    });
    await editCommunityComment(
      memberDb(),
      MEMBER,
      post.id,
      comment.id,
      'Edited calm reply.',
    );
    const edited = await getDoc(doc(guestDb(), 'communityPosts', post.id));
    expect(edited.data()).toMatchObject({
      title: 'Evening walk helped, edited',
    });
    expect(Number(edited.data()?.editedAt)).toBeGreaterThan(0);
    await expect(
      editCommunityPost(memberDb('member-2'), OTHER, post.id, {
        topic: 'coping',
        title: 'Hijack attempt title',
        body: 'Hijack attempt body with enough length.',
      }),
    ).rejects.toThrow();
    await moderateCommunityPost(modDb(), MOD, post.id, 'pin', 'Helpful thread');
    const pinned = await getDoc(doc(guestDb(), 'communityPosts', post.id));
    expect(pinned.data()).toMatchObject({ pinned: true });
    await moderateCommunityPost(modDb(), MOD, post.id, 'unpin', 'Done');
    const unpinned = await getDoc(doc(guestDb(), 'communityPosts', post.id));
    expect(unpinned.data()).toMatchObject({ pinned: false, pinnedAt: 0 });
  });

  it('distinct reports count up, triage stamps, and threshold auto-hides', async () => {
    await seedModerator();
    const post = await createCommunityPost(memberDb(), MEMBER, CALM_POST);
    const reporters: CommunityViewer[] = [
      OTHER,
      { uid: 'member-3', role: 'member', canWrite: true },
      { uid: 'member-4', role: 'member', canWrite: true },
    ];
    for (const reporter of reporters) {
      const result = await createCommunityReport(
        memberDb(reporter.uid),
        reporter,
        'post',
        post.id,
        post.id,
        'spam',
        'spam',
      );
      expect(result.duplicate).toBe(false);
    }
    // Third distinct report reached the default threshold: auto-hidden.
    await assertFails(getDoc(doc(guestDb(), 'communityPosts', post.id)));
    const hidden = await getDoc(doc(modDb(), 'communityPosts', post.id));
    expect(hidden.data()).toMatchObject({ status: 'hidden', reportCount: 3 });
    const reportId = `post_${post.id}_${OTHER.uid}`;
    await triageCommunityReport(modDb(), MOD, reportId, 'triaged', 'looking');
    const triaged = await getDoc(doc(modDb(), 'communityReports', reportId));
    expect(triaged.data()).toMatchObject({
      status: 'triaged',
      triagedBy: MOD.uid,
      resolutionNote: 'looking',
    });
    await triageCommunityReport(
      modDb(),
      MOD,
      reportId,
      'dismissed',
      'not spam',
    );
    const dismissed = await getDoc(doc(modDb(), 'communityReports', reportId));
    expect(dismissed.data()?.status).toBe('dismissed');
  });

  it('moderation queue streams pending, crisis-hold and reported items to mods', async () => {
    await seedModerator();
    const crisis = await createCommunityPost(memberDb(), MEMBER, CRISIS_POST);
    const calm = await createCommunityPost(
      memberDb('member-2'),
      OTHER,
      CALM_POST,
    );
    await createCommunityReport(
      memberDb(),
      MEMBER,
      'post',
      calm.id,
      calm.id,
      'spam',
      'spam',
    );
    const queue = await waitFor<ModerationQueue>(
      (cb) => subscribeModerationQueue(modDb(), MOD, cb),
      (next) =>
        next.crisisHoldPosts.some((post) => post.id === crisis.id) &&
        next.reportedPosts.some((post) => post.id === calm.id) &&
        next.openReports.length >= 2,
    );
    expect(queue.pendingPosts.some((post) => post.id === crisis.id)).toBe(true);
    expect(
      queue.reportedPosts.find((post) => post.id === calm.id)?.reportCount,
    ).toBe(1);
  });
});

describe('community integration wiring (CW, threading, notes)', () => {
  it('persists contentWarning on create/edit and denies smuggled fields', async () => {
    const post = await createCommunityPost(memberDb(), MEMBER, {
      ...CALM_POST,
      contentWarning: 'Panic attack details',
    });
    expect(post.contentWarning).toBe('Panic attack details');
    let snap = await getDoc(doc(guestDb(), 'communityPosts', post.id));
    expect(snap.data()?.contentWarning).toBe('Panic attack details');

    await editCommunityPost(memberDb(), MEMBER, post.id, {
      topic: 'coping',
      title: CALM_POST.title,
      body: CALM_POST.body,
      contentWarning: 'Hospital visit',
    });
    snap = await getDoc(doc(guestDb(), 'communityPosts', post.id));
    expect(snap.data()?.contentWarning).toBe('Hospital visit');

    await editCommunityPost(memberDb(), MEMBER, post.id, {
      topic: 'coping',
      title: CALM_POST.title,
      body: CALM_POST.body,
      contentWarning: null,
    });
    snap = await getDoc(doc(guestDb(), 'communityPosts', post.id));
    expect(snap.data()?.contentWarning).toBeNull();

    // Over-long warning and unknown-field smuggling are denied by rules.
    await assertFails(
      updateDoc(doc(memberDb(), 'communityPosts', post.id), {
        contentWarning: 'x'.repeat(121),
        editedAt: Date.now(),
        updatedAt: Date.now(),
      }),
    );
    await assertFails(
      updateDoc(doc(memberDb(), 'communityPosts', post.id), {
        contentWarning: 'ok',
        pinned: true,
        editedAt: Date.now(),
        updatedAt: Date.now(),
      }),
    );
  });

  it('persists parentCommentId, rejects unknown parents, keeps it immutable', async () => {
    const post = await createCommunityPost(memberDb(), MEMBER, CALM_POST);
    const parent = await createCommunityComment(memberDb(), MEMBER, post.id, {
      body: 'A calm parent reply.',
      authorHandle: 'CalmPeer',
    });
    await resetRateLimits(OTHER.uid);
    const reply = await createCommunityComment(
      memberDb('member-2'),
      OTHER,
      post.id,
      {
        body: 'A threaded reply here.',
        authorHandle: 'OtherPeer',
        parentCommentId: parent.id,
      },
    );
    expect(reply.parentCommentId).toBe(parent.id);
    const snap = await getDoc(
      doc(guestDb(), 'communityPosts', post.id, 'comments', reply.id),
    );
    expect(snap.data()?.parentCommentId).toBe(parent.id);

    await resetRateLimits(OTHER.uid);
    await expect(
      createCommunityComment(memberDb('member-2'), OTHER, post.id, {
        body: 'Reply to a missing parent.',
        authorHandle: 'OtherPeer',
        parentCommentId: 'does-not-exist',
      }),
    ).rejects.toThrow();

    // Author edit cannot move the reply to another parent.
    await assertFails(
      updateDoc(
        doc(
          memberDb('member-2'),
          'communityPosts',
          post.id,
          'comments',
          reply.id,
        ),
        {
          body: 'Edited threaded reply.',
          safetyFlags: [],
          editedAt: Date.now(),
          parentCommentId: null,
        },
      ),
    );
  });

  it('moderator notes are mod/admin-only, actor-stamped and append-only', async () => {
    await seedModerator();
    const post = await createCommunityPost(memberDb(), MEMBER, CALM_POST);
    const note = await addModerationNote(modDb(), MOD, {
      targetType: 'post',
      targetId: post.id,
      postId: post.id,
      body: 'Watch this thread tonight.',
    });
    expect(note.authorUid).toBe(MOD_UID);
    expect(note.authorRole).toBe('moderator');

    const notes = await waitFor<ModerationNote[]>(
      (cb) => subscribeModerationNotes(modDb(), MOD, cb),
      (list) => list.some((n) => n.id === note.id),
    );
    expect(notes).toHaveLength(1);

    // Members cannot read or create notes; nobody updates/deletes them.
    await assertFails(getDoc(doc(memberDb(), 'moderationNotes', note.id)));
    await assertFails(
      setDoc(doc(memberDb(), 'moderationNotes', 'member-note'), {
        targetType: 'post',
        targetId: post.id,
        postId: post.id,
        authorUid: MEMBER.uid,
        authorRole: 'moderator',
        body: 'forged',
        createdAt: Date.now(),
      }),
    );
    await assertFails(
      updateDoc(doc(modDb(), 'moderationNotes', note.id), { body: 'edited' }),
    );
    await assertFails(deleteDoc(doc(adminDb(), 'moderationNotes', note.id)));
    // Actor stamp cannot be forged by a moderator either.
    await assertFails(
      setDoc(doc(modDb(), 'moderationNotes', 'forged-note'), {
        targetType: 'post',
        targetId: post.id,
        postId: post.id,
        authorUid: ADMIN_UID,
        authorRole: 'admin',
        body: 'forged',
        createdAt: Date.now(),
      }),
    );
  });
});
