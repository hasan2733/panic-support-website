/**
 * Secret Admin helpers & client-side guard matching `firestore.rules`.
 * Full admin access is strictly restricted to the verified owner
 * (GitHub owner account or verified owner email). Moderators appointed
 * by the admin (see `moderators/{email}` in `firestore.rules`) get a
 * narrower role: edit site content only. Moderators cannot read the
 * user directory, manage moderators, or delete user summaries.
 */
import type { User } from 'firebase/auth';
import type {
  AdminUserDirectoryEntry,
  ModeratorEntry,
  SiteContentItem,
  SiteContentSection,
} from '../types';

export const ADMIN_GITHUB_UID = '155909255';
export const ADMIN_EMAIL = 'hasan.tng33@gmail.com';
export const ADMIN_ROUTE_PATH = '/admin';

export const SITE_CONTENT_SECTIONS: {
  id: SiteContentSection;
  label: string;
  hint: string;
}[] = [
  { id: 'practice', label: 'Practice notes', hint: 'Shown inside Practice Studio' },
  { id: 'learning', label: 'Learning notes', hint: 'Shown inside Learning Library' },
  { id: 'faith', label: 'Faith notes', hint: 'Shown inside Faith Corner (keep verified sources)' },
  { id: 'motivational', label: 'Motivational notes', hint: 'Shown in Dashboard spotlight & Motivational cards' },
  { id: 'general', label: 'General guidance', hint: 'Shown inside Learning Library updates' },
];

export function isAdminLocation(
  loc: Pick<Location, 'pathname' | 'hash'> = window.location,
): boolean {
  const path = loc.pathname.replace(/\/+$/, '').toLowerCase();
  const hash = loc.hash.replace(/\/+$/, '').toLowerCase();
  return path === ADMIN_ROUTE_PATH || hash === `#${ADMIN_ROUTE_PATH}`;
}

export function hasGithubOwner(
  user: Pick<User, 'providerData'> | null | undefined,
): boolean {
  return Boolean(
    user?.providerData?.some(
      (p) => p.providerId === 'github.com' && p.uid === ADMIN_GITHUB_UID,
    ),
  );
}

/** Canonical form used as the `moderators/{email}` document id. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Sane email shape check for moderator appointments (not full RFC 5322):
 * one `@`, a non-empty local part (<= 64 chars), a dotted domain whose
 * labels are alphanumeric/hyphen and whose final label has at least two
 * letters, no whitespace, total length <= 254. Case and surrounding
 * whitespace are ignored (the normalized form is what gets stored).
 */
export function isValidModeratorEmail(email: string): boolean {
  const normalized = normalizeEmail(email);
  if (normalized.length < 3 || normalized.length > 254) return false;
  const at = normalized.indexOf('@');
  if (at <= 0 || at !== normalized.lastIndexOf('@')) return false;
  const local = normalized.slice(0, at);
  const domain = normalized.slice(at + 1);
  if (local.length > 64 || local.startsWith('.') || local.endsWith('.')) {
    return false;
  }
  if (local.includes('..') || domain.includes('..')) return false;
  // Note: '/' is excluded from the local part even though RFC 5322
  // allows it — the address becomes a Firestore document id.
  return /^[a-z0-9.!#$%&'*+=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/.test(
    normalized,
  );
}

/**
 * Effective role in the admin console. `admin` is the verified owner;
 * `moderator` is a verified-email user with a `moderators/{email}` doc
 * (resolved asynchronously in `adminSync.resolveAdminRole`); everyone
 * else is `none`.
 */
export type AdminRole = 'admin' | 'moderator' | 'none';

/** Only the owner admin may appoint or remove moderators. */
export function canManageModerators(role: AdminRole): boolean {
  return role === 'admin';
}

/**
 * Only the owner admin may delete another user's directory summary.
 * (A user deleting their *own* summary is governed separately by the
 * owner rule in `firestore.rules`, not by this role check.)
 */
export function canDeleteUserSummary(role: AdminRole): boolean {
  return role === 'admin';
}

/** Admins and moderators may create/update/delete curated site content. */
export function canEditSiteContent(role: AdminRole): boolean {
  return role === 'admin' || role === 'moderator';
}

/**
 * Only the owner admin may read the member directory. Moderators get
 * site-content powers only — no member emails, counts, or activity
 * (blueprint F32/F19; enforced again in `firestore.rules`).
 */
export function canViewUserDirectory(role: AdminRole): boolean {
  return role === 'admin';
}

/**
 * Community moderation queue (pending/reported posts AND comments,
 * crisis holds, hide/restore/lock/pin, report triage, mod notes):
 * owner admin and appointed moderators. Matches `isModerator()` /
 * `isAdmin()` in `firestore.rules` — note the current grant scope is
 * still `content`, so a content-scoped moderator also moderates the
 * community; a separate community scope needs a rules change.
 */
