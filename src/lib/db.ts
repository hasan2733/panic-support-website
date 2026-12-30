/**
 * Small typed helpers around Firestore so components stay readable.
 * All data lives under `users/{uid}/<collection>` (per-user tree).
 */
import {
  addDoc,
  collection,
  deleteDoc,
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
  exportLocalDataWithReport,
  importLocalData,
  tombstoneHash,
  validateBackup,
  type DataTombstones,
  type ImportRow,
} from './dataStores';
// E2EE pilot transform is lazy-loaded only for dailyCheckins
// writes so legacy accounts and the entry bundle pay nothing.
async function transformPilotWrite(
  uid: string,
  col: string,
  id: string,
  data: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (col !== 'dailyCheckins') return data;
  const vault = await import('./e2eeVault');
  return vault.transformPilotWrite(uid, col, id, data);
}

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
  const payload = { ...data, createdAt: Date.now() } as Record<string, unknown>;
  if (col === 'dailyCheckins') {
    // E2EE pilot docs need a client-known id before encryption
    // (AAD binds the id); check-ins are date-keyed.
    const id = typeof payload.date === 'string' ? payload.date : '';
    if (!id) throw new Error('Daily check-ins need a date id.');
    const stored = await transformPilotWrite(uid, col, id, payload);
    await setDoc(doc(db, 'users', uid, col, id), stored as DocumentData);
    return doc(db, 'users', uid, col, id);
  }
  return addDoc(userCol(uid, col), payload);
}

/** Update fields of an existing document. */
export async function updateItem(
  uid: string,
  col: string,
  id: string,
  data: object,
) {
  if (col === 'dailyCheckins') {
    const stored = await transformPilotWrite(uid, col, id, data as Record<string, unknown>);
    if (stored !== data) {
      // Replace with a fresh envelope; a partial merge would
      // leave plaintext beside ciphertext.
      return setDoc(doc(db, 'users', uid, col, id), stored as DocumentData);
    }
  }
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
  const stored = await transformPilotWrite(uid, col, id, data as Record<string, unknown>);
  // Encrypted pilot docs replace exactly (no stale plaintext
  // field beside the envelope); legacy/other docs keep merge.
  return setDoc(doc(db, 'users', uid, col, id), stored as DocumentData, {
    merge: stored === data,
  });
}

/** Replace a document exactly (no merge), dropping stale fields. */
export async function replaceUserDoc(
  uid: string,
  col: string,
  id: string,
  data: object,
) {
  const stored = await transformPilotWrite(uid, col, id, data as Record<string, unknown>);
  return setDoc(doc(db, 'users', uid, col, id), stored as DocumentData);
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
  /** Local store ids that could not be read and were omitted, if any.
   *  Present only on a partial export so Settings can say so honestly
   *  instead of reporting a complete success. Ignored on import. */
  exportWarnings?: string[];
  [collection: string]: unknown;
}

async function exportFirestore(
  uid: string,
): Promise<{ data: Record<string, ImportRow[]>; failedCollections: string[] }> {
  const out: Record<string, ImportRow[]> = {};
  const failedCollections: string[] = [];
  for (const col of USER_COLLECTIONS) {
    let snap;
    try {
      snap = await getDocs(query(userCol(uid, col)));
    } catch (err) {
      // Pre-publish sequencing: until the copingFeedback rules are
      // published, reading that one collection is permission-denied.
      // Tolerate ONLY that (reported via exportWarnings, and the
      // local encrypted copy still exports) so a backup is never
      // blocked by it. Wipe gets no such tolerance: delete-all must
      // fail loudly rather than claim success. Publish
      // firestore.rules before/with this release either way.
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      if (col === 'copingFeedback' && code.includes('permission-denied')) {
        failedCollections.push(col);
        out[col] = [];
        continue;
      }
      throw err;
    }
    out[col] = snap.docs
      .filter((d) => !(col === 'settings' && d.id === 'dataTombstones'))
      .map((d) => {
        const data = { id: d.id, ...d.data() } as Record<string, unknown>;
        // Never put a synced API key into an export file the user may share.
        if (col === 'settings' && 'key' in data) data.key = '[redacted]';
        return data;
      });
  }
  return { data: out, failedCollections };
}

/**
 * Download EVERYTHING: all Firestore collections plus every local
 * store in the registry (export v2). Top-level collection keys are
 * kept alongside the envelope so existing readers (Settings CSV)
 * keep working. Guest scope (uid null) exports local stores only.
 */
