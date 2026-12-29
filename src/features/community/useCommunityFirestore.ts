/**
 * Live Community state for a signed-in viewer.
 *
 * Resolves the effective role from Auth (owner admin, moderator grant,
 * verifiedDoctor claim + active badge), then subscribes to the Firestore
 * collections the rules allow that role to read. Guests keep the local
 * prototype, so every subscription is skipped when there is no user.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { isAuthorizedAdmin } from '../../lib/admin';
import { resolveAdminRole } from '../../lib/adminSync';
import { db } from '../../lib/firestore';
import {
  createCommunityComment,
  createCommunityPost,
  createCommunityReport,
  deleteCommunityComment,
  deleteCommunityPost,
  editCommunityComment,
  editCommunityPost,
  isModeratorRole,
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
  subscribeCommunityAppeals,
  subscribeCommunityComments,
  subscribeCommunityPosts,
  subscribeCommunityReports,
  subscribeCommunityRestrictions,
  subscribeCommunitySaves,
  subscribeCommunitySettings,
  subscribeCommunityVotes,
  subscribeDoctorBadges,
  subscribeDoctorVerificationRequests,
  subscribeModerationLogs,
  subscribeModerationQueue,
  subscribeMyAppeal,
  subscribeMyDoctorVerificationRequest,
  subscribeMyRestriction,
  subscribePublicCommunitySettings,
  triageCommunityReport,
  unsaveCommunityPost,
  updateCommunitySettings,
  upsertCommunityDoctorBadge,
  type CommunityAppeal,
  type CommunityCommentAction,
  type CommunityModerationAction,
  type CommunityRestriction,
  type CommunitySave,
  type CommunitySettings,
  type CommunityTargetType,
  type CommunityViewer,
  type CreateCommentInput,
  type CreatePostInput,
  type DoctorBadgeInput,
  type DoctorVerificationRequest,
  type DoctorVerificationRequestInput,
  type EditPostInput,
  type ModerationQueue,
  type PublicCommunitySettings,
  type ReportTriageStatus,
  type RestrictionInput,
  type RestrictionKind,
} from './communityFirestore';
import type {
  CommunityComment,
  CommunityPost,
  CommunityRole,
  CommunityState,
  DoctorVerification,
  ModerationActionLog,
  ModerationReason,
  ModerationReport,
  VoteValue,
} from './communityTypes';

export type CommunityFirestoreError = 'role-check-failed' | 'stream-failed';

export interface CommunityFirestoreActions {
  createPost: (input: CreatePostInput) => Promise<{
    id: string;
    held: boolean;
    preModerated: boolean;
    flags: string[];
    hasPii: boolean;
    contentWarning?: string | null;
  }>;
  addComment: (
    postId: string,
    input: CreateCommentInput,
  ) => Promise<{
    id: string;
    held: boolean;
    preModerated: boolean;
    flags: string[];
    hasPii: boolean;
    parentCommentId?: string | null;
  }>;
  vote: (
    targetType: CommunityTargetType,
    postId: string,
    targetId: string,
    value: VoteValue,
    current: VoteValue | undefined,
  ) => Promise<void>;
  report: (
    targetType: CommunityTargetType,
    targetId: string,
    postId: string,
    reason: ModerationReason,
    note: string,
  ) => Promise<{ duplicate: boolean }>;
  moderatePost: (
    postId: string,
    action: CommunityModerationAction,
    reason: string,
  ) => Promise<void>;
  moderateComment: (
    postId: string,
    commentId: string,
    action: CommunityCommentAction,
    reason: string,
  ) => Promise<void>;
  resolveReport: (reportId: string) => Promise<void>;
  /** Moderator/admin-only audited hard delete (live mode). */
  deletePost: (postId: string, reason?: string) => Promise<void>;
  deleteComment: (
    postId: string,
    commentId: string,
    reason?: string,
  ) => Promise<void>;
  setDoctorBadge: (input: DoctorBadgeInput) => Promise<void>;
  // Slice C actions (optional in the type so existing mocks keep
  // compiling; the live hook always provides them).
  triageReport?: (
    reportId: string,
    status: Exclude<ReportTriageStatus, 'open'>,
    note?: string,
  ) => Promise<void>;
  editPost?: (
    postId: string,
    input: EditPostInput,
  ) => Promise<{
    flags: string[];
    hasPii: boolean;
    held: boolean;
    holdReason: 'crisis' | 'safety' | null;
  }>;
  editComment?: (
    postId: string,
    commentId: string,
    body: string,
  ) => Promise<{
    flags: string[];
    hasPii: boolean;
    held: boolean;
    holdReason: 'crisis' | 'safety' | null;
  }>;
  savePost?: (postId: string) => Promise<void>;
  unsavePost?: (postId: string) => Promise<void>;
  updateSettings?: (
    settings: Omit<CommunitySettings, 'updatedAt' | 'updatedBy'>,
  ) => Promise<void>;
  setRestriction?: (input: RestrictionInput) => Promise<void>;
  revokeRestriction?: (uid: string, reason?: string) => Promise<void>;
  submitAppeal?: (
    kind: RestrictionKind | 'none',
    message: string,
  ) => Promise<void>;
  reviewAppeal?: (
    uid: string,
    decision: 'approved' | 'rejected',
    note?: string,
  ) => Promise<void>;
  submitDoctorRequest?: (
    input: DoctorVerificationRequestInput,
  ) => Promise<void>;
  reviewDoctorRequest?: (
    uid: string,
    decision: 'approved' | 'rejected',
    note?: string,
    badge?: Omit<DoctorBadgeInput, 'uid' | 'status'>,
  ) => Promise<void>;
}

