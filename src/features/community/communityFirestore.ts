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
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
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
export const COMMUNITY_QUEUE_LIMIT = 100;
export const COMMUNITY_SAVES_LIMIT = 200;
export const COMMUNITY_RESTRICTIONS_LIMIT = 100;
export const COMMUNITY_APPEALS_LIMIT = 100;
export const COMMUNITY_DOCTOR_REQUESTS_LIMIT = 100;
export const COMMUNITY_NOTES_LIMIT = 200;
/** Max content-warning label length (mirrored in firestore.rules). */
export const CONTENT_WARNING_MAX = 120;
export const DEFAULT_AUTO_HIDE_THRESHOLD = 3;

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
export type CommunityModerationAction =
  | Extract<ModerationAction, 'approve' | 'hide' | 'remove' | 'lock' | 'unlock'>
  | 'pin'
  | 'unpin';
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
  | 'rate-limited'
  | 'posting-paused'
  | 'restricted'
  | 'banned'
  | 'self-vote'
  | 'crisis-vote'
  | 'held-edit'
  | 'locked'
  | 'invalid';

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

// ---------------------------------------------------------------
// Slice C types. Defined locally so slice A owns communityTypes.ts;
// the coordinator should sync these names/fields into the shared
// types file after merge. Firestore field names match exactly.
// ---------------------------------------------------------------
export interface CommunitySettings {
  postingPaused: boolean;
  preModeration: boolean;
  /** Distinct reports that auto-hide content. Mod/admin-readable only. */
  autoHideThreshold: number;
  updatedAt: number;
  updatedBy: string;
}
export type PublicCommunitySettings = Pick<
  CommunitySettings,
  'postingPaused' | 'preModeration' | 'updatedAt'
>;
export const DEFAULT_COMMUNITY_SETTINGS: CommunitySettings = {
  postingPaused: false,
  preModeration: false,
  autoHideThreshold: DEFAULT_AUTO_HIDE_THRESHOLD,
  updatedAt: 0,
  updatedBy: '',
};
export type RestrictionKind = 'muted' | 'banned';
export interface CommunityRestriction {
  uid: string;
  kind: RestrictionKind;
  status: 'active' | 'revoked';
  reason: string;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  /** Epoch millis; 0 = permanent until revoked. */
  expiresAt: number;
}
export interface CommunityAppeal {
  uid: string;
  restrictionKind: RestrictionKind | 'none';
  message: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
  updatedAt: number;
  reviewedBy: string;
  reviewedAt: number;
  reviewNote: string;
}
export interface DoctorVerificationRequest {
  uid: string;
  displayName: string;
  specialty: string;
  registryLabel: string;
  note: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
  updatedAt: number;
  reviewedBy: string;
  reviewedAt: number;
  reviewNote: string;
}
export interface CommunitySave {
  id: string;
  uid: string;
  postId: string;
  createdAt: number;
}
/** Private moderator note on a post/comment (moderationNotes). */
export interface ModerationNote {
  id: string;
  targetType: CommunityTargetType;
  targetId: string;
  postId: string;
  authorUid: string;
  authorRole: 'moderator' | 'admin';
  body: string;
  createdAt: number;
}
export type ReportTriageStatus = 'open' | 'triaged' | 'resolved' | 'dismissed';
export interface CommunityReportRecord extends Omit<
  ModerationReport,
  'status'
> {
  status: ReportTriageStatus;
  triagedBy: string;
  triagedAt: number;
  resolutionNote: string;
}
export interface CommunityPostRecord extends CommunityPost {
  pinned: boolean;
  pinnedAt: number;
  editedAt: number;
  reportCount: number;
  commentCount: number;
}
export interface CommunityCommentRecord extends CommunityComment {
  editedAt: number;
  reportCount: number;
}
export type CommunityLogTargetType =
  | 'post'
  | 'comment'
  | 'doctor-badge'
  | 'user'
  | 'settings'
  | 'report'
  | 'appeal'
  | 'doctor-request';
export type CommunityLogAction =
  | ModerationAction
  | 'pin'
  | 'unpin'
  | 'restrict'
  | 'revoke-restriction'
  | 'settings-update'
  | 'report-triage'
  | 'appeal-approve'
  | 'appeal-reject'
  | 'doctor-request-approve'
  | 'doctor-request-reject';
export interface ModerationQueue {
  /** Pending posts/comments (includes crisis holds). */
  pendingPosts: CommunityPostRecord[];
  pendingComments: CommunityCommentRecord[];
  /** Pending + crisis flag: review first. */
  crisisHoldPosts: CommunityPostRecord[];
  crisisHoldComments: CommunityCommentRecord[];
  /** Approved/hidden content with distinct reports, most-reported first. */
  reportedPosts: CommunityPostRecord[];
  reportedComments: CommunityCommentRecord[];
  openReports: CommunityReportRecord[];
}

export function canVoteOn(authorId: string, viewer: CommunityViewer): boolean {
  return viewer.canWrite && Boolean(viewer.uid) && authorId !== viewer.uid;
}

/** No self-votes and never votes on crisis-flagged or unapproved content. */
export function canVoteOnTarget(
  target: {
    authorId: string;
    status: ModerationStatus;
    safetyFlags: SafetyFlag[];
  },
  viewer: CommunityViewer,
): boolean {
  return (
    canVoteOn(target.authorId, viewer) &&
    target.status === 'approved' &&
    !target.safetyFlags.includes('crisis')
  );
}

