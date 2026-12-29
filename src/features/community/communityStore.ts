/**
 * Pure state transitions + device-local persistence for the Community prototype.
 * Scoped per active data scope via `dataStores` helpers so guest and signed-in
 * preview states never collide. Never syncs to Firestore.
 */
import { getActiveDataScope, scopedKey, type DataScope } from '../../lib/dataStores';
import { assessCommunityText, voteTotals } from './communitySafety';
import { createInitialCommunityState } from './communitySeed';
import type {
  CommunityComment,
  CommunityPost,
  CommunityRole,
  CommunitySort,
  CommunityState,
  CommunityTopic,
  ModerationAction,
  ModerationReason,
  ModerationStatus,
  VoteValue,
} from './communityTypes';

export const COMMUNITY_STORAGE_KEY = 'psw_community_prototype_v1';
export {
  COMMENT_BODY_MAX,
  COMMENT_BODY_MIN,
  POST_BODY_MAX,
  POST_BODY_MIN,
  POST_TITLE_MAX,
  POST_TITLE_MIN,
} from './communityLimits';
import { COMMENT_BODY_MAX, POST_BODY_MAX, POST_TITLE_MAX } from './communityLimits';

export function communityStorageKey(scope: DataScope = getActiveDataScope()): string {
  return scopedKey(COMMUNITY_STORAGE_KEY, scope);
}

let idCounter = 1;
const nextId = (prefix: string) => `${prefix}-${Date.now()}-${idCounter++}`;

export function loadCommunityState(
  scope: DataScope = getActiveDataScope(),
): CommunityState {
  try {
    const raw = localStorage.getItem(communityStorageKey(scope));
    if (!raw) return createInitialCommunityState();
    const parsed = JSON.parse(raw) as Partial<CommunityState>;
    if (
      !Array.isArray(parsed.posts) ||
      !Array.isArray(parsed.reports) ||
      !Array.isArray(parsed.logs) ||
      !parsed.doctorBadges ||
      typeof parsed.doctorBadges !== 'object'
    ) {
      return createInitialCommunityState();
    }
    return parsed as CommunityState;
  } catch {
    return createInitialCommunityState();
  }
}

export function saveCommunityState(
  state: CommunityState,
  scope: DataScope = getActiveDataScope(),
): void {
  try {
    localStorage.setItem(communityStorageKey(scope), JSON.stringify(state));
  } catch {
    // Private mode / quota full: keep working in memory for this session.
  }
}

export function resetCommunityDemo(
  scope: DataScope = getActiveDataScope(),
): CommunityState {
  const fresh = createInitialCommunityState();
  saveCommunityState(fresh, scope);
  return fresh;
}

export interface CreatePostInput {
  authorId: string;
  authorHandle: string;
  authorRole: CommunityRole;
  topic: CommunityTopic;
  title: string;
  body: string;
  now?: number;
}

export function createPost(
  state: CommunityState,
  input: CreatePostInput,
): { state: CommunityState; post: CommunityPost; held: boolean; flags: CommunityPost['safetyFlags']; hasPii: boolean } {
  const title = input.title.trim().slice(0, POST_TITLE_MAX);
  const body = input.body.trim().slice(0, POST_BODY_MAX);
  const safety = assessCommunityText(`${title}\n${body}`);
  const now = input.now ?? Date.now();
  const status: ModerationStatus = safety.autoHold ? 'pending' : 'approved';
  const postRole: 'member' | 'verified_doctor' =
    input.authorRole === 'verified_doctor' &&
    state.doctorBadges[input.authorId]?.status === 'verified'
      ? 'verified_doctor'
      : 'member';
  const post: CommunityPost = {
    id: nextId('post'),
    authorId: input.authorId,
    authorHandle: input.authorHandle.trim() || 'GuestPeer',
    authorRole: postRole,
    topic: input.topic,
    title,
    body,
    status,
    locked: false,
    safetyFlags: safety.flags,
    votes: {},
    comments: [],
    createdAt: now,
  };
  const reports = safety.autoHold
    ? [
        {
          id: nextId('rep'),
          targetType: 'post' as const,
          targetId: post.id,
          postId: post.id,
          reporterId: 'system-safety',
          reason: (safety.flags.includes('crisis')
            ? 'crisis-risk'
            : 'medical-advice') as ModerationReason,
          note: `Auto-flagged: ${safety.flags.join(', ')}`,
          status: 'open' as const,
          createdAt: now,
        },
        ...state.reports,
      ]
    : state.reports;
  return {
    state: { ...state, posts: [post, ...state.posts], reports },
    post,
    held: safety.autoHold,
    flags: safety.flags,
    hasPii: safety.hasPii,
  };
}

