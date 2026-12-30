/**
 * Community moderation domain for the Admin / Moderator console.
 *
 * Pure queue/stats/settings/sanction logic plus a typed adapter seam.
 * The Firestore adapter (`moderationFirestore.ts`) wires every
 * capability to live APIs: posts, comments, reports, doctor badges,
 * moderation logs, settings, pinning, badge verification requests,
 * mute/timeout/ban restrictions, appeals and moderator notes. The
 * local/demo store below remains only as an explicitly labelled
 * offline/demo adapter (tests, previews); its state is device-local
 * only, never reaches members, and must never be presented as live
 * enforcement.
 */
import type {
  CommunityComment,
  CommunityPost,
  DoctorVerification,
  ModerationReason,
  ModerationReport,
  ModerationStatus,
  SafetyFlag,
} from '../features/community/communityTypes';
import type { AdminRole } from './admin';

export type QueueTargetType = 'post' | 'comment';
export type QueueAction =
  | 'approve'
  | 'reject'
  | 'hide'
  | 'restore'
  | 'lock'
  | 'unlock'
  | 'pin'
  | 'unpin';

export interface QueueItem {
  /** `${targetType}:${targetId}` — stable across post/comment id reuse. */
  key: string;
  targetType: QueueTargetType;
  targetId: string;
  postId: string;
  postTitle: string;
  authorId: string;
  authorHandle: string;
  title: string;
  body: string;
  status: ModerationStatus;
  locked: boolean;
  pinned: boolean;
  safetyFlags: SafetyFlag[];
  createdAt: number;
  openReports: ModerationReport[];
  /** Distinct reporter uids across open reports (auto-flag self-report counts once). */
  distinctReporters: number;
  reportReasons: ModerationReason[];
  crisisHold: boolean;
  severity: number;
}

export interface CommunitySettings {
  /** Pause all new community posting (coverage gap / incident). */
  postingPaused: boolean;
  /** Pause posting automatically when no moderator coverage is scheduled. */
  pauseWithoutCoverage: boolean;
  /** 'first-post' = pre-moderate a member's first post + crisis holds. */
  preModeration: 'first-post' | 'all' | 'off';
  /** Crisis-flagged content is held for a human before it is visible. */
  crisisHold: boolean;
  /** Distinct reporters at which an approved item is auto-hide eligible. */
  autoHideThreshold: number;
}

export const DEFAULT_COMMUNITY_SETTINGS: CommunitySettings = {
  postingPaused: false,
  pauseWithoutCoverage: true,
  preModeration: 'first-post',
  crisisHold: true,
  autoHideThreshold: 3,
};

export function normalizeCommunitySettings(
  raw: Partial<CommunitySettings> | null | undefined,
): CommunitySettings {
  const merged = { ...DEFAULT_COMMUNITY_SETTINGS, ...(raw ?? {}) };
  const threshold = Math.floor(Number(merged.autoHideThreshold));
  return {
    postingPaused: Boolean(merged.postingPaused),
    pauseWithoutCoverage: Boolean(merged.pauseWithoutCoverage),
    preModeration:
      merged.preModeration === 'all' || merged.preModeration === 'off'
        ? merged.preModeration
        : 'first-post',
    // Crisis hold is a safety floor: it can be reviewed, never switched
    // off from settings. A stored `false` is treated as a bad write.
    crisisHold: true,
    autoHideThreshold: Number.isFinite(threshold)
      ? Math.min(20, Math.max(1, threshold))
      : DEFAULT_COMMUNITY_SETTINGS.autoHideThreshold,
  };
}

export interface BadgeRequest {
  id: string;
  uid: string;
  displayName: string;
  specialty: string;
  registryLabel: string;
  note: string;
  status: 'pending' | 'approved' | 'rejected';
  decisionReason: string;
  createdAt: number;
  decidedAt: number;
  decidedBy: string;
}

export type SanctionKind = 'mute' | 'timeout' | 'ban';