export interface CommunityFirestoreModel {
  // Slice C live state (optional in the type for existing mocks).
  publicSettings?: PublicCommunitySettings;
  settings?: CommunitySettings | null;
  myRestriction?: CommunityRestriction | null;
  restrictions?: CommunityRestriction[];
  myAppeal?: CommunityAppeal | null;
  appeals?: CommunityAppeal[];
  myDoctorRequest?: DoctorVerificationRequest | null;
  doctorRequests?: DoctorVerificationRequest[];
  saves?: CommunitySave[];
  moderationQueue?: ModerationQueue | null;
  state: CommunityState;
  viewer: CommunityViewer;
  role: CommunityRole;
  uid: string;
  canWrite: boolean;
  isModerator: boolean;
  isAdmin: boolean;
  loading: boolean;
  error: CommunityFirestoreError | null;
  actions: CommunityFirestoreActions;
}

const EMPTY_STATE: CommunityState = {
  posts: [],
  reports: [],
  logs: [],
  doctorBadges: {},
};

function isVerifiedAccount(user: User): boolean {
  if (user.emailVerified) return true;
  return user.providerData.some(
    (provider) =>
      provider.providerId === 'github.com' ||
      provider.providerId === 'google.com',
  );
}

function badgeIsActive(badge: DoctorVerification | undefined): boolean {
  if (!badge || badge.status !== 'verified' || !badge.expiresAt) return false;
  const expiry = Date.parse(badge.expiresAt);
  return Number.isFinite(expiry) && expiry > Date.now();
}