export function deletePost(
  state: CommunityState,
  postId: string,
  actorId: string,
  actorRole: CommunityRole,
): CommunityState {
  const target = state.posts.find((p) => p.id === postId);
  if (!target) return state;
  if (target.authorId !== actorId && actorRole !== 'admin') return state;
  return {
    ...state,
    posts: state.posts.filter((p) => p.id !== postId),
    reports: state.reports.filter((r) => r.postId !== postId),
  };
}

export interface AddCommentInput {
  postId: string;
  authorId: string;
  authorHandle: string;
  authorRole: CommunityRole;
  /** Optional parent comment id for nested thread replies. */
  parentCommentId?: string | null;
  body: string;
  now?: number;
}

export function addComment(
  state: CommunityState,
  input: AddCommentInput,
): { state: CommunityState; comment: CommunityComment | null; held: boolean; flags: CommunityComment['safetyFlags']; hasPii: boolean } {
  const post = state.posts.find((p) => p.id === input.postId);
  if (!post || post.locked || post.status === 'removed') {
    return { state, comment: null, held: false, flags: [], hasPii: false };
  }
  const body = input.body.trim().slice(0, COMMENT_BODY_MAX);
  const safety = assessCommunityText(body);
  const now = input.now ?? Date.now();
  const status: ModerationStatus = safety.autoHold ? 'pending' : 'approved';
  const commentRole: 'member' | 'verified_doctor' =
    input.authorRole === 'verified_doctor' &&
    state.doctorBadges[input.authorId]?.status === 'verified'
      ? 'verified_doctor'
      : 'member';
  const validParent =
    input.parentCommentId &&
    post.comments.some((c) => c.id === input.parentCommentId)
      ? input.parentCommentId
      : null;
  const comment: CommunityComment = {
    id: nextId('cmt'),
    postId: input.postId,
    authorId: input.authorId,
    authorHandle: input.authorHandle.trim() || 'GuestPeer',
    authorRole: commentRole,
    parentCommentId: validParent,
    body,
    status,
    safetyFlags: safety.flags,
    votes: {},
    createdAt: now,
  };
  const posts = state.posts.map((p) =>
    p.id === input.postId ? { ...p, comments: [...p.comments, comment] } : p,
  );
  const reports = safety.autoHold
    ? [
        {
          id: nextId('rep'),
          targetType: 'comment' as const,
          targetId: comment.id,
          postId: input.postId,
          reporterId: 'system-safety',
          reason: (safety.flags.includes('crisis')
            ? 'crisis-risk'
            : 'medical-advice') as ModerationReason,
          note: `Auto-flagged: ${safety.flags.join(', ')}`,
          status: 'open' as const,
          createdAt: now,
        },
        ...state.reports,
      ]
    : state.reports;
  return {
    state: { ...state, posts, reports },
    comment,
    held: safety.autoHold,
    flags: safety.flags,
    hasPii: safety.hasPii,
  };
}

export function deleteComment(
  state: CommunityState,
  postId: string,
  commentId: string,
  actorId: string,
  actorRole: CommunityRole,
): CommunityState {
  const post = state.posts.find((p) => p.id === postId);
  const target = post?.comments.find((c) => c.id === commentId);
  if (!target) return state;
  if (target.authorId !== actorId && actorRole !== 'admin') return state;
  // Cascade-remove nested replies so no orphan comments remain.
  const toRemove = new Set<string>([commentId]);
  let added = true;
  while (added) {
    added = false;
    for (const c of post!.comments) {
      if (
        c.parentCommentId &&
        toRemove.has(c.parentCommentId) &&
        !toRemove.has(c.id)
      ) {
        toRemove.add(c.id);
        added = true;
      }
    }
  }
  return {
    ...state,
    posts: state.posts.map((p) =>
      p.id === postId
        ? { ...p, comments: p.comments.filter((c) => !toRemove.has(c.id)) }
        : p,
    ),
    reports: state.reports.filter(
      (r) => !(r.targetType === 'comment' && toRemove.has(r.targetId)),
    ),
  };
}

