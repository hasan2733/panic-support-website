/**
 * E2EE vault session + Firestore wiring for the Phase 1 pilot
 * (`dailyCheckins`, #331). Opt-in only:
 * - No `settings/e2ee` metadata document = legacy account. Reads
 *   and writes behave exactly as before; one lightweight metadata
 *   read per account/session is cached (design §4.3).
 * - Metadata present + locked: dailyCheckins writes fail safely
 *   (E2eeLockedError) instead of falling back to plaintext, and
 *   ciphertext reads report a locked count. Panic Mode, guest
 *   tools and 999 never consult this module.
 * - The unwrapped ADK lives in memory only (decision D3). Lock,
 *   account switch and delete-all clear it. Nothing is persisted.
 */
import type { DocumentData } from 'firebase/firestore';

// Firestore is lazy-loaded so importing this module (via lib/db
// or hooks) never pulls Firebase into unit tests that mock it
// partially, and legacy/guest surfaces pay nothing.
async function fs() {
  const [firestore, local] = await Promise.all([
    import('firebase/firestore'),
    import('./firestore'),
  ]);
  return { ...firestore, db: local.db };
}
import {
  E2EE_PILOT_COLLECTION,
  E2eeLockedError,
  createVault,
  decodeMixedDocs,
  encryptDocument,
  isE2eeEnvelopeDoc,
  planMigrationBatch,
  unlockWithPassphrase,
  unlockWithRecoveryCode,
  type CreatedVault,
  type E2eeMetadata,
  type E2eeSession,
} from './e2ee';

export type E2eeStatus =
  | { kind: 'legacy' }
  | { kind: 'locked'; metadata: E2eeMetadata }
  | { kind: 'unlocked'; metadata: E2eeMetadata; session: E2eeSession };

const statusCache = new Map<string, E2eeStatus>();
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((fn) => fn());
}

