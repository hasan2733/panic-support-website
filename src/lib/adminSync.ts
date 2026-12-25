/**
 * Firestore helpers for user directory analytics sync and Admin-managed
 * siteContent (`practice`, `learning`, `faith`, `motivational`, `general`).
 */
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import { db } from './firestore';
import {
  ADMIN_EMAIL,
  isAuthorizedAdmin,
  isRulesPermissionError,
  isValidModeratorEmail,
  normalizeEmail,
  sanitizeHttpUrl,
  type AdminRole,
} from './admin';
import type {
  AdminUserDirectoryEntry,
  AdminUserStats,
  ModeratorEntry,
  SiteContentItem,
  SiteContentSection,
} from '../types';

const SYNC_COOLDOWN_MS = 180_000;
const recentSyncMap = new Map<string, number>();

const ZERO_STATS: AdminUserStats = {
  episodes: 0,
  thoughtRecords: 0,
  practiceSessions: 0,
  moodLogs: 0,
  sleepLogs: 0,
  faithNotes: 0,
  reflections: 0,
};

async function safeCollectionCount(uid: string, name: string): Promise<number> {
  try {
    const snap = await getCountFromServer(collection(db, 'users', uid, name));
    const count = snap.data().count;
    return typeof count === 'number' && Number.isFinite(count) ? Math.max(0, count) : 0;
  } catch {
    return 0;
  }
}

/**
 * Record/refresh this signed-in user's non-sensitive directory summary +
 * aggregate counts under `adminUsers/{uid}` (strictly owner-written per
 * `firestore.rules`; readable only by the user or verified owner admin).
 */
export async function syncOwnDirectorySummary(
  user: User,
  force = false,
): Promise<void> {
  if (!user?.uid) return;
  const now = Date.now();
  const last = recentSyncMap.get(user.uid) ?? 0;
  if (!force && now - last < SYNC_COOLDOWN_MS) return;
  recentSyncMap.set(user.uid, now);

  try {
    const ref = doc(db, 'adminUsers', user.uid);
    let createdAt =
      Date.parse(user.metadata?.creationTime ?? '') || now;
    try {
      const existing = await getDoc(ref);
      if (existing.exists()) {
        const data = existing.data() as Partial<AdminUserDirectoryEntry>;
        if (typeof data.createdAt === 'number' && data.createdAt > 0) {
          createdAt = data.createdAt;
        }
      }
    } catch {
      /* ignore pre-read failure and attempt write */
    }

    const [
      episodes,
      thoughtRecords,
      practiceSessions,
      moodLogs,
      sleepLogs,
      faithNotes,
      reflections,
    ] = await Promise.all([
      safeCollectionCount(user.uid, 'episodes'),
      safeCollectionCount(user.uid, 'thoughtRecords'),
      safeCollectionCount(user.uid, 'practiceSessions'),
      safeCollectionCount(user.uid, 'moodLogs'),
      safeCollectionCount(user.uid, 'sleepLogs'),
      safeCollectionCount(user.uid, 'faithNotes'),
      safeCollectionCount(user.uid, 'reflections'),
    ]);

    const provider =
      user.providerData?.[0]?.providerId || 'password';

    const entry: AdminUserDirectoryEntry = {
      uid: user.uid,
      displayName: (user.displayName || '').trim().slice(0, 120) || 'Member',
      email: (user.email || '').trim().slice(0, 200),
      provider: provider.slice(0, 40),
      createdAt,
      lastActiveAt: now,
      stats: {
        ...ZERO_STATS,
        episodes,
        thoughtRecords,
        practiceSessions,
        moodLogs,
        sleepLogs,
        faithNotes,
        reflections,
      },
    };

    await setDoc(ref, entry);
  } catch {
    /* keep silent offline or when permissions do not allow write */
  }
}