export async function exportUserDataV2(uid: string | null): Promise<ExportV2> {
  const { data: firestore, failedCollections } = uid
    ? await exportFirestore(uid)
    : { data: {}, failedCollections: [] as string[] };
  const { data: local, failedStores } = await exportLocalDataWithReport(uid);
  for (const col of failedCollections) {
    if (!failedStores.includes(col)) failedStores.push(col);
  }
  // Caps honesty (P1-6): import accepts at most 100,000 cloud rows
  // (and per-store local caps). An export beyond that must say so
  // instead of producing a backup that cannot be restored.
  const totalRows = Object.values(firestore).reduce(
    (sum, rows) => sum + rows.length,
    0,
  );
  const localOverCap = Object.entries(local).some(([id, value]) => {
    if (!Array.isArray(value)) return false;
    const cap =
      id === 'trustedContactsLocal' || id === 'supportMessagesLocal'
        ? 1000
        : 50000;
    return value.length > cap;
  });
  if (totalRows > 100000 || localOverCap) {
    failedStores.push('backupTooLargeToRestore');
  }
  return {
    schemaVersion: 2,
    app: 'panic-support-website',
    exportedAt: Date.now(),
    local,
    firestore,
    ...(failedStores.length ? { exportWarnings: failedStores } : {}),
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
  // Atomicity (#380): collect EVERYTHING before deleting
  // anything. The old flow deleted collection-by-collection and
  // wrote the tombstone last, so a failure mid-wipe lost the
  // deleted-hash record (a pre-wipe backup could resurrect the
  // already-deleted half) and left local data able to re-upload.
  // Now: (1) read all collections — a read failure deletes
  // nothing; (2) write the tombstone FIRST, so resurrection is
  // blocked from that moment; (3) clear local stores, so no
  // sync module can re-upload while cloud deletes run; (4)
  // delete cloud docs (tombstone excluded). Any failure after
  // step 2 leaves a state a retry can finish idempotently:
  // remaining docs are re-collected, hashes unioned, local
  // clear is a no-op, deletes resume.
  const previous = await readTombstones(uid);
  const deletedHashes = new Set(previous?.deletedHashes ?? []);
  const refs: Parameters<ReturnType<typeof writeBatch>['delete']>[0][] = [];
  for (const col of USER_COLLECTIONS) {
    const snap = await getDocs(query(userCol(uid, col)));
    for (const d of snap.docs) {
      if (col === 'settings' && d.id === 'dataTombstones') {
        if (opts.keepTombstone === false) refs.push(d.ref);
        continue;
      }
      deletedHashes.add(tombstoneHash(col, d.id));
      refs.push(d.ref);
    }
  }
  if (opts.keepTombstone !== false) {
    await setUserDoc(uid, 'settings', 'dataTombstones', {
      wipedAt: Date.now(),
      // Retention: hashes are ~13 chars, so 20k stays well under
      // the 1 MiB settings-doc limit while covering a long-lived
      // account; older hashes dropping off only weakens the
      // pre-wipe-import guard for the oldest records.
      deletedHashes: [...deletedHashes].slice(-20000),
      updatedAt: Date.now(),
    });
  }
  await clearLocalData(uid, { reason: 'wipe' });
  for (let i = 0; i < refs.length; i += 500) {
    const batch = writeBatch(db);
    refs.slice(i, i + 500).forEach((ref) => batch.delete(ref));
    await batch.commit();
  }
  try {
    await deleteDoc(doc(db, 'adminUsers', uid));
  } catch {
    /* ignore if directory summary document does not exist */
  }
  await import('./e2eeVault').then((v) => v.forgetE2eeStatus(uid)).catch(() => undefined);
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
  /** Rows skipped because the existing record is newer (P0-3). */
  skippedNewer: number;
}

function rowTimestamp(row: ImportRow): number {
  if (typeof row.updatedAt === 'number') return row.updatedAt;
  if (typeof row.createdAt === 'number') return row.createdAt;
  return 0;
}

async function importFirestore(
  uid: string,
  collections: Record<string, ImportRow[]>,
  opts: {
    allowResurrectDeleted?: boolean;
    /** Restore ONLY rows skipped as deleted (second pass). */
    onlyResurrectDeleted?: boolean;
    exportedAt?: number | null;
  },
): Promise<{
  counts: Record<string, number>;
  skippedDeleted: number;
  skippedNewer: number;
}> {
  const tombstones = await readTombstones(uid);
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
  // Coping ratings deleted on any device stay deleted unless the
  // backup row is newer than the tombstone.
  let deletedCopingIds: Record<string, number> = {};
  try {
    const docData = await getUserDoc<{ ids?: Record<string, number> }>(
      uid,
      'settings',
      'deletedCopingFeedback',
    );
    if (docData?.ids) deletedCopingIds = { ...docData.ids };
  } catch {
    /* best effort */
  }
  const backupDeletedCoping = (collections.settings ?? []).find(
    (r) => r.id === 'deletedCopingFeedback',
  ) as { ids?: Record<string, number> } | undefined;
  if (backupDeletedCoping?.ids) {
    for (const [tid, at] of Object.entries(backupDeletedCoping.ids)) {
      if (typeof at === 'number') {
        deletedCopingIds[tid] = Math.max(deletedCopingIds[tid] ?? 0, at);
      }
    }
  }

  const counts: Record<string, number> = {};
  let skippedDeleted = 0;
  let skippedNewer = 0;
  for (const [col, rows] of Object.entries(collections)) {
    if (rows.length === 0) {
      counts[col] = 0;
      continue;
    }
    // Existing records, for keep-newer: importing an older backup
    // must never roll back newer edits (P0-3). A failed read aborts
    // before any write to this collection rather than guessing.
    const existingById = new Map(
      (await listUserDocs(uid, col)).map((doc) => [
        String(doc.id),
        doc as ImportRow,
      ]),
    );
    let written = 0;
    const prepared: {
      id: string;
      fields: Record<string, unknown>;
      merge: boolean;
    }[] = [];
    for (const row of rows) {
      const { id: rawId, ...fields } = row;
      let id =
        typeof rawId === 'string' && rawId
          ? rawId
          : deterministicImportId(col, row);
      if (col === 'dailyCheckins' && typeof row.date === 'string')
        id = row.date;
      if (col === 'settings' && id === 'dataTombstones') {
        continue; // never imported, not a deleted user record
      }
      const wasDeleted =
        (tombstones !== null &&
          deletedHashes.has(tombstoneHash(col, id)) &&
          rowTimestamp(row) <= tombstones.wipedAt) ||
        (col === 'dailyCheckins' &&
          typeof row.date === 'string' &&
          (deletedCheckinDates[row.date] ?? 0) > rowTimestamp(row)) ||
        (col === 'copingFeedback' &&
          (deletedCopingIds[id] ?? 0) >= rowTimestamp(row) &&
          (deletedCopingIds[id] ?? 0) > 0);
      if (wasDeleted && !opts.allowResurrectDeleted) {
        skippedDeleted += 1;
        continue;
      }
      if (opts.onlyResurrectDeleted && !wasDeleted) {
        // Second pass restores only the skipped-deleted subset; it
        // must not re-overwrite everything else with the stale
        // backup (P0-3).
        continue;
      }
      // Keep-newer: an existing record edited after the backup row
      // wins. Timestamp-less rows never overwrite an existing doc.
      // Tombstone docs are exempt: they union below, so an older
      // backup's deletions must merge in, not be skipped wholesale.
      const existing = existingById.get(id);
      const isTombstoneDocEarly =
        col === 'settings' &&
        (id === 'deletedCheckins' ||
          id === 'deletedEpisodes' ||
          id === 'deletedRoutine' ||
          id === 'deletedCopingFeedback');
      if (
        existing &&
        !isTombstoneDocEarly &&
        (rowTimestamp(existing) > rowTimestamp(row) ||
          (rowTimestamp(row) === 0 && rowTimestamp(existing) === 0))
      ) {
        skippedNewer += 1;
        continue;
      }
      // A synced API key is never imported (exports redact it anyway),
      // and the whole settings/openrouter doc is skipped: writing it
      // without the required `key` is denied by firestore.rules
      // hasOnly(['key','model','updatedAt']) when no synced doc exists
      // yet, which used to abort the restore mid-import.
      if (col === 'settings' && id === 'openrouter') continue;
      if (col === 'settings' && 'key' in fields) delete fields.key;
      // Fixed docs whose rules use keys().hasOnly(...) without
      // createdAt (plans/safety-plan, copingCards/default,
      // settings/trustedContacts): never stamp it, and strip one a
      // backup may carry, or the whole batch is rules-denied.
      // Other settings docs are fixed docs too; createdAt only
      // pollutes them. Rules are NOT weakened for this.
      const noCreatedAt =
        col === 'plans' || col === 'copingCards' || col === 'settings';
      if (noCreatedAt) delete fields.createdAt;
      if (
        !noCreatedAt &&
        (typeof fields.createdAt !== 'number' || fields.createdAt <= 0)
      ) {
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
      // Rules require routineItems.updatedAt > 0; an imported 0 would
      // be permanently rejected and poison the pending-sync queue.
      if (
        col === 'routineItems' &&
        (typeof fields.updatedAt !== 'number' || fields.updatedAt <= 0)
      ) {
        fields.updatedAt =
          typeof fields.createdAt === 'number' && fields.createdAt > 0
            ? fields.createdAt
            : Date.now();
      }
      if (col === 'copingFeedback') {
        // Exact rules shape (hasOnly): strip unknown keys so an
        // extra field in a backup cannot poison the whole batch,
        // repair updatedAt, and default the optional fields the
        // way sanitizeCopingEntry does.
        const allowed = [
          'techniqueId',
          'kind',
          'distressBefore',
          'distressAfter',
          'helpful',
          'source',
          'createdAt',
          'updatedAt',
        ] as const;
        for (const key of Object.keys(fields)) {
          if (!(allowed as readonly string[]).includes(key)) {
            delete fields[key];
          }
        }
        fields.id = id;
        if (fields.distressBefore === undefined) fields.distressBefore = null;
        if (fields.distressAfter === undefined) fields.distressAfter = null;
        if (fields.helpful === undefined) fields.helpful = null;
        if (fields.source === undefined) fields.source = 'practice';
        const created =
          typeof fields.createdAt === 'number' && fields.createdAt > 0
            ? fields.createdAt
            : Date.now();
        fields.createdAt = created;
        if (
          typeof fields.updatedAt !== 'number' ||
          fields.updatedAt < created
        ) {
          fields.updatedAt = created;
        }
      }
      // Tombstone docs: union with the current maps (a restore must
      // not clear deletions made after the backup) and replace, so
      // nested keys actually reflect the union (P1-4).
      const isTombstoneDoc =
        col === 'settings' &&
        (id === 'deletedCheckins' ||
          id === 'deletedEpisodes' ||
          id === 'deletedRoutine' ||
          id === 'deletedCopingFeedback');
      if (isTombstoneDoc && existing) {
        for (const mapField of ['dates', 'ids'] as const) {
          const cur = existing[mapField];
          const inc = fields[mapField];
          if (
            cur &&
            typeof cur === 'object' &&
            inc &&
            typeof inc === 'object'
          ) {
            const union: Record<string, number> = {
              ...(cur as Record<string, number>),
            };
            for (const [k, v] of Object.entries(
              inc as Record<string, number>,
            )) {
              union[k] = Math.max(union[k] ?? 0, v);
            }
            fields[mapField] = union;
          }
        }
        fields.updatedAt = Math.max(
          typeof fields.updatedAt === 'number' ? fields.updatedAt : 0,
          rowTimestamp(existing),
        );
      }
      prepared.push({
        id,
        fields,
        // Replace canonical/record docs exactly so fields deleted
        // since the backup do not resurrect via merge; fixed
        // settings docs (except tombstones) keep merge so sibling
        // fields a backup predates survive.
        merge: col === 'settings' && !isTombstoneDoc,
      });
    }
    for (let i = 0; i < prepared.length; i += 400) {
      const batch = writeBatch(db);
      for (const { id, fields, merge } of prepared.slice(i, i + 400)) {
        if (merge) {
          batch.set(doc(db, 'users', uid, col, id), fields as DocumentData, {
            merge: true,
          });
        } else {
          batch.set(doc(db, 'users', uid, col, id), fields as DocumentData);
        }
        written += 1;
      }
      await batch.commit();
    }
    counts[col] = written;
  }
  return { counts, skippedDeleted, skippedNewer };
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
  opts: {
    allowResurrectDeleted?: boolean;
    onlyResurrectDeleted?: boolean;
  } = {},
): Promise<ImportResult> {
  const backup = validateBackup(data);
  let counts: Record<string, number> = {};
  let skippedDeleted = 0;
  let skippedNewer = 0;
  if (uid) {
    ({ counts, skippedDeleted, skippedNewer } = await importFirestore(
      uid,
      backup.firestore,
      { ...opts, exportedAt: backup.exportedAt },
    ));
  }
  let localStores: string[] = [];
  const tombstones = uid ? await readTombstones(uid) : null;
  // Pre-wipe local section: restoring it would resurrect deleted
  // local data. A missing exportedAt cannot prove the backup
  // postdates the wipe, so it is treated as pre-wipe too (P1-6).
  const localPreWipe =
    tombstones !== null &&
    (backup.exportedAt === null || backup.exportedAt <= tombstones.wipedAt);
  if (localPreWipe && Object.keys(backup.local).length > 0) {
    if (opts.allowResurrectDeleted) {
      localStores = await importLocalData(uid, backup.local);
    } else {
      // Count skipped local stores (Settings copy says stores).
      skippedDeleted += Object.keys(backup.local).length;
    }
  } else if (
    Object.keys(backup.local).length > 0 &&
    !opts.onlyResurrectDeleted
  ) {
    localStores = await importLocalData(uid, backup.local);
  }
  return { counts, localStores, skippedDeleted, skippedNewer };
}

