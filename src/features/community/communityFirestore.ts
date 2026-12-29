/**
 * Community Firestore data layer.
 *
 * Every function takes the Firestore handle explicitly so the same code
 * can run against the app database and the emulator tests. The rules in
 * `firestore.rules` remain the source of truth: this module only builds
 * documents that satisfy them and never writes server-owned aggregates.
 *
 * Guests can read approved content; writes require a verified account.
 * The UI keeps the local prototype for guests, so this module is only
 * used for signed-in viewers.
 */
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  where,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import { assessCommunityText } from './communitySafety';
import {
  COMMENT_BODY_MAX,
  COMMENT_COOLDOWN_MS,
  POST_BODY_MAX,
  POST_COOLDOWN_MS,
  POST_TITLE_MAX,
  REPORT_COOLDOWN_MS,
} from './communityLimits';
import type {
  CommunityComment,
  CommunityPost,
  CommunityRole,
  CommunityTopic,
  DoctorVerification,
  ModerationAction,
  ModerationActionLog,
  ModerationReason,
  ModerationReport,
  ModerationStatus,
  SafetyFlag,
  VoteValue,
} from './communityTypes';

export const COMMUNITY_POSTS_LIMIT = 50;
export const COMMUNITY_COMMENTS_LIMIT = 100;
export const COMMUNITY_REPORTS_LIMIT = 100;
export const COMMUNITY_LOGS_LIMIT = 100;
export const COMMUNITY_BADGES_LIMIT = 100;
export const COMMUNITY_VOTES_LIMIT = 500;

/** Signed-in viewer as resolved from Auth, claims, moderator grant, and badge. */
export interface CommunityViewer {
  uid: string;
  /** Effective role for permissions (admin > moderator > doctor > member). */
  role: CommunityRole;
  canWrite: boolean;
  /** True when the verifiedDoctor claim AND an active badge are present. */
  isVerifiedDoctor?: boolean;
}

export type CommunityTargetType = 'post' | 'comment';
export type CommunityModerationAction = Extract<
  ModerationAction,
  'approve' | 'hide' | 'remove' | 'lock' | 'unlock'
>;
export type CommunityCommentAction = Extract<
  CommunityModerationAction,
  'approve' | 'hide' | 'remove'
>;

export function isModeratorRole(role: CommunityRole): boolean {
  return role === 'moderator' || role === 'admin';
}

export type CommunityWriteErrorCode =
  | 'not-verified'
  | 'not-moderator'
  | 'not-admin'
  | 'not-found'
  | 'rate-limited';

export class CommunityWriteError extends Error {
  readonly code: CommunityWriteErrorCode;
  readonly retryAfterMs?: number;
  constructor(code: CommunityWriteErrorCode, retryAfterMs?: number) {
    super(code);
    this.name = 'CommunityWriteError';
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

export function canVoteOn(authorId: string, viewer: CommunityViewer): boolean {
  return viewer.canWrite && Boolean(viewer.uid) && authorId !== viewer.uid;
}

export interface RateLimitState {
  lastPostAt: number;
  lastCommentAt: number;
  lastReportAt: number;
}

export type RateLimitKind = 'post' | 'comment' | 'report';

const RATE_LIMIT_FIELD: Record<RateLimitKind, keyof RateLimitState> = {
  post: 'lastPostAt',
  comment: 'lastCommentAt',
  report: 'lastReportAt',
};

const RATE_LIMIT_COOLDOWN: Record<RateLimitKind, number> = {
  post: POST_COOLDOWN_MS,
  comment: COMMENT_COOLDOWN_MS,
  report: REPORT_COOLDOWN_MS,
};

export function mapRateLimitDoc(raw: Record<string, unknown>): RateLimitState {
  return {
    lastPostAt: asNumber(raw.lastPostAt),
    lastCommentAt: asNumber(raw.lastCommentAt),
    lastReportAt: asNumber(raw.lastReportAt),
  };
}

export function planRateLimitUpdate(
  current: RateLimitState | null,
  kind: RateLimitKind,
  now: number,
  alsoReport = false,
): RateLimitState {
  return {
    lastPostAt: kind === 'post' ? now : current?.lastPostAt ?? 0,
    lastCommentAt: kind === 'comment' ? now : current?.lastCommentAt ?? 0,
    lastReportAt: kind === 'report' || alsoReport ? now : current?.lastReportAt ?? 0,
  };
}

export function rateLimitRemainingMs(
  current: RateLimitState | null,
  kind: RateLimitKind,
  now: number,
): number {
  if (!current) return 0;
  const last = current[RATE_LIMIT_FIELD[kind]];
  return last ? Math.max(0, RATE_LIMIT_COOLDOWN[kind] - (now - last)) : 0;
}

export function assertRateLimit(
  current: RateLimitState | null,
  kind: RateLimitKind,
  now: number,
): void {
  const remaining = rateLimitRemainingMs(current, kind, now);
  if (remaining > 0) throw new CommunityWriteError('rate-limited', remaining);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asBool(value: unknown): boolean {
  return value === true;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function timestampMillis(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis?: unknown }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  return 0;
}

function isoDate(value: unknown): string {
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis?: unknown }).toMillis === 'function'
  ) {
    return new Date((value as { toMillis: () => number }).toMillis())
      .toISOString()
      .slice(0, 10);
  }
  const ms = timestampMillis(value);
  return ms > 0 ? new Date(ms).toISOString().slice(0, 10) : '';
}

