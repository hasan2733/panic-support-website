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
        const docs = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as T),
        }));
        // Bounded query reads newest-first; restore chronological order.
        setItems(limitToLast ? docs.reverse() : docs);
        setLoading(false);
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

  return { items, loading, error };
}
