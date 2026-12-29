import { Timestamp } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import {
  buildModerationLog,
  mapCommentDoc,
  mapDoctorBadgeDoc,
  mapLogDoc,
  mapPostDoc,
  mapReportDoc,
  normalizeHandle,
  planCommentWrite,
  planModerationUpdate,
  planPostWrite,
  planReportWrite,
  planVoteWrite,
  type CommunityViewer,
} from './communityFirestore';

const MEMBER: CommunityViewer = { uid: 'u1', role: 'member', canWrite: true };
const DOCTOR: CommunityViewer = {
  uid: 'doc1',
  role: 'verified_doctor',
  canWrite: true,
  isVerifiedDoctor: true,
};
const ADMIN: CommunityViewer = { uid: 'admin', role: 'admin', canWrite: true };

const CALM_POST = {
  topic: 'coping' as const,
  title: 'Evening walk helped calm my pulse',
  body: 'Walking slowly for ten minutes after tea eased my restlessness.',
  authorHandle: 'CalmPeer',
};

describe('community Firestore mappers', () => {
  it('maps a post with the viewer vote and server aggregates', () => {
    const post = mapPostDoc(
      'p1',
      {
        authorUid: 'u2',
        authorHandle: 'Peer',
        authorRoleSnapshot: 'member',
        topic: 'coping',
        title: 'Title',
        body: 'Body',
        status: 'approved',
        locked: true,
        safetyFlags: ['crisis', 'pii-phone'],
        voteScore: 3,
        upvotes: 4,
        downvotes: 1,
        commentCount: 2,
        createdAt: 100,
        updatedAt: 200,
      },
      'u1',
      1,
    );
    expect(post.authorId).toBe('u2');
    expect(post.authorRole).toBe('member');
    expect(post.votes).toEqual({ u1: 1 });
    expect(post.upvotes).toBe(4);
    expect(post.downvotes).toBe(1);
    expect(post.score).toBe(3);
    expect(post.locked).toBe(true);
    expect(post.safetyFlags).toEqual(['crisis', 'pii-phone']);
  });

  it('maps comments, reports, logs, and doctor badges', () => {
    const comment = mapCommentDoc(
      'c1',
      'p1',
      {
        authorUid: 'doc1',
        authorHandle: 'Dr. A',
        authorRoleSnapshot: 'verified_doctor',
        body: 'Hello',
        status: 'approved',
        safetyFlags: [],
        voteScore: -1,
        upvotes: 0,
        downvotes: 1,
        createdAt: 10,
      },
      'u1',
      -1,
    );
    expect(comment.authorRole).toBe('verified_doctor');
    expect(comment.votes).toEqual({ u1: -1 });

    expect(
      mapReportDoc('r1', {
        targetType: 'comment',
        targetId: 'c1',
        postId: 'p1',
        reporterUid: 'u1',
        reason: 'spam',
        note: 'n',
        status: 'resolved',
        createdAt: 5,
      }),
    ).toMatchObject({ targetType: 'comment', status: 'resolved', reporterId: 'u1' });

    expect(
      mapLogDoc('l1', {
        actorUid: 'admin',
        actorRole: 'admin',
        targetType: 'doctor-badge',
        targetId: 'doc1',
        action: 'verify-doctor',
        previousStatus: 'unverified',
        nextStatus: 'verified',
        reason: 'ok',
        createdAt: 1,
      }),
    ).toMatchObject({ actorRole: 'admin', targetType: 'doctor-badge' });

    const badge = mapDoctorBadgeDoc('doc1', {
      displayName: 'Dr. A',
      specialty: 'Psychiatry',
      registryLabel: 'BMDC-1',
      status: 'verified',
      verifiedAt: Timestamp.fromMillis(0),
      expiresAt: Timestamp.fromMillis(Date.UTC(2100, 0, 1)),
      verifiedByUid: 'admin',
      auditNote: 'ok',
    });
    expect(badge.specialty).toEqual({ en: 'Psychiatry', bn: 'Psychiatry' });
    expect(badge.status).toBe('verified');
    expect(badge.verifiedAt).toBe('1970-01-01');
    expect(badge.expiresAt).toBe('2100-01-01');
    expect(badge.isDemoSample).toBe(false);
  });
});

