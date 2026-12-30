/**
 * useCollection — live Firestore subscription for one per-user collection.
 * Returns the documents in chronological order (oldest first) plus a loading flag.
 */
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { db } from '../lib/firestore';
import type { WithId } from '../types';

export function useCollection<T extends { createdAt?: number }>(
  uid: string | null,
  collectionName: string,
  options?: {
    /**
     * Subscribe to only the most recent N documents (still returned
     * oldest-first). Bounds reads/memory for collections that grow
     * without limit, e.g. chat history. Omit for the full collection.
     */
    limitToLast?: number;
  },
) {
  const [items, setItems] = useState<WithId<T>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [e2eeLockedCount, setE2eeLockedCount] = useState(0);
  // Offline persistence (#330): writes queued on-device but not yet
  // synced, and whether the snapshot came from the local cache.
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const { tr } = useLanguage();
  // Ref, not an effect dep: the fallback tr is a fresh function each
  // render, so depending on it would resubscribe every render.
  const trRef = useRef(tr);
  trRef.current = tr;

  useEffect(() => {
    // Never show the previous account's (or collection's) documents
    // while the new subscription loads.
    setItems([]);
    setError('');
    setE2eeLockedCount(0);
    setHasPendingWrites(false);
    setFromCache(false);
    if (!uid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    let cancelled = false;
    const limitToLast = options?.limitToLast;
    const q = limitToLast
      ? query(
          collection(db, 'users', uid, collectionName),
          orderBy('createdAt', 'desc'),
          limit(limitToLast),
        )
      : query(
          collection(db, 'users', uid, collectionName),
          orderBy('createdAt', 'asc'),
        );
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (cancelled) return;
        setHasPendingWrites(snap.metadata.hasPendingWrites);
        setFromCache(snap.metadata.fromCache);
        const docs = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as T),
        }));
        // E2EE pilot: decrypt dailyCheckins envelopes when
        // unlocked; locked ciphertext is counted, never shown
        // as content or treated as deleted. Plaintext and
        // other collections pass through unchanged.
        if (
          collectionName !== 'dailyCheckins' ||
          !docs.some((d) => 'e2ee' in d)
        ) {
          setItems(limitToLast ? docs.reverse() : docs);
          setLoading(false);
          return;
        }
        void import('../lib/e2eeVault')
          .then((vault) =>
            vault.decodePilotDocs(uid, collectionName, docs as unknown as Record<string, unknown>[]),
          )
          .then(({ items, lockedCount }) => {
            if (cancelled) return;
            const decoded = items as unknown as WithId<T>[];
            setE2eeLockedCount(lockedCount);
            setItems(limitToLast ? decoded.reverse() : decoded);
            setLoading(false);
          })
          .catch(() => {
            if (cancelled) return;
            setItems(limitToLast ? docs.reverse() : docs);
            setLoading(false);
          });
      },
      (snapshotError) => {
        if (cancelled) return;
        // Raw Firestore text is developer-facing; log it, show calm copy.
        console.error('Saved data subscription failed.', snapshotError);
        setError(
          trRef.current(
            'Your saved data could not be loaded. Check your connection and try again.',
            'আপনার সংরক্ষিত তথ্য লোড করা যায়নি। সংযোগ যাচাই করে আবার চেষ্টা করুন।',
          ),
        );
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
      unsub();
    };
  }, [uid, collectionName, options?.limitToLast]);

  return { items, loading, error, e2eeLockedCount, hasPendingWrites, fromCache };
}
