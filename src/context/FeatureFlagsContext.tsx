/**
 * F25 — Feature flags provider. Reads the admin-published
 * `siteContent` item titled `feature-flags` (section `general`),
 * caches the last good copy, and falls back to safe defaults
 * offline / as guest. Crisis surfaces (Panic Mode, 999, helplines,
 * offline tools) are never flaggable — see lib/featureFlags.ts.
 *
 * Firestore is loaded with a dynamic import, only for a signed-in
 * user (siteContent is readable by verified users only): statically
 * importing useSiteContent here would pull the Firestore SDK into
 * the entry chunk and break the #374 lazy-Firestore guard. Guests
 * and offline starts use the on-device cache / defaults, so a kill
 * switch published while signed in keeps applying on this device;
 * unpublishing the item restores defaults on the next signed-in
 * snapshot.
 */
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from './AuthContext';
import {
  cacheFeatureFlags,
  DEFAULT_FEATURE_FLAGS,
  parseFeatureFlags,
  readCachedFeatureFlags,
  type FeatureFlags,
} from '../lib/featureFlags';

const FeatureFlagsContext = createContext<FeatureFlags>(DEFAULT_FEATURE_FLAGS);

export function FeatureFlagsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [flags, setFlags] = useState<FeatureFlags>(() =>
    readCachedFeatureFlags(),
  );

  useEffect(() => {
    if (!uid) return;
    let active = true;
    let unsub: (() => void) | undefined;
    void (async () => {
      try {
        const [{ collection, onSnapshot, query, where }, { db }] =
          await Promise.all([
            import('firebase/firestore'),
            import('../lib/firestore'),
          ]);
        if (!active) return;
        // Published notes only, same query shape as useSiteContent:
        // firestore.rules deny draft reads to regular users.
        unsub = onSnapshot(
          query(collection(db, 'siteContent'), where('published', '==', true)),
          (snap) => {
            if (!active) return;
            const remote = snap.docs
              .map((d) => d.data())
              .filter(
                (item) =>
                  (item.section ?? 'general') === 'general' &&
                  typeof item.title === 'string' &&
                  item.title.trim().toLowerCase() === 'feature-flags' &&
                  typeof item.body === 'string' &&
                  item.body.length > 0,
              )
              .sort(
                (a, b) =>
                  (typeof b.updatedAt === 'number' ? b.updatedAt : 0) -
                  (typeof a.updatedAt === 'number' ? a.updatedAt : 0),
              )[0];
            const next = remote
              ? parseFeatureFlags(remote.body)
              : { ...DEFAULT_FEATURE_FLAGS };
            cacheFeatureFlags(next);
            setFlags(next);
          },
          () => {
            /* offline / denied: keep cached flags or defaults */
          },
        );
      } catch {
        /* Firestore unavailable: keep cached flags or defaults */
      }
    })();
    return () => {
      active = false;
      unsub?.();
    };
  }, [uid]);

  return (
    <FeatureFlagsContext.Provider value={flags}>
      {children}
    </FeatureFlagsContext.Provider>
  );
}

/** Defaults when no provider is mounted (tests, isolated screens). */
export function useFeatureFlags(): FeatureFlags {
  return useContext(FeatureFlagsContext);
}
