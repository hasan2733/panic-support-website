/**
 * Cloud Firestore database handle with offline persistence (#330).
 *
 * Kept separate from ./firebase.ts (app + Auth) so importing Auth for the
 * sign-in/guest first screen does not pull the Firestore SDK into the
 * entry chunk; this module is only reached from signed-in screens (#123).
 *
 * Persistence: previously synced documents stay readable after a full
 * reload with the network off, and writes made offline are queued
 * durably in IndexedDB and sync on reconnect — signing in must not make
 * offline behaviour worse than guest mode. The multi-tab manager lets
 * two open tabs share one cache instead of breaking each other.
 *
 * Privacy on shared devices: sign-out / account deletion calls
 * clearFirestorePersistence(), which terminates the instance and wipes
 * the IndexedDB cache so the next person cannot read the previous
 * account's documents. Terminate is final for this page load, so the
 * caller reloads the page afterwards (see AuthContext).
 */
import {
  clearIndexedDbPersistence,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  type Firestore,
} from 'firebase/firestore';
import { app } from './firebase';

/**
 * On-device cache cap. Large enough for years of journal/check-in text,
 * small enough that a low-storage phone is not filled by the cache;
 * Firestore evicts least-recently-used documents past the cap.
 */
export const FIRESTORE_CACHE_SIZE_BYTES = 50 * 1024 * 1024;

type FirestoreInitDeps = {
  initialize: typeof initializeFirestore;
  persistentCache: typeof persistentLocalCache;
  multiTabManager: typeof persistentMultipleTabManager;
  memoryCache: typeof memoryLocalCache;
};

const defaultDeps: FirestoreInitDeps = {
  initialize: initializeFirestore,
  persistentCache: persistentLocalCache,
  multiTabManager: persistentMultipleTabManager,
  memoryCache: memoryLocalCache,
};

/**
 * Create the Firestore handle. IndexedDB can be unavailable (private
 * mode, quota, blocked storage): fall back to the in-memory cache so
 * sign-in and sync keep working for the session — never crash.
 */
export function createFirestoreDb(
  deps: FirestoreInitDeps = defaultDeps,
): Firestore {
  try {
    return deps.initialize(app, {
      localCache: deps.persistentCache({
        tabManager: deps.multiTabManager(),
        cacheSizeBytes: FIRESTORE_CACHE_SIZE_BYTES,
      }),
    });
  } catch {
    return deps.initialize(app, { localCache: deps.memoryCache() });
  }
}

/** Cloud Firestore database. */
export const db: Firestore = createFirestoreDb();

/**
 * Wipe the on-device Firestore cache (sign-out / account deletion).
 * Best-effort: if another tab still holds the cache, clearing can fail;
 * the caller reloads regardless, and rules still gate every read by
 * uid, so a leftover cache is never served to a different account.
 */
export async function clearFirestorePersistence(
  target: Firestore = db,
  deps: {
    terminateDb: typeof terminate;
    clearPersistence: typeof clearIndexedDbPersistence;
  } = { terminateDb: terminate, clearPersistence: clearIndexedDbPersistence },
): Promise<boolean> {
  try {
    await deps.terminateDb(target);
    await deps.clearPersistence(target);
    return true;
  } catch {
    return false;
  }
}
