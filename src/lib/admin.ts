/**
 * Secret Admin helpers & client-side guard matching `firestore.rules`.
 * Full admin access is strictly restricted to the verified owner
 * (GitHub owner account or verified owner email). Moderators appointed
 * by the admin (see `moderators/{email}` in `firestore.rules`) get a
 * narrower role: read the user directory and edit site content, but
 * never manage moderators or delete user summaries.
 */
import type { User } from 'firebase/auth';
import type { AdminUserDirectoryEntry, SiteContentItem, SiteContentSection } from '../types';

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

export function hasGithubProvider(
  user: Pick<User, 'providerData'> | null | undefined,
): boolean {
  return Boolean(user?.providerData?.some((p) => p.providerId === 'github.com'));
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
  activeLast7d: number;
  activeLast24h: number;
  totalPractices: number;
  totalEpisodes: number;
  totalThoughts: number;
  totalMoods: number;
  totalSleepLogs: number;
  totalFaithNotes: number;
  totalReflections: number;
  publishedNotes: number;
  draftNotes: number;
  notesBySection: Record<SiteContentSection, number>;
}

export function computeAdminOverview(
  users: AdminUserDirectoryEntry[],
  content: SiteContentItem[],
  now = Date.now(),
): AdminOverviewStats {
  const dayAgo = now - 86_400_000;
  const weekAgo = now - 7 * 86_400_000;

  let activeLast7d = 0;
  let activeLast24h = 0;
  let totalPractices = 0;
  let totalEpisodes = 0;
  let totalThoughts = 0;
  let totalMoods = 0;
  let totalSleepLogs = 0;
  let totalFaithNotes = 0;
  let totalReflections = 0;

  for (const u of users) {
    if (u.lastActiveAt >= weekAgo) activeLast7d += 1;
    if (u.lastActiveAt >= dayAgo) activeLast24h += 1;
    totalPractices += u.stats?.practiceSessions ?? 0;
    totalEpisodes += u.stats?.episodes ?? 0;
    totalThoughts += u.stats?.thoughtRecords ?? 0;
    totalMoods += u.stats?.moodLogs ?? 0;
    totalSleepLogs += u.stats?.sleepLogs ?? 0;
    totalFaithNotes += u.stats?.faithNotes ?? 0;
    totalReflections += u.stats?.reflections ?? 0;
  }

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
    activeLast7d,
    activeLast24h,
    totalPractices,
    totalEpisodes,
    totalThoughts,
    totalMoods,
    totalSleepLogs,
    totalFaithNotes,
    totalReflections,
    publishedNotes,
    draftNotes,
    notesBySection,
  };
}