export function canModerateCommunity(role: AdminRole): boolean {
  return role === 'admin' || role === 'moderator';
}

/** Community settings (posting pause/coverage, pre-moderation, auto-hide): owner only. */
export function canManageCommunitySettings(role: AdminRole): boolean {
  return role === 'admin';
}

/** Doctor badge grant/revoke and verification-request decisions: owner only. */
export function canGrantDoctorBadge(role: AdminRole): boolean {
  return role === 'admin';
}

/** Mute/timeout/ban and lifting them: owner only (mods hide/lock instead). */
export function canSanctionCommunityUser(role: AdminRole): boolean {
  return role === 'admin';
}

/** Appeal uphold/overturn decisions: owner only. */
export function canReviewAppeals(role: AdminRole): boolean {
  return role === 'admin';
}

/** The only moderator scope that exists today: edit curated site notes. */
export const MODERATOR_SCOPE_CONTENT = 'content';
/** Default lifetime of a new moderator grant. */
export const MODERATOR_DEFAULT_TTL_DAYS = 90;

/**
 * Whether a moderator grant is still in force at `now`. Expiry is
 * mandatory: a grant with no recorded expiry (`expiresAt` 0/absent,
 * the legacy shape) confers nothing — remove and re-appoint it.
 * `firestore.rules` enforces the same.
 */
export function isModeratorGrantActive(
  entry: Pick<ModeratorEntry, 'expiresAt'> | null | undefined,
  now = Date.now(),
): boolean {
  if (!entry) return false;
  return entry.expiresAt > now;
}

/** Whether a grant carries a scope (no recorded scopes = no scope). */
export function moderatorHasScope(
  entry: Pick<ModeratorEntry, 'scopes'> | null | undefined,
  scope: string = MODERATOR_SCOPE_CONTENT,
): boolean {
  if (!entry) return false;
  return (entry.scopes ?? []).includes(scope);
}

/**
 * True when a Firestore error means the security rules denied the
 * operation — e.g. the moderator rules have not been published yet, so
 * `moderators/{email}` reads are denied for everyone. The UI uses this
 * to show a "rules not published" hint instead of a generic failure.
 */
export function isRulesPermissionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const { code, message } = err as { code?: unknown; message?: unknown };
  if (typeof code === 'string') {
    const normalizedCode = code.trim().toLowerCase();
    if (
      normalizedCode === 'permission-denied' ||
      normalizedCode === 'firestore/permission-denied'
    ) {
      return true;
    }
  }
  if (typeof message === 'string') {
    return /permission[-_ ]denied|missing or insufficient permissions/i.test(
      message,
    );
  }
  return false;
}

export function isAuthorizedAdmin(
  user: Pick<User, 'email' | 'emailVerified' | 'providerData'> | null | undefined,
): boolean {
  if (!user) return false;
  const githubOwner = hasGithubOwner(user);
  const verifiedEmailOwner =
    user.emailVerified === true &&
    normalizeEmail(user.email ?? '') === ADMIN_EMAIL;
  return githubOwner || verifiedEmailOwner;
}

export function isUnverifiedOwnerSession(
  user: Pick<User, 'email' | 'emailVerified' | 'providerData'> | null | undefined,
): boolean {
  if (!user || isAuthorizedAdmin(user)) return false;
  return (
    user.emailVerified !== true &&
    normalizeEmail(user.email ?? '') === ADMIN_EMAIL
  );
}

export function sanitizeHttpUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  return /^https?:\/\/.+/i.test(trimmed) ? trimmed : '';
}

export interface AdminOverviewStats {
  totalUsers: number;
  publishedNotes: number;
  draftNotes: number;
  notesBySection: Record<SiteContentSection, number>;
}

/**
 * Overview totals. Member activity (last-active, journal/episode/
 * faith-note counts) is intentionally NOT aggregated here — that
 * metadata is no longer collected (blueprint F32/F19).
 */
export function computeAdminOverview(
  users: AdminUserDirectoryEntry[],
  content: SiteContentItem[],
): AdminOverviewStats {

  const notesBySection: Record<SiteContentSection, number> = {
    practice: 0,
    learning: 0,
    faith: 0,
    motivational: 0,
    general: 0,
  };
  let publishedNotes = 0;
  let draftNotes = 0;

  for (const item of content) {
    if (item.published) publishedNotes += 1;
    else draftNotes += 1;
    if (item.section in notesBySection) {
      notesBySection[item.section] += 1;
    }
  }

  return {
    totalUsers: users.length,
    publishedNotes,
    draftNotes,
    notesBySection,
  };
}
