/**
 * Real-time / lightweight subscription to Admin-published `siteContent` items,
 * filtered optionally by section (`practice`, `learning`, `faith`, `motivational`, `general`).
 * Fails cleanly offline or inside unit tests where Firestore isn't mocked.
 */
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { db } from '../lib/firestore';
import type { SiteContentItem, SiteContentSection } from '../types';

export function useSiteContent(
  sections?: SiteContentSection | SiteContentSection[],
): { items: SiteContentItem[]; loading: boolean } {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [items, setItems] = useState<SiteContentItem[]>([]);
  const [loading, setLoading] = useState(Boolean(uid));

  const sectionKey = Array.isArray(sections)
    ? sections.join(',')
    : sections ?? '';

  useEffect(() => {
    if (!uid) {
      setItems([]);
      setLoading(false);
      return;
    }

    const allowed = sectionKey ? new Set(sectionKey.split(',')) : null;
    let active = true;
    try {
      // Query published notes only: firestore.rules deny draft reads
      // to regular users, and rules are not filters — a whole-collection
      // listener would be rejected outright once drafts exist.
      const unsub = onSnapshot(
        query(collection(db, 'siteContent'), where('published', '==', true)),
        (snap) => {
          if (!active) return;
          const next = snap.docs
            .map((d) => {
              const raw = d.data() as Partial<Omit<SiteContentItem, 'id'>>;
              return {
                id: d.id,
                section: (raw.section ?? 'general') as SiteContentSection,
                title: raw.title ?? '',
                subtitle: raw.subtitle ?? '',
                body: raw.body ?? '',
                titleBn: raw.titleBn ?? '',
                subtitleBn: raw.subtitleBn ?? '',
                bodyBn: raw.bodyBn ?? '',
                faithPath: raw.faithPath,
                reference: raw.reference ?? '',
                sourceUrl: raw.sourceUrl ?? '',
                published: raw.published === true,
                createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
                updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
                updatedBy: raw.updatedBy ?? '',
              };
            })
            .filter(
              (item) =>
                item.published &&
                Boolean(item.title && item.body) &&
                (!allowed || allowed.has(item.section)),
            )
            .sort((a, b) => b.updatedAt - a.updatedAt);
          setItems(next);
          setLoading(false);
        },
        () => {
          if (active) setLoading(false);
        },
      );
      return () => {
        active = false;
        unsub();
      };
    } catch {
      setLoading(false);
      return undefined;
    }
  }, [uid, sectionKey]);

  return { items, loading };
}
