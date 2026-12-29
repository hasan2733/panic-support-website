/**
 * Firestore helpers for the minimal member directory sync and
 * Admin-managed siteContent (`practice`, `learning`, `faith`,
 * `motivational`, `general`).
 *
 * Directory privacy (blueprint F32/F19): the synced summary is
 * identity-only (name/email/provider/joined). Activity metadata —
 * journal/episode/faith-note counts and last-active time — is NOT
 * collected. The document still carries inert `stats` zeros and a
 * `lastActiveAt` equal to the join time purely so it stays valid
 * under the previously published Firestore rules (which required
 * those keys); the new rules accept the minimal shape too, and no
 * reader may display the placeholders.
 */
import type { User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  where,
  type Transaction,
  writeBatch,
  setDoc,
} from 'firebase/firestore';
import { db } from './firestore';
import {
  ADMIN_EMAIL,
  MODERATOR_DEFAULT_TTL_DAYS,
  MODERATOR_SCOPE_CONTENT,
  isAuthorizedAdmin,
  isModeratorGrantActive,
  isRulesPermissionError,
  isValidModeratorEmail,
  moderatorHasScope,
  normalizeEmail,
  sanitizeHttpUrl,
  type AdminRole,
} from './admin';
import {
  computeContentDiff,
  detectContentConflict,
  hashActorEmail,
  inferContentAction,
  toSiteContentSnapshot,
  truncateDiffValue,
  versionReasonFromAction,
} from './adminAudit';
import {
  buildOverrideKey,
  computeDirectoryDiff,
  isValidIsoDate,
} from './directoryProvenance';
import type {
  AdminAuditEntry,
  AdminUserDirectoryEntry,
  AdminUserStats,
  AuditAction,
  AuditDiffField,
  AuditTargetType,
  DirectoryEntryKind,
  DirectoryReviewEntry,
  DirectorySnapshot,
  ModeratorEntry,
  SiteContentItem,
  SiteContentSection,
  SiteContentSnapshot,
  SiteContentVersion,
} from '../types';

export interface AuditActor {
  uid: string;
  role: 'admin' | 'moderator';
  email: string;
}

function buildAuditEntryPayload(
  id: string,
  actor: AuditActor,
  actorEmailHash: string,
  action: AuditAction,
  targetType: AuditTargetType,
  targetId: string,
  targetLabel: string,
  diffSummary: AuditDiffField[],
  timestamp: number,
  version?: number,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    actorUid: actor.uid,
    actorRole: actor.role,
    actorEmailHash,
    action,
    targetType,
    targetId: targetId.slice(0, 200),
    targetLabel: truncateDiffValue(targetLabel).slice(0, 160),
    timestamp,
    diffSummary: diffSummary.slice(0, 15).map((d) => ({
      field: d.field.slice(0, 40),
      before: truncateDiffValue(d.before),
      after: truncateDiffValue(d.after),
    })),
  };
  if (typeof version === 'number' && version > 0) {
    payload.version = version;
  }
  void id;
  return payload;
}

