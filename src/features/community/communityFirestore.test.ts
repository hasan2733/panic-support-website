import { Timestamp } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import {
  CommunityWriteError,
  assertRateLimit,
  buildModerationLog,
  canVoteOnTarget,
  categorizeModerationQueue,
  isRestrictionActive,
  mapAppealDoc,
  mapCommunityPostDoc,
  mapCommunityReportDoc,
  mapCommunitySettingsDoc,
  mapDoctorVerificationRequestDoc,
  mapPublicCommunitySettingsDoc,
  mapRestrictionDoc,
  mapSaveDoc,
  planAppealWrite,
  planCommentEdit,
  planCommunitySettingsWrite,
  planDoctorVerificationRequestWrite,
  planPostEdit,
  planReportTriageWrite,
  planRestrictionWrite,
  planSaveWrite,
  mapCommentDoc,
  mapDoctorBadgeDoc,
  mapLogDoc,
  mapModerationNoteDoc,
  mapPostDoc,
  mapRateLimitDoc,
  mapReportDoc,
  normalizeHandle,
  planCommentWrite,
  planModerationNoteWrite,
  planModerationUpdate,
  planPostWrite,
  planRateLimitUpdate,
  planReportWrite,
  planVoteCounterUpdate,
  planVoteWrite,
  rateLimitRemainingMs,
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
    ).toMatchObject({
      targetType: 'comment',
      status: 'resolved',
      reporterId: 'u1',
    });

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
    expect(
      planVoteWrite(MEMBER, 'post', 'p1', 'p1', -1, undefined, 1000),
    ).toEqual({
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

describe('community counter planners', () => {
  it('moves upvotes, downvotes and score by the exact vote delta', () => {
    expect(
      planVoteCounterUpdate({ upvotes: 0, downvotes: 0, voteScore: 0 }, 0, 1),
    ).toEqual({ upvotes: 1, downvotes: 0, voteScore: 1 });
    expect(
      planVoteCounterUpdate({ upvotes: 1, downvotes: 0, voteScore: 1 }, 1, -1),
    ).toEqual({ upvotes: 0, downvotes: 1, voteScore: -1 });
    expect(
      planVoteCounterUpdate({ upvotes: 0, downvotes: 1, voteScore: -1 }, -1, 0),
    ).toEqual({ upvotes: 0, downvotes: 0, voteScore: 0 });
    expect(
      planVoteCounterUpdate({ upvotes: 2, downvotes: 1, voteScore: 1 }, 1, 1),
    ).toEqual({ upvotes: 2, downvotes: 1, voteScore: 1 });
  });
});

describe('community rate-limit planners', () => {
  const now = 1_000_000;

  it('records only the timestamp for the write being performed', () => {
    expect(planRateLimitUpdate(null, 'post', now)).toEqual({
      lastPostAt: now,
      lastCommentAt: 0,
      lastReportAt: 0,
    });
    expect(
      planRateLimitUpdate(
        { lastPostAt: 500, lastCommentAt: 600, lastReportAt: 700 },
        'comment',
        now,
      ),
    ).toEqual({ lastPostAt: 500, lastCommentAt: now, lastReportAt: 700 });
    expect(
      planRateLimitUpdate(
        { lastPostAt: 500, lastCommentAt: 600, lastReportAt: 700 },
        'post',
        now,
        true,
      ),
    ).toEqual({ lastPostAt: now, lastCommentAt: 600, lastReportAt: now });
  });

  it('reports the remaining cooldown for each write kind', () => {
    const state = {
      lastPostAt: now - 30_000,
      lastCommentAt: now - 5_000,
      lastReportAt: now - 10_000,
    };
    expect(rateLimitRemainingMs(null, 'post', now)).toBe(0);
    expect(rateLimitRemainingMs(state, 'post', now)).toBe(30_000);
    expect(rateLimitRemainingMs(state, 'comment', now)).toBe(10_000);
    expect(rateLimitRemainingMs(state, 'report', now)).toBe(20_000);
    expect(
      rateLimitRemainingMs(
        { lastPostAt: now - 60_000, lastCommentAt: 0, lastReportAt: 0 },
        'post',
        now,
      ),
    ).toBe(0);
  });

  it('throws a typed, friendly rate-limit error', () => {
    const state = {
      lastPostAt: now - 1_000,
      lastCommentAt: 0,
      lastReportAt: 0,
    };
    expect(() => assertRateLimit(state, 'post', now)).toThrow(
      CommunityWriteError,
    );
    try {
      assertRateLimit(state, 'post', now);
    } catch (err) {
      expect(err).toMatchObject({
        code: 'rate-limited',
        retryAfterMs: 59_000,
      });
    }
  });

  it('maps persisted rate-limit documents safely', () => {
    expect(
      mapRateLimitDoc({ lastPostAt: 10, lastCommentAt: 20, lastReportAt: 30 }),
    ).toEqual({ lastPostAt: 10, lastCommentAt: 20, lastReportAt: 30 });
    expect(mapRateLimitDoc({ lastPostAt: 'bad' })).toEqual({
      lastPostAt: 0,
      lastCommentAt: 0,
      lastReportAt: 0,
    });
  });
});

describe('slice C settings/restrictions/appeals/doctor-request planners', () => {
  it('defaults settings and clamps the auto-hide threshold', () => {
    expect(mapCommunitySettingsDoc(null)).toMatchObject({
      postingPaused: false,
      preModeration: false,
      autoHideThreshold: 3,
    });
    expect(
      mapCommunitySettingsDoc({ autoHideThreshold: 99 }).autoHideThreshold,
    ).toBe(20);
    expect(mapPublicCommunitySettingsDoc({ postingPaused: true })).toEqual({
      postingPaused: true,
      preModeration: false,
      updatedAt: 0,
    });
    const plan = planCommunitySettingsWrite(
      ADMIN,
      { postingPaused: true, preModeration: true, autoHideThreshold: 5 },
      1000,
    );
    expect(plan.config).toMatchObject({
      autoHideThreshold: 5,
      updatedBy: 'admin',
    });
    // Threshold never leaks into the guest-readable banner doc.
    expect(plan.publicDoc).not.toHaveProperty('autoHideThreshold');
    expect(plan.publicDoc).toMatchObject({
      postingPaused: true,
      preModeration: true,
    });
  });

  it('pre-moderation queues calm member posts but not moderator posts', () => {
    const settings = {
      postingPaused: false,
      preModeration: true,
      updatedAt: 1,
    };
    const member = planPostWrite(MEMBER, CALM_POST, 'p1', 1000, settings);
    expect(member.data.status).toBe('pending');
    expect(member.preModerated).toBe(true);
    expect(member.held).toBe(false);
    expect(member.report).toBeNull();
    expect(member.data).toMatchObject({
      pinned: false,
      reportCount: 0,
      editedAt: 0,
    });
    const mod = planPostWrite(
      { uid: 'mod', role: 'moderator', canWrite: true },
      CALM_POST,
      'p2',
      1000,
      settings,
    );
    expect(mod.data.status).toBe('approved');
    const comment = planCommentWrite(
      MEMBER,
      { body: 'A calm reply here.', authorHandle: 'CalmPeer' },
      'p1',
      'c1',
      1000,
      settings,
    );
    expect(comment.data.status).toBe('pending');
    expect(comment.preModerated).toBe(true);
  });

  it('plans restrictions, appeals, doctor requests, saves and triage', () => {
    expect(
      planRestrictionWrite(
        ADMIN,
        { uid: 'u9', kind: 'muted', reason: 'spam', expiresAt: 0 },
        null,
        1000,
      ),
    ).toMatchObject({
      uid: 'u9',
      kind: 'muted',
      status: 'active',
      createdBy: 'admin',
    });
    const restriction = mapRestrictionDoc('u9', {
      kind: 'banned',
      status: 'active',
      reason: 'abuse',
      createdBy: 'admin',
      createdAt: 1,
      updatedAt: 2,
      expiresAt: 5000,
    });
    expect(isRestrictionActive(restriction, 4000)).toBe(true);
    expect(isRestrictionActive(restriction, 6000)).toBe(false);
    expect(isRestrictionActive(null, 0)).toBe(false);
    expect(
      planAppealWrite(MEMBER, 'muted', 'please review this', null, 1000),
    ).toMatchObject({
      uid: 'u1',
      status: 'pending',
      reviewedBy: '',
      reviewedAt: 0,
    });
    expect(mapAppealDoc('u1', { status: 'approved' }).status).toBe('approved');
    expect(
      planDoctorVerificationRequestWrite(
        MEMBER,
        {
          displayName: 'Dr. A',
          specialty: 'Psychiatry',
          registryLabel: 'BMDC-1',
          note: '',
        },
        null,
        1000,
      ),
    ).toMatchObject({ uid: 'u1', status: 'pending' });
    expect(mapDoctorVerificationRequestDoc('u1', {}).status).toBe('pending');
    expect(planSaveWrite(MEMBER, 'p1', 1000)).toEqual({
      uid: 'u1',
      postId: 'p1',
      createdAt: 1000,
    });
    expect(
      mapSaveDoc('u1_p1', { uid: 'u1', postId: 'p1', createdAt: 5 }).postId,
    ).toBe('p1');
    expect(planReportTriageWrite(ADMIN, 'triaged', 'looking', 1000)).toEqual({
      status: 'triaged',
      triagedBy: 'admin',
      triagedAt: 1000,
      resolutionNote: 'looking',
    });
    expect(
      mapCommunityReportDoc('r1', { status: 'dismissed', triagedBy: 'mod' }),
    ).toMatchObject({ status: 'dismissed', triagedBy: 'mod' });
  });

  it('plans author edits and flags hold edits', () => {
    const calm = planPostEdit(
      { ...CALM_POST, title: 'A calmer evening title' },
      2000,
    );
    expect(calm.held).toBe(false);
    expect(calm.data).toMatchObject({ editedAt: 2000, updatedAt: 2000 });
    expect(calm.data).not.toHaveProperty('status');
    const crisis = planCommentEdit('ami morte chai right now', 2000);
    expect(crisis.held).toBe(true);
    expect(crisis.flags).toContain('crisis');
  });

  it('blocks self and crisis votes in the client guard', () => {
    const target = {
      authorId: 'u2',
      status: 'approved' as const,
      safetyFlags: [],
    };
    expect(canVoteOnTarget(target, MEMBER)).toBe(true);
    expect(canVoteOnTarget({ ...target, authorId: 'u1' }, MEMBER)).toBe(false);
    expect(
      canVoteOnTarget({ ...target, safetyFlags: ['crisis'] }, MEMBER),
    ).toBe(false);
    expect(canVoteOnTarget({ ...target, status: 'pending' }, MEMBER)).toBe(
      false,
    );
  });

  it('categorizes the moderation queue', () => {
    const post = (id: string, raw: Record<string, unknown>) =>
      mapCommunityPostDoc(
        id,
        {
          authorUid: 'u2',
          authorHandle: 'Peer',
          authorRoleSnapshot: 'member',
          topic: 'coping',
          title: 'T',
          body: 'B',
          locked: false,
          voteScore: 0,
          upvotes: 0,
          downvotes: 0,
          commentCount: 0,
          createdAt: 1,
          updatedAt: 1,
          ...raw,
        },
        'mod',
      );
    const queue = categorizeModerationQueue(
      [
        post('p1', { status: 'pending', safetyFlags: ['crisis'] }),
        post('p2', { status: 'pending', safetyFlags: [] }),
        post('p3', { status: 'approved', safetyFlags: [], reportCount: 2 }),
        post('p4', { status: 'hidden', safetyFlags: [], reportCount: 5 }),
      ],
      [],
      [
        mapCommunityReportDoc('r1', { status: 'open' }),
        mapCommunityReportDoc('r2', { status: 'resolved' }),
      ],
    );
    expect(queue.pendingPosts.map((item) => item.id)).toEqual(['p1', 'p2']);
    expect(queue.crisisHoldPosts.map((item) => item.id)).toEqual(['p1']);
    expect(queue.reportedPosts.map((item) => item.id)).toEqual(['p4', 'p3']);
    expect(queue.openReports.map((item) => item.id)).toEqual(['r1']);
  });

  it('plans pin/unpin moderation transitions', () => {
    expect(planModerationUpdate('pin', 'approved', false, false)).toMatchObject(
      {
        pinned: true,
      },
    );
    expect(
      planModerationUpdate('unpin', 'approved', false, true),
    ).toMatchObject({
      pinned: false,
    });
  });
});

describe('integration wiring: content warnings, threading, crisis holds, notes', () => {
  it('persists a trimmed, capped content warning on create and edit', () => {
    const plan = planPostWrite(
      MEMBER,
      { ...CALM_POST, contentWarning: '  Panic attack details  ' },
      'p1',
      1000,
    );
    expect(plan.data.contentWarning).toBe('Panic attack details');
    expect(
      planPostWrite(MEMBER, { ...CALM_POST, contentWarning: '   ' }, 'p2', 1000)
        .data.contentWarning,
    ).toBeNull();
    expect(
      planPostWrite(MEMBER, CALM_POST, 'p3', 1000).data.contentWarning,
    ).toBeNull();
    const long = planPostWrite(
      MEMBER,
      { ...CALM_POST, contentWarning: 'x'.repeat(200) },
      'p4',
      1000,
    );
    expect(String(long.data.contentWarning)).toHaveLength(120);

    const edit = planPostEdit(
      { ...CALM_POST, contentWarning: ' Hospital visit ' },
      2000,
    );
    expect(edit.data.contentWarning).toBe('Hospital visit');
    expect(planPostEdit(CALM_POST, 2000).data.contentWarning).toBeNull();
  });

  it('maps contentWarning, pinned, lockedComments, editedAt, reportCount', () => {
    const post = mapPostDoc(
      'p1',
      {
        authorUid: 'u2',
        authorHandle: 'Peer',
        authorRoleSnapshot: 'member',
        topic: 'coping',
        title: 'T',
        body: 'B',
        contentWarning: 'Panic details',
        status: 'approved',
        locked: true,
        pinned: true,
        editedAt: 500,
        reportCount: 2,
        safetyFlags: [],
        createdAt: 100,
      },
      'u1',
    );
    expect(post.contentWarning).toBe('Panic details');
    expect(post.pinned).toBe(true);
    expect(post.locked).toBe(true);
    expect(post.lockedComments).toBe(true);
    expect(post.editedAt).toBe(500);
    expect(post.reportCount).toBe(2);
    const bare = mapPostDoc('p2', { status: 'approved' }, 'u1');
    expect(bare.contentWarning).toBeNull();
    expect(bare.pinned).toBe(false);
    expect(bare.editedAt).toBeNull();
    expect(bare.reportCount).toBe(0);
  });

  it('persists and maps parentCommentId for threaded replies', () => {
    const reply = planCommentWrite(
      MEMBER,
      {
        body: 'A calm reply here.',
        authorHandle: 'CalmPeer',
        parentCommentId: 'c-parent',
      },
      'p1',
      'c1',
      1000,
    );
    expect(reply.data.parentCommentId).toBe('c-parent');
    const top = planCommentWrite(
      MEMBER,
      { body: 'A calm reply here.', authorHandle: 'CalmPeer' },
      'p1',
      'c2',
      1000,
    );
    expect(top.data.parentCommentId).toBeNull();

    const mapped = mapCommentDoc(
      'c1',
      'p1',
      {
        authorUid: 'u2',
        body: 'hi',
        status: 'approved',
        parentCommentId: 'c-parent',
        editedAt: 700,
        reportCount: 1,
        safetyFlags: [],
        createdAt: 10,
      },
      'u1',
    );
    expect(mapped.parentCommentId).toBe('c-parent');
    expect(mapped.editedAt).toBe(700);
    expect(mapped.reportCount).toBe(1);
    expect(
      mapCommentDoc('c2', 'p1', { status: 'approved' }, 'u1').parentCommentId,
    ).toBeNull();
  });

  it('maps pending + crisis flag to crisis_hold in the client model only', () => {
    const crisisPost = mapPostDoc(
      'p1',
      { status: 'pending', safetyFlags: ['crisis'] },
      'mod',
    );
    expect(crisisPost.status).toBe('crisis_hold');
    expect(
      mapPostDoc('p2', { status: 'pending', safetyFlags: ['medical'] }, 'mod')
        .status,
    ).toBe('pending');
    expect(
      mapPostDoc('p3', { status: 'approved', safetyFlags: ['crisis'] }, 'mod')
        .status,
    ).toBe('approved');
    const crisisComment = mapCommentDoc(
      'c1',
      'p1',
      { status: 'pending', safetyFlags: ['crisis'] },
      'mod',
    );
    expect(crisisComment.status).toBe('crisis_hold');
  });

  it('queue categorisation counts crisis_hold items as pending + crisis', () => {
    const post = (id: string, raw: Record<string, unknown>) =>
      mapCommunityPostDoc(
        id,
        {
          authorUid: 'u2',
          authorHandle: 'Peer',
          topic: 'coping',
          title: 'T',
          body: 'B',
          locked: false,
          createdAt: 1,
          ...raw,
        },
        'mod',
      );
    const queue = categorizeModerationQueue(
      [
        post('p1', { status: 'pending', safetyFlags: ['crisis'] }),
        post('p2', { status: 'pending', safetyFlags: [] }),
        post('p3', {
          status: 'approved',
          safetyFlags: [],
          reportCount: 2,
        }),
      ],
      [],
      [],
    );
    expect(queue.pendingPosts.map((i) => i.id)).toEqual(['p1', 'p2']);
    expect(queue.crisisHoldPosts.map((i) => i.id)).toEqual(['p1']);
    expect(queue.reportedPosts.map((i) => i.id)).toEqual(['p3']);
  });

  it('edit plans report held + holdReason (crisis vs safety vs none)', () => {
    const crisis = planPostEdit(
      {
        topic: 'coping',
        title: 'ami morte chai right now',
        body: 'I cannot keep going and want to die tonight.',
      },
      2000,
    );
    expect(crisis.held).toBe(true);
    expect(crisis.holdReason).toBe('crisis');
    const calm = planCommentEdit('A calm edited reply.', 2000);
    expect(calm.held).toBe(false);
    expect(calm.holdReason).toBeNull();
  });

  it('plans and maps moderator notes with actor stamp', () => {
    const data = planModerationNoteWrite(
      { uid: 'mod1', role: 'moderator', canWrite: true },
      {
        targetType: 'comment',
        targetId: 'c1',
        postId: 'p1',
        body: '  watch this thread  ',
      },
      1000,
    );
    expect(data).toEqual({
      targetType: 'comment',
      targetId: 'c1',
      postId: 'p1',
      authorUid: 'mod1',
      authorRole: 'moderator',
      body: 'watch this thread',
      createdAt: 1000,
    });
    expect(mapModerationNoteDoc('n1', data)).toMatchObject({
      id: 'n1',
      authorUid: 'mod1',
      targetType: 'comment',
    });
  });

  it('maps widened moderation log target types', () => {
    for (const targetType of [
      'user',
      'settings',
      'report',
      'appeal',
      'doctor-request',
    ]) {
      expect(
        mapLogDoc('l1', {
          actorUid: 'admin',
          actorRole: 'admin',
          targetType,
          targetId: 'x',
          action: 'settings-update',
          createdAt: 1,
        }).targetType,
      ).toBe(targetType);
    }
    expect(mapLogDoc('l2', { targetType: 'bogus' }).targetType).toBe('post');
  });
});
