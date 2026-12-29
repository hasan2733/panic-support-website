/**
 * Community feature types — shared by the design doc and local prototype.
 * All data in the prototype stays device-local only; nothing syncs to
 * Firestore and no real user data is ever loaded here.
 */

export type CommunityRole =
  'member' | 'verified_doctor' | 'moderator' | 'admin';

export type CommunityTopic =
  'coping' | 'panic-story' | 'question' | 'sleep-routine' | 'support';

export type ModerationStatus =
  'approved' | 'pending' | 'crisis_hold' | 'hidden' | 'removed';

export type ModerationReason =
  | 'crisis-risk'
  | 'medical-advice'
  | 'harassment'
  | 'privacy-leak'
  | 'misinfo'
  | 'spam'
  | 'other';

export type SafetyFlag =
  | 'crisis'
  | 'medical'
  | 'medication-dosage'
  | 'diagnosis-claim'
  | 'invented-contact'
  | 'romantic-or-dependency'
  | 'pii-phone'
  | 'pii-email';

export type VoteValue = 1 | -1;

export interface DoctorVerification {
  authorId: string;
  displayName: string;
  specialty: { en: string; bn: string };
  registryLabel: string;
  status: 'verified' | 'revoked' | 'expired';
  verifiedAt: string;
  expiresAt: string;
  /** True for prototype sample badges so nothing ever impersonates a real doctor. */
  isDemoSample: boolean;
}

export interface CommunityComment {
  id: string;
  postId: string;
  authorId: string;
  authorHandle: string;
  authorRole: 'member' | 'verified_doctor';
  /** Optional parent comment id for nested replies (local prototype). */
  parentCommentId?: string | null;
  body: string;
  status: ModerationStatus;
  safetyFlags: SafetyFlag[];
  /** userId -> vote (-1 | 1); guarantees one vote per user. */
  votes: Record<string, VoteValue>;
  /** Server-maintained aggregate counts (Firestore mode). */
  upvotes?: number;
  downvotes?: number;
  score?: number;
  /** Set when the author edits the comment; UI shows an "edited" marker. */
  editedAt?: number | null;
  /** Distinct open reporters; drives the auto-hide threshold. */
  reportCount?: number;
  createdAt: number;
}

export interface CommunityPost {
  id: string;
  authorId: string;
  authorHandle: string;
  authorRole: 'member' | 'verified_doctor';
  topic: CommunityTopic;
  title: string;
  body: string;
  status: ModerationStatus;
  locked: boolean;
  /** Shared-contract alias of `locked` (comments closed). */
  lockedComments?: boolean;
  /** Moderator-pinned to the top of the feed. */
  pinned?: boolean;
  /** Content-warning label; body stays blurred until the reader reveals it. */
  contentWarning?: string | null;
  /** Set when the author edits the post; UI shows an "edited" marker. */
  editedAt?: number | null;
  /** Distinct open reporters; drives the auto-hide threshold. */
  reportCount?: number;
  safetyFlags: SafetyFlag[];
  /** userId -> vote (-1 | 1); guarantees one vote per user. */
  votes: Record<string, VoteValue>;
  /** Server-maintained aggregate counts (Firestore mode). */
  upvotes?: number;
  downvotes?: number;
  score?: number;
  comments: CommunityComment[];
  createdAt: number;
}

export interface ModerationReport {
  id: string;
  targetType: 'post' | 'comment';
  targetId: string;
  postId: string;
  reporterId: string;
  reason: ModerationReason;
  note: string;
  status: 'open' | 'resolved';
  createdAt: number;
}

export type ModerationAction =
  | 'approve'
  | 'hide'
  | 'remove'
  | 'lock'
  | 'unlock'
  | 'pin'
  | 'unpin'
  | 'verify-doctor'
  | 'revoke-doctor'
  | 'delete'
  | 'restrict'
  | 'revoke-restriction'
  | 'settings-update'
  | 'report-triage'
  | 'appeal-approve'
  | 'appeal-reject'
  | 'doctor-request-approve'
  | 'doctor-request-reject';

/** Why a submission is not public yet (shown honestly to its author). */
export type HoldReason = 'crisis' | 'safety' | 'first-post';

/** Admin/moderator-imposed restriction on one account. */
export interface CommunityRestriction {
  kind: 'banned' | 'muted';
  reason?: string;
  /** Epoch ms; absent/null = until lifted by a moderator. */
  until?: number | null;
  createdAt?: number;
}

/** Community-wide switches controlled by admin/moderators. */
export interface CommunitySettings {
  /** When true, non-moderators cannot post or comment (reading stays open). */
  postingPaused?: boolean;
  /** Safe default true: a member's first post is reviewed before publishing. */
  preModerateFirstPost?: boolean;
}

export interface ModerationActionLog {
  id: string;
  actorId: string;
  actorRole: 'moderator' | 'admin';
  targetType:
    | 'post'
    | 'comment'
    | 'doctor-badge'
    | 'user'
    | 'settings'
    | 'report'
    | 'appeal'
    | 'doctor-request';
  targetId: string;
  action: ModerationAction;
  previousStatus: string;
  nextStatus: string;
  reason: string;
  createdAt: number;
}

export interface CommunityState {
  posts: CommunityPost[];
  reports: ModerationReport[];
  logs: ModerationActionLog[];
  doctorBadges: Record<string, DoctorVerification>;
  /** Post ids the viewer bookmarked (device-local until slice C persists). */
  savedPostIds?: string[];
  settings?: CommunitySettings;
  restrictions?: Record<string, CommunityRestriction>;
}

export type CommunitySort = 'recent' | 'hot' | 'top';
export type CommunityTab = 'feed' | 'moderation' | 'doctors';
