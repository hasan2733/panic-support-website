/**
 * Approved directory overrides for the crisis UI (#394).
 *
 * Reads `directoryOverrides` (written only by the human review queue,
 * #383/#392) and returns validated, safety-guarded overrides keyed by
 * canonical override key. Every failure path — offline, guest read
 * denied until the guest-read rules change is published, malformed
 * docs — resolves to the verified built-in entries unchanged, so
 * crisis numbers are identical for guests and signed-in users and
 * 999/Kaan are never weakened (guards in lib/directoryProvenance).
 *
 * The Firestore SDK is dynamic-imported so it stays out of the entry
 * chunk (#123); validated overrides are cached in localStorage (public
 * crisis numbers only) so an offline reload shows the same numbers.
 */
import { useEffect, useState } from 'react';
import {
  buildOverrideMap,
  parseDirectoryOverride,
  type DirectoryOverrideMap,
} from '../lib/directoryProvenance';
import type { DirectoryProvenanceOverride } from '../types';

const CACHE_KEY = 'psw_directory_overrides_v1';
const EMPTY: DirectoryOverrideMap = new Map();

let memoryCache: DirectoryOverrideMap | null = null;
let inflight: Promise<DirectoryOverrideMap> | null = null;

function readLocalCache(): DirectoryOverrideMap {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return EMPTY;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY;
    const valid = parsed
      .map((doc) => parseDirectoryOverride(doc))
      .filter((o): o is DirectoryProvenanceOverride => o !== null);
    return buildOverrideMap(valid);
  } catch {
    return EMPTY;
  }
}

function writeLocalCache(overrides: readonly DirectoryProvenanceOverride[]) {
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(overrides));
  } catch {
    // Storage full/blocked: the in-memory map still applies this session.
  }
}

async function fetchOverrides(): Promise<DirectoryOverrideMap> {
  try {
    const [{ collection, getDocs }, { db }] = await Promise.all([
      import('firebase/firestore'),
      import('../lib/firestore'),
    ]);
    const snap = await getDocs(collection(db, 'directoryOverrides'));
    const valid = snap.docs
      .map((doc) => parseDirectoryOverride(doc.data(), doc.id))
      .filter((o): o is DirectoryProvenanceOverride => o !== null);
    writeLocalCache(valid);
    return buildOverrideMap(valid);
  } catch {
    // Guest before the guest-read rules publish, offline with no
    // cache, or Firestore unavailable: verified entries stand.
    return readLocalCache();
  }
}

/** Test seam: drop module caches between unit tests. */
export function resetDirectoryOverridesCacheForTests() {
  memoryCache = null;
  inflight = null;
}

export function useDirectoryOverrides(): DirectoryOverrideMap {
  const [overrides, setOverrides] = useState<DirectoryOverrideMap>(
    () => memoryCache ?? readLocalCache(),
  );

  useEffect(() => {
    // Unit tests seed the localStorage cache or mock this hook; never
    // pull the Firestore SDK / network into jsdom.
    if (import.meta.env.MODE === 'test') return;
    let active = true;
    if (!inflight) {
      inflight = fetchOverrides().then((map) => {
        memoryCache = map;
        return map;
      });
    }
    void inflight.then((map) => {
      if (active) setOverrides(map);
    });
    return () => {
      active = false;
    };
  }, []);

  return overrides;
}