export function isRestrictionActive(
  restriction: CommunityRestriction | null,
  now: number,
): boolean {
  return Boolean(
    restriction &&
    restriction.status === 'active' &&
    (restriction.expiresAt === 0 || restriction.expiresAt > now),
  );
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
    lastPostAt: kind === 'post' ? now : (current?.lastPostAt ?? 0),
    lastCommentAt: kind === 'comment' ? now : (current?.lastCommentAt ?? 0),
    lastReportAt:
      kind === 'report' || alsoReport ? now : (current?.lastReportAt ?? 0),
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
    if (
      normalized === 'permission-denied' ||
      normalized === 'firestore/permission-denied'
    ) {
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

/**
 * Client status mapping: Firestore stores crisis holds as
 * status='pending' + safetyFlags containing 'crisis'; the UI model
 * calls that 'crisis_hold'. The stored status never changes.
 */
export function clientModerationStatus(
  rawStatus: unknown,
  safetyFlags: SafetyFlag[],
): ModerationStatus {
  const status =
    (asString(rawStatus, 'approved') as ModerationStatus) || 'approved';
  if (status === 'pending' && safetyFlags.includes('crisis')) {
    return 'crisis_hold';
  }
  return status;
}

export function mapPostDoc(
  id: string,
  raw: Record<string, unknown>,
  viewerUid: string,
  myVote?: VoteValue,
): CommunityPost {
  const safetyFlags = asStringArray(raw.safetyFlags) as SafetyFlag[];
  const locked = asBool(raw.locked);
  return {
    id,
    authorId: asString(raw.authorUid),
    authorHandle: asString(raw.authorHandle, 'Peer'),
    authorRole:
      raw.authorRoleSnapshot === 'verified_doctor'
        ? 'verified_doctor'
        : 'member',
    topic: (asString(raw.topic, 'coping') as CommunityTopic) || 'coping',
    title: asString(raw.title),
    body: asString(raw.body),
    status: clientModerationStatus(raw.status, safetyFlags),
    locked,
    lockedComments: locked,
    pinned: asBool(raw.pinned),
    contentWarning:
      typeof raw.contentWarning === 'string' && raw.contentWarning
        ? raw.contentWarning
        : null,
    editedAt: asNumber(raw.editedAt) || null,
    reportCount: asNumber(raw.reportCount),
    safetyFlags,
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
  const safetyFlags = asStringArray(raw.safetyFlags) as SafetyFlag[];
  return {
    id,
    postId,
    authorId: asString(raw.authorUid),
    authorHandle: asString(raw.authorHandle, 'Peer'),
    authorRole:
      raw.authorRoleSnapshot === 'verified_doctor'
        ? 'verified_doctor'
        : 'member',
    parentCommentId:
      typeof raw.parentCommentId === 'string' && raw.parentCommentId
        ? raw.parentCommentId
        : null,
    body: asString(raw.body),
    status: clientModerationStatus(raw.status, safetyFlags),
    editedAt: asNumber(raw.editedAt) || null,
    reportCount: asNumber(raw.reportCount),
    safetyFlags,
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
    targetType: ([
      'post',
      'comment',
      'doctor-badge',
      'user',
      'settings',
      'report',
      'appeal',
      'doctor-request',
    ].includes(asString(raw.targetType))
      ? asString(raw.targetType)
      : 'post') as ModerationActionLog['targetType'],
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
    raw.status === 'verified' ||
    raw.status === 'revoked' ||
    raw.status === 'expired'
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

export function mapCommunityPostDoc(
  id: string,
  raw: Record<string, unknown>,
  viewerUid: string,
  myVote?: VoteValue,
): CommunityPostRecord {
  return {
    ...mapPostDoc(id, raw, viewerUid, myVote),
    pinned: asBool(raw.pinned),
    pinnedAt: asNumber(raw.pinnedAt),
    editedAt: asNumber(raw.editedAt),
    reportCount: asNumber(raw.reportCount),
    commentCount: asNumber(raw.commentCount),
  };
}

export function mapCommunityCommentDoc(
  id: string,
  postId: string,
  raw: Record<string, unknown>,
  viewerUid: string,
  myVote?: VoteValue,
): CommunityCommentRecord {
  return {
    ...mapCommentDoc(id, postId, raw, viewerUid, myVote),
    editedAt: asNumber(raw.editedAt),
    reportCount: asNumber(raw.reportCount),
  };
}

export function mapCommunityReportDoc(
  id: string,
  raw: Record<string, unknown>,
): CommunityReportRecord {
  const base = mapReportDoc(id, raw);
  const status: ReportTriageStatus =
    raw.status === 'triaged' ||
    raw.status === 'resolved' ||
    raw.status === 'dismissed'
      ? raw.status
      : 'open';
  return {
    ...base,
    status,
    triagedBy: asString(raw.triagedBy),
    triagedAt: asNumber(raw.triagedAt),
    resolutionNote: asString(raw.resolutionNote),
  };
}

export function mapCommunitySettingsDoc(
  raw: Record<string, unknown> | null,
): CommunitySettings {
  if (!raw) return { ...DEFAULT_COMMUNITY_SETTINGS };
  const threshold = asNumber(
    raw.autoHideThreshold,
    DEFAULT_AUTO_HIDE_THRESHOLD,
  );
  return {
    postingPaused: asBool(raw.postingPaused),
    preModeration: asBool(raw.preModeration),
    autoHideThreshold: Math.min(
      20,
      Math.max(1, Math.round(threshold) || DEFAULT_AUTO_HIDE_THRESHOLD),
    ),
    updatedAt: asNumber(raw.updatedAt),
    updatedBy: asString(raw.updatedBy),
  };
}

export function mapPublicCommunitySettingsDoc(
  raw: Record<string, unknown> | null,
): PublicCommunitySettings {
  const full = mapCommunitySettingsDoc(raw);
  return {
    postingPaused: full.postingPaused,
    preModeration: full.preModeration,
    updatedAt: full.updatedAt,
  };
}

export function mapRestrictionDoc(
  uid: string,
  raw: Record<string, unknown>,
): CommunityRestriction {
  return {
    uid,
    kind: raw.kind === 'banned' ? 'banned' : 'muted',
    status: raw.status === 'revoked' ? 'revoked' : 'active',
    reason: asString(raw.reason),
    createdBy: asString(raw.createdBy),
    createdAt: asNumber(raw.createdAt),
    updatedAt: asNumber(raw.updatedAt),
    expiresAt: asNumber(raw.expiresAt),
  };
}

export function mapAppealDoc(
  uid: string,
  raw: Record<string, unknown>,
): CommunityAppeal {
  return {
    uid,
    restrictionKind:
      raw.restrictionKind === 'muted' || raw.restrictionKind === 'banned'
        ? raw.restrictionKind
        : 'none',
    message: asString(raw.message),
    status:
      raw.status === 'approved' || raw.status === 'rejected'
        ? raw.status
        : 'pending',
    createdAt: asNumber(raw.createdAt),
    updatedAt: asNumber(raw.updatedAt),
    reviewedBy: asString(raw.reviewedBy),
    reviewedAt: asNumber(raw.reviewedAt),
    reviewNote: asString(raw.reviewNote),
  };
}

export function mapDoctorVerificationRequestDoc(
  uid: string,
  raw: Record<string, unknown>,
): DoctorVerificationRequest {
  return {
    uid,
    displayName: asString(raw.displayName),
    specialty: asString(raw.specialty),
    registryLabel: asString(raw.registryLabel),
    note: asString(raw.note),
    status:
      raw.status === 'approved' || raw.status === 'rejected'
        ? raw.status
        : 'pending',
    createdAt: asNumber(raw.createdAt),
    updatedAt: asNumber(raw.updatedAt),
    reviewedBy: asString(raw.reviewedBy),
    reviewedAt: asNumber(raw.reviewedAt),
    reviewNote: asString(raw.reviewNote),
  };
}

export function mapSaveDoc(
  id: string,
  raw: Record<string, unknown>,
): CommunitySave {
  return {
    id,
    uid: asString(raw.uid),
    postId: asString(raw.postId),
    createdAt: asNumber(raw.createdAt),
  };
}

export function mapModerationNoteDoc(
  id: string,
  raw: Record<string, unknown>,
): ModerationNote {
  return {
    id,
    targetType: raw.targetType === 'comment' ? 'comment' : 'post',
    targetId: asString(raw.targetId),
    postId: asString(raw.postId),
    authorUid: asString(raw.authorUid),
    authorRole: raw.authorRole === 'admin' ? 'admin' : 'moderator',
    body: asString(raw.body),
    createdAt: asNumber(raw.createdAt),
  };
}

/** Pure queue categorisation so slice A/B render without re-deriving. */
export function categorizeModerationQueue(
  posts: CommunityPostRecord[],
  comments: CommunityCommentRecord[],
  reports: CommunityReportRecord[],
): ModerationQueue {
  const crisis = (flags: SafetyFlag[]) => flags.includes('crisis');
  const byReports = <T extends { reportCount: number; createdAt: number }>(
    a: T,
    b: T,
  ) => b.reportCount - a.reportCount || b.createdAt - a.createdAt;
  const held = (status: ModerationStatus) =>
    status === 'pending' || status === 'crisis_hold';
  return {
    pendingPosts: posts.filter((post) => held(post.status)),
    pendingComments: comments.filter((comment) => held(comment.status)),
    crisisHoldPosts: posts.filter(
      (post) =>
        post.status === 'crisis_hold' ||
        (post.status === 'pending' && crisis(post.safetyFlags)),
    ),
    crisisHoldComments: comments.filter(
      (comment) =>
        comment.status === 'crisis_hold' ||
        (comment.status === 'pending' && crisis(comment.safetyFlags)),
    ),
    reportedPosts: posts
      .filter((post) => post.reportCount > 0 && !held(post.status))
      .sort(byReports),
    reportedComments: comments
      .filter((comment) => comment.reportCount > 0 && !held(comment.status))
      .sort(byReports),
    openReports: reports.filter(
      (report) => report.status === 'open' || report.status === 'triaged',
    ),
  };
}

export interface CreatePostInput {
  topic: CommunityTopic;
  title: string;
  body: string;
  authorHandle: string;
  /** Optional content-warning label; trimmed, capped, null when empty. */
  contentWarning?: string | null;
}

export interface CreateCommentInput {
  body: string;
  authorHandle: string;
  /** Parent comment id for threaded replies; null/absent = top-level. */
  parentCommentId?: string | null;
}

/** Trim + cap a content warning; empty becomes null (rules mirror this). */
export function normalizeContentWarning(
  value: string | null | undefined,
): string | null {
  const trimmed = (value ?? '').trim().slice(0, CONTENT_WARNING_MAX);
  return trimmed ? trimmed : null;
}

export interface PlannedWrite {
  data: Record<string, unknown>;
  report: Record<string, unknown> | null;
  held: boolean;
  /** True when pre-moderation (not safety) put the item in the queue. */
  preModerated: boolean;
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
  settings?: PublicCommunitySettings,
): PlannedWrite {
  const title = input.title.trim().slice(0, POST_TITLE_MAX);
  const body = input.body.trim().slice(0, POST_BODY_MAX);
  const safety = assessCommunityText(`${title}\n${body}`);
  const role = authorRoleFor(viewer);
  const preModerated = Boolean(
    settings?.preModeration &&
    !safety.autoHold &&
    !isModeratorRole(viewer.role),
  );
  const data: Record<string, unknown> = {
    authorUid: viewer.uid,
    authorHandle: normalizeHandle(input.authorHandle, viewer.uid),
    authorRoleSnapshot: role,
    topic: input.topic,
    title,
    body,
    contentWarning: normalizeContentWarning(input.contentWarning),
    status: safety.autoHold || preModerated ? 'pending' : 'approved',
    locked: false,
    safetyFlags: safety.flags,
    voteScore: 0,
    upvotes: 0,
    downvotes: 0,
    commentCount: 0,
    pinned: false,
    pinnedAt: 0,
    editedAt: 0,
    reportCount: 0,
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
    preModerated,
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
  settings?: PublicCommunitySettings,
): PlannedWrite {
  const body = input.body.trim().slice(0, COMMENT_BODY_MAX);
  const safety = assessCommunityText(body);
  const role = authorRoleFor(viewer);
  const preModerated = Boolean(
    settings?.preModeration &&
    !safety.autoHold &&
    !isModeratorRole(viewer.role),
  );
  const parentCommentId =
    typeof input.parentCommentId === 'string' && input.parentCommentId.trim()
      ? input.parentCommentId.trim().slice(0, 128)
      : null;
  const data: Record<string, unknown> = {
    authorUid: viewer.uid,
    authorHandle: normalizeHandle(input.authorHandle, viewer.uid),
    authorRoleSnapshot: role,
    parentCommentId,
    body,
    status: safety.autoHold || preModerated ? 'pending' : 'approved',
    safetyFlags: safety.flags,
    voteScore: 0,
    upvotes: 0,
    downvotes: 0,
    editedAt: 0,
    reportCount: 0,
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
    preModerated,
    flags: safety.flags,
    hasPii: safety.hasPii,
  };
}

export type VotePlan =
  { remove: true } | { remove: false; data: Record<string, unknown> };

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
      asNumber(current.upvotes) + (next === 1 ? 1 : 0) - (before === 1 ? 1 : 0),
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
  pinned?: boolean;
}

export function planModerationUpdate(
  action: CommunityModerationAction,
  currentStatus: ModerationStatus,
  currentLocked: boolean,
  currentPinned = false,
): ModerationPlan {
  if (action === 'pin' || action === 'unpin') {
    return {
      previousStatus: String(currentPinned),
      nextStatus: String(action === 'pin'),
      pinned: action === 'pin',
    };
  }
  if (action === 'lock' || action === 'unlock') {
    return {
      previousStatus: String(currentLocked),
      nextStatus: String(action === 'lock'),
      locked: action === 'lock',
    };
  }
  const status: ModerationStatus =
    action === 'approve'
      ? 'approved'
      : action === 'hide'
        ? 'hidden'
        : 'removed';
  return { previousStatus: currentStatus, nextStatus: status, status };
}

export function buildModerationLog(
  viewer: CommunityViewer,
  targetType: CommunityLogTargetType,
  targetId: string,
  action: CommunityLogAction,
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

export interface EditPostInput {
  topic: CommunityTopic;
  title: string;
  body: string;
  contentWarning?: string | null;
}
export interface PlannedEdit {
  data: Record<string, unknown>;
  flags: SafetyFlag[];
  hasPii: boolean;
  /** Edit introduces a hold flag; rules keep it out of approved. */
  held: boolean;
  /** 'crisis' for crisis-flag holds, 'safety' for other holds, else null. */
  holdReason: 'crisis' | 'safety' | null;
}

function editHoldReason(
  held: boolean,
  flags: SafetyFlag[],
): 'crisis' | 'safety' | null {
  if (!held) return null;
  return flags.includes('crisis') ? 'crisis' : 'safety';
}
export function planPostEdit(input: EditPostInput, now: number): PlannedEdit {
  const title = input.title.trim().slice(0, POST_TITLE_MAX);
  const body = input.body.trim().slice(0, POST_BODY_MAX);
  const safety = assessCommunityText(`${title}\n${body}`);
  return {
    data: {
      topic: input.topic,
      title,
      body,
      contentWarning: normalizeContentWarning(input.contentWarning),
      safetyFlags: safety.flags,
      editedAt: now,
      updatedAt: now,
    },
    flags: safety.flags,
    hasPii: safety.hasPii,
    held: safety.autoHold,
    holdReason: editHoldReason(safety.autoHold, safety.flags),
  };
}
export function planCommentEdit(body: string, now: number): PlannedEdit {
  const trimmed = body.trim().slice(0, COMMENT_BODY_MAX);
  const safety = assessCommunityText(trimmed);
  return {
    data: { body: trimmed, safetyFlags: safety.flags, editedAt: now },
    flags: safety.flags,
    hasPii: safety.hasPii,
    held: safety.autoHold,
    holdReason: editHoldReason(safety.autoHold, safety.flags),
  };
}

export function planCommunitySettingsWrite(
  viewer: CommunityViewer,
  settings: Omit<CommunitySettings, 'updatedAt' | 'updatedBy'>,
  now: number,
): { config: Record<string, unknown>; publicDoc: Record<string, unknown> } {
  const autoHideThreshold = Math.min(
    20,
    Math.max(
      1,
      Math.round(settings.autoHideThreshold) || DEFAULT_AUTO_HIDE_THRESHOLD,
    ),
  );
  return {
    config: {
      postingPaused: settings.postingPaused,
      preModeration: settings.preModeration,
      autoHideThreshold,
      updatedAt: now,
      updatedBy: viewer.uid,
    },
    publicDoc: {
      postingPaused: settings.postingPaused,
      preModeration: settings.preModeration,
      updatedAt: now,
    },
  };
}

export interface RestrictionInput {
  uid: string;
  kind: RestrictionKind;
  reason: string;
  /** Epoch millis; 0 = permanent. */
  expiresAt: number;
}
export function planRestrictionWrite(
  viewer: CommunityViewer,
  input: RestrictionInput,
  existing: CommunityRestriction | null,
  now: number,
): Record<string, unknown> {
  return {
    uid: input.uid.trim(),
    kind: input.kind,
    status: 'active',
    reason: input.reason.trim().slice(0, 300) || input.kind,
    createdBy: existing?.createdBy || viewer.uid,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    expiresAt: Math.max(0, Math.round(input.expiresAt) || 0),
  };
}

export function planAppealWrite(
  viewer: CommunityViewer,
  restrictionKind: RestrictionKind | 'none',
  message: string,
  existing: CommunityAppeal | null,
  now: number,
): Record<string, unknown> {
  return {
    uid: viewer.uid,
    restrictionKind,
    message: message.trim().slice(0, 1000),
    status: 'pending',
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    reviewedBy: '',
    reviewedAt: 0,
    reviewNote: '',
  };
}

export interface DoctorVerificationRequestInput {
  displayName: string;
  specialty: string;
  registryLabel: string;
  note: string;
}
export function planDoctorVerificationRequestWrite(
  viewer: CommunityViewer,
  input: DoctorVerificationRequestInput,
  existing: DoctorVerificationRequest | null,
  now: number,
): Record<string, unknown> {
  return {
    uid: viewer.uid,
    displayName: input.displayName.trim().slice(0, 120),
    specialty: input.specialty.trim().slice(0, 120),
    registryLabel: input.registryLabel.trim().slice(0, 40),
    note: input.note.trim().slice(0, 500),
    status: 'pending',
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    reviewedBy: '',
    reviewedAt: 0,
    reviewNote: '',
  };
}

export function planSaveWrite(
  viewer: CommunityViewer,
  postId: string,
  now: number,
): Record<string, unknown> {
  return { uid: viewer.uid, postId, createdAt: now };
}

export function planReportTriageWrite(
  viewer: CommunityViewer,
  status: Exclude<ReportTriageStatus, 'open'>,
  note: string,
  now: number,
): Record<string, unknown> {
  return {
    status,
    triagedBy: viewer.uid,
    triagedAt: now,
    resolutionNote: note.trim().slice(0, 300),
  };
}

export function planModerationNoteWrite(
  viewer: CommunityViewer,
  input: {
    targetType: CommunityTargetType;
    targetId: string;
    postId: string;
    body: string;
  },
  now: number,
): Record<string, unknown> {
  return {
    targetType: input.targetType,
    targetId: input.targetId,
    postId: input.postId,
    authorUid: viewer.uid,
    authorRole: viewer.role === 'admin' ? 'admin' : 'moderator',
    body: input.body.trim().slice(0, 1000),
    createdAt: now,
  };
}

function assertWritable(viewer: CommunityViewer): void {
  if (!viewer.uid || !viewer.canWrite)
    throw new CommunityWriteError('not-verified');
}

function assertModerator(viewer: CommunityViewer): void {
  assertWritable(viewer);
  if (!isModeratorRole(viewer.role))
    throw new CommunityWriteError('not-moderator');
}

function assertAdmin(viewer: CommunityViewer): void {
  assertWritable(viewer);
  if (viewer.role !== 'admin') throw new CommunityWriteError('not-admin');
}

export async function fetchPublicCommunitySettings(
  db: Firestore,
): Promise<PublicCommunitySettings> {
  try {
    const snap = await getDoc(doc(db, 'communitySettings', 'public'));
    return mapPublicCommunitySettingsDoc(
      snap.exists() ? (snap.data() as Record<string, unknown>) : null,
    );
  } catch (err) {
    // Rules not published yet: fall back to open defaults; the rules
    // still enforce the real settings once published.
    if (isPermissionDenied(err)) return mapPublicCommunitySettingsDoc(null);
    throw err;
  }
}

export async function fetchMyRestriction(
  db: Firestore,
  viewer: CommunityViewer,
): Promise<CommunityRestriction | null> {
  if (!viewer.uid) return null;
  try {
    const snap = await getDoc(doc(db, 'communityRestrictions', viewer.uid));
    return snap.exists()
      ? mapRestrictionDoc(viewer.uid, snap.data() as Record<string, unknown>)
      : null;
  } catch (err) {
    if (isPermissionDenied(err)) return null;
    throw err;
  }
}

async function assertCanPost(
  db: Firestore,
  viewer: CommunityViewer,
): Promise<PublicCommunitySettings> {
  const [settings, restriction] = await Promise.all([
    fetchPublicCommunitySettings(db),
    fetchMyRestriction(db, viewer),
  ]);
  if (isRestrictionActive(restriction, Date.now())) {
    throw new CommunityWriteError(
      restriction?.kind === 'banned' ? 'banned' : 'restricted',
    );
  }
  if (settings.postingPaused && !isModeratorRole(viewer.role)) {
    throw new CommunityWriteError('posting-paused');
  }
  return settings;
}

export async function createCommunityPost(
  db: Firestore,
  viewer: CommunityViewer,
  input: CreatePostInput,
): Promise<{
  id: string;
  held: boolean;
  preModerated: boolean;
  flags: SafetyFlag[];
  hasPii: boolean;
  contentWarning: string | null;
}> {
  assertWritable(viewer);
  const settings = await assertCanPost(db, viewer);
  const postRef = doc(collection(db, 'communityPosts'));
  const rateRef = doc(db, 'communityRateLimits', viewer.uid);
  const now = Date.now();
  const plan = planPostWrite(viewer, input, postRef.id, now, settings);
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
      ...planRateLimitUpdate(current, 'post', now, Boolean(plan.report && !plan.held)),
    });
  });
  return {
    id: postRef.id,
    held: plan.held,
    preModerated: plan.preModerated,
    flags: plan.flags,
    hasPii: plan.hasPii,
    contentWarning: normalizeContentWarning(input.contentWarning),
  };
}

export async function createCommunityComment(
  db: Firestore,
  viewer: CommunityViewer,
  postId: string,
  input: CreateCommentInput,
): Promise<{
  id: string;
  held: boolean;
  preModerated: boolean;
  flags: SafetyFlag[];
  hasPii: boolean;
  parentCommentId: string | null;
}> {
  assertWritable(viewer);
  const settings = await assertCanPost(db, viewer);
  const postRef = doc(db, 'communityPosts', postId);
  const commentRef = doc(collection(db, 'communityPosts', postId, 'comments'));
  const rateRef = doc(db, 'communityRateLimits', viewer.uid);
  const now = Date.now();
  const plan = planCommentWrite(
    viewer,
    input,
    postId,
    commentRef.id,
    now,
    settings,
  );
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
      ...planRateLimitUpdate(current, 'comment', now, Boolean(plan.report && !plan.held)),
    });
  });
  return {
    id: commentRef.id,
    held: plan.held,
    preModerated: plan.preModerated,
    flags: plan.flags,
    hasPii: plan.hasPii,
    parentCommentId:
      typeof plan.data.parentCommentId === 'string'
        ? plan.data.parentCommentId
        : null,
  };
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
  const voteRef = doc(
    db,
    'communityVotes',
    `${targetType}_${targetId}_${viewer.uid}`,
  );
  const targetRef =
    targetType === 'post'
      ? doc(db, 'communityPosts', postId)
      : doc(db, 'communityPosts', postId, 'comments', targetId);
  const now = Date.now();
  const plan = planVoteWrite(
    viewer,
    targetType,
    postId,
    targetId,
    value,
    current,
    now,
  );
  await runTransaction(db, async (tx) => {
    const targetSnap = await tx.get(targetRef);
    if (!targetSnap.exists()) throw new CommunityWriteError('not-found');
    const targetRaw = targetSnap.data() as Record<string, unknown>;
    if (asString(targetRaw.authorUid) === viewer.uid) {
      throw new CommunityWriteError('self-vote');
    }
    if (asStringArray(targetRaw.safetyFlags).includes('crisis')) {
      throw new CommunityWriteError('crisis-vote');
    }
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
  const reportRef = doc(
    db,
    'communityReports',
    `${targetType}_${targetId}_${viewer.uid}`,
  );
  // A deterministic id makes repeat reports idempotent. Check first so a
  // duplicate never consumes the reporter's cooldown. An absent report is
  // not readable, so a permission denial here just means "try to create it".
  try {
    const existing = await getDoc(reportRef);
    if (existing.exists()) return { duplicate: true };
  } catch (err) {
    if (!isPermissionDenied(err)) throw err;
  }
  const restriction = await fetchMyRestriction(db, viewer);
  if (
    isRestrictionActive(restriction, Date.now()) &&
    restriction?.kind === 'banned'
  ) {
    throw new CommunityWriteError('banned');
  }
  const targetRef =
    targetType === 'post'
      ? doc(db, 'communityPosts', postId)
      : doc(db, 'communityPosts', postId, 'comments', targetId);
  const rateRef = doc(db, 'communityRateLimits', viewer.uid);
  const now = Date.now();
  let newReportCount = 0;
  try {
    await runTransaction(db, async (tx) => {
      const rateSnap = await tx.get(rateRef);
      const targetSnap = await tx.get(targetRef);
      if (!targetSnap.exists()) throw new CommunityWriteError('not-found');
      const current = rateSnap.exists()
        ? mapRateLimitDoc(rateSnap.data())
        : null;
      assertRateLimit(current, 'report', now);
      const targetRaw = targetSnap.data() as Record<string, unknown>;
      tx.set(
        reportRef,
        planReportWrite(
          viewer,
          targetType,
          targetId,
          postId,
          reason,
          note,
          now,
        ),
      );
      // Distinct-reporter counter: rules require exactly +1 in this
      // batch for someone else's approved content (self-reports and
      // auto-hold reports never count).
      if (
        asString(targetRaw.authorUid) !== viewer.uid &&
        asString(targetRaw.status) === 'approved'
      ) {
        newReportCount = asNumber(targetRaw.reportCount) + 1;
        tx.update(targetRef, {
          reportCount: newReportCount,
          ...(targetType === 'post' ? { updatedAt: now } : {}),
        });
      }
      tx.set(rateRef, {
        uid: viewer.uid,
        ...planRateLimitUpdate(current, 'report', now),
      });
    });
    // Auto-hide is a second, best-effort write: the threshold lives in
    // the mod/admin-only config, so the rules decide. A denial simply
    // means the threshold has not been reached yet.
    if (newReportCount >= DEFAULT_AUTO_HIDE_THRESHOLD) {
      try {
        await updateDoc(targetRef, {
          status: 'hidden',
          ...(targetType === 'post' ? { updatedAt: Date.now() } : {}),
        });
      } catch (err) {
        if (!isPermissionDenied(err)) throw err;
      }
    }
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
      asBool(raw.pinned),
    );
    const update: Record<string, unknown> = { updatedAt: now };
    if (plan.status) update.status = plan.status;
    if (typeof plan.locked === 'boolean') update.locked = plan.locked;
    if (typeof plan.pinned === 'boolean') {
      update.pinned = plan.pinned;
      update.pinnedAt = plan.pinned ? now : 0;
    }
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

export async function triageCommunityReport(
  db: Firestore,
  viewer: CommunityViewer,
  reportId: string,
  status: Exclude<ReportTriageStatus, 'open'>,
  note = '',
): Promise<void> {
  assertModerator(viewer);
  const reportRef = doc(db, 'communityReports', reportId);
  const logRef = doc(collection(db, 'moderationLogs'));
  const now = Date.now();
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(reportRef);
    if (!snap.exists()) throw new CommunityWriteError('not-found');
    const raw = snap.data() as Record<string, unknown>;
    tx.update(reportRef, planReportTriageWrite(viewer, status, note, now));
    tx.set(
      logRef,
      buildModerationLog(
        viewer,
        'report',
        reportId,
        'report-triage',
        asString(raw.status, 'open'),
        status,
        note || status,
        now,
      ),
    );
  });
}