function isPermissionDenied(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const { code, message } = err as { code?: unknown; message?: unknown };
  if (typeof code === 'string') {
    const normalized = code.trim().toLowerCase();
    if (normalized === 'permission-denied' || normalized === 'firestore/permission-denied') {
      return true;
    }
  }
  return typeof message === 'string'
    ? /permission[-_ ]denied|missing or insufficient permissions/i.test(message)
    : false;
}

/** Rules-safe pseudonym: 2-40 chars, no email '@', never empty. */
export function normalizeHandle(raw: string, uid: string): string {
  const cleaned = raw
    .replace(/@/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
  if (cleaned.length >= 2) return cleaned;
  const suffix = uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6);
  return suffix ? `Peer-${suffix}` : 'Peer';
}

export function mapPostDoc(
  id: string,
  raw: Record<string, unknown>,
  viewerUid: string,
  myVote?: VoteValue,
): CommunityPost {
  return {
    id,
    authorId: asString(raw.authorUid),
    authorHandle: asString(raw.authorHandle, 'Peer'),
    authorRole: raw.authorRoleSnapshot === 'verified_doctor' ? 'verified_doctor' : 'member',
    topic: (asString(raw.topic, 'coping') as CommunityTopic) || 'coping',
    title: asString(raw.title),
    body: asString(raw.body),
    status: (asString(raw.status, 'approved') as ModerationStatus) || 'approved',
    locked: asBool(raw.locked),
    safetyFlags: asStringArray(raw.safetyFlags) as SafetyFlag[],
    votes: myVote && viewerUid ? { [viewerUid]: myVote } : {},
    upvotes: asNumber(raw.upvotes),
    downvotes: asNumber(raw.downvotes),
    score: asNumber(raw.voteScore),
    comments: [],
    createdAt: asNumber(raw.createdAt),
  };
}

export function mapCommentDoc(
  id: string,
  postId: string,
  raw: Record<string, unknown>,
  viewerUid: string,
  myVote?: VoteValue,
): CommunityComment {
  return {
    id,
    postId,
    authorId: asString(raw.authorUid),
    authorHandle: asString(raw.authorHandle, 'Peer'),
    authorRole: raw.authorRoleSnapshot === 'verified_doctor' ? 'verified_doctor' : 'member',
    body: asString(raw.body),
    status: (asString(raw.status, 'approved') as ModerationStatus) || 'approved',
    safetyFlags: asStringArray(raw.safetyFlags) as SafetyFlag[],
    votes: myVote && viewerUid ? { [viewerUid]: myVote } : {},
    upvotes: asNumber(raw.upvotes),
    downvotes: asNumber(raw.downvotes),
    score: asNumber(raw.voteScore),
    createdAt: asNumber(raw.createdAt),
  };
}

export function mapReportDoc(
  id: string,
  raw: Record<string, unknown>,
): ModerationReport {
  return {
    id,
    targetType: raw.targetType === 'comment' ? 'comment' : 'post',
    targetId: asString(raw.targetId),
    postId: asString(raw.postId),
    reporterId: asString(raw.reporterUid),
    reason: (asString(raw.reason, 'other') as ModerationReason) || 'other',
    note: asString(raw.note),
    status: raw.status === 'resolved' ? 'resolved' : 'open',
    createdAt: asNumber(raw.createdAt),
  };
}

