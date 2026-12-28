/**
 * Live daily check-ins for read-only surfaces (Dashboard): the encrypted
 * local copy (works for guests) merged with the Firestore
 * `dailyCheckins` subscription when signed in — the same merge
 * DailyCheckIn performs (latest `updatedAt` per date wins), extracted so
 * the Dashboard can show check-in state without duplicating it.
 *
 * Read-only: writing stays in DailyCheckIn / checkinStorage. Local entries
 * are read on mount and on account switch; returning to the Dashboard
 * remounts it, so a just-saved check-in is picked up.
 */
import { useEffect, useMemo, useState } from 'react';
import { useCollection } from './useCollection';
import type { DailyCheckIn } from '../lib/checkin';
import {
  readCheckinTombstones,
  readLocalCheckIns,
  type CheckinTombstones,
} from '../lib/checkinStorage';
import { dropPreWipeCheckins } from '../lib/canonicalData';

export function useDailyCheckins(uid: string | null) {
  const {
    items: cloudItems,
    loading: cloudLoading,
    error,
  } = useCollection<DailyCheckIn>(uid, 'dailyCheckins');
  const [localItems, setLocalItems] = useState<DailyCheckIn[]>([]);
  const [localLoading, setLocalLoading] = useState(true);
  const [tombstones, setTombstones] = useState<CheckinTombstones>({
    deletedDates: {},
    wipedAt: 0,
  });

  useEffect(() => {
    let cancelled = false;
    setLocalLoading(true);
    setLocalItems([]);
    readLocalCheckIns(uid)
      .then((entries) => {
        if (cancelled) return;
        setLocalItems(entries);
        setLocalLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLocalLoading(false);
      });
    // Deleted days stay deleted on read-only surfaces too, and a
    // delete-all wipe on another device is not undone by this
    // device's stale local copy.
    readCheckinTombstones(uid, { force: true })
      .then((t) => {
        if (!cancelled) setTombstones(t);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [uid]);

  const checkins = useMemo(() => {
    const byDate = new Map<string, DailyCheckIn>();
    dropPreWipeCheckins(
      localItems,
      new Set(cloudItems.map((c) => c.date)),
      tombstones.wipedAt,
    ).forEach((c) => byDate.set(c.date, c));
    cloudItems.forEach((c) => {
      const current = byDate.get(c.date);
      if (!current || (c.updatedAt ?? 0) >= (current.updatedAt ?? 0)) {
        byDate.set(c.date, c);
      }
    });
    return [...byDate.values()]
      .filter(
        (c) => (tombstones.deletedDates[c.date] ?? 0) <= (c.updatedAt ?? 0),
      )
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [localItems, cloudItems, tombstones]);

  return {
    checkins,
    loading: localLoading || (uid !== null && cloudLoading),
    error,
  };
}