export async function resolveCommunityReport(
  db: Firestore,
  viewer: CommunityViewer,
  reportId: string,
  note = '',
): Promise<void> {
  return triageCommunityReport(db, viewer, reportId, 'resolved', note);
}

/**
 * Hard delete is moderator/admin-only and always paired with an
 * append-only moderation log in the same transaction. The log uses a
 * deterministic id so firestore.rules can require its existence in the
 * same batch (existsAfter) before allowing the delete. Authors cannot
 * hard-delete live content (unaudited); moderators hide/remove instead
 * for reversible actions. Note: deleting a post does not cascade into
 * its comments subcollection (Firestore limitation, pre-existing).
 */
export async function deleteCommunityPost(
  db: Firestore,
  viewer: CommunityViewer,
  postId: string,
  reason = 'Hard delete by moderator/admin',
): Promise<void> {
  assertModerator(viewer);
  const postRef = doc(db, 'communityPosts', postId);
  const logRef = doc(
    db,
    'moderationLogs',
    `delete_post_${postId}_${viewer.uid}`,
  );
  const now = Date.now();
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(postRef);
    if (!snap.exists()) throw new CommunityWriteError('not-found');
    const raw = snap.data() as Record<string, unknown>;
    tx.delete(postRef);
    tx.set(
      logRef,
      buildModerationLog(
        viewer,
        'post',
        postId,
        'delete',
        asString(raw.status, 'approved'),
        'deleted',
        reason,
        now,
      ),
    );
  });
}