export function mapLogDoc(
  id: string,
  raw: Record<string, unknown>,
): ModerationActionLog {
  return {
    id,
    actorId: asString(raw.actorUid),
    actorRole: raw.actorRole === 'admin' ? 'admin' : 'moderator',
    targetType:
      raw.targetType === 'comment'
        ? 'comment'
        : raw.targetType === 'doctor-badge'
          ? 'doctor-badge'
          : 'post',
    targetId: asString(raw.targetId),
    action: (asString(raw.action, 'hide') as ModerationAction) || 'hide',
    previousStatus: asString(raw.previousStatus),
    nextStatus: asString(raw.nextStatus),
    reason: asString(raw.reason),
    createdAt: asNumber(raw.createdAt),
  };
}

export function mapDoctorBadgeDoc(
  uid: string,
  raw: Record<string, unknown>,
): DoctorVerification {
  const status =
    raw.status === 'verified' || raw.status === 'revoked' || raw.status === 'expired'
      ? raw.status
      : 'expired';
  const specialty = asString(raw.specialty);
  return {
    authorId: uid,
    displayName: asString(raw.displayName, 'Verified clinician'),
    specialty: { en: specialty, bn: specialty },
    registryLabel: asString(raw.registryLabel),
    status,
    verifiedAt: isoDate(raw.verifiedAt),
    expiresAt: isoDate(raw.expiresAt),
    isDemoSample: false,
  };
}

export interface CreatePostInput {
  topic: CommunityTopic;
  title: string;
  body: string;
  authorHandle: string;
}

export interface CreateCommentInput {
  body: string;
  authorHandle: string;
}

export interface PlannedWrite {
  data: Record<string, unknown>;
  report: Record<string, unknown> | null;
  held: boolean;
  flags: SafetyFlag[];
  hasPii: boolean;
}

function authorRoleFor(viewer: CommunityViewer): 'member' | 'verified_doctor' {
  return viewer.isVerifiedDoctor ? 'verified_doctor' : 'member';
}

function buildReport(
  viewer: CommunityViewer,
  targetType: CommunityTargetType,
  targetId: string,
  postId: string,
  reason: ModerationReason,
  note: string,
  now: number,
): Record<string, unknown> {
  return {
    targetType,
    targetId,
    postId,
    reporterUid: viewer.uid,
    reason,
    note: note.slice(0, 400),
    status: 'open',
    createdAt: now,
  };
}

function holdReason(flags: SafetyFlag[]): ModerationReason {
  return flags.includes('crisis') ? 'crisis-risk' : 'medical-advice';
}

