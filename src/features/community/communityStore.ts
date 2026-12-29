/**
 * Pure state transitions + device-local persistence for the Community prototype.
 * Scoped per active data scope via `dataStores` helpers so guest and signed-in
 * preview states never collide. Never syncs to Firestore.
 */
import { getActiveDataScope, scopedKey, type DataScope } from '../../lib/dataStores';
import { assessCommunityText, hasCrisisFlag, voteTotals } from './communitySafety';
import { createInitialCommunityState } from './communitySeed';
import type {
  CommunityComment,
  CommunityPost,
  CommunityRestriction,
  CommunityRole,
  CommunitySort,
  CommunityState,
  CommunityTopic,
  HoldReason,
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
import {
  AUTO_HIDE_REPORT_THRESHOLD,
  COMMENT_BODY_MAX,
  CONTENT_WARNING_MAX,
  POST_BODY_MAX,
  POST_TITLE_MAX,
} from './communityLimits';
export { AUTO_HIDE_REPORT_THRESHOLD } from './communityLimits';

export function communityStorageKey(scope: DataScope = getActiveDataScope()): string {
  return scopedKey(COMMUNITY_STORAGE_KEY, scope);
}

let idCounter = 1;
const nextId = (prefix: string) => `${prefix}-${Date.now()}-${idCounter++}`;

/** Active ban/mute for a user, or null (expired restrictions lift themselves). */
export function getRestriction(
  state: CommunityState,
  userId: string,
  now: number = Date.now(),
): CommunityRestriction | null {
  const r = state.restrictions?.[userId];
  if (!r) return null;
  if (r.until != null && r.until <= now) return null;
  return r;
}

export function isPostingPaused(state: CommunityState): boolean {
  return Boolean(state.settings?.postingPaused);
}

export function isCommentsLocked(post: CommunityPost): boolean {
  return Boolean(post.locked || post.lockedComments);
}

/** Crisis-flagged content is never votable and never vote-ranked. */
export function isCrisisContent(item: { safetyFlags?: CommunityPost['safetyFlags'] }): boolean {
  return hasCrisisFlag(item.safetyFlags);
}

function holdStatusFor(flags: CommunityPost['safetyFlags']): {
  status: ModerationStatus;
  holdReason: HoldReason;
} {
  return hasCrisisFlag(flags)
    ? { status: 'crisis_hold', holdReason: 'crisis' }
    : { status: 'pending', holdReason: 'safety' };
}

export type WriteBlock = 'posting-paused' | 'restricted';

function writeBlock(
  state: CommunityState,
  authorId: string,
  authorRole: CommunityRole,
  now: number,
): WriteBlock | null {
  if (getRestriction(state, authorId, now)) return 'restricted';
  if (isPostingPaused(state) && !canModerate(authorRole)) return 'posting-paused';
  return null;
}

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
    const state = parsed as CommunityState;
    return {
      ...state,
      savedPostIds: Array.isArray(state.savedPostIds) ? state.savedPostIds : [],
      settings: state.settings ?? {},
      restrictions: state.restrictions ?? {},
    };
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
  /** Optional content-warning label; body blurs until revealed. */
  contentWarning?: string | null;
  now?: number;
}