export async function deleteCommunityComment(
  db: Firestore,
  viewer: CommunityViewer,
  postId: string,
  commentId: string,
  reason = 'Hard delete by moderator/admin',
): Promise<void> {
  assertModerator(viewer);
  const postRef = doc(db, 'communityPosts', postId);
  const commentRef = doc(db, 'communityPosts', postId, 'comments', commentId);
  const logRef = doc(
    db,
    'moderationLogs',
    `delete_comment_${commentId}_${viewer.uid}`,
  );
  const now = Date.now();
  await runTransaction(db, async (tx) => {
    const commentSnap = await tx.get(commentRef);
    if (!commentSnap.exists()) throw new CommunityWriteError('not-found');
    const raw = commentSnap.data() as Record<string, unknown>;
    const postSnap = await tx.get(postRef);
    tx.delete(commentRef);
    if (postSnap.exists()) {
      tx.update(postRef, {
        commentCount: Math.max(0, asNumber(postSnap.data().commentCount) - 1),
        lastCommentId: commentId,
        updatedAt: now,
      });
    }
    tx.set(
      logRef,
      buildModerationLog(
        viewer,
        'comment',
        commentId,
        'delete',
        asString(raw.status, 'approved'),
        'deleted',
        reason,
        now,
      ),
    );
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
    const existing = snap.exists()
      ? (snap.data() as Record<string, unknown>)
      : null;
    const previousStatus = existing
      ? asString(existing.status, 'unverified')
      : 'unverified';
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
    const posts = [...merged.values()].sort(
      (a, b) => b.createdAt - a.createdAt,
    );
    cb(posts);
  };

  unsubs.push(
    onSnapshot(
      query(
        col,
        where('status', '==', 'approved'),
        limit(COMMUNITY_POSTS_LIMIT),
      ),
      (snap) => {
        approved.clear();
        snap.docs.forEach((d) =>
          approved.set(
            d.id,
            mapPostDoc(d.id, d.data() as Record<string, unknown>, viewer.uid),
          ),
        );
        emit();
      },
      (err) => cb([...approved.values()], err as Error),
    ),
  );

  if (viewer.uid) {
    unsubs.push(
      onSnapshot(
        query(
          col,
          where('authorUid', '==', viewer.uid),
          limit(COMMUNITY_POSTS_LIMIT),
        ),
        (snap) => {
          own.clear();
          snap.docs.forEach((d) =>
            own.set(
              d.id,
              mapPostDoc(d.id, d.data() as Record<string, unknown>, viewer.uid),
            ),
          );
          emit();
        },
        (err) => cb([...approved.values(), ...own.values()], err as Error),
      ),
    );
  }

  return () => unsubs.forEach((unsub) => unsub());
}

export type CommentsCallback = (
  comments: CommunityComment[],
  error?: Error,
) => void;

export function subscribeCommunityComments(
  db: Firestore,
  viewer: CommunityViewer,
  postId: string,
  cb: CommentsCallback,
): Unsubscribe {
  const col = collection(db, 'communityPosts', postId, 'comments');
  const source = isModeratorRole(viewer.role)
    ? query(col, limit(COMMUNITY_COMMENTS_LIMIT))
    : query(
        col,
        where('status', '==', 'approved'),
        limit(COMMUNITY_COMMENTS_LIMIT),
      );
  return onSnapshot(
    source,
    (snap) => {
      const comments = snap.docs.map((d) =>
        mapCommentDoc(
          d.id,
          postId,
          d.data() as Record<string, unknown>,
          viewer.uid,
        ),
      );
      comments.sort((a, b) => a.createdAt - b.createdAt);
      cb(comments);
    },
    (err) => cb([], err as Error),
  );
}

export type VotesCallback = (
  votes: Record<string, VoteValue>,
  error?: Error,
) => void;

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
          votes[`${asString(raw.targetType)}_${asString(raw.targetId)}`] =
            value;
        }
      });
      cb(votes);
    },
    (err) => cb({}, err as Error),
  );
}

