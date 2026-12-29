/**
 * Shared TypeScript types for the app's Firestore documents.
 * Every collection lives under `users/{uid}/<collection>` so each
 * person's data is fully separated (see firestore.rules).
 */

export interface ThoughtRecord {
  situation: string;
  automaticThought: string;
  evidenceFor: string;
  evidenceAgainst: string;
  alternativeThought: string;
  balancedResponse: string;
  nextAction: string;
  /** Quick check-in vs full 7-step CBT record (optional for backwards compatibility). */
  entryMode?: 'quick' | 'cbt';
  feelings?: string[];
  thoughtTags?: string[];
  behaviors?: string[];
  intensity?: number;
  createdAt: number;
}

export interface TrustedContact {
  id: string;
  name: string;
  relation?: string;
  phone?: string;
  email?: string;
  /** Optional default message tailored for this trusted person. */
  message?: string;
}

export interface SupportMessageTemplate {
  id: string;
  label: string;
  text: string;
}

export type EpisodeClassification = 'yes' | 'no' | 'unsure';

/**
 * Guided "was it panic?" reflection saved with an episode. Qualitative
 * only: `result` is a reflective summary of what the person reported,
 * never a diagnosis and never a probability. The person's own
 * `classification` stays the only panic-counting label.
 */
export type ReflectionResult = 'panic-like' | 'unclear' | 'medical-first';

export interface EpisodeReflection {
  onset: 'sudden' | 'gradual' | 'unsure';
  peak: 'minutes' | 'tens-of-minutes' | 'hour-plus' | 'unsure';
  duration: 'under-10' | '10-30' | '30-60' | 'over-60' | 'unsure';
  /** Thought/fear chip ids (see lib/episodeReflection). */
  thoughts: string[];
  thoughtText: string;
  /** Trigger/context chip ids. */
  triggers: string[];
  /** What they did chip ids. */
  actions: string[];
  ending: 'faded' | 'helped' | 'still-going' | 'unsure';
  similarBefore: 'yes' | 'no' | 'unsure';
  /** Red-flag chip ids; empty or ['none'] means none reported. */
  redFlags: string[];
  result: ReflectionResult;
  /** Reason ids behind the result (see lib/episodeReflection). */
  reasons: string[];
  completedAt: number;
}

export interface Episode {
  symptoms: string[];
  intensity: number; // 1..10
  context: string;
  afterwards: string;
  classification: EpisodeClassification;
  minutesToNormal: number | null;
  createdAt: number;
  reflection?: EpisodeReflection;
}

export interface Reflection {
  kind: 'weekly' | 'general';
  text: string;
  createdAt: number;
}

export interface PracticeSession {
  techniqueId: string;
  kind: 'technique' | 'meditation' | 'small-step' | 'game';
  minutes?: number;
  /** Calm-game sessions only: action count basics, never typed text. */
  count?: number;
  practicedOn?: string;
  createdAt: number;
}

export interface ExposureStep {
  title: string;
  fear: number; // 0..10 expected fear
  order: number;
  attempts: { before: number; after: number; at: number }[];
  createdAt: number;
}

export interface Favorite {
  kind: 'resource' | 'book';
  refId: string;
  note?: string;
  /** Reading progress 0..100 (resources only) */
  progress?: number;
  createdAt: number;
}

export interface FaithNote {
  kind: 'gratitude' | 'note';
  text: string;
  createdAt: number;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  /** When this message was written (ms since epoch). Defaults to createdAt. */
  timestamp?: number;
}

/** A named free-text plan, e.g. the safety plan or coping card. */
export interface PlanDoc {
  title: string;
  body: string;
  updatedAt: number;
}

/** Personal coping card shown inside Panic Mode. */
export interface CopingCard {
  title: string;
  steps: string;
  updatedAt: number;
}

/** A one-tap mood check-in recorded from the dashboard. */
export interface MoodLog {
  mood: 'calm' | 'okay' | 'anxious' | 'tense' | 'low';
  createdAt: number;
}

/** A quick daily sleep entry: last night's hours + quality, logged on `date`. */
export interface SleepLog {
  /** Local calendar day the entry was logged (YYYY-MM-DD), i.e. wake-up day. */
  date: string;
  hours: number;
  quality: 'poor' | 'okay' | 'good' | 'great';
  createdAt: number;
}

export type SiteContentSection =
  | 'practice'
  | 'learning'
  | 'faith'
  | 'motivational'
  | 'general';

export interface SiteContentItem {
  id: string;
  section: SiteContentSection;
  title: string;
  subtitle: string;
  body: string;
  /** Bangla versions; when absent, BN UI shows a disclosure, not silence. */
  titleBn?: string;
  subtitleBn?: string;
  bodyBn?: string;
  /**
   * Faith path this item belongs to. Motivational items with a
   * faithPath are shown only to users who chose that path (never to
   * secular/no-choice users); faith-section items likewise, with
   * untagged legacy faith items treated as the Islam path they were
   * previously shown under.
   */
  faithPath?: 'islam' | 'hinduism' | 'christianity' | 'secular';
  reference: string;
  sourceUrl: string;
  published: boolean;
  /** Optional monotonically increasing revision number for rollback/conflict checks. */
  version?: number;
  createdAt: number;
  updatedAt: number;
  updatedBy: string;
}

