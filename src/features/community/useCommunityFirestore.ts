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
  isModeratorRole,
  moderateCommunityComment,
  moderateCommunityPost,
  resolveCommunityReport,
  setCommunityVote,
  subscribeCommunityComments,
  subscribeCommunityPosts,
  subscribeCommunityReports,
  subscribeCommunityVotes,
  subscribeDoctorBadges,
  subscribeModerationLogs,
  upsertCommunityDoctorBadge,
  type CommunityCommentAction,
  type CommunityModerationAction,
  type CommunityTargetType,
  type CommunityViewer,
  type CreateCommentInput,
  type CreatePostInput,
  type DoctorBadgeInput,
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
    flags: string[];
    hasPii: boolean;
  }>;
  addComment: (
    postId: string,
    input: CreateCommentInput,
  ) => Promise<{ id: string; held: boolean; flags: string[]; hasPii: boolean }>;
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
  deletePost: (postId: string) => Promise<void>;
  deleteComment: (postId: string, commentId: string) => Promise<void>;
  setDoctorBadge: (input: DoctorBadgeInput) => Promise<void>;
}

export interface CommunityFirestoreModel {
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
      provider.providerId === 'github.com' || provider.providerId === 'google.com',
  );
}

function badgeIsActive(badge: DoctorVerification | undefined): boolean {
  if (!badge || badge.status !== 'verified' || !badge.expiresAt) return false;
  const expiry = Date.parse(badge.expiresAt);
  return Number.isFinite(expiry) && expiry > Date.now();
}

export function useCommunityFirestore(user: User | null): CommunityFirestoreModel {
  const [ownerAdmin, setOwnerAdmin] = useState(false);
  const [moderator, setModerator] = useState(false);
  const [doctorClaim, setDoctorClaim] = useState(false);
  const [identityLoading, setIdentityLoading] = useState(true);
  const [identityError, setIdentityError] = useState<CommunityFirestoreError | null>(null);
  const [streamError, setStreamError] = useState<CommunityFirestoreError | null>(null);

  const [rawPosts, setRawPosts] = useState<CommunityPost[]>([]);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, CommunityComment[]>>({});
  const [myVotes, setMyVotes] = useState<Record<string, VoteValue>>({});
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [logs, setLogs] = useState<ModerationActionLog[]>([]);
  const [badges, setBadges] = useState<Record<string, DoctorVerification>>({});
  const [postsLoaded, setPostsLoaded] = useState(false);

  const uid = user?.uid ?? '';
  const isVerified = useMemo(() => (user ? isVerifiedAccount(user) : false), [user]);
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
      const unsub = subscribeCommunityComments(db, viewer, id, (comments, err) => {
        setCommentsByPost((prev) => ({ ...prev, [id]: comments }));
        if (err) setStreamError('stream-failed');
      });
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
      addComment: (postId, input) => createCommunityComment(db, viewer, postId, input),
      vote: (targetType, postId, targetId, value, current) =>
        setCommunityVote(db, viewer, targetType, postId, targetId, value, current),
      report: (targetType, targetId, postId, reason, note) =>
        createCommunityReport(db, viewer, targetType, targetId, postId, reason, note),
      moderatePost: (postId, action, reason) =>
        moderateCommunityPost(db, viewer, postId, action, reason),
      moderateComment: (postId, commentId, action, reason) =>
        moderateCommunityComment(db, viewer, postId, commentId, action, reason),
      resolveReport: (reportId) => resolveCommunityReport(db, viewer, reportId),
      deletePost: (postId) => deleteCommunityPost(db, viewer, postId),
      deleteComment: (postId, commentId) =>
        deleteCommunityComment(db, viewer, postId, commentId),
      setDoctorBadge: (input) => upsertCommunityDoctorBadge(db, viewer, input),
    }),
    [viewer],
  );

  return {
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