export interface UserSanction {
  id: string;
  uid: string;
  handle: string;
  kind: SanctionKind;
  reason: string;
  createdAt: number;
  /** 0 = no expiry (ban until lifted). */
  expiresAt: number;
  liftedAt: number;
  liftedBy: string;
  createdBy: string;
}

export function isSanctionActive(s: UserSanction, now = Date.now()): boolean {
  if (s.liftedAt > 0) return false;
  return s.expiresAt === 0 || s.expiresAt > now;
}

export interface Appeal {
  id: string;
  uid: string;
  handle: string;
  sanctionId: string;
  message: string;
  status: 'pending' | 'upheld' | 'overturned';
  decisionReason: string;
  createdAt: number;
  decidedAt: number;
  decidedBy: string;
}

export interface ModNote {
  id: string;
  targetType: QueueTargetType;
  targetId: string;
  postId: string;
  authorUid: string;
  authorRole: 'admin' | 'moderator';
  body: string;
  createdAt: number;
}

export interface ModerationLogEntry {
  id: string;
  actorUid: string;
  actorRole: 'admin' | 'moderator';
  action: string;
  targetType: string;
  targetId: string;
  previousStatus: string;
  nextStatus: string;
  reason: string;
  createdAt: number;
  /** True when the entry only exists in the local/demo store. */
  demoOnly?: boolean;
}

export interface CommunityStats {
  posts: number;
  comments: number;
  pending: number;
  crisisHolds: number;
  openReports: number;
  hidden: number;
  removed: number;
  approved: number;
}

export interface QueueSnapshot {
  items: QueueItem[];
  posts: CommunityPost[];
  comments: CommunityComment[];
  reports: ModerationReport[];
  badges: Record<string, DoctorVerification>;
  logs: ModerationLogEntry[];
  stats: CommunityStats;
  error?: string;
}

export interface Actor {
  uid: string;
  role: Extract<AdminRole, 'admin' | 'moderator'>;
}

/** Capabilities an adapter serves from a demo store only, labelled in UI. The live Firestore adapter reports none. */
export type DemoOnlyCapability =
  'settings' | 'pin' | 'badge-requests' | 'sanctions' | 'appeals' | 'mod-notes';

export interface ModerationAdapter {
  readonly demoOnly: DemoOnlyCapability[];
  subscribeQueue(cb: (snap: QueueSnapshot) => void): () => void;
  actOnItem(
    actor: Actor,
    item: QueueItem,
    action: QueueAction,
    reason: string,
  ): Promise<void>;
  resolveReports(actor: Actor, item: QueueItem, reason: string): Promise<void>;
  upsertBadge(
    actor: Actor,
    input: {
      uid: string;
      displayName: string;
      specialty: string;
      registryLabel: string;
      status: 'verified' | 'revoked' | 'expired';
      expiresAt: number;
      auditNote: string;
    },
  ): Promise<void>;
  loadSettings(): Promise<CommunitySettings>;
  saveSettings(
    actor: Actor,
    settings: CommunitySettings,
  ): Promise<CommunitySettings>;
  listBadgeRequests(): Promise<BadgeRequest[]>;
  decideBadgeRequest(
    actor: Actor,
    id: string,
    decision: 'approved' | 'rejected',
    reason: string,
  ): Promise<void>;
  listSanctions(): Promise<UserSanction[]>;
  applySanction(
    actor: Actor,
    input: {
      uid: string;
      handle: string;
      kind: SanctionKind;
      reason: string;
      expiresAt: number;
    },
  ): Promise<UserSanction>;
  liftSanction(actor: Actor, id: string, reason: string): Promise<void>;
  listAppeals(): Promise<Appeal[]>;
  decideAppeal(
    actor: Actor,
    id: string,
    decision: 'upheld' | 'overturned',
    reason: string,
  ): Promise<void>;
  listNotes(): Promise<ModNote[]>;
  addNote(actor: Actor, item: QueueItem, body: string): Promise<ModNote>;
  /** Local/demo log entries; the live adapter returns [] (its logs are in the queue snapshot). */
  listDemoLogs(): Promise<ModerationLogEntry[]>;
}

