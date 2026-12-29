/**
 * Community feature types — shared by the design doc and local prototype.
 * All data in the prototype stays device-local only; nothing syncs to
 * Firestore and no real user data is ever loaded here.
 */

export type CommunityRole = 'member' | 'verified_doctor' | 'moderator' | 'admin';

export type CommunityTopic =
  | 'coping'
  | 'panic-story'
  | 'question'
  | 'sleep-routine'
  | 'support';

export type ModerationStatus = 'approved' | 'pending' | 'hidden' | 'removed';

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
  | 'verify-doctor'
  | 'revoke-doctor';

export interface ModerationActionLog {
  id: string;
  actorId: string;
  actorRole: 'moderator' | 'admin';
  targetType: 'post' | 'comment' | 'doctor-badge';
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
}

export type CommunitySort = 'recent' | 'top';
export type CommunityTab = 'feed' | 'moderation' | 'doctors';
