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

export interface Episode {
  symptoms: string[];
  intensity: number; // 1..10
  context: string;
  afterwards: string;
  classification: EpisodeClassification;
  minutesToNormal: number | null;
  createdAt: number;
}

export interface Reflection {
  kind: 'weekly' | 'general';
  text: string;
  createdAt: number;
}

export interface PracticeSession {
  techniqueId: string;
  kind: 'technique' | 'meditation' | 'small-step';
  minutes?: number;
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
  reference: string;
  sourceUrl: string;
  published: boolean;
  createdAt: number;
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