export async function listAdminUsers(): Promise<AdminUserDirectoryEntry[]> {
  const snap = await getDocs(
    query(collection(db, 'adminUsers'), orderBy('lastActiveAt', 'desc')),
  );
  return snap.docs.map((d) => {
    const raw = d.data() as Partial<AdminUserDirectoryEntry>;
    return {
      uid: raw.uid || d.id,
      displayName: raw.displayName || 'Member',
      email: raw.email || '',
      provider: raw.provider || 'password',
      createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
      lastActiveAt: typeof raw.lastActiveAt === 'number' ? raw.lastActiveAt : 0,
      stats: { ...ZERO_STATS, ...(raw.stats ?? {}) },
    };
  });
}

export async function deleteAdminUserSummary(uid: string): Promise<void> {
  await deleteDoc(doc(db, 'adminUsers', uid));
}

export interface SiteContentDraft {
  id?: string;
  section: SiteContentSection;
  title: string;
  subtitle?: string;
  body: string;
  reference?: string;
  sourceUrl?: string;
  published: boolean;
  createdAt?: number;
}

export async function listSiteContent(
  publishedOnly = false,
): Promise<SiteContentItem[]> {
  const snap = await getDocs(collection(db, 'siteContent'));
  const items = snap.docs.map((d) => {
    const raw = d.data() as Omit<SiteContentItem, 'id'>;
    return {
      id: d.id,
      section: raw.section,
      title: raw.title,
      subtitle: raw.subtitle ?? '',
      body: raw.body,
      reference: raw.reference ?? '',
      sourceUrl: raw.sourceUrl ?? '',
      published: Boolean(raw.published),
      createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
      updatedBy: raw.updatedBy ?? '',
    };
  });
  const filtered = publishedOnly ? items.filter((item) => item.published) : items;
  return filtered.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveSiteContentItem(
  adminUid: string,
  draft: SiteContentDraft,
): Promise<SiteContentItem> {
  const title = draft.title.trim().slice(0, 160);
  const body = draft.body.trim().slice(0, 5000);
  if (!title) throw new Error('Please enter a title.');
  if (!body) throw new Error('Please write the note content.');

  const rawUrl = (draft.sourceUrl ?? '').trim();
  const safeUrl = sanitizeHttpUrl(rawUrl);
  if (rawUrl && !safeUrl) {
    throw new Error('Source URL must start with https:// or http://');
  }

  const now = Date.now();
  const id =
    draft.id ||
    `${draft.section}-${now}-${Math.random().toString(36).slice(2, 6)}`;
  const payload = {
    section: draft.section,
    title,
    subtitle: (draft.subtitle ?? '').trim().slice(0, 200),
    body,
    reference: (draft.reference ?? '').trim().slice(0, 200),
    sourceUrl: safeUrl.slice(0, 500),
    published: Boolean(draft.published),
    createdAt: draft.createdAt && draft.createdAt > 0 ? draft.createdAt : now,
    updatedAt: now,
    updatedBy: adminUid,
  };

  await setDoc(doc(db, 'siteContent', id), payload);
  return { id, ...payload };
}

export async function deleteSiteContentItem(id: string): Promise<void> {
  await deleteDoc(doc(db, 'siteContent', id));
}

/**
 * Moderators live at `moderators/{normalizedEmail}`. Only the owner
 * admin may list/appoint/remove them (`firestore.rules` enforces this;
 * the client checks here just give the UI clean, mappable errors).
 * A moderator proves who they are with a verified email on their auth
 * token matching the document id — no uid needs to be known up front.
 */

function toModeratorEntry(
  id: string,
  raw: Partial<ModeratorEntry>,
): ModeratorEntry {
  return {
    email: typeof raw.email === 'string' && raw.email ? raw.email : id,
    uid: typeof raw.uid === 'string' ? raw.uid : '',
    displayName: typeof raw.displayName === 'string' ? raw.displayName : '',
    appointedBy: typeof raw.appointedBy === 'string' ? raw.appointedBy : '',
    appointedAt: typeof raw.appointedAt === 'number' ? raw.appointedAt : 0,
  };
}

/** All appointed moderators, most recently appointed first. Admin-only. */
export async function listModerators(): Promise<ModeratorEntry[]> {
  const snap = await getDocs(collection(db, 'moderators'));
  return snap.docs
    .map((d) => toModeratorEntry(d.id, d.data() as Partial<ModeratorEntry>))
    .sort((a, b) => b.appointedAt - a.appointedAt);
}

/**
 * Appoint a moderator by email. `opts.uid`/`opts.displayName` are
 * optional snapshots (e.g. copied from the user directory) and default
 * to empty strings. Throws `Error('invalid-email')` for a malformed
 * address, `Error('owner-cannot-be-moderator')` for the owner admin's
 * own email, and `Error('already-moderator')` when a moderator doc for
 * the normalized email already exists.
 */
export async function appointModerator(
  email: string,
  appointedByUid: string,
  opts?: { uid?: string; displayName?: string },
): Promise<ModeratorEntry> {
  const normalized = normalizeEmail(email);
  if (!isValidModeratorEmail(normalized)) {
    throw new Error('invalid-email');
  }
  if (normalized === ADMIN_EMAIL) {
    throw new Error('owner-cannot-be-moderator');
  }
  const appointedBy = appointedByUid.trim();
  if (!appointedBy) {
    throw new Error('invalid-appointed-by');
  }
  const ref = doc(db, 'moderators', normalized);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    throw new Error('already-moderator');
  }
  const entry: ModeratorEntry = {
    email: normalized,
    uid: (opts?.uid ?? '').trim().slice(0, 128),
    displayName: (opts?.displayName ?? '').trim().slice(0, 120),
    appointedBy,
    appointedAt: Date.now(),
  };
  await setDoc(ref, entry);
  return entry;
}