/** Toggles upvote (1) / downvote (-1); clicking same value clears vote. */
export function toggleVote(
  state: CommunityState,
  targetType: 'post' | 'comment',
  postId: string,
  targetId: string,
  userId: string,
  value: VoteValue,
): CommunityState {
  const flip = (votes: Record<string, VoteValue>): Record<string, VoteValue> => {
    const next = { ...votes };
    if (next[userId] === value) delete next[userId];
    else next[userId] = value;
    return next;
  };
  return {
    ...state,
    posts: state.posts.map((p) => {
      if (p.id !== postId) return p;
      if (targetType === 'post') return { ...p, votes: flip(p.votes) };
      return {
        ...p,
        comments: p.comments.map((c) =>
          c.id === targetId ? { ...c, votes: flip(c.votes) } : c,
        ),
      };
    }),
  };
}

/** Dedupes reports per reporterId + targetType + targetId. */
export function reportContent(
  state: CommunityState,
  input: {
    targetType: 'post' | 'comment';
    targetId: string;
    postId: string;
    reporterId: string;
    reason: ModerationReason;
    note?: string;
    now?: number;
  },
): { state: CommunityState; duplicate: boolean } {
  const already = state.reports.some(
    (r) =>
      r.status === 'open' &&
      r.reporterId === input.reporterId &&
      r.targetType === input.targetType &&
      r.targetId === input.targetId,
  );
  if (already) return { state, duplicate: true };
  const report = {
    id: nextId('rep'),
    targetType: input.targetType,
    targetId: input.targetId,
    postId: input.postId,
    reporterId: input.reporterId,
    reason: input.reason,
    note: (input.note ?? '').trim().slice(0, 400),
    status: 'open' as const,
    createdAt: input.now ?? Date.now(),
  };
  return {
    state: { ...state, reports: [report, ...state.reports] },
    duplicate: false,
  };
}

export function canModerate(role: CommunityRole): boolean {
  return role === 'moderator' || role === 'admin';
}

export function moderateItem(
  state: CommunityState,
  input: {
    actorId: string;
    actorRole: CommunityRole;
    targetType: 'post' | 'comment';
    postId: string;
    targetId: string;
    action: Extract<ModerationAction, 'approve' | 'hide' | 'remove' | 'lock' | 'unlock'>;
    reason: string;
    now?: number;
  },
): CommunityState {
  if (!canModerate(input.actorRole)) return state;
  const post = state.posts.find((p) => p.id === input.postId);
  if (!post) return state;

  let previousStatus = '';
  let nextStatus = '';

  const posts = state.posts.map((p) => {
    if (p.id !== input.postId) return p;
    if (input.targetType === 'post') {
      previousStatus =
        input.action === 'lock' || input.action === 'unlock'
          ? String(p.locked)
          : p.status;
      if (input.action === 'lock') {
        nextStatus = 'true';
        return { ...p, locked: true };
      }
      if (input.action === 'unlock') {
        nextStatus = 'false';
        return { ...p, locked: false };
      }
      nextStatus =
        input.action === 'approve'
          ? 'approved'
          : input.action === 'hide'
            ? 'hidden'
            : 'removed';
      return { ...p, status: nextStatus as ModerationStatus };
    }
    return {
      ...p,
      comments: p.comments.map((c) => {
        if (c.id !== input.targetId) return c;
        previousStatus = c.status;
        nextStatus =
          input.action === 'approve'
            ? 'approved'
            : input.action === 'hide'
              ? 'hidden'
              : 'removed';
        return { ...c, status: nextStatus as ModerationStatus };
      }),
    };
  });

  if (!nextStatus) return state;

  const resolvesReports =
    input.action === 'approve' ||
    input.action === 'hide' ||
    input.action === 'remove';
  const reports = resolvesReports
    ? state.reports.map((r) =>
        r.targetType === input.targetType && r.targetId === input.targetId
          ? { ...r, status: 'resolved' as const }
          : r,
      )
    : state.reports;

  const log = {
    id: nextId('log'),
    actorId: input.actorId,
    actorRole: input.actorRole as 'moderator' | 'admin',
    targetType: input.targetType,
    targetId: input.targetId,
    action: input.action,
    previousStatus,
    nextStatus,
    reason: input.reason.trim().slice(0, 300) || input.action,
    createdAt: input.now ?? Date.now(),
  };

  return { ...state, posts, reports, logs: [log, ...state.logs] };
}