export function planPostWrite(
  viewer: CommunityViewer,
  input: CreatePostInput,
  postId: string,
  now: number,
): PlannedWrite {
  const title = input.title.trim().slice(0, POST_TITLE_MAX);
  const body = input.body.trim().slice(0, POST_BODY_MAX);
  const safety = assessCommunityText(`${title}\n${body}`);
  const role = authorRoleFor(viewer);
  const data: Record<string, unknown> = {
    authorUid: viewer.uid,
    authorHandle: normalizeHandle(input.authorHandle, viewer.uid),
    authorRoleSnapshot: role,
    topic: input.topic,
    title,
    body,
    status: safety.autoHold ? 'pending' : 'approved',
    locked: false,
    safetyFlags: safety.flags,
    voteScore: 0,
    upvotes: 0,
    downvotes: 0,
    commentCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  if (role === 'verified_doctor') data.doctorBadgeId = viewer.uid;
  return {
    data,
    report: safety.autoHold
      ? buildReport(
          viewer,
          'post',
          postId,
          postId,
          holdReason(safety.flags),
          `Auto-flagged: ${safety.flags.join(', ')}`,
          now,
        )
      : null,
    held: safety.autoHold,
    flags: safety.flags,
    hasPii: safety.hasPii,
  };
}

export function planCommentWrite(
  viewer: CommunityViewer,
  input: CreateCommentInput,
  postId: string,
  commentId: string,
  now: number,
): PlannedWrite {
  const body = input.body.trim().slice(0, COMMENT_BODY_MAX);
  const safety = assessCommunityText(body);
  const role = authorRoleFor(viewer);
  const data: Record<string, unknown> = {
    authorUid: viewer.uid,
    authorHandle: normalizeHandle(input.authorHandle, viewer.uid),
    authorRoleSnapshot: role,
    body,
    status: safety.autoHold ? 'pending' : 'approved',
    safetyFlags: safety.flags,
    voteScore: 0,
    upvotes: 0,
    downvotes: 0,
    createdAt: now,
  };
  if (role === 'verified_doctor') data.doctorBadgeId = viewer.uid;
  return {
    data,
    report: safety.autoHold
      ? buildReport(
          viewer,
          'comment',
          commentId,
          postId,
          holdReason(safety.flags),
          `Auto-flagged: ${safety.flags.join(', ')}`,
          now,
        )
      : null,
    held: safety.autoHold,
    flags: safety.flags,
    hasPii: safety.hasPii,
  };
}

export type VotePlan = { remove: true } | { remove: false; data: Record<string, unknown> };

export interface VoteCounterPlan {
  upvotes: number;
  downvotes: number;
  voteScore: number;
}

/**
 * Counter delta for moving a target from `before` to `next` for this
 * viewer. The rules independently recompute the same delta from the
 * sibling vote document, so a client cannot inflate the aggregates.
 */
export function planVoteCounterUpdate(
  current: Record<string, unknown>,
  before: number,
  next: number,
): VoteCounterPlan {
  return {
    upvotes:
      asNumber(current.upvotes) +
      (next === 1 ? 1 : 0) -
      (before === 1 ? 1 : 0),
    downvotes:
      asNumber(current.downvotes) +
      (next === -1 ? 1 : 0) -
      (before === -1 ? 1 : 0),
    voteScore: asNumber(current.voteScore) + next - before,
  };
}

export function planVoteWrite(
  viewer: CommunityViewer,
  targetType: CommunityTargetType,
  postId: string,
  targetId: string,
  value: VoteValue,
  current: VoteValue | undefined,
  now: number,
): VotePlan {
  if (current === value) return { remove: true };
  return {
    remove: false,
    data: {
      targetType,
      targetId,
      postId,
      uid: viewer.uid,
      value,
      updatedAt: now,
    },
  };
}

export function planReportWrite(
  viewer: CommunityViewer,
  targetType: CommunityTargetType,
  targetId: string,
  postId: string,
  reason: ModerationReason,
  note: string,
  now: number,
): Record<string, unknown> {
  return buildReport(viewer, targetType, targetId, postId, reason, note, now);
}

export interface ModerationPlan {
  previousStatus: string;
  nextStatus: string;
  status?: ModerationStatus;
  locked?: boolean;
}

export function planModerationUpdate(
  action: CommunityModerationAction,
  currentStatus: ModerationStatus,
  currentLocked: boolean,
): ModerationPlan {
  if (action === 'lock' || action === 'unlock') {
    return {
      previousStatus: String(currentLocked),
      nextStatus: String(action === 'lock'),
      locked: action === 'lock',
    };
  }
  const status: ModerationStatus =
    action === 'approve' ? 'approved' : action === 'hide' ? 'hidden' : 'removed';
  return { previousStatus: currentStatus, nextStatus: status, status };
}

export function buildModerationLog(
  viewer: CommunityViewer,
  targetType: 'post' | 'comment' | 'doctor-badge',
  targetId: string,
  action: ModerationAction,
  previousStatus: string,
  nextStatus: string,
  reason: string,
  now: number,
): Record<string, unknown> {
  return {
    actorUid: viewer.uid,
    actorRole: viewer.role === 'admin' ? 'admin' : 'moderator',
    targetType,
    targetId,
    action,
    previousStatus: previousStatus.slice(0, 40),
    nextStatus: nextStatus.slice(0, 40),
    reason: (reason.trim() || action).slice(0, 300),
    createdAt: now,
  };
}

function assertWritable(viewer: CommunityViewer): void {
  if (!viewer.uid || !viewer.canWrite) throw new CommunityWriteError('not-verified');
}

function assertModerator(viewer: CommunityViewer): void {
  assertWritable(viewer);
  if (!isModeratorRole(viewer.role)) throw new CommunityWriteError('not-moderator');
}

function assertAdmin(viewer: CommunityViewer): void {
  assertWritable(viewer);
  if (viewer.role !== 'admin') throw new CommunityWriteError('not-admin');
}

export async function createCommunityPost(
  db: Firestore,
  viewer: CommunityViewer,
  input: CreatePostInput,
): Promise<{ id: string; held: boolean; flags: SafetyFlag[]; hasPii: boolean }> {
  assertWritable(viewer);
  const postRef = doc(collection(db, 'communityPosts'));
  const rateRef = doc(db, 'communityRateLimits', viewer.uid);
  const now = Date.now();
  const plan = planPostWrite(viewer, input, postRef.id, now);
  const reportRef = plan.report
    ? doc(db, 'communityReports', `post_${postRef.id}_${viewer.uid}`)
    : null;
  await runTransaction(db, async (tx) => {
    const rateSnap = await tx.get(rateRef);
    const current = rateSnap.exists() ? mapRateLimitDoc(rateSnap.data()) : null;
    assertRateLimit(current, 'post', now);
    if (plan.report && !plan.held) assertRateLimit(current, 'report', now);
    tx.set(postRef, plan.data);
    if (reportRef && plan.report) tx.set(reportRef, plan.report);
    tx.set(rateRef, {
      uid: viewer.uid,
      ...planRateLimitUpdate(current, 'post', now, Boolean(plan.report)),
    });
  });
  return { id: postRef.id, held: plan.held, flags: plan.flags, hasPii: plan.hasPii };
}

export async function createCommunityComment(
  db: Firestore,
  viewer: CommunityViewer,
  postId: string,
  input: CreateCommentInput,
): Promise<{ id: string; held: boolean; flags: SafetyFlag[]; hasPii: boolean }> {
  assertWritable(viewer);
  const postRef = doc(db, 'communityPosts', postId);
  const commentRef = doc(collection(db, 'communityPosts', postId, 'comments'));
  const rateRef = doc(db, 'communityRateLimits', viewer.uid);
  const now = Date.now();
  const plan = planCommentWrite(viewer, input, postId, commentRef.id, now);
  await runTransaction(db, async (tx) => {
    const postSnap = await tx.get(postRef);
    const rateSnap = await tx.get(rateRef);
    if (!postSnap.exists()) throw new CommunityWriteError('not-found');
    const current = rateSnap.exists() ? mapRateLimitDoc(rateSnap.data()) : null;
    assertRateLimit(current, 'comment', now);
    if (plan.report && !plan.held) assertRateLimit(current, 'report', now);
    tx.set(commentRef, plan.data);
    if (plan.report) {
      tx.set(
        doc(db, 'communityReports', `comment_${commentRef.id}_${viewer.uid}`),
        plan.report,
      );
    }
    tx.update(postRef, {
      commentCount: asNumber(postSnap.data().commentCount) + 1,
      lastCommentId: commentRef.id,
      updatedAt: now,
    });
    tx.set(rateRef, {
      uid: viewer.uid,
      ...planRateLimitUpdate(current, 'comment', now, Boolean(plan.report)),
    });
  });
  return { id: commentRef.id, held: plan.held, flags: plan.flags, hasPii: plan.hasPii };
}

export async function setCommunityVote(
  db: Firestore,
  viewer: CommunityViewer,
  targetType: CommunityTargetType,
  postId: string,
  targetId: string,
  value: VoteValue,
  current: VoteValue | undefined,
): Promise<void> {
  assertWritable(viewer);
  const voteRef = doc(db, 'communityVotes', `${targetType}_${targetId}_${viewer.uid}`);
  const targetRef =
    targetType === 'post'
      ? doc(db, 'communityPosts', postId)
      : doc(db, 'communityPosts', postId, 'comments', targetId);
  const now = Date.now();
  const plan = planVoteWrite(viewer, targetType, postId, targetId, value, current, now);
  await runTransaction(db, async (tx) => {
    const targetSnap = await tx.get(targetRef);
    if (!targetSnap.exists()) throw new CommunityWriteError('not-found');
    const voteSnap = await tx.get(voteRef);
    const before = voteSnap.exists() ? (voteSnap.data().value as VoteValue) : 0;
    const next = plan.remove ? 0 : value;
    if (before === next) return;
    const counters = planVoteCounterUpdate(
      targetSnap.data() as Record<string, unknown>,
      before,
      next,
    );
    if (next === 0) {
      tx.delete(voteRef);
    } else if (!plan.remove) {
      tx.set(voteRef, plan.data);
    }
    tx.update(targetRef, {
      ...counters,
      ...(targetType === 'post' ? { updatedAt: now } : {}),
    });
  });
}

export async function createCommunityReport(
  db: Firestore,
  viewer: CommunityViewer,
  targetType: CommunityTargetType,
  targetId: string,
  postId: string,
  reason: ModerationReason,
  note: string,
): Promise<{ duplicate: boolean }> {
  assertWritable(viewer);
  const reportRef = doc(db, 'communityReports', `${targetType}_${targetId}_${viewer.uid}`);
  // A deterministic id makes repeat reports idempotent. Check first so a
  // duplicate never consumes the reporter's cooldown. An absent report is
  // not readable, so a permission denial here just means "try to create it".
  try {
    const existing = await getDoc(reportRef);
    if (existing.exists()) return { duplicate: true };
  } catch (err) {
    if (!isPermissionDenied(err)) throw err;
  }
  const rateRef = doc(db, 'communityRateLimits', viewer.uid);
  const now = Date.now();
  try {
    await runTransaction(db, async (tx) => {
      const rateSnap = await tx.get(rateRef);
      const current = rateSnap.exists() ? mapRateLimitDoc(rateSnap.data()) : null;
      assertRateLimit(current, 'report', now);
      tx.set(
        reportRef,
        planReportWrite(viewer, targetType, targetId, postId, reason, note, now),
      );
      tx.set(rateRef, {
        uid: viewer.uid,
        ...planRateLimitUpdate(current, 'report', now),
      });
    });
    return { duplicate: false };
  } catch (err) {
    if (isPermissionDenied(err)) {
      try {
        const check = await getDoc(reportRef);
        if (check.exists()) return { duplicate: true };
      } catch {
        // Missing report is not readable; surface the original failure.
      }
    }
    throw err;
  }
}

export async function moderateCommunityPost(
  db: Firestore,
  viewer: CommunityViewer,
  postId: string,
  action: CommunityModerationAction,
  reason: string,
): Promise<void> {
  assertModerator(viewer);
  const postRef = doc(db, 'communityPosts', postId);
  const logRef = doc(collection(db, 'moderationLogs'));
  const now = Date.now();
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(postRef);
    if (!snap.exists()) throw new Error('not-found');
    const raw = snap.data() as Record<string, unknown>;
    const plan = planModerationUpdate(
      action,
      (asString(raw.status, 'pending') as ModerationStatus) || 'pending',
      asBool(raw.locked),
    );
    const update: Record<string, unknown> = { updatedAt: now };
    if (plan.status) update.status = plan.status;
    if (typeof plan.locked === 'boolean') update.locked = plan.locked;
    tx.update(postRef, update);
    tx.set(
      logRef,
      buildModerationLog(
        viewer,
        'post',
        postId,
        action,
        plan.previousStatus,
        plan.nextStatus,
        reason,
        now,
      ),
    );
  });
}