describe('community write planners', () => {
  it('publishes calm member posts and tags verified doctors', () => {
    const member = planPostWrite(MEMBER, CALM_POST, 'p1', 1000);
    expect(member.held).toBe(false);
    expect(member.report).toBeNull();
    expect(member.data).toMatchObject({
      authorUid: 'u1',
      authorHandle: 'CalmPeer',
      authorRoleSnapshot: 'member',
      status: 'approved',
      locked: false,
      voteScore: 0,
      upvotes: 0,
      downvotes: 0,
      commentCount: 0,
      createdAt: 1000,
      updatedAt: 1000,
    });
    expect(member.data.doctorBadgeId).toBeUndefined();

    const doctor = planPostWrite(DOCTOR, CALM_POST, 'p2', 1000);
    expect(doctor.data.authorRoleSnapshot).toBe('verified_doctor');
    expect(doctor.data.doctorBadgeId).toBe('doc1');
  });

  it('holds crisis posts and creates the matching report in the same plan', () => {
    const crisis = planPostWrite(
      MEMBER,
      {
        ...CALM_POST,
        title: 'ami morte chai right now',
        body: 'I cannot keep going and want to die tonight.',
      },
      'p3',
      1000,
    );
    expect(crisis.held).toBe(true);
    expect(crisis.data.status).toBe('pending');
    expect(crisis.report).toMatchObject({
      targetType: 'post',
      targetId: 'p3',
      postId: 'p3',
      reporterUid: 'u1',
      reason: 'crisis-risk',
      status: 'open',
      createdAt: 1000,
    });
  });

  it('holds crisis comments with a comment report', () => {
    const plan = planCommentWrite(
      MEMBER,
      { body: 'ami morte chai right now', authorHandle: 'CalmPeer' },
      'p1',
      'c1',
      1000,
    );
    expect(plan.held).toBe(true);
    expect(plan.data.status).toBe('pending');
    expect(plan.report).toMatchObject({
      targetType: 'comment',
      targetId: 'c1',
      postId: 'p1',
      reason: 'crisis-risk',
    });
  });

  it('toggles votes by deleting the same value and writing the new value', () => {
    expect(planVoteWrite(MEMBER, 'post', 'p1', 'p1', 1, 1, 1000)).toEqual({
      remove: true,
    });
    expect(planVoteWrite(MEMBER, 'post', 'p1', 'p1', -1, undefined, 1000)).toEqual({
      remove: false,
      data: {
        targetType: 'post',
        targetId: 'p1',
        postId: 'p1',
        uid: 'u1',
        value: -1,
        updatedAt: 1000,
      },
    });
  });

  it('builds one-way moderation transitions and actor-bound logs', () => {
    expect(planModerationUpdate('approve', 'pending', false)).toMatchObject({
      previousStatus: 'pending',
      nextStatus: 'approved',
      status: 'approved',
    });
    expect(planModerationUpdate('hide', 'approved', false)).toMatchObject({
      status: 'hidden',
    });
    expect(planModerationUpdate('remove', 'hidden', false)).toMatchObject({
      status: 'removed',
    });
    expect(planModerationUpdate('lock', 'approved', false)).toEqual({
      previousStatus: 'false',
      nextStatus: 'true',
      locked: true,
    });
    expect(planModerationUpdate('unlock', 'approved', true)).toEqual({
      previousStatus: 'true',
      nextStatus: 'false',
      locked: false,
    });

    expect(
      buildModerationLog(
        ADMIN,
        'post',
        'p1',
        'hide',
        'approved',
        'hidden',
        'reason',
        1000,
      ),
    ).toMatchObject({
      actorUid: 'admin',
      actorRole: 'admin',
      targetType: 'post',
      action: 'hide',
      reason: 'reason',
    });
  });

  it('builds deduplicated reports and safe pseudonyms', () => {
    expect(
      planReportWrite(MEMBER, 'post', 'p1', 'p1', 'spam', 'note', 1000),
    ).toMatchObject({
      reporterUid: 'u1',
      reason: 'spam',
      status: 'open',
    });
    expect(normalizeHandle('  Calm@Peer  ', 'u1')).toBe('CalmPeer');
    expect(normalizeHandle('a', 'abc123')).toBe('Peer-abc123');
  });
});