/** Admin-only badge status update (never self-assigned by members/doctors). */
export function setDoctorVerification(
  state: CommunityState,
  input: {
    actorId: string;
    actorRole: CommunityRole;
    doctorAuthorId: string;
    status: 'verified' | 'revoked';
    reason: string;
    now?: number;
  },
): CommunityState {
  if (input.actorRole !== 'admin') return state;
  const badge = state.doctorBadges[input.doctorAuthorId];
  if (!badge) return state;
  const previousStatus = badge.status;
  const nextBadge = { ...badge, status: input.status };
  const log = {
    id: nextId('log'),
    actorId: input.actorId,
    actorRole: 'admin' as const,
    targetType: 'doctor-badge' as const,
    targetId: input.doctorAuthorId,
    action:
      input.status === 'verified'
        ? ('verify-doctor' as const)
        : ('revoke-doctor' as const),
    previousStatus,
    nextStatus: input.status,
    reason: input.reason.trim().slice(0, 300) || input.status,
    createdAt: input.now ?? Date.now(),
  };
  return {
    ...state,
    doctorBadges: { ...state.doctorBadges, [input.doctorAuthorId]: nextBadge },
    logs: [log, ...state.logs],
  };
}

export function isPostVisibleTo(
  post: CommunityPost,
  viewerId: string,
  viewerRole: CommunityRole,
): boolean {
  if (canModerate(viewerRole)) return true;
  if (post.status === 'approved') return true;
  if (post.status === 'pending' && post.authorId === viewerId) return true;
  return false;
}

export function isCommentVisibleTo(
  comment: CommunityComment,
  viewerId: string,
  viewerRole: CommunityRole,
): boolean {
  if (canModerate(viewerRole)) return true;
  if (comment.status === 'approved') return true;
  if (comment.status === 'pending' && comment.authorId === viewerId) return true;
  return false;
}

export const TOPIC_SEARCH_TERMS: Record<CommunityTopic, string> = {
  coping: 'coping grounding breathing মোকাবিলা',
  'panic-story': 'panic story experience প্যানিক অভিজ্ঞতা',
  question: 'question help প্রশ্ন',
  'sleep-routine': 'sleep routine ঘুম রুটিন',
  support: 'support care সহায়তা',
};

export function filterAndSortPosts(
  state: CommunityState,
  opts: {
    topic: CommunityTopic | 'all';
    sort: CommunitySort;
    viewerId: string;
    viewerRole: CommunityRole;
    query?: string;
  },
): CommunityPost[] {
  const q = (opts.query ?? '').trim().normalize('NFC').toLowerCase();
  const visible = state.posts.filter((p) => {
    if (!isPostVisibleTo(p, opts.viewerId, opts.viewerRole)) return false;
    if (opts.topic !== 'all' && p.topic !== opts.topic) return false;
    if (!q) return true;
    const commentText = p.comments
      .filter((c) => isCommentVisibleTo(c, opts.viewerId, opts.viewerRole))
      .map((c) => `${c.authorHandle} ${c.body}`)
      .join(' ');
    const haystack = `${p.title} ${p.body} ${p.authorHandle} ${p.topic} ${TOPIC_SEARCH_TERMS[p.topic] ?? ''} ${commentText}`
      .normalize('NFC')
      .toLowerCase();
    return haystack.includes(q);
  });
  if (opts.sort === 'top') {
    return [...visible].sort(
      (a, b) =>
        (b.score ?? voteTotals(b.votes).score) -
          (a.score ?? voteTotals(a.votes).score) ||
        b.createdAt - a.createdAt,
    );
  }
  return [...visible].sort((a, b) => b.createdAt - a.createdAt);
}

export function openModerationCount(state: CommunityState): number {
  const openReports = state.reports.filter((r) => r.status === 'open').length;
  const pendingPosts = state.posts.filter((p) => p.status === 'pending').length;
  const pendingComments = state.posts.reduce(
    (sum, p) => sum + p.comments.filter((c) => c.status === 'pending').length,
    0,
  );
  return openReports + pendingPosts + pendingComments;
}