const SEVERITY_BY_FLAG: Partial<Record<SafetyFlag, number>> = {
  crisis: 100,
  'medication-dosage': 70,
  'diagnosis-claim': 60,
  medical: 50,
  'pii-phone': 45,
  'pii-email': 45,
  'invented-contact': 40,
  'romantic-or-dependency': 30,
};

const SEVERITY_BY_REASON: Record<ModerationReason, number> = {
  'crisis-risk': 100,
  'privacy-leak': 60,
  harassment: 55,
  'medical-advice': 50,
  misinfo: 35,
  spam: 15,
  other: 10,
};

export function queueSeverity(
  flags: SafetyFlag[],
  reasons: ModerationReason[],
  distinctReporters: number,
  status: ModerationStatus,
): number {
  let score = 0;
  for (const f of flags) score = Math.max(score, SEVERITY_BY_FLAG[f] ?? 10);
  for (const r of reasons) score = Math.max(score, SEVERITY_BY_REASON[r] ?? 10);
  score += Math.min(30, distinctReporters * 5);
  if (status === 'pending' || status === 'crisis_hold') score += 5;
  return score;
}

export function buildQueueItems(
  posts: CommunityPost[],
  comments: CommunityComment[],
  reports: ModerationReport[],
  pinnedPostIds: ReadonlySet<string> = new Set(),
): QueueItem[] {
  const open = reports.filter((r) => r.status === 'open');
  const byTarget = new Map<string, ModerationReport[]>();
  for (const r of open) {
    const key = `${r.targetType}:${r.targetId}`;
    byTarget.set(key, [...(byTarget.get(key) ?? []), r]);
  }
  const postTitle = new Map(posts.map((p) => [p.id, p.title]));
  const make = (
    targetType: QueueTargetType,
    targetId: string,
    postId: string,
    authorId: string,
    authorHandle: string,
    title: string,
    body: string,
    status: ModerationStatus,
    locked: boolean,
    safetyFlags: SafetyFlag[],
    createdAt: number,
    pinnedFlag = false,
  ): QueueItem => {
    const openReports = byTarget.get(`${targetType}:${targetId}`) ?? [];
    const distinctReporters = new Set(openReports.map((r) => r.reporterId))
      .size;
    const reportReasons = [...new Set(openReports.map((r) => r.reason))];
    return {
      key: `${targetType}:${targetId}`,
      targetType,
      targetId,
      postId,
      postTitle: postTitle.get(postId) ?? '',
      authorId,
      authorHandle,
      title,
      body,
      status,
      locked,
      pinned:
        targetType === 'post' && (pinnedFlag || pinnedPostIds.has(targetId)),
      safetyFlags,
      createdAt,
      openReports,
      distinctReporters,
      reportReasons,
      crisisHold:
        status === 'crisis_hold' ||
        (status === 'pending' &&
          (safetyFlags.includes('crisis') ||
            reportReasons.includes('crisis-risk'))),
      severity: queueSeverity(
        safetyFlags,
        reportReasons,
        distinctReporters,
        status,
      ),
    };
  };
  return [
    ...posts.map((p) =>
      make(
        'post',
        p.id,
        p.id,
        p.authorId,
        p.authorHandle,
        p.title,
        p.body,
        p.status,
        p.locked,
        p.safetyFlags,
        p.createdAt,
        Boolean(p.pinned),
      ),
    ),
    ...comments.map((c) =>
      make(
        'comment',
        c.id,
        c.postId,
        c.authorId,
        c.authorHandle,
        '',
        c.body,
        c.status,
        false,
        c.safetyFlags,
        c.createdAt,
      ),
    ),
  ];
}

export type QueueFilter =
  'needs-review' | 'pending' | 'reported' | 'crisis' | 'hidden' | 'all';
export type QueueSort = 'severity' | 'oldest' | 'newest' | 'reports';