function makeAuditId(action: AuditAction, now: number): string {
  return `${action.replace(/\./g, '-')}-${now}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * First version number >= `start` whose immutable
 * `siteContent/{id}/versions/v{n}` doc does not exist yet.
 *
 * Version docs are append-only in the rules (update/delete denied for
 * everyone), so blindly `tx.set`-ing a number that already exists
 * fails the whole transaction — permanently, if the parent doc's
 * `version` field was lost (e.g. an old cached client saved without
 * it) and every retry recomputes the same taken number. Checking
 * existence inside the transaction and advancing keeps saves and
 * rollbacks working and numbering monotonic. Must be called before
 * any writes in the transaction (Firestore reads-before-writes).
 */
async function findFreeVersionNumber(
  tx: Transaction,
  contentId: string,
  start: number,
): Promise<number> {
  let candidate = Math.max(1, Math.floor(start) || 1);
  // Bounded scan: version numbers are capped at 100000 by the rules.
  while (candidate <= 100000) {
    const snap = await tx.get(
      doc(db, 'siteContent', contentId, 'versions', `v${candidate}`),
    );
    if (!snap.exists()) return candidate;
    candidate += 1;
  }
  throw new Error('version-limit');
}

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

/**
 * Record/refresh this signed-in user's minimal directory summary under
 * `adminUsers/{uid}` (strictly owner-written per `firestore.rules`;
 * readable only by the user themselves or the owner admin — never by
 * moderators). No activity counts are read or written: re-syncing
 * overwrites any legacy counts from older app versions with zeros.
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

    const provider =
      user.providerData?.[0]?.providerId || 'password';

    const entry: AdminUserDirectoryEntry = {
      uid: user.uid,
      displayName: (user.displayName || '').trim().slice(0, 120) || 'Member',
      email: (user.email || '').trim().slice(0, 200),
      provider: provider.slice(0, 40),
      createdAt,
      // Inert legacy placeholders (see header): join time, not
      // activity; zero counts, never real ones.
      lastActiveAt: createdAt,
      stats: { ...ZERO_STATS },
    };

    await setDoc(ref, entry);
  } catch {
    /* keep silent offline or when permissions do not allow write */
  }
}

/**
 * Member directory, newest members first. Admin-only under the rules.
 * Legacy documents written by older app versions may still hold real
 * activity counts/last-active in Firestore until that member next
 * signs in and re-syncs; they are stripped here so no UI can show
 * them in the meantime.
 */
export async function listAdminUsers(): Promise<AdminUserDirectoryEntry[]> {
  const snap = await getDocs(
    query(collection(db, 'adminUsers'), orderBy('createdAt', 'desc')),
  );
  return snap.docs.map((d) => {
    const raw = d.data() as Partial<AdminUserDirectoryEntry>;
    const createdAt = typeof raw.createdAt === 'number' ? raw.createdAt : 0;
    return {
      uid: raw.uid || d.id,
      displayName: raw.displayName || 'Member',
      email: raw.email || '',
      provider: raw.provider || 'password',
      createdAt,
      lastActiveAt: createdAt,
      stats: { ...ZERO_STATS },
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
  titleBn?: string;
  subtitleBn?: string;
  bodyBn?: string;
  faithPath?: SiteContentItem['faithPath'] | '';
  reference?: string;
  sourceUrl?: string;
  published: boolean;
  createdAt?: number;
}

export async function listSiteContent(
  publishedOnly = false,
): Promise<SiteContentItem[]> {
  const snap = await getDocs(
    publishedOnly
      ? query(collection(db, 'siteContent'), where('published', '==', true))
      : collection(db, 'siteContent'),
  );
  const items = snap.docs.map((d) => {
    const raw = d.data() as Omit<SiteContentItem, 'id'>;
    return {
      id: d.id,
      section: raw.section,
      title: raw.title,
      subtitle: raw.subtitle ?? '',
      body: raw.body,
      titleBn: raw.titleBn ?? '',
      subtitleBn: raw.subtitleBn ?? '',
      bodyBn: raw.bodyBn ?? '',
      faithPath: raw.faithPath,
      reference: raw.reference ?? '',
      sourceUrl: raw.sourceUrl ?? '',
      published: Boolean(raw.published),
      version: typeof raw.version === 'number' && raw.version > 0 ? raw.version : undefined,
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
  opts?: {
    actorRole?: 'admin' | 'moderator';
    actorEmail?: string;
    expectedUpdatedAt?: number;
  },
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
  const isCreate = !draft.id;
  const id =
    draft.id ||
    `${draft.section}-${now}-${Math.random().toString(36).slice(2, 6)}`;
  const actor: AuditActor = {
    uid: adminUid,
    role: opts?.actorRole ?? 'admin',
    email: opts?.actorEmail ?? '',
  };
  const actorEmailHash = await hashActorEmail(actor.email);

  const payload: Record<string, unknown> = {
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
  // Optional BN/faith fields are only sent when set, so ordinary saves
  // still pass Firestore rules that predate them. Saving BN text or a
  // faith path needs the updated firestore.rules published.
  const titleBn = (draft.titleBn ?? '').trim().slice(0, 160);
  const subtitleBn = (draft.subtitleBn ?? '').trim().slice(0, 200);
  const bodyBn = (draft.bodyBn ?? '').trim().slice(0, 5000);
  if (titleBn) payload.titleBn = titleBn;
  if (subtitleBn) payload.subtitleBn = subtitleBn;
  if (bodyBn) payload.bodyBn = bodyBn;
  if (draft.faithPath) payload.faithPath = draft.faithPath;

  const contentRef = doc(db, 'siteContent', id);
  const afterSnap = toSiteContentSnapshot(payload as Partial<SiteContentItem>);

  const savedVersion = await runTransaction(db, async (tx) => {
    const existingDoc = await tx.get(contentRef);
    const existingData = existingDoc.exists()
      ? (existingDoc.data() as Partial<SiteContentItem>)
      : null;

    if (
      existingData &&
      detectContentConflict(existingData.updatedAt, opts?.expectedUpdatedAt)
    ) {
      throw new Error('conflict');
    }

    const beforeSnap = existingData ? toSiteContentSnapshot(existingData) : null;
    const prevVersion =
      existingData && typeof existingData.version === 'number' && existingData.version > 0
        ? existingData.version
        : 0;

    // Resolve version numbers against the versions subcollection
    // itself (reads, before any write): a taken number can never be
    // re-written under the append-only rules, so advance past it
    // instead of failing this and every future save.
    let baselineVersion: number | null = null;
    let nextVersion: number;
    if (existingData && prevVersion === 0) {
      // Legacy doc predating version history (or its version field
      // was lost): preserve the current content as a baseline at the
      // first free number, then save the edit above it.
      baselineVersion = await findFreeVersionNumber(tx, id, 1);
      nextVersion = await findFreeVersionNumber(tx, id, baselineVersion + 1);
    } else {
      nextVersion = await findFreeVersionNumber(
        tx,
        id,
        existingData ? prevVersion + 1 : 1,
      );
    }

    if (existingData && baselineVersion !== null) {
      tx.set(doc(db, 'siteContent', id, 'versions', `v${baselineVersion}`), {
        version: baselineVersion,
        snapshot: beforeSnap,
        savedAt: existingData.updatedAt || existingData.createdAt || now,
        // The caller capturing the baseline, not the original author:
        // rules require savedBy == request.auth.uid, so stamping the
        // legacy updatedBy made a moderator's first edit of an admin
        // note (or vice versa) fail the whole transaction.
        savedBy: adminUid,
        savedByRole: actor.role,
        savedByEmailHash: actorEmailHash,
        reason: 'baseline',
      });
    }

    const finalCreatedAt =
      existingData && typeof existingData.createdAt === 'number' && existingData.createdAt > 0
        ? existingData.createdAt
        : (payload.createdAt as number);
    const action = inferContentAction(isCreate && !existingData, beforeSnap, afterSnap);
    const diffSummary = computeContentDiff(beforeSnap, afterSnap);

    tx.set(contentRef, {
      ...payload,
      createdAt: finalCreatedAt,
      version: nextVersion,
    });
    tx.set(doc(db, 'siteContent', id, 'versions', `v${nextVersion}`), {
      version: nextVersion,
      snapshot: afterSnap,
      savedAt: now,
      savedBy: adminUid,
      savedByRole: actor.role,
      savedByEmailHash: actorEmailHash,
      reason: versionReasonFromAction(action),
    });
    // Deterministic id (#395): rules getAfter() this exact doc to
    // prove the content+version+audit triple is one transaction.
    const auditId = `content-${id}-v${nextVersion}`;
    tx.set(
      doc(db, 'adminAuditLog', auditId),
      buildAuditEntryPayload(
        auditId,
        actor,
        actorEmailHash,
        action,
        'siteContent',
        id,
        title,
        diffSummary,
        now,
        nextVersion,
      ),
    );
    payload.createdAt = finalCreatedAt;
    return nextVersion;
  });

  return { id, ...payload, version: savedVersion } as SiteContentItem;
}

export async function listSiteContentVersions(
  contentId: string,
): Promise<SiteContentVersion[]> {
  const snap = await getDocs(collection(db, 'siteContent', contentId, 'versions'));
  return snap.docs
    .map((d) => {
      const raw = d.data() as Partial<SiteContentVersion>;
      return {
        id: d.id,
        version: typeof raw.version === 'number' ? raw.version : 0,
        snapshot: (raw.snapshot ?? {}) as SiteContentSnapshot,
        savedAt: typeof raw.savedAt === 'number' ? raw.savedAt : 0,
        savedBy: raw.savedBy ?? '',
        savedByRole:
          raw.savedByRole === 'moderator'
            ? ('moderator' as const)
            : ('admin' as const),
        savedByEmailHash: raw.savedByEmailHash ?? '',
        reason: raw.reason ?? 'update',
        restoredFromVersion:
          typeof raw.restoredFromVersion === 'number'
            ? raw.restoredFromVersion
            : undefined,
      };
    })
    .sort((a, b) => b.version - a.version || b.savedAt - a.savedAt);
}

export async function rollbackSiteContentVersion(
  actor: AuditActor,
  contentId: string,
  targetVersion: SiteContentVersion,
  expectedUpdatedAt: number,
): Promise<SiteContentItem> {
  const now = Date.now();
  const actorEmailHash = await hashActorEmail(actor.email);
  const contentRef = doc(db, 'siteContent', contentId);

  return runTransaction(db, async (tx) => {
    const existingDoc = await tx.get(contentRef);
    if (!existingDoc.exists()) {
      throw new Error('not-found');
    }
    const current = existingDoc.data() as Partial<SiteContentItem>;
    if (detectContentConflict(current.updatedAt, expectedUpdatedAt)) {
      throw new Error('conflict');
    }
    const beforeSnap = toSiteContentSnapshot(current);
    const restoredSnap = toSiteContentSnapshot(targetVersion.snapshot);
    const prevVersion =
      typeof current.version === 'number' && current.version > 0 ? current.version : 0;
    // Same append-only guard as save: never aim at a version doc
    // that already exists (parent version field lost / orphaned
    // history), and keep a baseline of the pre-rollback content if
    // this doc has no version field yet.
    let baselineVersion: number | null = null;
    let nextVersion: number;
    if (prevVersion === 0) {
      baselineVersion = await findFreeVersionNumber(tx, contentId, 1);
      nextVersion = await findFreeVersionNumber(
        tx,
        contentId,
        Math.max(baselineVersion, targetVersion.version) + 1,
      );
    } else {
      nextVersion = await findFreeVersionNumber(
        tx,
        contentId,
        Math.max(prevVersion, targetVersion.version) + 1,
      );
    }
    const createdAt =
      typeof current.createdAt === 'number' && current.createdAt > 0 ? current.createdAt : now;

    const restoredDoc: Record<string, unknown> = {
      section: restoredSnap.section,
      title: restoredSnap.title,
      subtitle: restoredSnap.subtitle,
      body: restoredSnap.body,
      reference: restoredSnap.reference,
      sourceUrl: sanitizeHttpUrl(restoredSnap.sourceUrl).slice(0, 500),
      published: Boolean(restoredSnap.published),
      version: nextVersion,
      createdAt,
      updatedAt: now,
      updatedBy: actor.uid,
    };
    if (restoredSnap.titleBn) restoredDoc.titleBn = restoredSnap.titleBn;
    if (restoredSnap.subtitleBn) restoredDoc.subtitleBn = restoredSnap.subtitleBn;
    if (restoredSnap.bodyBn) restoredDoc.bodyBn = restoredSnap.bodyBn;
    if (restoredSnap.faithPath) restoredDoc.faithPath = restoredSnap.faithPath;

    const diffSummary = computeContentDiff(beforeSnap, restoredSnap);
    if (baselineVersion !== null) {
      tx.set(
        doc(db, 'siteContent', contentId, 'versions', `v${baselineVersion}`),
        {
          version: baselineVersion,
          snapshot: beforeSnap,
          savedAt:
            typeof current.updatedAt === 'number' && current.updatedAt > 0
              ? current.updatedAt
              : now,
          savedBy: actor.uid,
          savedByRole: actor.role,
          savedByEmailHash: actorEmailHash,
          reason: 'baseline',
        },
      );
    }
    tx.set(contentRef, restoredDoc);
    tx.set(doc(db, 'siteContent', contentId, 'versions', `v${nextVersion}`), {
      version: nextVersion,
      snapshot: restoredSnap,
      savedAt: now,
      savedBy: actor.uid,
      savedByRole: actor.role,
      savedByEmailHash: actorEmailHash,
      reason: 'rollback',
      restoredFromVersion: targetVersion.version,
    });
    const auditId = `content-${contentId}-v${nextVersion}`;
    tx.set(
      doc(db, 'adminAuditLog', auditId),
      buildAuditEntryPayload(
        auditId,
        actor,
        actorEmailHash,
        'content.rollback',
        'siteContent',
        contentId,
        restoredSnap.title,
        diffSummary,
        now,
        nextVersion,
      ),
    );
    return { id: contentId, ...restoredDoc } as SiteContentItem;
  });
}

export async function deleteSiteContentItem(
  id: string,
  actor?: AuditActor,
  expectedUpdatedAt?: number,
): Promise<void> {
  if (!actor) {
    // Rules require a paired audit entry in the same transaction
    // (#395); an unaudited delete is denied, so refuse it here too.
    throw new Error('actor-required');
  }
  const now = Date.now();
  const actorEmailHash = await hashActorEmail(actor.email);
  const contentRef = doc(db, 'siteContent', id);
  await runTransaction(db, async (tx) => {
    const existingDoc = await tx.get(contentRef);
    const existingData = existingDoc.exists()
      ? (existingDoc.data() as Partial<SiteContentItem>)
      : null;
    if (
      existingData &&
      detectContentConflict(existingData.updatedAt, expectedUpdatedAt)
    ) {
      throw new Error('conflict');
    }
    const beforeSnap = existingData ? toSiteContentSnapshot(existingData) : null;
    tx.delete(contentRef);
    const auditId = `content-${id}-delete-${existingData?.updatedAt ?? 0}`;
    tx.set(
      doc(db, 'adminAuditLog', auditId),
      buildAuditEntryPayload(
        auditId,
        actor,
        actorEmailHash,
        'content.delete',
        'siteContent',
        id,
        existingData?.title ?? id,
        computeContentDiff(beforeSnap, null),
        now,
      ),
    );
  });
}

export async function listAuditLog(
  role: AdminRole,
  actorUid: string,
): Promise<AdminAuditEntry[]> {
  if (role === 'none') return [];
  const q =
    role === 'admin'
      ? collection(db, 'adminAuditLog')
      : query(collection(db, 'adminAuditLog'), where('actorUid', '==', actorUid));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => {
      const raw = d.data() as Partial<AdminAuditEntry>;
      return {
        id: d.id,
        actorUid: raw.actorUid ?? '',
        actorRole:
          raw.actorRole === 'moderator'
            ? ('moderator' as const)
            : ('admin' as const),
        actorEmailHash: raw.actorEmailHash ?? '',
        action: (raw.action ?? 'content.update') as AuditAction,
        targetType: (raw.targetType ?? 'siteContent') as AuditTargetType,
        targetId: raw.targetId ?? '',
        targetLabel: raw.targetLabel ?? '',
        timestamp: typeof raw.timestamp === 'number' ? raw.timestamp : 0,
        version: typeof raw.version === 'number' ? raw.version : undefined,
        diffSummary: Array.isArray(raw.diffSummary) ? raw.diffSummary : [],
      };
    })
    .sort((a, b) => b.timestamp - a.timestamp);
}

export async function listDirectoryReviews(): Promise<DirectoryReviewEntry[]> {
  const snap = await getDocs(collection(db, 'directoryReviews'));
  return snap.docs
    .map((d) => {
      const raw = d.data() as Partial<DirectoryReviewEntry>;
      return {
        id: d.id,
        entryKind: (raw.entryKind ?? 'helpline') as DirectoryEntryKind,
        entryId: raw.entryId ?? d.id,
        entryLabel: raw.entryLabel ?? d.id,
        reason: raw.reason ?? 'stale',
        status: raw.status ?? 'pending',
        verifiedSnapshot: raw.verifiedSnapshot as DirectorySnapshot,
        proposedSnapshot: raw.proposedSnapshot as DirectorySnapshot,
        diffFields: Array.isArray(raw.diffFields) ? raw.diffFields : [],
        note: raw.note ?? '',
        createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
        updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
        createdBy: raw.createdBy ?? '',
        reviewedBy: raw.reviewedBy ?? '',
        reviewedAt: typeof raw.reviewedAt === 'number' ? raw.reviewedAt : 0,
      };
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export interface DirectoryReviewDraft {
  id: string;
  entryKind: DirectoryEntryKind;
  entryId: string;
  entryLabel: string;
  reason: 'stale' | 'osm-diff' | 'manual-flag';
  verifiedSnapshot: DirectorySnapshot;
  proposedSnapshot: DirectorySnapshot;
  note?: string;
}

export async function createDirectoryReview(
  actor: AuditActor,
  draft: DirectoryReviewDraft,
): Promise<DirectoryReviewEntry> {
  const now = Date.now();
  const actorEmailHash = await hashActorEmail(actor.email);
  const diffFields = computeDirectoryDiff(
    draft.verifiedSnapshot,
    draft.proposedSnapshot,
  );
  const entry: DirectoryReviewEntry = {
    id: draft.id,
    entryKind: draft.entryKind,
    entryId: draft.entryId,
    entryLabel: draft.entryLabel.trim().slice(0, 160),
    reason: draft.reason,
    status: 'pending',
    verifiedSnapshot: draft.verifiedSnapshot,
    proposedSnapshot: draft.proposedSnapshot,
    diffFields,
    note: (draft.note ?? '').trim().slice(0, 1000),
    createdAt: now,
    updatedAt: now,
    createdBy: actor.uid,
    reviewedBy: '',
    reviewedAt: 0,
  };
  // Transaction, never a blind setDoc: stale-review ids are
  // deterministic, so re-flagging after an approve/reject used to
  // overwrite the resolved review back to pending and erase the
  // decision with no audit trace. An existing review (pending or
  // resolved) is a conflict; a fresh one is created together with
  // exactly one immutable audit entry.
  const reviewRef = doc(db, 'directoryReviews', draft.id);
  await runTransaction(db, async (tx) => {
    const existing = await tx.get(reviewRef);
    if (existing.exists()) {
      throw new Error('conflict');
    }
    tx.set(reviewRef, {
      entryKind: entry.entryKind,
      entryId: entry.entryId,
      entryLabel: entry.entryLabel,
      reason: entry.reason,
      status: entry.status,
      verifiedSnapshot: entry.verifiedSnapshot,
      proposedSnapshot: entry.proposedSnapshot,
      diffFields: entry.diffFields,
      note: entry.note,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      createdBy: entry.createdBy,
      reviewedBy: entry.reviewedBy,
      reviewedAt: entry.reviewedAt,
    });
    const auditId = makeAuditId('directory.review_create', now);
    tx.set(
      doc(db, 'adminAuditLog', auditId),
      buildAuditEntryPayload(
        auditId,
        actor,
        actorEmailHash,
        'directory.review_create',
        'directoryReview',
        draft.id,
        entry.entryLabel,
        entry.diffFields,
        now,
      ),
    );
  });
  return entry;
}

export async function resolveDirectoryReview(
  actor: AuditActor,
  reviewId: string,
  decision: 'approved' | 'rejected',
  note: string,
): Promise<DirectoryReviewEntry> {
  const now = Date.now();
  const actorEmailHash = await hashActorEmail(actor.email);
  const reviewRef = doc(db, 'directoryReviews', reviewId);

  return runTransaction(db, async (tx) => {
    const snap = await tx.get(reviewRef);
    if (!snap.exists()) throw new Error('not-found');
    const current = snap.data() as Omit<DirectoryReviewEntry, 'id'>;
    if (current.status !== 'pending') {
      throw new Error('conflict');
    }
    const cleanNote = note.trim().slice(0, 1000);
    const updated: DirectoryReviewEntry = {
      id: reviewId,
      ...current,
      status: decision,
      note: cleanNote || current.note,
      updatedAt: now,
      reviewedBy: actor.uid,
      reviewedAt: now,
    };
    tx.set(reviewRef, {
      entryKind: updated.entryKind,
      entryId: updated.entryId,
      entryLabel: updated.entryLabel,
      reason: updated.reason,
      status: updated.status,
      verifiedSnapshot: updated.verifiedSnapshot,
      proposedSnapshot: updated.proposedSnapshot,
      diffFields: updated.diffFields,
      note: updated.note,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
      createdBy: updated.createdBy,
      reviewedBy: updated.reviewedBy,
      reviewedAt: updated.reviewedAt,
    });

    if (decision === 'approved') {
      const prop = updated.proposedSnapshot;
      const verifiedOn = isValidIsoDate(prop.verifiedOn)
        ? prop.verifiedOn
        : new Date(now).toISOString().slice(0, 10);
      const overrideKey = buildOverrideKey(updated.entryKind, updated.entryId);
      tx.set(doc(db, 'directoryOverrides', overrideKey), {
        entryKind: updated.entryKind,
        entryId: updated.entryId,
        phone: prop.phone.trim().slice(0, 40),
        sourceName: prop.sourceName.trim().slice(0, 200),
        sourceUrl: sanitizeHttpUrl(prop.sourceUrl).slice(0, 500),
        verifiedOn,
        verifiedBy: prop.verifiedBy.trim().slice(0, 120) || 'maintainer-manual-check',
        verificationMethod: prop.verificationMethod,
        updatedAt: now,
        updatedBy: actor.uid,
      });
    }

    const action: AuditAction =
      decision === 'approved'
        ? 'directory.review_approve'
        : 'directory.review_reject';
    // Deterministic on approve (#395): rules getAfter() this doc
    // (keyed by override key + updatedAt) plus the approved review
    // to prove the override came through the review queue.
    const auditId =
      decision === 'approved'
        ? `directory-override-${buildOverrideKey(updated.entryKind, updated.entryId)}-${now}`
        : makeAuditId(action, now);
    tx.set(
      doc(db, 'adminAuditLog', auditId),
      buildAuditEntryPayload(
        auditId,
        actor,
        actorEmailHash,
        action,
        'directoryReview',
        reviewId,
        updated.entryLabel,
        updated.diffFields,
        now,
      ),
    );
    return updated;
  });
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
  raw: Partial<ModeratorEntry> & { expiresAt?: unknown },
): ModeratorEntry {
  // Stored as a Firestore Timestamp so rules can compare it against
  // request.time directly; tolerate a plain epoch-ms number too.
  const rawExpiry = raw.expiresAt as
    | { toMillis?: () => number }
    | number
    | undefined;
  const expiresAt =
    typeof rawExpiry === 'number'
      ? rawExpiry
      : typeof rawExpiry?.toMillis === 'function'
        ? rawExpiry.toMillis()
        : 0;
  return {
    email: typeof raw.email === 'string' && raw.email ? raw.email : id,
    uid: typeof raw.uid === 'string' ? raw.uid : '',
    displayName: typeof raw.displayName === 'string' ? raw.displayName : '',
    appointedBy: typeof raw.appointedBy === 'string' ? raw.appointedBy : '',
    appointedAt: typeof raw.appointedAt === 'number' ? raw.appointedAt : 0,
    expiresAt,
    scopes: Array.isArray(raw.scopes)
      ? raw.scopes.filter((s): s is string => typeof s === 'string')
      : [],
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
  opts?: {
    uid?: string;
    displayName?: string;
    /** Grant lifetime in days (default 90). Must be finite and > 0. */
    ttlDays?: number;
    /** Granted scopes (default `['content']`, the only scope today). */
    scopes?: string[];
    actorEmail?: string;
  },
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
  const ttlDays = opts?.ttlDays ?? MODERATOR_DEFAULT_TTL_DAYS;
  if (!Number.isFinite(ttlDays) || ttlDays <= 0) {
    throw new Error('invalid-ttl');
  }
  const scopes = (opts?.scopes?.length ? opts.scopes : [MODERATOR_SCOPE_CONTENT])
    .filter((s) => s === MODERATOR_SCOPE_CONTENT)
    .slice(0, 4);
  if (scopes.length === 0) throw new Error('invalid-scope');
  const now = Date.now();
  const entry: ModeratorEntry = {
    email: normalized,
    uid: (opts?.uid ?? '').trim().slice(0, 128),
    displayName: (opts?.displayName ?? '').trim().slice(0, 120),
    appointedBy,
    appointedAt: now,
    expiresAt: now + ttlDays * 86_400_000,
    scopes,
  };
  const actorEmailHash = await hashActorEmail(opts?.actorEmail ?? ADMIN_EMAIL);
  const targetEmailHash = await hashActorEmail(normalized);
  const batch = writeBatch(db);
  batch.set(ref, {
    ...entry,
    expiresAt: Timestamp.fromMillis(entry.expiresAt),
  });
  const auditId = makeAuditId('moderator.appoint', now);
  batch.set(
    doc(db, 'adminAuditLog', auditId),
    buildAuditEntryPayload(
      auditId,
      { uid: appointedBy, role: 'admin', email: opts?.actorEmail ?? ADMIN_EMAIL },
      actorEmailHash,
      'moderator.appoint',
      'moderator',
      targetEmailHash,
      entry.displayName || targetEmailHash.slice(0, 12),
      [
        { field: 'scopes', before: '', after: scopes.join(', ') },
        {
          field: 'expiresAt',
          before: '',
          after: new Date(entry.expiresAt).toISOString().slice(0, 10),
        },
      ],
      now,
    ),
  );
  await batch.commit();
  return entry;
}

/** Remove a moderator by email (case/whitespace-insensitive). Admin-only. */
export async function removeModerator(
  email: string,
  actor?: AuditActor,
): Promise<void> {
  const normalized = normalizeEmail(email);
  if (!isValidModeratorEmail(normalized)) {
    throw new Error('invalid-email');
  }
  if (!actor) {
    await deleteDoc(doc(db, 'moderators', normalized));
    return;
  }
  const now = Date.now();
  const actorEmailHash = await hashActorEmail(actor.email);
  const targetEmailHash = await hashActorEmail(normalized);
  const batch = writeBatch(db);
  batch.delete(doc(db, 'moderators', normalized));
  const auditId = makeAuditId('moderator.remove', now);
  batch.set(
    doc(db, 'adminAuditLog', auditId),
    buildAuditEntryPayload(
      auditId,
      actor,
      actorEmailHash,
      'moderator.remove',
      'moderator',
      targetEmailHash,
      targetEmailHash.slice(0, 12),
      [{ field: 'scopes', before: MODERATOR_SCOPE_CONTENT, after: '' }],
      now,
    ),
  );
  await batch.commit();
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
    if (!snap.exists()) return false;
    const entry = toModeratorEntry(
      normalized,
      (snap.data() ?? {}) as Partial<ModeratorEntry>,
    );
    // Expired or out-of-scope grants confer nothing (rules enforce
    // the same, so a stale client cannot act on them either).
    return isModeratorGrantActive(entry) && moderatorHasScope(entry);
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