export async function moderateCommunityComment(
  db: Firestore,
  viewer: CommunityViewer,
  postId: string,
  commentId: string,
  action: CommunityCommentAction,
  reason: string,
): Promise<void> {
  assertModerator(viewer);
  const commentRef = doc(db, 'communityPosts', postId, 'comments', commentId);
  const logRef = doc(collection(db, 'moderationLogs'));
  const now = Date.now();
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(commentRef);
    if (!snap.exists()) throw new Error('not-found');
    const raw = snap.data() as Record<string, unknown>;
    const plan = planModerationUpdate(
      action,
      (asString(raw.status, 'pending') as ModerationStatus) || 'pending',
      false,
    );
    if (!plan.status) throw new Error('invalid-action');
    tx.update(commentRef, { status: plan.status });
    tx.set(
      logRef,
      buildModerationLog(
        viewer,
        'comment',
        commentId,
        action,
        plan.previousStatus,
        plan.nextStatus,
        reason,
        now,
      ),
    );
  });
}

export async function resolveCommunityReport(
  db: Firestore,
  viewer: CommunityViewer,
  reportId: string,
): Promise<void> {
  assertModerator(viewer);
  const reportRef = doc(db, 'communityReports', reportId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(reportRef);
    if (!snap.exists()) throw new Error('not-found');
    tx.update(reportRef, { status: 'resolved' });
  });
}