export function filterQueueItems(
  items: QueueItem[],
  opts: { filter: QueueFilter; search: string; sort: QueueSort },
): QueueItem[] {
  const q = opts.search.trim().toLowerCase();
  const filtered = items.filter((item) => {
    switch (opts.filter) {
      case 'pending':
        if (item.status !== 'pending' && item.status !== 'crisis_hold')
          return false;
        break;
      case 'reported':
        if (item.openReports.length === 0) return false;
        break;
      case 'crisis':
        if (!item.crisisHold) return false;
        break;
      case 'hidden':
        if (item.status !== 'hidden' && item.status !== 'removed') return false;
        break;
      case 'needs-review':
        if (
          item.status !== 'pending' &&
          item.status !== 'crisis_hold' &&
          item.openReports.length === 0
        )
          return false;
        break;
      case 'all':
        break;
    }
    if (!q) return true;
    return `${item.title} ${item.body} ${item.authorHandle} ${item.authorId} ${item.postTitle} ${item.reportReasons.join(' ')}`
      .toLowerCase()
      .includes(q);
  });
  const sorted = [...filtered];
  switch (opts.sort) {
    case 'oldest':
      sorted.sort((a, b) => a.createdAt - b.createdAt);
      break;
    case 'newest':
      sorted.sort((a, b) => b.createdAt - a.createdAt);
      break;
    case 'reports':
      sorted.sort(
        (a, b) =>
          b.distinctReporters - a.distinctReporters ||
          a.createdAt - b.createdAt,
      );
      break;
    case 'severity':
      sorted.sort(
        (a, b) => b.severity - a.severity || a.createdAt - b.createdAt,
      );
      break;
  }
  return sorted;
}

/** Approved items at/over the distinct-reporter threshold — hide-eligible. */
export function planAutoHide(
  items: QueueItem[],
  settings: CommunitySettings,
): QueueItem[] {
  const { autoHideThreshold } = normalizeCommunitySettings(settings);
  return items.filter(
    (i) => i.status === 'approved' && i.distinctReporters >= autoHideThreshold,
  );
}

export function computeCommunityStats(
  posts: CommunityPost[],
  comments: CommunityComment[],
  reports: ModerationReport[],
  items: QueueItem[],
): CommunityStats {
  return {
    posts: posts.length,
    comments: comments.length,
    pending: items.filter(
      (i) => i.status === 'pending' || i.status === 'crisis_hold',
    ).length,
    crisisHolds: items.filter((i) => i.crisisHold).length,
    openReports: reports.filter((r) => r.status === 'open').length,
    hidden: items.filter((i) => i.status === 'hidden').length,
    removed: items.filter((i) => i.status === 'removed').length,
    approved: items.filter((i) => i.status === 'approved').length,
  };
}

/**
 * Safe crisis-hold response template. 999 first, then Kaan Pete Roi
 * (09612-119911, 3pm–3am, not free/24-7). No diagnosis, no dose, no
 * personal number, no promise of rescue.
 */
export const CRISIS_RESPONSE_TEMPLATE = {
  en: 'Thank you for telling us. You do not have to face this alone right now. If you might act on thoughts of harming yourself, please call 999 first (national emergency). You can also call Kaan Pete Roi on 09612-119911 between 3pm and 3am to talk with a trained listener (call charges may apply). If someone you trust is nearby, please stay with them and tell them how you are feeling. We are peers, not doctors, so we cannot diagnose or suggest medicine — but we will stay here with you in this thread.',
  bn: 'আপনি জানিয়েছেন, ধন্যবাদ। এই মুহূর্তে আপনাকে একা সামলাতে হবে না। নিজের ক্ষতি করার চিন্তা থেকে কাজ করে ফেলতে পারেন মনে হলে অনুগ্রহ করে প্রথমে 999-এ কল করুন (জাতীয় জরুরি সেবা)। বিকেল ৩টা থেকে রাত ৩টা পর্যন্ত কান পেতে রই-এর 09612-119911 নম্বরে কল করে প্রশিক্ষিত শ্রোতার সঙ্গে কথা বলতে পারেন (কল চার্জ প্রযোজ্য হতে পারে)। বিশ্বস্ত কেউ কাছে থাকলে তাঁর সঙ্গে থাকুন এবং কেমন লাগছে জানান। আমরা সহযাত্রী, চিকিৎসক নই — তাই রোগ নির্ণয় বা ওষুধের পরামর্শ দিতে পারি না; তবে এই থ্রেডে আমরা আপনার সঙ্গে আছি।',
} as const;