export type ReportsCallback = (
  reports: ModerationReport[],
  error?: Error,
) => void;

export function subscribeCommunityReports(
  db: Firestore,
  viewer: CommunityViewer,
  cb: ReportsCallback,
): Unsubscribe {
  if (!isModeratorRole(viewer.role)) return () => undefined;
  return onSnapshot(
    query(
      collection(db, 'communityReports'),
      where('status', 'in', ['open', 'triaged']),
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
      : query(
          col,
          where('actorUid', '==', viewer.uid),
          limit(COMMUNITY_LOGS_LIMIT),
        );
  return onSnapshot(
    source,
    (snap) => {
      const logs = snap.docs.map((d) =>
        mapLogDoc(d.id, d.data() as Record<string, unknown>),
      );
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

export function subscribeDoctorBadges(
  db: Firestore,
  cb: BadgesCallback,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'doctorBadges'), limit(COMMUNITY_BADGES_LIMIT)),
    (snap) => {
      const badges: Record<string, DoctorVerification> = {};
      snap.docs.forEach((d) => {
        badges[d.id] = mapDoctorBadgeDoc(
          d.id,
          d.data() as Record<string, unknown>,
        );
      });
      cb(badges);
    },
    (err) => cb({}, err as Error),
  );
}

// ---------------------------------------------------------------
// Slice C write APIs (settings, restrictions, appeals, doctor
// verification requests, saves, author edits). Rules remain the
// authority; these builders only produce rule-valid documents and
// pair every privileged change with an append-only moderation log.
// ---------------------------------------------------------------

export async function updateCommunitySettings(
  db: Firestore,
  viewer: CommunityViewer,
  settings: Omit<CommunitySettings, 'updatedAt' | 'updatedBy'>,
  reason = 'settings-update',
): Promise<void> {
  assertAdmin(viewer);
  const now = Date.now();
  const plan = planCommunitySettingsWrite(viewer, settings, now);
  const logRef = doc(collection(db, 'moderationLogs'));
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(doc(db, 'communitySettings', 'config'));
    const previous = mapCommunitySettingsDoc(
      snap.exists() ? (snap.data() as Record<string, unknown>) : null,
    );
    tx.set(doc(db, 'communitySettings', 'config'), plan.config);
    tx.set(doc(db, 'communitySettings', 'public'), plan.publicDoc);
    tx.set(
      logRef,
      buildModerationLog(
        viewer,
        'settings',
        'config',
        'settings-update',
        `paused=${previous.postingPaused},pre=${previous.preModeration},hide=${previous.autoHideThreshold}`,
        `paused=${settings.postingPaused},pre=${settings.preModeration},hide=${plan.config.autoHideThreshold}`,
        reason,
        now,
      ),
    );
  });
}