export function useCommunityFirestore(
  user: User | null,
): CommunityFirestoreModel {
  const [ownerAdmin, setOwnerAdmin] = useState(false);
  const [moderator, setModerator] = useState(false);
  const [doctorClaim, setDoctorClaim] = useState(false);
  const [identityLoading, setIdentityLoading] = useState(true);
  const [identityError, setIdentityError] =
    useState<CommunityFirestoreError | null>(null);
  const [streamError, setStreamError] =
    useState<CommunityFirestoreError | null>(null);

  const [rawPosts, setRawPosts] = useState<CommunityPost[]>([]);
  const [commentsByPost, setCommentsByPost] = useState<
    Record<string, CommunityComment[]>
  >({});
  const [myVotes, setMyVotes] = useState<Record<string, VoteValue>>({});
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [logs, setLogs] = useState<ModerationActionLog[]>([]);
  const [badges, setBadges] = useState<Record<string, DoctorVerification>>({});
  const [postsLoaded, setPostsLoaded] = useState(false);
  const [publicSettings, setPublicSettings] = useState<PublicCommunitySettings>(
    {
      postingPaused: false,
      preModeration: false,
      updatedAt: 0,
    },
  );
  const [settings, setSettings] = useState<CommunitySettings | null>(null);
  const [myRestriction, setMyRestriction] =
    useState<CommunityRestriction | null>(null);
  const [restrictions, setRestrictions] = useState<CommunityRestriction[]>([]);
  const [myAppeal, setMyAppeal] = useState<CommunityAppeal | null>(null);
  const [appeals, setAppeals] = useState<CommunityAppeal[]>([]);
  const [myDoctorRequest, setMyDoctorRequest] =
    useState<DoctorVerificationRequest | null>(null);
  const [doctorRequests, setDoctorRequests] = useState<
    DoctorVerificationRequest[]
  >([]);
  const [saves, setSaves] = useState<CommunitySave[]>([]);
  const [moderationQueue, setModerationQueue] =
    useState<ModerationQueue | null>(null);

  const uid = user?.uid ?? '';
  const isVerified = useMemo(
    () => (user ? isVerifiedAccount(user) : false),
    [user],
  );
  const activeBadge = uid ? badges[uid] : undefined;
  const isVerifiedDoctor = doctorClaim && badgeIsActive(activeBadge);
  const role: CommunityRole = ownerAdmin
    ? 'admin'
    : moderator
      ? 'moderator'
      : isVerifiedDoctor
        ? 'verified_doctor'
        : 'member';

  const viewer = useMemo<CommunityViewer>(
    () => ({ uid, role, canWrite: isVerified, isVerifiedDoctor }),
    [uid, role, isVerified, isVerifiedDoctor],
  );

  useEffect(() => {
    let cancelled = false;
    setIdentityLoading(true);
    setIdentityError(null);
    setOwnerAdmin(false);
    setModerator(false);
    setDoctorClaim(false);
    if (!user) {
      setIdentityLoading(false);
      return;
    }
    (async () => {
      const admin = isAuthorizedAdmin(user);
      let mod = false;
      if (!admin) {
        try {
          mod = (await resolveAdminRole(user)) === 'moderator';
        } catch {
          if (!cancelled) setIdentityError('role-check-failed');
        }
      }
      let claim = false;
      try {
        const token = await user.getIdTokenResult(true);
        claim = token.claims.verifiedDoctor === true;
      } catch {
        try {
          const token = await user.getIdTokenResult();
          claim = token.claims.verifiedDoctor === true;
        } catch {
          /* offline: keep the member role */
        }
      }
      if (!cancelled) {
        setOwnerAdmin(admin);
        setModerator(mod);
        setDoctorClaim(claim);
        setIdentityLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user) {
      setBadges({});
      return;
    }
    return subscribeDoctorBadges(db, (next, err) => {
      setBadges(next);
      if (err) setStreamError('stream-failed');
    });
  }, [user]);

  useEffect(() => {
    if (!user) {
      setRawPosts([]);
      setPostsLoaded(false);
      return;
    }
    setPostsLoaded(false);
    return subscribeCommunityPosts(db, viewer, (posts, err) => {
      setRawPosts(posts);
      setPostsLoaded(true);
      if (err) setStreamError('stream-failed');
    });
  }, [user, viewer]);

  useEffect(() => {
    if (!uid) {
      setMyVotes({});
      return;
    }
    return subscribeCommunityVotes(db, uid, (votes, err) => {
      setMyVotes(votes);
      if (err) setStreamError('stream-failed');
    });
  }, [uid]);

  const commentUnsubs = useRef<Map<string, () => void>>(new Map());
  const viewerKey = `${viewer.uid}:${viewer.role}`;

  useEffect(() => {
    for (const unsub of commentUnsubs.current.values()) unsub();
    commentUnsubs.current.clear();
    setCommentsByPost({});
  }, [viewerKey]);

  useEffect(() => {
    if (!user) return;
    const canReadAll = isModeratorRole(viewer.role);
    const wanted = new Set(
      rawPosts
        .filter((post) => canReadAll || post.status === 'approved')
        .map((post) => post.id),
    );
    for (const [id, unsub] of commentUnsubs.current) {
      if (!wanted.has(id)) {
        unsub();
        commentUnsubs.current.delete(id);
        setCommentsByPost((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }
    }
    for (const id of wanted) {
      if (commentUnsubs.current.has(id)) continue;
      const unsub = subscribeCommunityComments(
        db,
        viewer,
        id,
        (comments, err) => {
          setCommentsByPost((prev) => ({ ...prev, [id]: comments }));
          if (err) setStreamError('stream-failed');
        },
      );
      commentUnsubs.current.set(id, unsub);
    }
  }, [user, rawPosts, viewer]);

  useEffect(
    () => () => {
      for (const unsub of commentUnsubs.current.values()) unsub();
      commentUnsubs.current.clear();
    },
    [],
  );

  useEffect(() => {
    if (!user || !isModeratorRole(viewer.role)) {
      setReports([]);
      setLogs([]);
      return;
    }
    const unsubReports = subscribeCommunityReports(db, viewer, (next, err) => {
      setReports(next);
      if (err) setStreamError('stream-failed');
    });
    const unsubLogs = subscribeModerationLogs(db, viewer, (next, err) => {
      setLogs(next);
      if (err) setStreamError('stream-failed');
    });
    return () => {
      unsubReports();
      unsubLogs();
    };
  }, [user, viewer]);

  useEffect(() => {
    if (!user) return;
    const unsubs = [
      subscribePublicCommunitySettings(db, (next) => setPublicSettings(next)),
      subscribeMyRestriction(db, viewer, (next) => setMyRestriction(next)),
      subscribeMyAppeal(db, viewer, (next) => setMyAppeal(next)),
      subscribeMyDoctorVerificationRequest(db, viewer, (next) =>
        setMyDoctorRequest(next),
      ),
      subscribeCommunitySaves(db, viewer, (next) => setSaves(next)),
    ];
    if (isModeratorRole(viewer.role)) {
      unsubs.push(
        subscribeCommunitySettings(db, viewer, (next) => setSettings(next)),
        subscribeCommunityRestrictions(db, viewer, (next) =>
          setRestrictions(next),
        ),
        subscribeModerationQueue(db, viewer, (next) =>
          setModerationQueue(next),
        ),
      );
    } else {
      setSettings(null);
      setRestrictions([]);
      setModerationQueue(null);
    }
    if (viewer.role === 'admin') {
      unsubs.push(
        subscribeCommunityAppeals(db, viewer, (next) => setAppeals(next)),
        subscribeDoctorVerificationRequests(db, viewer, (next) =>
          setDoctorRequests(next),
        ),
      );
    } else {
      setAppeals([]);
      setDoctorRequests([]);
    }
    return () => unsubs.forEach((unsub) => unsub());
  }, [user, viewer]);

  const posts = useMemo(
    () =>
      rawPosts.map((post) => {
        const vote = myVotes[`post_${post.id}`];
        return { ...post, votes: vote ? { [uid]: vote } : {} };
      }),
    [rawPosts, myVotes, uid],
  );

  const state = useMemo<CommunityState>(() => {
    if (!user) return EMPTY_STATE;
    return {
      posts: posts.map((post) => ({
        ...post,
        comments: (commentsByPost[post.id] ?? []).map((comment) => {
          const vote = myVotes[`comment_${comment.id}`];
          return { ...comment, votes: vote ? { [uid]: vote } : {} };
        }),
      })),
      reports,
      logs,
      doctorBadges: badges,
    };
  }, [user, posts, commentsByPost, myVotes, uid, reports, logs, badges]);

  const actions = useMemo<CommunityFirestoreActions>(
    () => ({
      createPost: (input) => createCommunityPost(db, viewer, input),
      addComment: (postId, input) =>
        createCommunityComment(db, viewer, postId, input),
      vote: (targetType, postId, targetId, value, current) =>
        setCommunityVote(
          db,
          viewer,
          targetType,
          postId,
          targetId,
          value,
          current,
        ),
      report: (targetType, targetId, postId, reason, note) =>
        createCommunityReport(
          db,
          viewer,
          targetType,
          targetId,
          postId,
          reason,
          note,
        ),
      moderatePost: (postId, action, reason) =>
        moderateCommunityPost(db, viewer, postId, action, reason),
      moderateComment: (postId, commentId, action, reason) =>
        moderateCommunityComment(db, viewer, postId, commentId, action, reason),
      resolveReport: (reportId) => resolveCommunityReport(db, viewer, reportId),
      deletePost: (postId, reason) =>
        deleteCommunityPost(db, viewer, postId, reason),
      deleteComment: (postId, commentId, reason) =>
        deleteCommunityComment(db, viewer, postId, commentId, reason),
      setDoctorBadge: (input) => upsertCommunityDoctorBadge(db, viewer, input),
      triageReport: (reportId, status, note) =>
        triageCommunityReport(db, viewer, reportId, status, note),
      editPost: (postId, input) => editCommunityPost(db, viewer, postId, input),
      editComment: (postId, commentId, body) =>
        editCommunityComment(db, viewer, postId, commentId, body),
      savePost: (postId) => saveCommunityPost(db, viewer, postId),
      unsavePost: (postId) => unsaveCommunityPost(db, viewer, postId),
      updateSettings: (next) => updateCommunitySettings(db, viewer, next),
      setRestriction: (input) => setCommunityRestriction(db, viewer, input),
      revokeRestriction: (targetUid, reason) =>
        revokeCommunityRestriction(db, viewer, targetUid, reason),
      submitAppeal: (kind, message) =>
        submitCommunityAppeal(db, viewer, kind, message),
      reviewAppeal: (targetUid, decision, note) =>
        reviewCommunityAppeal(db, viewer, targetUid, decision, note),
      submitDoctorRequest: (input) =>
        submitDoctorVerificationRequest(db, viewer, input),
      reviewDoctorRequest: (targetUid, decision, note, badge) =>
        reviewDoctorVerificationRequest(
          db,
          viewer,
          targetUid,
          decision,
          note,
          badge,
        ),
    }),
    [viewer],
  );

  return {
    publicSettings,
    settings,
    myRestriction,
    restrictions,
    myAppeal,
    appeals,
    myDoctorRequest,
    doctorRequests,
    saves,
    moderationQueue,
    state,
    viewer,
    role,
    uid,
    canWrite: isVerified,
    isModerator: isModeratorRole(role),
    isAdmin: role === 'admin',
    loading: identityLoading || (Boolean(user) && !postsLoaded && !streamError),
    error: identityError ?? streamError,
    actions,
  };
}