export async function deleteCommunityPost(
  db: Firestore,
  viewer: CommunityViewer,
  postId: string,
): Promise<void> {
  assertWritable(viewer);
  await deleteDoc(doc(db, 'communityPosts', postId));
}

export async function deleteCommunityComment(
  db: Firestore,
  viewer: CommunityViewer,
  postId: string,
  commentId: string,
): Promise<void> {
  assertWritable(viewer);
  const postRef = doc(db, 'communityPosts', postId);
  const commentRef = doc(db, 'communityPosts', postId, 'comments', commentId);
  const now = Date.now();
  await runTransaction(db, async (tx) => {
    const commentSnap = await tx.get(commentRef);
    if (!commentSnap.exists()) return;
    const postSnap = await tx.get(postRef);
    tx.delete(commentRef);
    if (postSnap.exists()) {
      tx.update(postRef, {
        commentCount: Math.max(0, asNumber(postSnap.data().commentCount) - 1),
        lastCommentId: commentId,
        updatedAt: now,
      });
    }
  });
}

export interface DoctorBadgeInput {
  uid: string;
  displayName: string;
  specialty: string;
  registryLabel: string;
  status: 'verified' | 'revoked' | 'expired';
  expiresAt: Date;
  auditNote: string;
}

export async function upsertCommunityDoctorBadge(
  db: Firestore,
  viewer: CommunityViewer,
  input: DoctorBadgeInput,
): Promise<void> {
  assertAdmin(viewer);
  const badgeRef = doc(db, 'doctorBadges', input.uid.trim());
  const logRef = doc(collection(db, 'moderationLogs'));
  const now = Date.now();
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(badgeRef);
    const existing = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    const previousStatus = existing ? asString(existing.status, 'unverified') : 'unverified';
    let verifiedAt =
      existing && existing.verifiedAt && typeof existing.verifiedAt === 'object'
        ? existing.verifiedAt
        : Timestamp.fromMillis(now);
    let expiresAt = Timestamp.fromDate(input.expiresAt);
    // Revoked/expired badges may carry a past expiry; the rules still
    // require expiresAt > verifiedAt, so fall back to inert dates.
    if (timestampMillis(expiresAt) <= timestampMillis(verifiedAt)) {
      verifiedAt = Timestamp.fromMillis(0);
      expiresAt = Timestamp.fromMillis(1);
    }
    tx.set(badgeRef, {
      displayName: input.displayName.trim().slice(0, 120),
      specialty: input.specialty.trim().slice(0, 120),
      registryLabel: input.registryLabel.trim().slice(0, 40),
      status: input.status,
      verifiedAt,
      expiresAt,
      verifiedByUid: viewer.uid,
      auditNote: input.auditNote.trim().slice(0, 300),
    });
    tx.set(
      logRef,
      buildModerationLog(
        viewer,
        'doctor-badge',
        input.uid.trim(),
        input.status === 'verified' ? 'verify-doctor' : 'revoke-doctor',
        previousStatus,
        input.status,
        input.auditNote || input.status,
        now,
      ),
    );
  });
}