export async function setCommunityRestriction(
  db: Firestore,
  viewer: CommunityViewer,
  input: RestrictionInput,
): Promise<void> {
  assertAdmin(viewer);
  if (!input.uid.trim() || input.uid.trim() === viewer.uid) {
    throw new CommunityWriteError('invalid');
  }
  const ref = doc(db, 'communityRestrictions', input.uid.trim());
  const logRef = doc(collection(db, 'moderationLogs'));
  const now = Date.now();
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists()
      ? mapRestrictionDoc(
          input.uid.trim(),
          snap.data() as Record<string, unknown>,
        )
      : null;
    tx.set(ref, planRestrictionWrite(viewer, input, existing, now));
    tx.set(
      logRef,
      buildModerationLog(
        viewer,
        'user',
        input.uid.trim(),
        'restrict',
        existing ? `${existing.kind}:${existing.status}` : 'none',
        `${input.kind}:active`,
        input.reason,
        now,
      ),
    );
  });
}

export async function revokeCommunityRestriction(
  db: Firestore,
  viewer: CommunityViewer,
  uid: string,
  reason = 'revoked',
): Promise<void> {
  assertAdmin(viewer);
  const ref = doc(db, 'communityRestrictions', uid);
  const logRef = doc(collection(db, 'moderationLogs'));
  const now = Date.now();
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new CommunityWriteError('not-found');
    const existing = mapRestrictionDoc(
      uid,
      snap.data() as Record<string, unknown>,
    );
    tx.update(ref, { status: 'revoked', updatedAt: now });
    tx.set(
      logRef,
      buildModerationLog(
        viewer,
        'user',
        uid,
        'revoke-restriction',
        `${existing.kind}:${existing.status}`,
        `${existing.kind}:revoked`,
        reason,
        now,
      ),
    );
  });
}

export async function submitCommunityAppeal(
  db: Firestore,
  viewer: CommunityViewer,
  restrictionKind: RestrictionKind | 'none',
  message: string,
): Promise<void> {
  assertWritable(viewer);
  if (message.trim().length < 10) throw new CommunityWriteError('invalid');
  const ref = doc(db, 'communityAppeals', viewer.uid);
  const now = Date.now();
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists()
      ? mapAppealDoc(viewer.uid, snap.data() as Record<string, unknown>)
      : null;
    if (existing && existing.status !== 'rejected') {
      throw new CommunityWriteError('invalid');
    }
    tx.set(
      ref,
      planAppealWrite(viewer, restrictionKind, message, existing, now),
    );
  });
}

export async function reviewCommunityAppeal(
  db: Firestore,
  viewer: CommunityViewer,
  uid: string,
  decision: 'approved' | 'rejected',
  reviewNote = '',
  revokeRestrictionOnApprove = true,
): Promise<void> {
  assertAdmin(viewer);
  const ref = doc(db, 'communityAppeals', uid);
  const restrictionRef = doc(db, 'communityRestrictions', uid);
  const logRef = doc(collection(db, 'moderationLogs'));
  const now = Date.now();
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new CommunityWriteError('not-found');
    const restrictionSnap =
      decision === 'approved' && revokeRestrictionOnApprove
        ? await tx.get(restrictionRef)
        : null;
    tx.update(ref, {
      status: decision,
      reviewedBy: viewer.uid,
      reviewedAt: now,
      reviewNote: reviewNote.trim().slice(0, 300),
      updatedAt: now,
    });
    if (restrictionSnap?.exists()) {
      tx.update(restrictionRef, { status: 'revoked', updatedAt: now });
    }
    tx.set(
      logRef,
      buildModerationLog(
        viewer,
        'appeal',
        uid,
        decision === 'approved' ? 'appeal-approve' : 'appeal-reject',
        'pending',
        decision,
        reviewNote || decision,
        now,
      ),
    );
  });
}

export async function submitDoctorVerificationRequest(
  db: Firestore,
  viewer: CommunityViewer,
  input: DoctorVerificationRequestInput,
): Promise<void> {
  assertWritable(viewer);
  const restriction = await fetchMyRestriction(db, viewer);
  if (
    isRestrictionActive(restriction, Date.now()) &&
    restriction?.kind === 'banned'
  ) {
    throw new CommunityWriteError('banned');
  }
  const ref = doc(db, 'doctorVerificationRequests', viewer.uid);
  const now = Date.now();
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists()
      ? mapDoctorVerificationRequestDoc(
          viewer.uid,
          snap.data() as Record<string, unknown>,
        )
      : null;
    if (existing && existing.status !== 'rejected') {
      throw new CommunityWriteError('invalid');
    }
    tx.set(
      ref,
      planDoctorVerificationRequestWrite(viewer, input, existing, now),
    );
  });
}

/**
 * Admin review of a doctor request. Approving requires the badge
 * payload and writes request + badge + log in one transaction, so a
 * badge can never appear without the approved request behind it.
 * Note: the verifiedDoctor custom claim still has to be set outside
 * Firestore (no Cloud Functions on Spark); the badge alone does not
 * grant the doctor role snapshot until the claim exists.
 */