/** Actions that must carry a human-written reason before they run. */
export function actionRequiresReason(action: QueueAction): boolean {
  return action === 'reject' || action === 'hide';
}

// ---------------------------------------------------------------
// Live (slice C) <-> console (slice B) mapping helpers. Pure and
// structural so this module does not import the Firestore layer.
// ---------------------------------------------------------------

export interface LiveCommunitySettings {
  postingPaused: boolean;
  preModeration: boolean;
  autoHideThreshold: number;
}

/**
 * Live settings -> console settings. Live pre-moderation is a boolean
 * that currently holds ALL member posts/comments (no first-post
 * tracking yet), so `true` maps to 'all', never 'first-post'.
 * pauseWithoutCoverage has no live enforcement (no coverage schedule
 * server-side); it is an admin reminder only and loads as false.
 */
export function settingsFromLive(
  live: LiveCommunitySettings,
): CommunitySettings {
  return normalizeCommunitySettings({
    postingPaused: live.postingPaused,
    pauseWithoutCoverage: false,
    preModeration: live.preModeration ? 'all' : 'off',
    crisisHold: true,
    autoHideThreshold: live.autoHideThreshold,
  });
}

/**
 * Console settings -> live settings. 'off' disables pre-moderation;
 * 'first-post' and 'all' both enable the live boolean, which holds
 * all member posts until first-post tracking exists (the admin UI
 * says so). pauseWithoutCoverage is not persisted live.
 */
export function settingsToLive(
  settings: CommunitySettings,
): LiveCommunitySettings {
  const normalized = normalizeCommunitySettings(settings);
  return {
    postingPaused: normalized.postingPaused,
    preModeration: normalized.preModeration !== 'off',
    autoHideThreshold: normalized.autoHideThreshold,
  };
}

/** Console sanction kind -> live restriction kind (timeout = timed mute). */
export function restrictionKindForSanction(
  kind: SanctionKind,
): 'muted' | 'banned' {
  return kind === 'ban' ? 'banned' : 'muted';
}

/** Live restriction -> console sanction kind. */
export function sanctionKindForRestriction(
  kind: 'muted' | 'banned',
  expiresAt: number,
): SanctionKind {
  if (kind === 'banned') return 'ban';
  return expiresAt > 0 ? 'timeout' : 'mute';
}

let demoSeq = 0;
function demoId(prefix: string): string {
  demoSeq += 1;
  return `${prefix}-demo-${Date.now()}-${demoSeq}`;
}

export interface DemoSeed {
  posts?: CommunityPost[];
  comments?: CommunityComment[];
  reports?: ModerationReport[];
  badges?: Record<string, DoctorVerification>;
  badgeRequests?: BadgeRequest[];
  sanctions?: UserSanction[];
  appeals?: Appeal[];
  settings?: Partial<CommunitySettings>;
}

/**
 * Local/demo adapter. In-memory only, clearly labelled via
 * `demoOnly`. Every mutating action appends a moderation log entry
 * (actor/time/action/target/reason) so the workflow can be reviewed
 * end-to-end offline. Never use as live enforcement.
 */
