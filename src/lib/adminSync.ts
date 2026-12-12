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
import { db } from './firebase';
import { sanitizeHttpUrl } from './admin';
import type {
  AdminUserDirectoryEntry,
  AdminUserStats,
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