export type PostsCallback = (posts: CommunityPost[], error?: Error) => void;

export function subscribeCommunityPosts(
  db: Firestore,
  viewer: CommunityViewer,
  cb: PostsCallback,
): Unsubscribe {
  const col = collection(db, 'communityPosts');
  const unsubs: Unsubscribe[] = [];

  if (isModeratorRole(viewer.role)) {
    return onSnapshot(
      query(col, limit(COMMUNITY_POSTS_LIMIT)),
      (snap) => {
        const posts = snap.docs.map((d) =>
          mapPostDoc(d.id, d.data() as Record<string, unknown>, viewer.uid),
        );
        posts.sort((a, b) => b.createdAt - a.createdAt);
        cb(posts);
      },
      (err) => cb([], err as Error),
    );
  }

  const approved = new Map<string, CommunityPost>();
  const own = new Map<string, CommunityPost>();
  const emit = () => {
    const merged = new Map(approved);
    own.forEach((post, id) => merged.set(id, post));
    const posts = [...merged.values()].sort((a, b) => b.createdAt - a.createdAt);
    cb(posts);
  };

  unsubs.push(
    onSnapshot(
      query(col, where('status', '==', 'approved'), limit(COMMUNITY_POSTS_LIMIT)),
      (snap) => {
        approved.clear();
        snap.docs.forEach((d) =>
          approved.set(d.id, mapPostDoc(d.id, d.data() as Record<string, unknown>, viewer.uid)),
        );
        emit();
      },
      (err) => cb([...approved.values()], err as Error),
    ),
  );

  if (viewer.uid) {
    unsubs.push(
      onSnapshot(
        query(col, where('authorUid', '==', viewer.uid), limit(COMMUNITY_POSTS_LIMIT)),
        (snap) => {
          own.clear();
          snap.docs.forEach((d) =>
            own.set(d.id, mapPostDoc(d.id, d.data() as Record<string, unknown>, viewer.uid)),
          );
          emit();
        },
        (err) => cb([...approved.values(), ...own.values()], err as Error),
      ),
    );
  }

  return () => unsubs.forEach((unsub) => unsub());
}

