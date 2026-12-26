/**
 * Small typed helpers around Firestore so components stay readable.
 * All data lives under `users/{uid}/<collection>` (per-user tree).
 */
import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { db } from './firestore';
import {
  CHAT_WRITE_RULE,
  GLOBAL_WRITE_RULE,
  WRITE_RULE,
  checkRateLimit,
} from './rateLimit';

import {
  FIRESTORE_COLLECTIONS,
  clearLocalData,
  deterministicImportId,
  exportLocalData,
  importLocalData,
  tombstoneHash,
  validateBackup,
  type DataTombstones,
  type ImportRow,
} from './dataStores';

/**
 * Every collection used by the app (for export + delete-all). The
 * registry in dataStores.ts is the source of truth; add new
 * collections there so export/import/wipe pick them up everywhere.
 */
export const USER_COLLECTIONS = FIRESTORE_COLLECTIONS;

const userCol = (uid: string, name: string) =>
  collection(db, 'users', uid, name);

/**
 * Add a document (createdAt is stamped automatically).
 *
 * Rate limited (see lib/rateLimit): per collection 1 save / 1.5s and
 * 20/min, 60/min across all collections, chat saves 40/min. Throws
 * RateLimitError with a calm message callers already surface as a
 * save error, keeping the user's entry on screen.
 */
export async function addItem(uid: string, col: string, data: object) {
  checkRateLimit(
    `write_${col}`,
    col === 'chatMessages' ? CHAT_WRITE_RULE : WRITE_RULE,
  );
  checkRateLimit('write_global', GLOBAL_WRITE_RULE);
  return addDoc(userCol(uid, col), { ...data, createdAt: Date.now() });
}

/** Update fields of an existing document. */
export async function updateItem(
  uid: string,
  col: string,
  id: string,
  data: object,
) {
  return updateDoc(doc(db, 'users', uid, col, id), data as DocumentData);
}

/** Delete one document. */
export async function deleteItem(uid: string, col: string, id: string) {
  return deleteDoc(doc(db, 'users', uid, col, id));
}

/** Write (or merge into) a document with a FIXED id, e.g. the safety plan. */
export async function setUserDoc(
  uid: string,
  col: string,
  id: string,
  data: object,
) {
  return setDoc(doc(db, 'users', uid, col, id), data as DocumentData, {
    merge: true,
  });
}

/** Replace a document exactly (no merge), dropping stale fields. */
export async function replaceUserDoc(
  uid: string,
  col: string,
  id: string,
  data: object,
) {
  return setDoc(doc(db, 'users', uid, col, id), data as DocumentData);
}

/** Remove specific fields from a document (e.g. episode linkage). */
export async function deleteUserDocFields(
  uid: string,
  col: string,
  id: string,
  fields: string[],
) {
  const patch: Record<string, unknown> = {};
  for (const f of fields) patch[f] = deleteField();
  return updateDoc(doc(db, 'users', uid, col, id), patch as DocumentData);
}

/** Read a single document with a fixed id (null when it does not exist). */
export async function getUserDoc<T>(
  uid: string,
  col: string,
  id: string,
): Promise<T | null> {
  const snap = await getDoc(doc(db, 'users', uid, col, id));
  return snap.exists() ? (snap.data() as T) : null;
}

