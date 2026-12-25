/**
 * useCollection — live Firestore subscription for one per-user collection.
 * Returns the documents in chronological order (oldest first) plus a loading flag.
 */
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { db } from '../lib/firestore';
import type { WithId } from '../types';

export function useCollection<T extends { createdAt?: number }>(
  uid: string | null,
  collectionName: string,
) {
  const [items, setItems] = useState<WithId<T>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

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
    const q = query(
      collection(db, 'users', uid, collectionName),
      orderBy('createdAt', 'asc'),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (cancelled) return;
        setItems(snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) })));
        setLoading(false);
      },
      (snapshotError) => {
        if (cancelled) return;
        setError(snapshotError.message);
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
      unsub();
    };
  }, [uid, collectionName]);

  return { items, loading, error };
}