export function createPost(
  state: CommunityState,
  input: CreatePostInput,
): {
  state: CommunityState;
  post: CommunityPost | null;
  held: boolean;
  holdReason: HoldReason | null;
  blocked: WriteBlock | null;
  flags: CommunityPost['safetyFlags'];
  hasPii: boolean;
} {
  const now = input.now ?? Date.now();
  const blocked = writeBlock(state, input.authorId, input.authorRole, now);
  if (blocked) {
    return { state, post: null, held: false, holdReason: null, blocked, flags: [], hasPii: false };
  }
  const title = input.title.trim().slice(0, POST_TITLE_MAX);
  const body = input.body.trim().slice(0, POST_BODY_MAX);
  const safety = assessCommunityText(`${title}\n${body}`);
  // Safe defaults: crisis phrases go to crisis_hold, other unsafe content to
  // pending, and a member's first post is pre-moderated before publishing.
  const hasPriorApproved = state.posts.some(
    (p) => p.authorId === input.authorId && p.status === 'approved',
  );
  const firstPostHold =
    !safety.autoHold &&
    state.settings?.preModerateFirstPost !== false &&
    !canModerate(input.authorRole) &&
    !hasPriorApproved;
  const held = safety.autoHold || firstPostHold;
  const { status, holdReason } = safety.autoHold
    ? holdStatusFor(safety.flags)
    : firstPostHold
      ? { status: 'pending' as ModerationStatus, holdReason: 'first-post' as HoldReason }
      : { status: 'approved' as ModerationStatus, holdReason: null };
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
    lockedComments: false,
    pinned: false,
    contentWarning:
      input.contentWarning?.trim().slice(0, CONTENT_WARNING_MAX) || null,
    editedAt: null,
    reportCount: 0,
    safetyFlags: safety.flags,
    votes: {},
    upvotes: 0,
    downvotes: 0,
    score: 0,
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
    held,
    holdReason,
    blocked: null,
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
): {
  state: CommunityState;
  comment: CommunityComment | null;
  held: boolean;
  holdReason: HoldReason | null;
  blocked: WriteBlock | null;
  flags: CommunityComment['safetyFlags'];
  hasPii: boolean;
} {
  const post = state.posts.find((p) => p.id === input.postId);
  if (!post || isCommentsLocked(post) || post.status !== 'approved') {
    return { state, comment: null, held: false, holdReason: null, blocked: null, flags: [], hasPii: false };
  }
  const now = input.now ?? Date.now();
  const blocked = writeBlock(state, input.authorId, input.authorRole, now);
  if (blocked) {
    return { state, comment: null, held: false, holdReason: null, blocked, flags: [], hasPii: false };
  }
  const body = input.body.trim().slice(0, COMMENT_BODY_MAX);
  const safety = assessCommunityText(body);
  const { status, holdReason } = safety.autoHold
    ? holdStatusFor(safety.flags)
    : { status: 'approved' as ModerationStatus, holdReason: null };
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
    upvotes: 0,
    downvotes: 0,
    score: 0,
    editedAt: null,
    reportCount: 0,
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
    holdReason,
    blocked: null,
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

/**
 * Toggles upvote (1) / downvote (-1); clicking same value clears vote.
 * No self-votes, no votes on crisis content, restricted users cannot vote.
 * Aggregate counters are kept in sync with the votes map.
 */
export function toggleVote(
  state: CommunityState,
  targetType: 'post' | 'comment',
  postId: string,
  targetId: string,
  userId: string,
  value: VoteValue,
): CommunityState {
  if (!userId || getRestriction(state, userId)) return state;
  const post = state.posts.find((p) => p.id === postId);
  if (!post) return state;
  const target =
    targetType === 'post' ? post : post.comments.find((c) => c.id === targetId);
  if (!target || target.authorId === userId || isCrisisContent(target)) {
    return state;
  }
  const flip = (votes: Record<string, VoteValue>): Record<string, VoteValue> => {
    const next = { ...votes };
    if (next[userId] === value) delete next[userId];
    else next[userId] = value;
    return next;
  };
  const withCounters = <T extends { votes: Record<string, VoteValue> }>(item: T): T => {
    const votes = flip(item.votes);
    return { ...item, votes, ...voteTotals(votes) };
  };
  return {
    ...state,
    posts: state.posts.map((p) => {
      if (p.id !== postId) return p;
      if (targetType === 'post') return withCounters(p);
      return {
        ...p,
        comments: p.comments.map((c) => (c.id === targetId ? withCounters(c) : c)),
      };
    }),
  };
}

/** Bookmark / unbookmark a post for the viewer (device-local list). */
export function toggleSavedPost(
  state: CommunityState,
  postId: string,
): { state: CommunityState; saved: boolean } {
  const saved = state.savedPostIds ?? [];
  const isSaved = saved.includes(postId);
  return {
    state: {
      ...state,
      savedPostIds: isSaved
        ? saved.filter((id) => id !== postId)
        : [postId, ...saved],
    },
    saved: !isSaved,
  };
}

/**
 * Author edits own post. Re-screened: editing into crisis/medical content
 * re-holds it (crisis_hold / pending) instead of publishing automatically.
 */
export function editPost(
  state: CommunityState,
  input: {
    postId: string;
    actorId: string;
    title: string;
    body: string;
    topic?: CommunityTopic;
    contentWarning?: string | null;
    now?: number;
  },
): {
  state: CommunityState;
  post: CommunityPost | null;
  held: boolean;
  holdReason: HoldReason | null;
  flags: CommunityPost['safetyFlags'];
} {
  const target = state.posts.find((p) => p.id === input.postId);
  if (!target || target.authorId !== input.actorId || target.status === 'removed') {
    return { state, post: null, held: false, holdReason: null, flags: [] };
  }
  const now = input.now ?? Date.now();
  const title = input.title.trim().slice(0, POST_TITLE_MAX);
  const body = input.body.trim().slice(0, POST_BODY_MAX);
  const safety = assessCommunityText(`${title}\n${body}`);
  let status: ModerationStatus = target.status;
  let holdReason: HoldReason | null = null;
  if (safety.autoHold) {
    ({ status, holdReason } = holdStatusFor(safety.flags));
  } else if (status === 'crisis_hold') {
    // Crisis wording removed by the author: still needs a moderator look.
    status = 'pending';
    holdReason = 'safety';
  }
  const updated: CommunityPost = {
    ...target,
    title,
    body,
    topic: input.topic ?? target.topic,
    contentWarning:
      input.contentWarning === undefined
        ? target.contentWarning ?? null
        : input.contentWarning?.trim().slice(0, CONTENT_WARNING_MAX) || null,
    status,
    safetyFlags: safety.flags,
    editedAt: now,
  };
  return {
    state: {
      ...state,
      posts: state.posts.map((p) => (p.id === input.postId ? updated : p)),
    },
    post: updated,
    held: status === 'pending' || status === 'crisis_hold',
    holdReason,
    flags: safety.flags,
  };
}

/** Author edits own comment; same re-screening rule as editPost. */
export function editComment(
  state: CommunityState,
  input: { postId: string; commentId: string; actorId: string; body: string; now?: number },
): {
  state: CommunityState;
  comment: CommunityComment | null;
  held: boolean;
  holdReason: HoldReason | null;
  flags: CommunityComment['safetyFlags'];
} {
  const post = state.posts.find((p) => p.id === input.postId);
  const target = post?.comments.find((c) => c.id === input.commentId);
  if (!post || !target || target.authorId !== input.actorId || target.status === 'removed') {
    return { state, comment: null, held: false, holdReason: null, flags: [] };
  }
  const now = input.now ?? Date.now();
  const body = input.body.trim().slice(0, COMMENT_BODY_MAX);
  const safety = assessCommunityText(body);
  let status: ModerationStatus = target.status;
  let holdReason: HoldReason | null = null;
  if (safety.autoHold) {
    ({ status, holdReason } = holdStatusFor(safety.flags));
  } else if (status === 'crisis_hold') {
    status = 'pending';
    holdReason = 'safety';
  }
  const updated: CommunityComment = {
    ...target,
    body,
    status,
    safetyFlags: safety.flags,
    editedAt: now,
  };
  return {
    state: {
      ...state,
      posts: state.posts.map((p) =>
        p.id === input.postId
          ? { ...p, comments: p.comments.map((c) => (c.id === input.commentId ? updated : c)) }
          : p,
      ),
    },
    comment: updated,
    held: status === 'pending' || status === 'crisis_hold',
    holdReason,
    flags: safety.flags,
  };
}

/**
 * Dedupes reports per reporterId + targetType + targetId. When distinct
 * reporters reach AUTO_HIDE_REPORT_THRESHOLD, approved content auto-hides
 * for moderator review (author still sees it with an honest notice).
 */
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
): { state: CommunityState; duplicate: boolean; autoHidden: boolean; reportCount: number } {
  const already = state.reports.some(
    (r) =>
      r.status === 'open' &&
      r.reporterId === input.reporterId &&
      r.targetType === input.targetType &&
      r.targetId === input.targetId,
  );
  const distinctReporters = (reports: CommunityState['reports']) =>
    new Set(
      reports
        .filter(
          (r) =>
            r.status === 'open' &&
            r.targetType === input.targetType &&
            r.targetId === input.targetId &&
            r.reporterId !== 'system-safety',
        )
        .map((r) => r.reporterId),
    ).size;
  if (already) {
    return { state, duplicate: true, autoHidden: false, reportCount: distinctReporters(state.reports) };
  }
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
  const reports = [report, ...state.reports];
  const reportCount = distinctReporters(reports);
  let autoHidden = false;
  const posts = state.posts.map((post) => {
    if (post.id !== input.postId) return post;
    if (input.targetType === 'post') {
      const hide = post.status === 'approved' && reportCount >= AUTO_HIDE_REPORT_THRESHOLD;
      if (hide) autoHidden = true;
      return { ...post, reportCount, status: hide ? ('hidden' as ModerationStatus) : post.status };
    }
    return {
      ...post,
      comments: post.comments.map((c) => {
        if (c.id !== input.targetId) return c;
        const hide = c.status === 'approved' && reportCount >= AUTO_HIDE_REPORT_THRESHOLD;
        if (hide) autoHidden = true;
        return { ...c, reportCount, status: hide ? ('hidden' as ModerationStatus) : c.status };
      }),
    };
  });
  return { state: { ...state, posts, reports }, duplicate: false, autoHidden, reportCount };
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
    action: Extract<
      ModerationAction,
      'approve' | 'hide' | 'remove' | 'lock' | 'unlock' | 'pin' | 'unpin'
    >;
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
          ? String(isCommentsLocked(p))
          : input.action === 'pin' || input.action === 'unpin'
            ? String(Boolean(p.pinned))
            : p.status;
      if (input.action === 'lock') {
        nextStatus = 'true';
        return { ...p, locked: true, lockedComments: true };
      }
      if (input.action === 'unlock') {
        nextStatus = 'false';
        return { ...p, locked: false, lockedComments: false };
      }
      if (input.action === 'pin') {
        nextStatus = 'true';
        return { ...p, pinned: true };
      }
      if (input.action === 'unpin') {
        nextStatus = 'false';
        return { ...p, pinned: false };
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
  // Authors always see their own post (pending / crisis_hold / hidden /
  // removed) so the UI can explain its state honestly.
  return post.authorId === viewerId;
}

export function isCommentVisibleTo(
  comment: CommunityComment,
  viewerId: string,
  viewerRole: CommunityRole,
): boolean {
  if (canModerate(viewerRole)) return true;
  if (comment.status === 'approved') return true;
  return comment.authorId === viewerId;
}

export const TOPIC_SEARCH_TERMS: Record<CommunityTopic, string> = {
  coping: 'coping grounding breathing মোকাবিলা',
  'panic-story': 'panic story experience প্যানিক অভিজ্ঞতা',
  question: 'question help প্রশ্ন',
  'sleep-routine': 'sleep routine ঘুম রুটিন',
  support: 'support care সহায়তা',
};

function postScore(post: CommunityPost): number {
  return post.score ?? voteTotals(post.votes).score;
}

/** Reddit-style hot rank: score decays with age. Crisis posts never rank. */
export function hotRank(post: CommunityPost, now: number = Date.now()): number {
  const ageHours = Math.max(0, (now - post.createdAt) / 3_600_000);
  return postScore(post) / Math.pow(ageHours + 2, 1.5);
}

export function filterAndSortPosts(
  state: CommunityState,
  opts: {
    topic: CommunityTopic | 'all';
    sort: CommunitySort;
    viewerId: string;
    viewerRole: CommunityRole;
    query?: string;
    savedOnly?: boolean;
    now?: number;
  },
): CommunityPost[] {
  const q = (opts.query ?? '').trim().normalize('NFC').toLowerCase();
  const saved = new Set(state.savedPostIds ?? []);
  const visible = state.posts.filter((p) => {
    if (!isPostVisibleTo(p, opts.viewerId, opts.viewerRole)) return false;
    if (opts.savedOnly && !saved.has(p.id)) return false;
    if (opts.topic !== 'all' && p.topic !== opts.topic) return false;
    if (!q) return true;
    const commentText = p.comments
      .filter((c) => isCommentVisibleTo(c, opts.viewerId, opts.viewerRole))
      .map((c) => `${c.authorHandle} ${c.body}`)
      .join(' ');
    // A content-warning body is not searchable by other readers: searching
    // must not surface text the reader has not chosen to reveal.
    const bodyText =
      p.contentWarning && p.authorId !== opts.viewerId && !canModerate(opts.viewerRole)
        ? ''
        : p.body;
    const haystack = `${p.title} ${bodyText} ${p.authorHandle} ${p.topic} ${p.contentWarning ?? ''} ${TOPIC_SEARCH_TERMS[p.topic] ?? ''} ${commentText}`
      .normalize('NFC')
      .toLowerCase();
    return haystack.includes(q);
  });
  const now = opts.now ?? Date.now();
  const byRecent = (a: CommunityPost, b: CommunityPost) => b.createdAt - a.createdAt;
  const ranked = (list: CommunityPost[]) => {
    if (opts.sort === 'top') {
      return [...list].sort((a, b) => postScore(b) - postScore(a) || byRecent(a, b));
    }
    if (opts.sort === 'hot') {
      return [...list].sort((a, b) => hotRank(b, now) - hotRank(a, now) || byRecent(a, b));
    }
    return [...list].sort(byRecent);
  };
  // Moderator-pinned first; then ranked posts; crisis posts are excluded
  // from Top/Hot ranking and follow in recency order (still reachable).
  const pinned = ranked(visible.filter((p) => p.pinned));
  const rest = visible.filter((p) => !p.pinned);
  if (opts.sort === 'recent') return [...pinned, ...ranked(rest)];
  const crisis = rest.filter((p) => isCrisisContent(p)).sort(byRecent);
  const normal = ranked(rest.filter((p) => !isCrisisContent(p)));
  return [...pinned, ...normal, ...crisis];
}

/**
 * Best comment order: verified-doctor answers pinned above vote-ranked
 * comments; the rest by score, oldest first on ties. Crisis comments are
 * not vote-ranked and follow the ranked ones in recency order.
 */
export function sortCommentsBest(comments: CommunityComment[]): CommunityComment[] {
  const score = (c: CommunityComment) => c.score ?? voteTotals(c.votes).score;
  const doctors = comments
    .filter((c) => c.authorRole === 'verified_doctor' && !isCrisisContent(c))
    .sort((a, b) => score(b) - score(a) || a.createdAt - b.createdAt);
  const crisis = comments
    .filter((c) => isCrisisContent(c))
    .sort((a, b) => b.createdAt - a.createdAt);
  const rest = comments
    .filter((c) => c.authorRole !== 'verified_doctor' && !isCrisisContent(c))
    .sort((a, b) => score(b) - score(a) || a.createdAt - b.createdAt);
  return [...doctors, ...rest, ...crisis];
}

export function openModerationCount(state: CommunityState): number {
  const openReports = state.reports.filter((r) => r.status === 'open').length;
  const held = (status: ModerationStatus) =>
    status === 'pending' || status === 'crisis_hold';
  const pendingPosts = state.posts.filter((p) => held(p.status)).length;
  const pendingComments = state.posts.reduce(
    (sum, p) => sum + p.comments.filter((c) => held(c.status)).length,
    0,
  );
  return openReports + pendingPosts + pendingComments;
}