export type CommentsCallback = (comments: CommunityComment[], error?: Error) => void;

export function subscribeCommunityComments(
  db: Firestore,
  viewer: CommunityViewer,
  postId: string,
  cb: CommentsCallback,
): Unsubscribe {
  const col = collection(db, 'communityPosts', postId, 'comments');
  const source = isModeratorRole(viewer.role)
    ? query(col, limit(COMMUNITY_COMMENTS_LIMIT))
    : query(col, where('status', '==', 'approved'), limit(COMMUNITY_COMMENTS_LIMIT));
  return onSnapshot(
    source,
    (snap) => {
      const comments = snap.docs.map((d) =>
        mapCommentDoc(d.id, postId, d.data() as Record<string, unknown>, viewer.uid),
      );
      comments.sort((a, b) => a.createdAt - b.createdAt);
      cb(comments);
    },
    (err) => cb([], err as Error),
  );
}

export type VotesCallback = (votes: Record<string, VoteValue>, error?: Error) => void;

export function subscribeCommunityVotes(
  db: Firestore,
  uid: string,
  cb: VotesCallback,
): Unsubscribe {
  if (!uid) return () => undefined;
  return onSnapshot(
    query(
      collection(db, 'communityVotes'),
      where('uid', '==', uid),
      limit(COMMUNITY_VOTES_LIMIT),
    ),
    (snap) => {
      const votes: Record<string, VoteValue> = {};
      snap.docs.forEach((d) => {
        const raw = d.data() as Record<string, unknown>;
        const value = raw.value;
        if (value === 1 || value === -1) {
          votes[`${asString(raw.targetType)}_${asString(raw.targetId)}`] = value;
        }
      });
      cb(votes);
    },
    (err) => cb({}, err as Error),
  );
}

export type ReportsCallback = (reports: ModerationReport[], error?: Error) => void;

export function subscribeCommunityReports(
  db: Firestore,
  viewer: CommunityViewer,
  cb: ReportsCallback,
): Unsubscribe {
  if (!isModeratorRole(viewer.role)) return () => undefined;
  return onSnapshot(
    query(
      collection(db, 'communityReports'),
      where('status', '==', 'open'),
      limit(COMMUNITY_REPORTS_LIMIT),
    ),
    (snap) => {
      const reports = snap.docs.map((d) =>
        mapReportDoc(d.id, d.data() as Record<string, unknown>),
      );
      reports.sort((a, b) => b.createdAt - a.createdAt);
      cb(reports);
    },
    (err) => cb([], err as Error),
  );
}

export type LogsCallback = (logs: ModerationActionLog[], error?: Error) => void;

export function subscribeModerationLogs(
  db: Firestore,
  viewer: CommunityViewer,
  cb: LogsCallback,
): Unsubscribe {
  if (!isModeratorRole(viewer.role)) return () => undefined;
  const col = collection(db, 'moderationLogs');
  const source =
    viewer.role === 'admin'
      ? query(col, limit(COMMUNITY_LOGS_LIMIT))
      : query(col, where('actorUid', '==', viewer.uid), limit(COMMUNITY_LOGS_LIMIT));
  return onSnapshot(
    source,
    (snap) => {
      const logs = snap.docs.map((d) => mapLogDoc(d.id, d.data() as Record<string, unknown>));
      logs.sort((a, b) => b.createdAt - a.createdAt);
      cb(logs);
    },
    (err) => cb([], err as Error),
  );
}

export type BadgesCallback = (
  badges: Record<string, DoctorVerification>,
  error?: Error,
) => void;

export function subscribeDoctorBadges(db: Firestore, cb: BadgesCallback): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'doctorBadges'), limit(COMMUNITY_BADGES_LIMIT)),
    (snap) => {
      const badges: Record<string, DoctorVerification> = {};
      snap.docs.forEach((d) => {
        badges[d.id] = mapDoctorBadgeDoc(d.id, d.data() as Record<string, unknown>);
      });
      cb(badges);
    },
    (err) => cb({}, err as Error),
  );
}