export async function reviewDoctorVerificationRequest(
  db: Firestore,
  viewer: CommunityViewer,
  uid: string,
  decision: 'approved' | 'rejected',
  reviewNote = '',
  badge?: Omit<DoctorBadgeInput, 'uid' | 'status'>,
): Promise<void> {
  assertAdmin(viewer);
  if (decision === 'approved' && !badge)
    throw new CommunityWriteError('invalid');
  const ref = doc(db, 'doctorVerificationRequests', uid);
  const badgeRef = doc(db, 'doctorBadges', uid);
  const logRef = doc(collection(db, 'moderationLogs'));
  const now = Date.now();
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new CommunityWriteError('not-found');
    const badgeSnap = decision === 'approved' ? await tx.get(badgeRef) : null;
    tx.update(ref, {
      status: decision,
      reviewedBy: viewer.uid,
      reviewedAt: now,
      reviewNote: reviewNote.trim().slice(0, 300),
      updatedAt: now,
    });
    if (decision === 'approved' && badge) {
      const existing = badgeSnap?.exists()
        ? (badgeSnap.data() as Record<string, unknown>)
        : null;
      const verifiedAt =
        existing &&
        existing.verifiedAt &&
        typeof existing.verifiedAt === 'object'
          ? existing.verifiedAt
          : Timestamp.fromMillis(now);
      tx.set(badgeRef, {
        displayName: badge.displayName.trim().slice(0, 120),
        specialty: badge.specialty.trim().slice(0, 120),
        registryLabel: badge.registryLabel.trim().slice(0, 40),
        status: 'verified',
        verifiedAt,
        expiresAt: Timestamp.fromDate(badge.expiresAt),
        verifiedByUid: viewer.uid,
        auditNote: badge.auditNote.trim().slice(0, 300),
      });
    }
    tx.set(
      logRef,
      buildModerationLog(
        viewer,
        'doctor-request',
        uid,
        decision === 'approved'
          ? 'doctor-request-approve'
          : 'doctor-request-reject',
        'pending',
        decision,
        reviewNote || decision,
        now,
      ),
    );
  });
}

export async function saveCommunityPost(
  db: Firestore,
  viewer: CommunityViewer,
  postId: string,
): Promise<void> {
  assertWritable(viewer);
  await setDoc(
    doc(db, 'communitySaves', `${viewer.uid}_${postId}`),
    planSaveWrite(viewer, postId, Date.now()),
  );
}

export async function unsaveCommunityPost(
  db: Firestore,
  viewer: CommunityViewer,
  postId: string,
): Promise<void> {
  assertWritable(viewer);
  await deleteDoc(doc(db, 'communitySaves', `${viewer.uid}_${postId}`));
}

export async function editCommunityPost(
  db: Firestore,
  viewer: CommunityViewer,
  postId: string,
  input: EditPostInput,
): Promise<{
  flags: SafetyFlag[];
  hasPii: boolean;
  held: boolean;
  holdReason: 'crisis' | 'safety' | null;
}> {
  assertWritable(viewer);
  const restriction = await fetchMyRestriction(db, viewer);
  if (isRestrictionActive(restriction, Date.now())) {
    throw new CommunityWriteError('restricted');
  }
  const ref = doc(db, 'communityPosts', postId);
  const now = Date.now();
  const plan = planPostEdit(input, now);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new CommunityWriteError('not-found');
    const raw = snap.data() as Record<string, unknown>;
    if (asString(raw.authorUid) !== viewer.uid) {
      throw new CommunityWriteError('not-verified');
    }
    if (asBool(raw.locked)) throw new CommunityWriteError('locked');
    if (plan.held && asString(raw.status) === 'approved') {
      // Rules would deny this too: a hold-flag edit cannot stay public.
      throw new CommunityWriteError('held-edit');
    }
    tx.update(ref, plan.data);
  });
  return {
    flags: plan.flags,
    hasPii: plan.hasPii,
    held: plan.held,
    holdReason: plan.holdReason,
  };
}

export async function editCommunityComment(
  db: Firestore,
  viewer: CommunityViewer,
  postId: string,
  commentId: string,
  body: string,
): Promise<{
  flags: SafetyFlag[];
  hasPii: boolean;
  held: boolean;
  holdReason: 'crisis' | 'safety' | null;
}> {
  assertWritable(viewer);
  const restriction = await fetchMyRestriction(db, viewer);
  if (isRestrictionActive(restriction, Date.now())) {
    throw new CommunityWriteError('restricted');
  }
  const ref = doc(db, 'communityPosts', postId, 'comments', commentId);
  const now = Date.now();
  const plan = planCommentEdit(body, now);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new CommunityWriteError('not-found');
    const raw = snap.data() as Record<string, unknown>;
    if (asString(raw.authorUid) !== viewer.uid) {
      throw new CommunityWriteError('not-verified');
    }
    if (plan.held && asString(raw.status) === 'approved') {
      throw new CommunityWriteError('held-edit');
    }
    tx.update(ref, plan.data);
  });
  return {
    flags: plan.flags,
    hasPii: plan.hasPii,
    held: plan.held,
    holdReason: plan.holdReason,
  };
}

// ---------------------------------------------------------------
// Slice C subscriptions
// ---------------------------------------------------------------

export type PublicSettingsCallback = (
  settings: PublicCommunitySettings,
  error?: Error,
) => void;
export function subscribePublicCommunitySettings(
  db: Firestore,
  cb: PublicSettingsCallback,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'communitySettings', 'public'),
    (snap) =>
      cb(
        mapPublicCommunitySettingsDoc(
          snap.exists() ? (snap.data() as Record<string, unknown>) : null,
        ),
      ),
    (err) => cb(mapPublicCommunitySettingsDoc(null), err as Error),
  );
}

export type SettingsCallback = (
  settings: CommunitySettings,
  error?: Error,
) => void;
export function subscribeCommunitySettings(
  db: Firestore,
  viewer: CommunityViewer,
  cb: SettingsCallback,
): Unsubscribe {
  if (!isModeratorRole(viewer.role)) return () => undefined;
  return onSnapshot(
    doc(db, 'communitySettings', 'config'),
    (snap) =>
      cb(
        mapCommunitySettingsDoc(
          snap.exists() ? (snap.data() as Record<string, unknown>) : null,
        ),
      ),
    (err) => cb({ ...DEFAULT_COMMUNITY_SETTINGS }, err as Error),
  );
}

export type RestrictionCallback = (
  restriction: CommunityRestriction | null,
  error?: Error,
) => void;
export function subscribeMyRestriction(
  db: Firestore,
  viewer: CommunityViewer,
  cb: RestrictionCallback,
): Unsubscribe {
  if (!viewer.uid) return () => undefined;
  return onSnapshot(
    doc(db, 'communityRestrictions', viewer.uid),
    (snap) =>
      cb(
        snap.exists()
          ? mapRestrictionDoc(
              viewer.uid,
              snap.data() as Record<string, unknown>,
            )
          : null,
      ),
    (err) => cb(null, err as Error),
  );
}

export type RestrictionsCallback = (
  restrictions: CommunityRestriction[],
  error?: Error,
) => void;
export function subscribeCommunityRestrictions(
  db: Firestore,
  viewer: CommunityViewer,
  cb: RestrictionsCallback,
): Unsubscribe {
  if (!isModeratorRole(viewer.role)) return () => undefined;
  return onSnapshot(
    query(
      collection(db, 'communityRestrictions'),
      limit(COMMUNITY_RESTRICTIONS_LIMIT),
    ),
    (snap) =>
      cb(
        snap.docs.map((d) =>
          mapRestrictionDoc(d.id, d.data() as Record<string, unknown>),
        ),
      ),
    (err) => cb([], err as Error),
  );
}

export type AppealCallback = (
  appeal: CommunityAppeal | null,
  error?: Error,
) => void;
export function subscribeMyAppeal(
  db: Firestore,
  viewer: CommunityViewer,
  cb: AppealCallback,
): Unsubscribe {
  if (!viewer.uid) return () => undefined;
  return onSnapshot(
    doc(db, 'communityAppeals', viewer.uid),
    (snap) =>
      cb(
        snap.exists()
          ? mapAppealDoc(viewer.uid, snap.data() as Record<string, unknown>)
          : null,
      ),
    (err) => cb(null, err as Error),
  );
}