export function subscribeE2ee(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function cachedE2eeStatus(uid: string): E2eeStatus | null {
  return statusCache.get(uid) ?? null;
}

/** Clear in-memory key material (lock / account switch / wipe). */
export function clearE2eeSession(uid?: string) {
  if (uid) {
    const current = statusCache.get(uid);
    if (current?.kind === 'unlocked') {
      statusCache.set(uid, { kind: 'locked', metadata: current.metadata });
    }
  } else {
    for (const [key, value] of statusCache) {
      if (value.kind === 'unlocked') {
        statusCache.set(key, { kind: 'locked', metadata: value.metadata });
      }
    }
  }
  notify();
}

/** Forget cached status entirely (after wipe/reset). */
export function forgetE2eeStatus(uid: string) {
  statusCache.delete(uid);
  notify();
}

async function metadataRef(uid: string) {
  const { doc, db } = await fs();
  return doc(db, 'users', uid, 'settings', 'e2ee');
}

/**
 * Load (once per session, then cached) whether this account has
 * opted in. Absent metadata = legacy, zero behaviour change.
 */
export async function loadE2eeStatus(
  uid: string,
  opts: { force?: boolean } = {},
): Promise<E2eeStatus> {
  const cached = statusCache.get(uid);
  if (cached && !opts.force) return cached;
  const { getDoc } = await fs();
  const snap = await getDoc(await metadataRef(uid));
  if (!snap.exists()) {
    const legacy: E2eeStatus = { kind: 'legacy' };
    // Do not downgrade an unlocked session on a stale read.
    if (cached?.kind !== 'unlocked') statusCache.set(uid, legacy);
    return statusCache.get(uid) ?? legacy;
  }
  const metadata = snap.data() as E2eeMetadata;
  if (cached?.kind === 'unlocked' && cached.metadata.kid === metadata.kid) {
    statusCache.set(uid, { ...cached, metadata });
  } else {
    statusCache.set(uid, { kind: 'locked', metadata });
  }
  notify();
  return statusCache.get(uid) as E2eeStatus;
}

/**
 * Step 1 of enabling: build the vault in memory only. The caller
 * MUST show the recovery code and get explicit confirmation
 * before calling confirmEnableE2ee — nothing is written or
 * migrated before that confirmation (decision D4).
 */
export async function prepareEnableE2ee(
  uid: string,
  passphrase: string,
): Promise<CreatedVault> {
  const status = await loadE2eeStatus(uid, { force: true });
  if (status.kind !== 'legacy') {
    throw new Error('End-to-end encrypted sync is already set up.');
  }
  return createVault(uid, passphrase);
}

/**
 * Step 2 of enabling, after mandatory recovery-code confirmation:
 * write metadata (state `migrating`), then encrypt existing
 * plaintext dailyCheckins in batches. Interruption leaves a
 * resumable mixed state; new writes are ciphertext from here on.
 */
export async function confirmEnableE2ee(
  uid: string,
  created: CreatedVault,
  recoveryConfirmed: boolean,
): Promise<{ migrated: number; remaining: number }> {
  if (!recoveryConfirmed) {
    throw new Error('Confirm you saved the recovery code first.');
  }
  const metadata: E2eeMetadata = {
    ...created.metadata,
    state: 'migrating',
    updatedAt: Date.now(),
  };
  // Replace, never merge, so stale fields cannot survive.
  const { setDoc } = await fs();
  await setDoc(await metadataRef(uid), metadata as unknown as DocumentData);
  statusCache.set(uid, { kind: 'unlocked', metadata, session: created.session });
  notify();
  return migrateDailyCheckins(uid);
}

/** Encrypt any remaining plaintext dailyCheckins (idempotent). */
export async function migrateDailyCheckins(
  uid: string,
): Promise<{ migrated: number; remaining: number }> {
  const status = await loadE2eeStatus(uid);
  if (status.kind !== 'unlocked') throw new E2eeLockedError();
  const { collection, doc, getDocs, query, setDoc, writeBatch, db } = await fs();
  const snap = await getDocs(
    query(collection(db, 'users', uid, E2EE_PILOT_COLLECTION)),
  );
  const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  let migrated = 0;
  let alreadyEncrypted = 0;
  for (let i = 0; i < docs.length; i += 200) {
    const plan = await planMigrationBatch(
      status.session,
      E2EE_PILOT_COLLECTION,
      docs.slice(i, i + 200),
    );
    alreadyEncrypted += plan.alreadyEncrypted;
    if (plan.writes.length) {
      const batch = writeBatch(db);
      for (const write of plan.writes) {
        batch.set(
          doc(db, 'users', uid, E2EE_PILOT_COLLECTION, write.id),
          write.data as DocumentData,
        );
      }
      await batch.commit();
      migrated += plan.writes.length;
    }
  }
  const remaining = docs.length - migrated - alreadyEncrypted;
  const metadata: E2eeMetadata = {
    ...status.metadata,
    state: remaining === 0 ? 'enabled' : 'migrating',
    updatedAt: Date.now(),
    collections: {
      [E2EE_PILOT_COLLECTION]: {
        state: remaining === 0 ? 'migrated' : 'migrating',
        migrated: migrated + alreadyEncrypted,
        remaining,
      },
    },
  };
  await setDoc(await metadataRef(uid), metadata as unknown as DocumentData);
  statusCache.set(uid, { kind: 'unlocked', metadata, session: status.session });
  notify();
  return { migrated, remaining };
}

export async function unlockE2ee(
  uid: string,
  secret: string,
  via: 'passphrase' | 'recovery',
): Promise<void> {
  const status = await loadE2eeStatus(uid, { force: true });
  if (status.kind === 'legacy') {
    throw new Error('End-to-end encrypted sync is not set up.');
  }
  // Wrong secret throws E2eeWrongSecretError; stored data is
  // untouched and the vault stays locked.
  const session =
    via === 'passphrase'
      ? await unlockWithPassphrase(uid, status.metadata, secret)
      : await unlockWithRecoveryCode(uid, status.metadata, secret);
  statusCache.set(uid, { kind: 'unlocked', metadata: status.metadata, session });
  notify();
}

export function lockE2ee(uid: string) {
  clearE2eeSession(uid);
}

/**
 * Authenticated destructive reset (decision D10): deletes the
 * pilot ciphertext and the E2EE metadata so a fresh vault can be
 * created. This does NOT recover content and must never be
 * labelled recovery. Delete-all (wipeUserData) also removes
 * both, locked or unlocked.
 */
export async function destructiveResetE2ee(uid: string): Promise<void> {
  const { collection, doc, getDocs, query, setDoc, writeBatch, db } = await fs();
  const { collection, deleteDoc, getDocs, query, writeBatch, db } = await fs();
  const snap = await getDocs(
    query(collection(db, 'users', uid, E2EE_PILOT_COLLECTION)),
  );
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = writeBatch(db);
    snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
  await deleteDoc(await metadataRef(uid));
  forgetE2eeStatus(uid);
}

/**
 * Write-path transform used by lib/db.ts for the pilot collection.
 * Legacy account: payload returned unchanged. Unlocked: envelope.
 * Locked: throws so callers keep the local entry / queued op
 * instead of writing plaintext over ciphertext.
 */
export async function transformPilotWrite(
  uid: string,
  col: string,
  docId: string,
  data: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (col !== E2EE_PILOT_COLLECTION) return data;
  if (isE2eeEnvelopeDoc(data)) return data;
  const status = await loadE2eeStatus(uid);
  if (status.kind === 'legacy') return data;
  if (status.kind === 'locked') throw new E2eeLockedError();
  return encryptDocument(status.session, col, docId, data);
}

/**
 * Read-path decode used by useCollection for the pilot
 * collection. Legacy/plaintext docs pass through untouched.
 */
export async function decodePilotDocs<T extends Record<string, unknown>>(
  uid: string,
  col: string,
  docs: T[],
): Promise<{ items: T[]; lockedCount: number }> {
  if (col !== E2EE_PILOT_COLLECTION) return { items: docs, lockedCount: 0 };
  if (!docs.some((d) => isE2eeEnvelopeDoc(d))) {
    return { items: docs, lockedCount: 0 };
  }
  const status = await loadE2eeStatus(uid).catch(() => null);
  const session = status?.kind === 'unlocked' ? status.session : null;
  const { items, lockedCount } = await decodeMixedDocs(session, col, docs);
  return { items, lockedCount };
}