/** Read every document in one per-user collection (id included). */
export async function listUserDocs(
  uid: string,
  col: string,
): Promise<Record<string, unknown>[]> {
  const snap = await getDocs(query(userCol(uid, col)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export interface ExportV2 {
  schemaVersion: 2;
  app: 'panic-support-website';
  exportedAt: number;
  /** Registry local stores (Drama, prefs, local-only check-ins...). */
  local: Record<string, unknown>;
  /** Firestore collections, also mirrored at top level for older readers. */
  firestore: Record<string, ImportRow[]>;
  [collection: string]: unknown;
}

async function exportFirestore(
  uid: string,
): Promise<Record<string, ImportRow[]>> {
  const out: Record<string, ImportRow[]> = {};
  for (const col of USER_COLLECTIONS) {
    const snap = await getDocs(query(userCol(uid, col)));
    out[col] = snap.docs
      .filter((d) => !(col === 'settings' && d.id === 'dataTombstones'))
      .map((d) => {
        const data = { id: d.id, ...d.data() } as Record<string, unknown>;
        // Never put a synced API key into an export file the user may share.
        if (col === 'settings' && 'key' in data) data.key = '[redacted]';
        return data;
      });
  }
  return out;
}

/**
 * Download EVERYTHING: all Firestore collections plus every local
 * store in the registry (export v2). Top-level collection keys are
 * kept alongside the envelope so existing readers (Settings CSV)
 * keep working. Guest scope (uid null) exports local stores only.
 */
export async function exportUserDataV2(uid: string | null): Promise<ExportV2> {
  const firestore = uid ? await exportFirestore(uid) : {};
  const local = await exportLocalData(uid);
  return {
    schemaVersion: 2,
    app: 'panic-support-website',
    exportedAt: Date.now(),
    local,
    firestore,
    ...firestore,
  };
}

/** Backwards-compatible name; now returns the complete v2 export. */
export async function exportUserData(
  uid: string,
): Promise<Record<string, unknown>> {
  return exportUserDataV2(uid) as Promise<Record<string, unknown>>;
}

/** Delete every document in a single per-user collection in batches. */
export async function clearUserCollection(uid: string, col: string) {
  const snap = await getDocs(query(userCol(uid, col)));
  const docs = snap.docs;
  for (let i = 0; i < docs.length; i += 500) {
    const batch = writeBatch(db);
    docs.slice(i, i + 500).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
}

async function readTombstones(uid: string): Promise<DataTombstones | null> {
  try {
    const docData = await getUserDoc<DataTombstones>(
      uid,
      'settings',
      'dataTombstones',
    );
    if (docData && Array.isArray(docData.deletedHashes)) return docData;
  } catch {
    /* tombstones are best-effort */
  }
  return null;
}

/**
 * Permanently delete EVERYTHING the user has stored: every Firestore
 * collection, the admin directory summary, and every local store for
 * the account (registry-driven), including module memory caches so
 * trusted contacts / support messages cannot resurrect. A hashed
 * tombstone record remains so importing a pre-wipe backup does not
 * silently resurrect deleted records. Cannot be undone.
 */
export async function wipeUserData(
  uid: string,
  opts: { keepTombstone?: boolean } = {},
) {
  const previous = await readTombstones(uid);
  const deletedHashes = new Set(previous?.deletedHashes ?? []);
  for (const col of USER_COLLECTIONS) {
    const snap = await getDocs(query(userCol(uid, col)));
    snap.docs.forEach((d) => {
      if (!(col === 'settings' && d.id === 'dataTombstones')) {
        deletedHashes.add(tombstoneHash(col, d.id));
      }
    });
    for (let i = 0; i < snap.docs.length; i += 500) {
      const batch = writeBatch(db);
      snap.docs.slice(i, i + 500).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  }
  try {
    await deleteDoc(doc(db, 'adminUsers', uid));
  } catch {
    /* ignore if directory summary document does not exist */
  }
  if (opts.keepTombstone !== false) {
    await setUserDoc(uid, 'settings', 'dataTombstones', {
      wipedAt: Date.now(),
      deletedHashes: [...deletedHashes].slice(-5000),
      updatedAt: Date.now(),
    });
  }
  await clearLocalData(uid, { reason: 'wipe' });
}

/**
 * Validate a backup file (v1 or v2) and return its Firestore
 * collections. Kept for the existing Settings import flow; new code
 * should use importUserDataV2 so the local section is restored too.
 */
export function validateImportData(
  data: unknown,
): Record<string, Record<string, unknown>[]> {
  return validateBackup(data).firestore;
}

export interface ImportResult {
  counts: Record<string, number>;
  localStores: string[];
  /** Rows skipped because they were deleted after the backup was made. */
  skippedDeleted: number;
}

function rowTimestamp(row: ImportRow): number {
  if (typeof row.updatedAt === 'number') return row.updatedAt;
  if (typeof row.createdAt === 'number') return row.createdAt;
  return 0;
}

async function importFirestore(
  uid: string,
  collections: Record<string, ImportRow[]>,
  opts: { allowResurrectDeleted?: boolean; exportedAt?: number | null },
): Promise<{ counts: Record<string, number>; skippedDeleted: number }> {
  const tombstones = opts.allowResurrectDeleted
    ? null
    : await readTombstones(uid);
  const deletedHashes = new Set(tombstones?.deletedHashes ?? []);
  // Check-ins deleted on any device stay deleted unless recreated newer.
  let deletedCheckinDates: Record<string, number> = {};
  try {
    const docData = await getUserDoc<{ dates?: Record<string, number> }>(
      uid,
      'settings',
      'deletedCheckins',
    );
    if (docData?.dates) deletedCheckinDates = docData.dates;
  } catch {
    /* best effort */
  }
  const backupDeleted = (collections.settings ?? []).find(
    (r) => r.id === 'deletedCheckins',
  ) as { dates?: Record<string, number> } | undefined;
  if (backupDeleted?.dates) {
    for (const [date, at] of Object.entries(backupDeleted.dates)) {
      deletedCheckinDates[date] = Math.max(deletedCheckinDates[date] ?? 0, at);
    }
  }

  const counts: Record<string, number> = {};
  let skippedDeleted = 0;
  for (const [col, rows] of Object.entries(collections)) {
    let written = 0;
    const prepared: { id: string; fields: Record<string, unknown> }[] = [];
    for (const row of rows) {
      const { id: rawId, ...fields } = row;
      let id =
        typeof rawId === 'string' && rawId
          ? rawId
          : deterministicImportId(col, row);
      if (col === 'dailyCheckins' && typeof row.date === 'string')
        id = row.date;
      if (col === 'settings' && id === 'dataTombstones') {
        skippedDeleted += 1;
        continue;
      }
      if (
        tombstones &&
        deletedHashes.has(tombstoneHash(col, id)) &&
        rowTimestamp(row) <= tombstones.wipedAt
      ) {
        skippedDeleted += 1;
        continue;
      }
      if (
        col === 'dailyCheckins' &&
        typeof row.date === 'string' &&
        (deletedCheckinDates[row.date] ?? 0) > rowTimestamp(row) &&
        !opts.allowResurrectDeleted
      ) {
        skippedDeleted += 1;
        continue;
      }
      // A synced API key is never imported (exports redact it anyway).
      if (col === 'settings' && 'key' in fields) delete fields.key;
      if (typeof fields.createdAt !== 'number' || fields.createdAt <= 0) {
        const fromDate =
          typeof row.date === 'string'
            ? Date.parse(`${row.date}T12:00:00`)
            : NaN;
        fields.createdAt =
          (typeof row.updatedAt === 'number' && row.updatedAt > 0
            ? row.updatedAt
            : Number.isFinite(fromDate)
              ? fromDate
              : opts.exportedAt) || Date.now();
      }
      prepared.push({ id, fields });
    }
    for (let i = 0; i < prepared.length; i += 400) {
      const batch = writeBatch(db);
      for (const { id, fields } of prepared.slice(i, i + 400)) {
        batch.set(doc(db, 'users', uid, col, id), fields as DocumentData, {
          merge: true,
        });
        written += 1;
      }
      await batch.commit();
    }
    counts[col] = written;
  }
  return { counts, skippedDeleted };
}

/**
 * Restore a backup (v1 or v2): schema-validated, idempotent
 * (deterministic ids, merge writes — importing twice duplicates
 * nothing) and tombstone-aware (records deleted after the backup
 * are not resurrected unless allowResurrectDeleted is set after
 * asking the user). Guest scope restores local stores only.
 */
export async function importUserDataV2(
  uid: string | null,
  data: unknown,
  opts: { allowResurrectDeleted?: boolean } = {},
): Promise<ImportResult> {
  const backup = validateBackup(data);
  let counts: Record<string, number> = {};
  let skippedDeleted = 0;
  if (uid) {
    ({ counts, skippedDeleted } = await importFirestore(uid, backup.firestore, {
      ...opts,
      exportedAt: backup.exportedAt,
    }));
  }
  let localStores: string[] = [];
  const tombstones =
    uid && !opts.allowResurrectDeleted ? await readTombstones(uid) : null;
  if (
    tombstones &&
    backup.exportedAt !== null &&
    backup.exportedAt <= tombstones.wipedAt &&
    Object.keys(backup.local).length > 0
  ) {
    // Pre-wipe local section: restoring it would resurrect deleted
    // local data. Count it as skipped; the caller can ask the user
    // and retry with allowResurrectDeleted.
    skippedDeleted += Object.keys(backup.local).length;
  } else if (Object.keys(backup.local).length > 0) {
    localStores = await importLocalData(uid, backup.local);
  }
  return { counts, localStores, skippedDeleted };
}

/**
 * Backwards-compatible import for the existing Settings flow
 * (collections only). New code should use importUserDataV2.
 */
export async function importUserData(
  uid: string,
  data: Record<string, Record<string, unknown>[]>,
): Promise<Record<string, number>> {
  const validated = validateBackup(data);
  const { counts } = await importFirestore(uid, validated.firestore, {
    exportedAt: validated.exportedAt,
  });
  return counts;
}