export type AppealsCallback = (
  appeals: CommunityAppeal[],
  error?: Error,
) => void;
export function subscribeCommunityAppeals(
  db: Firestore,
  viewer: CommunityViewer,
  cb: AppealsCallback,
): Unsubscribe {
  if (viewer.role !== 'admin') return () => undefined;
  return onSnapshot(
    query(
      collection(db, 'communityAppeals'),
      where('status', '==', 'pending'),
      limit(COMMUNITY_APPEALS_LIMIT),
    ),
    (snap) =>
      cb(
        snap.docs.map((d) =>
          mapAppealDoc(d.id, d.data() as Record<string, unknown>),
        ),
      ),
    (err) => cb([], err as Error),
  );
}

export type DoctorRequestCallback = (
  request: DoctorVerificationRequest | null,
  error?: Error,
) => void;
export function subscribeMyDoctorVerificationRequest(
  db: Firestore,
  viewer: CommunityViewer,
  cb: DoctorRequestCallback,
): Unsubscribe {
  if (!viewer.uid) return () => undefined;
  return onSnapshot(
    doc(db, 'doctorVerificationRequests', viewer.uid),
    (snap) =>
      cb(
        snap.exists()
          ? mapDoctorVerificationRequestDoc(
              viewer.uid,
              snap.data() as Record<string, unknown>,
            )
          : null,
      ),
    (err) => cb(null, err as Error),
  );
}

export type DoctorRequestsCallback = (
  requests: DoctorVerificationRequest[],
  error?: Error,
) => void;
export function subscribeDoctorVerificationRequests(
  db: Firestore,
  viewer: CommunityViewer,
  cb: DoctorRequestsCallback,
): Unsubscribe {
  if (viewer.role !== 'admin') return () => undefined;
  return onSnapshot(
    query(
      collection(db, 'doctorVerificationRequests'),
      where('status', '==', 'pending'),
      limit(COMMUNITY_DOCTOR_REQUESTS_LIMIT),
    ),
    (snap) =>
      cb(
        snap.docs.map((d) =>
          mapDoctorVerificationRequestDoc(
            d.id,
            d.data() as Record<string, unknown>,
          ),
        ),
      ),
    (err) => cb([], err as Error),
  );
}

export type SavesCallback = (saves: CommunitySave[], error?: Error) => void;
export function subscribeCommunitySaves(
  db: Firestore,
  viewer: CommunityViewer,
  cb: SavesCallback,
): Unsubscribe {
  if (!viewer.uid) return () => undefined;
  return onSnapshot(
    query(
      collection(db, 'communitySaves'),
      where('uid', '==', viewer.uid),
      limit(COMMUNITY_SAVES_LIMIT),
    ),
    (snap) =>
      cb(
        snap.docs.map((d) =>
          mapSaveDoc(d.id, d.data() as Record<string, unknown>),
        ),
      ),
    (err) => cb([], err as Error),
  );
}

export type ModerationQueueCallback = (
  queue: ModerationQueue,
  error?: Error,
) => void;
/**
 * Moderator/admin queue: pending + hidden posts, pending + hidden
 * comments (collection group), and open/triaged reports, categorised
 * into pending / crisis-hold / reported. Live Firestore may ask for a
 * collection-group index on comments.status the first time this runs;
 * create it from the console link in the error if so.
 */
export function subscribeModerationQueue(
  db: Firestore,
  viewer: CommunityViewer,
  cb: ModerationQueueCallback,
): Unsubscribe {
  if (!isModeratorRole(viewer.role)) return () => undefined;
  let heldPosts: CommunityPostRecord[] = [];
  let reportedPosts: CommunityPostRecord[] = [];
  let heldComments: CommunityCommentRecord[] = [];
  let reportedComments: CommunityCommentRecord[] = [];
  let reports: CommunityReportRecord[] = [];
  const merge = <T extends { id: string }>(a: T[], b: T[]): T[] => {
    const byId = new Map(a.map((item) => [item.id, item]));
    b.forEach((item) => byId.set(item.id, item));
    return [...byId.values()];
  };
  const emit = (error?: Error) =>
    cb(
      categorizeModerationQueue(
        merge(heldPosts, reportedPosts),
        merge(heldComments, reportedComments),
        reports,
      ),
      error,
    );
  const unsubs = [
    onSnapshot(
      query(
        collection(db, 'communityPosts'),
        where('status', 'in', ['pending', 'hidden']),
        limit(COMMUNITY_QUEUE_LIMIT),
      ),
      (snap) => {
        heldPosts = snap.docs.map((d) =>
          mapCommunityPostDoc(
            d.id,
            d.data() as Record<string, unknown>,
            viewer.uid,
          ),
        );
        emit();
      },
      (err) => emit(err as Error),
    ),
    onSnapshot(
      query(
        collectionGroup(db, 'comments'),
        where('status', 'in', ['pending', 'hidden']),
        limit(COMMUNITY_QUEUE_LIMIT),
      ),
      (snap) => {
        heldComments = snap.docs.map((d) =>
          mapCommunityCommentDoc(
            d.id,
            d.ref.parent.parent?.id ?? '',
            d.data() as Record<string, unknown>,
            viewer.uid,
          ),
        );
        emit();
      },
      (err) => emit(err as Error),
    ),
    onSnapshot(
      query(
        collection(db, 'communityPosts'),
        where('reportCount', '>', 0),
        limit(COMMUNITY_QUEUE_LIMIT),
      ),
      (snap) => {
        reportedPosts = snap.docs.map((d) =>
          mapCommunityPostDoc(
            d.id,
            d.data() as Record<string, unknown>,
            viewer.uid,
          ),
        );
        emit();
      },
      (err) => emit(err as Error),
    ),
    onSnapshot(
      query(
        collectionGroup(db, 'comments'),
        where('reportCount', '>', 0),
        limit(COMMUNITY_QUEUE_LIMIT),
      ),
      (snap) => {
        reportedComments = snap.docs.map((d) =>
          mapCommunityCommentDoc(
            d.id,
            d.ref.parent.parent?.id ?? '',
            d.data() as Record<string, unknown>,
            viewer.uid,
          ),
        );
        emit();
      },
      (err) => emit(err as Error),
    ),
    onSnapshot(
      query(
        collection(db, 'communityReports'),
        where('status', 'in', ['open', 'triaged']),
        limit(COMMUNITY_REPORTS_LIMIT),
      ),
      (snap) => {
        reports = snap.docs.map((d) =>
          mapCommunityReportDoc(d.id, d.data() as Record<string, unknown>),
        );
        emit();
      },
      (err) => emit(err as Error),
    ),
  ];
  return () => unsubs.forEach((unsub) => unsub());
}

// ---------------------------------------------------------------
// Moderator notes (moderationNotes): private mod/admin record.
// Append-only in rules; the note itself is the audit record.
// ---------------------------------------------------------------

export async function addModerationNote(
  db: Firestore,
  viewer: CommunityViewer,
  input: {
    targetType: CommunityTargetType;
    targetId: string;
    postId: string;
    body: string;
  },
): Promise<ModerationNote> {
  assertModerator(viewer);
  if (!input.body.trim()) throw new CommunityWriteError('invalid');
  const ref = doc(collection(db, 'moderationNotes'));
  const now = Date.now();
  const data = planModerationNoteWrite(viewer, input, now);
  await setDoc(ref, data);
  return mapModerationNoteDoc(ref.id, data);
}

export type ModerationNotesCallback = (
  notes: ModerationNote[],
  error?: Error,
) => void;
export function subscribeModerationNotes(
  db: Firestore,
  viewer: CommunityViewer,
  cb: ModerationNotesCallback,
): Unsubscribe {
  if (!isModeratorRole(viewer.role)) return () => undefined;
  return onSnapshot(
    query(collection(db, 'moderationNotes'), limit(COMMUNITY_NOTES_LIMIT)),
    (snap) => {
      const notes = snap.docs.map((d) =>
        mapModerationNoteDoc(d.id, d.data() as Record<string, unknown>),
      );
      notes.sort((a, b) => b.createdAt - a.createdAt);
      cb(notes);
    },
    (err) => cb([], err as Error),
  );
}