export type AuditAction =
  | 'content.create'
  | 'content.update'
  | 'content.publish'
  | 'content.unpublish'
  | 'content.delete'
  | 'content.rollback'
  | 'moderator.appoint'
  | 'moderator.remove'
  | 'directory.review_create'
  | 'directory.review_approve'
  | 'directory.review_reject'
  | 'directory.override_delete';

export type AuditTargetType = 'siteContent' | 'moderator' | 'directoryReview';

export interface AuditDiffField {
  field: string;
  before: string;
  after: string;
}

export interface AdminAuditEntry {
  id: string;
  actorUid: string;
  actorRole: 'admin' | 'moderator';
  /** SHA-256 hex digest of normalized actor email (never raw email). */
  actorEmailHash: string;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  targetLabel: string;
  timestamp: number;
  version?: number;
  diffSummary: AuditDiffField[];
}

export interface SiteContentSnapshot {
  section: SiteContentSection;
  title: string;
  subtitle: string;
  body: string;
  titleBn?: string;
  subtitleBn?: string;
  bodyBn?: string;
  faithPath?: 'islam' | 'hinduism' | 'christianity' | 'secular';
  reference: string;
  sourceUrl: string;
  published: boolean;
}

export interface SiteContentVersion {
  id: string;
  version: number;
  snapshot: SiteContentSnapshot;
  savedAt: number;
  savedBy: string;
  savedByRole: 'admin' | 'moderator';
  savedByEmailHash: string;
  reason: 'create' | 'update' | 'publish' | 'unpublish' | 'rollback' | 'baseline';
  restoredFromVersion?: number;
}

export type VerificationMethod =
  | 'official-website'
  | 'official-list'
  | 'published-report'
  | 'direct-call';

export type DirectoryEntryKind = 'helpline' | 'hospital';

export interface DirectorySnapshot {
  name: string;
  phone: string;
  sourceName: string;
  sourceUrl: string;
  verifiedOn: string;
  verifiedBy: string;
  verificationMethod: VerificationMethod;
}

export interface DirectoryReviewEntry {
  id: string;
  entryKind: DirectoryEntryKind;
  entryId: string;
  entryLabel: string;
  reason: 'stale' | 'osm-diff' | 'manual-flag';
  status: 'pending' | 'approved' | 'rejected';
  verifiedSnapshot: DirectorySnapshot;
  proposedSnapshot: DirectorySnapshot;
  diffFields: AuditDiffField[];
  note: string;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
  reviewedBy: string;
  reviewedAt: number;
}

export interface DirectoryProvenanceOverride {
  entryKind: DirectoryEntryKind;
  entryId: string;
  phone: string;
  sourceName: string;
  sourceUrl: string;
  verifiedOn: string;
  verifiedBy: string;
  verificationMethod: VerificationMethod;
  updatedAt: number;
  updatedBy: string;
}

/** @deprecated Legacy activity counts. No longer written or shown (F32). */
export interface AdminUserStats {
  episodes: number;
  thoughtRecords: number;
  practiceSessions: number;
  moodLogs: number;
  sleepLogs: number;
  faithNotes: number;
  reflections: number;
}

/**
 * Minimal member directory entry (`adminUsers/{uid}`). Deliberately
 * carries NO activity metadata: no journal/episode/faith-note counts
 * and no last-active time (blueprint F32/F19). `lastActiveAt`/`stats`
 * remain in the written document only as inert legacy placeholders
 * (join time / zeros) so the client stays valid under the previously
 * published Firestore rules, which required those keys; readers must
 * never display them.
 */
export interface AdminUserDirectoryEntry {
  uid: string;
  displayName: string;
  email: string;
  provider: string;
  createdAt: number;
  /** @deprecated Inert placeholder (= createdAt). Never display. */
  lastActiveAt: number;
  /** @deprecated Inert zeros. Never display. */
  stats: AdminUserStats;
}

/**
 * A moderator appointed by the owner admin. Stored at
 * `moderators/{normalizedEmail}` in Firestore, so `email` is always the
 * trimmed, lowercased document id. `uid`/`displayName` are optional
 * snapshots captured at appointment time and may be empty strings when
 * the appointee has not signed in yet (identity is proven by the
 * verified email on their auth token, not by these fields).
 */
export interface ModeratorEntry {
  email: string;
  uid: string;
  displayName: string;
  appointedBy: string;
  appointedAt: number;
  /**
   * Epoch ms when this grant stops working; 0 = no expiry recorded
   * (legacy grants appointed before expiry existed). New appointments
   * always set a finite expiry. Enforced client-side and in
   * `firestore.rules` (`isModerator()`).
   */
  expiresAt: number;
  /**
   * Granted powers. Today the only scope is `'content'` (edit curated
   * site notes). Moderators never get the member directory. Legacy
   * grants without the field are treated as `['content']`.
   */
  scopes: string[];
}

/** Firestore document with its id attached (used by the useCollection hook). */
export type WithId<T> = T & { id: string };

/** Tabs of the bottom navigation bar. */
export type TabId = 'home' | 'journal' | 'practice' | 'learn' | 'chat' | 'more';

/** Secondary screens reachable from the "More" menu. */
export type MoreView =
  | 'checkin'
  | 'routine'
  | 'episodes'
  | 'faith'
  | 'settings'
  | 'emergency-map'
  | 'calm-plan'
  | null;