/** Remove a moderator by email (case/whitespace-insensitive). Admin-only. */
export async function removeModerator(email: string): Promise<void> {
  const normalized = normalizeEmail(email);
  if (!isValidModeratorEmail(normalized)) {
    throw new Error('invalid-email');
  }
  await deleteDoc(doc(db, 'moderators', normalized));
}

/**
 * Whether this signed-in user is an appointed moderator. False unless
 * they have a verified email; otherwise reads their own
 * `moderators/{normalizedEmail}` doc (readable by its owner under the
 * rules) and reports whether it exists.
 *
 * Permission-denied errors are rethrown (not swallowed as `false`) so
 * the UI can distinguish "not a moderator" from "moderator rules not
 * published yet" — under the old rules every `moderators/` read is
 * denied. Any other error (offline, transient) resolves to `false`.
 */
export async function checkOwnModeratorStatus(
  user: Pick<User, 'email' | 'emailVerified'> | null | undefined,
): Promise<boolean> {
  if (!user || user.emailVerified !== true || !user.email) return false;
  const normalized = normalizeEmail(user.email);
  if (!normalized) return false;
  try {
    const snap = await getDoc(doc(db, 'moderators', normalized));
    return snap.exists();
  } catch (err) {
    if (isRulesPermissionError(err)) throw err;
    return false;
  }
}

/**
 * Resolve the effective admin-console role for a signed-in user. The
 * owner admin resolves locally with no network call. Everyone else is
 * checked against `moderators/{email}`; a permission-denied error from
 * that check propagates (see `checkOwnModeratorStatus`) so the UI can
 * surface unpublished rules instead of silently treating the user as
 * having no role.
 */
export async function resolveAdminRole(
  user:
    Pick<User, 'email' | 'emailVerified' | 'providerData'> | null | undefined,
): Promise<AdminRole> {
  if (isAuthorizedAdmin(user)) return 'admin';
  return (await checkOwnModeratorStatus(user)) ? 'moderator' : 'none';
}
