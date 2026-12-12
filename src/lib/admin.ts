/**
 * Secret Admin helpers & client-side guard matching `firestore.rules`.
 * Access is strictly restricted to the verified owner GitHub account.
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

export function isAuthorizedAdmin(
  user: Pick<User, 'email' | 'emailVerified' | 'providerData'> | null | undefined,
): boolean {
  if (!user) return false;
  const githubOwner = hasGithubOwner(user);
  const verifiedEmailOwner =
    user.emailVerified === true &&
    (user.email ?? '').trim().toLowerCase() === ADMIN_EMAIL;
  return githubOwner || verifiedEmailOwner;
}

export function isUnverifiedOwnerSession(
  user: Pick<User, 'email' | 'emailVerified' | 'providerData'> | null | undefined,
): boolean {
  if (!user || isAuthorizedAdmin(user)) return false;
  return (
    user.emailVerified !== true &&
    (user.email ?? '').trim().toLowerCase() === ADMIN_EMAIL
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