export function createLocalDemoModerationAdapter(
  seed: DemoSeed = {},
): ModerationAdapter {
  let posts = [...(seed.posts ?? [])];
  let comments = [...(seed.comments ?? [])];
  let reports = [...(seed.reports ?? [])];
  let badges = { ...(seed.badges ?? {}) };
  let badgeRequests = [...(seed.badgeRequests ?? [])];
  let sanctions = [...(seed.sanctions ?? [])];
  let appeals = [...(seed.appeals ?? [])];
  let notes: ModNote[] = [];
  let logs: ModerationLogEntry[] = [];
  let settings = normalizeCommunitySettings(seed.settings);
  const pinned = new Set<string>();
  const listeners = new Set<(snap: QueueSnapshot) => void>();

  const snapshot = (): QueueSnapshot => {
    const items = buildQueueItems(posts, comments, reports, pinned);
    return {
      items,
      posts,
      comments,
      reports,
      badges,
      logs,
      stats: computeCommunityStats(posts, comments, reports, items),
    };
  };
  const emit = () => listeners.forEach((cb) => cb(snapshot()));
  const log = (
    actor: Actor,
    action: string,
    targetType: string,
    targetId: string,
    previousStatus: string,
    nextStatus: string,
    reason: string,
  ) => {
    logs = [
      {
        id: demoId('log'),
        actorUid: actor.uid,
        actorRole: actor.role,
        action,
        targetType,
        targetId,
        previousStatus,
        nextStatus,
        reason: reason.trim() || action,
        createdAt: Date.now(),
        demoOnly: true,
      },
      ...logs,
    ];
  };
  const requireAdmin = (actor: Actor) => {
    if (actor.role !== 'admin') throw new Error('not-admin');
  };

  return {
    demoOnly: [
      'settings',
      'pin',
      'badge-requests',
      'sanctions',
      'appeals',
      'mod-notes',
    ],
    subscribeQueue(cb) {
      listeners.add(cb);
      cb(snapshot());
      return () => listeners.delete(cb);
    },
    async actOnItem(actor, item, action, reason) {
      const now = Date.now();
      void now;
      if (action === 'pin' || action === 'unpin') {
        if (item.targetType !== 'post') throw new Error('pin-post-only');
        if (action === 'pin') pinned.add(item.targetId);
        else pinned.delete(item.targetId);
        log(
          actor,
          action,
          'post',
          item.targetId,
          String(item.pinned),
          String(action === 'pin'),
          reason,
        );
        emit();
        return;
      }
      if (action === 'lock' || action === 'unlock') {
        if (item.targetType !== 'post') throw new Error('lock-post-only');
        posts = posts.map((p) =>
          p.id === item.targetId ? { ...p, locked: action === 'lock' } : p,
        );
        log(
          actor,
          action,
          'post',
          item.targetId,
          String(item.locked),
          String(action === 'lock'),
          reason,
        );
        emit();
        return;
      }
      const next: ModerationStatus =
        action === 'approve' || action === 'restore'
          ? 'approved'
          : action === 'hide'
            ? 'hidden'
            : 'removed';
      if (item.targetType === 'post') {
        posts = posts.map((p) =>
          p.id === item.targetId ? { ...p, status: next } : p,
        );
      } else {
        comments = comments.map((c) =>
          c.id === item.targetId ? { ...c, status: next } : c,
        );
      }
      log(
        actor,
        action,
        item.targetType,
        item.targetId,
        item.status,
        next,
        reason,
      );
      emit();
    },
    async resolveReports(actor, item, reason) {
      reports = reports.map((r) =>
        r.targetType === item.targetType &&
        r.targetId === item.targetId &&
        r.status === 'open'
          ? { ...r, status: 'resolved' as const }
          : r,
      );
      log(
        actor,
        'resolve-reports',
        item.targetType,
        item.targetId,
        'open',
        'resolved',
        reason,
      );
      emit();
    },
    async upsertBadge(actor, input) {
      requireAdmin(actor);
      const prev = badges[input.uid]?.status ?? 'unverified';
      badges = {
        ...badges,
        [input.uid]: {
          authorId: input.uid,
          displayName: input.displayName,
          specialty: { en: input.specialty, bn: input.specialty },
          registryLabel: input.registryLabel,
          status: input.status,
          verifiedAt: new Date().toISOString(),
          expiresAt: new Date(input.expiresAt).toISOString(),
          isDemoSample: true,
        },
      };
      log(
        actor,
        input.status === 'verified' ? 'verify-doctor' : 'revoke-doctor',
        'doctor-badge',
        input.uid,
        prev,
        input.status,
        input.auditNote,
      );
      emit();
    },
    async loadSettings() {
      return settings;
    },
    async saveSettings(actor, next) {
      requireAdmin(actor);
      const normalized = normalizeCommunitySettings(next);
      log(
        actor,
        'settings.update',
        'community-settings',
        'community',
        JSON.stringify(settings),
        JSON.stringify(normalized),
        'settings update',
      );
      settings = normalized;
      return settings;
    },
    async listBadgeRequests() {
      return [...badgeRequests].sort((a, b) => a.createdAt - b.createdAt);
    },
    async decideBadgeRequest(actor, id, decision, reason) {
      requireAdmin(actor);
      const req = badgeRequests.find((r) => r.id === id);
      if (!req || req.status !== 'pending') throw new Error('not-found');
      badgeRequests = badgeRequests.map((r) =>
        r.id === id
          ? {
              ...r,
              status: decision,
              decisionReason: reason,
              decidedAt: Date.now(),
              decidedBy: actor.uid,
            }
          : r,
      );
      log(
        actor,
        `badge-request.${decision}`,
        'doctor-badge',
        req.uid,
        'pending',
        decision,
        reason,
      );
    },
    async listSanctions() {
      return [...sanctions].sort((a, b) => b.createdAt - a.createdAt);
    },
    async applySanction(actor, input) {
      requireAdmin(actor);
      if (!input.uid.trim() || !input.reason.trim())
        throw new Error('invalid-sanction');
      const sanction: UserSanction = {
        id: demoId('sanction'),
        uid: input.uid.trim(),
        handle: input.handle.trim(),
        kind: input.kind,
        reason: input.reason.trim(),
        createdAt: Date.now(),
        expiresAt: input.expiresAt,
        liftedAt: 0,
        liftedBy: '',
        createdBy: actor.uid,
      };
      sanctions = [sanction, ...sanctions];
      log(
        actor,
        `sanction.${input.kind}`,
        'user',
        sanction.uid,
        'none',
        input.kind,
        input.reason,
      );
      return sanction;
    },
    async liftSanction(actor, id, reason) {
      requireAdmin(actor);
      const s = sanctions.find((x) => x.id === id);
      if (!s) throw new Error('not-found');
      sanctions = sanctions.map((x) =>
        x.id === id ? { ...x, liftedAt: Date.now(), liftedBy: actor.uid } : x,
      );
      log(actor, 'sanction.lift', 'user', s.uid, s.kind, 'none', reason);
    },
    async listAppeals() {
      return [...appeals].sort((a, b) => a.createdAt - b.createdAt);
    },
    async decideAppeal(actor, id, decision, reason) {
      requireAdmin(actor);
      const appeal = appeals.find((a) => a.id === id);
      if (!appeal || appeal.status !== 'pending') throw new Error('not-found');
      appeals = appeals.map((a) =>
        a.id === id
          ? {
              ...a,
              status: decision,
              decisionReason: reason,
              decidedAt: Date.now(),
              decidedBy: actor.uid,
            }
          : a,
      );
      if (decision === 'overturned' && appeal.sanctionId) {
        sanctions = sanctions.map((s) =>
          s.id === appeal.sanctionId && s.liftedAt === 0
            ? { ...s, liftedAt: Date.now(), liftedBy: actor.uid }
            : s,
        );
      }
      log(
        actor,
        `appeal.${decision}`,
        'user',
        appeal.uid,
        'pending',
        decision,
        reason,
      );
    },
    async listNotes() {
      return [...notes].sort((a, b) => b.createdAt - a.createdAt);
    },
    async addNote(actor, item, body) {
      if (!body.trim()) throw new Error('empty-note');
      const note: ModNote = {
        id: demoId('note'),
        targetType: item.targetType,
        targetId: item.targetId,
        postId: item.postId,
        authorUid: actor.uid,
        authorRole: actor.role,
        body: body.trim().slice(0, 1000),
        createdAt: Date.now(),
      };
      notes = [note, ...notes];
      log(
        actor,
        'mod-note',
        item.targetType,
        item.targetId,
        item.status,
        item.status,
        note.body,
      );
      return note;
    },
    async listDemoLogs() {
      return [...logs];
    },
  };
}
