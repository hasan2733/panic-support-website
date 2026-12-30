/**
 * Offline last hospital search (#477).
 *
 * Privacy contract:
 * - Only the result list is saved: name/address/phone/source/verifiedOn,
 *   the search timestamp, radius and a coarse area label.
 * - Precise GPS coordinates are NEVER persisted — neither the user's
 *   location nor hospital coordinates. Distances are kept only as
 *   "from the saved search" labels, never presented as current.
 * - Device-only: never synced to Firestore, never exported. Registered
 *   in lib/dataStores as device-only so delete-all/wipe and logout
 *   clear it; account-scoped keys keep one account's saved area from
 *   leaking to another on a shared device.
 * - PIN-locked sessions cannot read it (same rule as local search).
 * - Capped at MAX_HOSPITALS and expires after 7 days.
 */
import { getActiveDataScope, scopedKey } from './dataStores';
import { MAX_HOSPITALS, type Hospital } from './hospitals';
import { hasPin, isUnlockedForSession } from './pinLock';

export const LAST_HOSPITAL_SEARCH_KEY = 'psw_last_hospital_search_v1';
export const LAST_HOSPITAL_SEARCH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface SavedHospital {
  id: string;
  name: string;
  address?: string;
  phone?: string;
  phoneSource?: 'osm' | 'directory';
  phoneSourceDetail?: string;
  phoneVerifiedOn?: string;
  phoneOverrideApplied?: boolean;
  emergency?: boolean;
  tertiary?: boolean;
  specialized?: boolean;
  /** Straight-line distance from the saved search — stale by definition. */
  distanceKm: number;
}

export interface SavedHospitalSearch {
  version: 1;
  savedAt: number;
  /** Coarse label only (typed place name or search radius) — never coords. */
  areaLabel: string;
  radiusKm: number;
  hospitals: SavedHospital[];
}

export function lastHospitalSearchStorageKey(): string {
  return scopedKey(LAST_HOSPITAL_SEARCH_KEY, getActiveDataScope());
}

const cleanText = (value: unknown, max = 300): string | undefined =>
  typeof value === 'string' && value.trim()
    ? value.trim().slice(0, max)
    : undefined;

function toSavedHospital(h: Hospital): SavedHospital {
  return {
    id: h.id,
    name: h.name,
    address: h.address,
    phone: h.phone,
    phoneSource: h.phoneSource,
    phoneSourceDetail: h.phoneSourceDetail,
    phoneVerifiedOn: h.phoneVerifiedOn,
    emergency: h.emergency,
    tertiary: h.tertiary,
    specialized: h.specialized,
    distanceKm: h.distanceKm,
  };
}

export function saveLastHospitalSearch(
  hospitals: readonly Hospital[],
  radiusKm: number,
  areaLabel: string,
  now = Date.now(),
): void {
  if (hospitals.length === 0) return;
  const payload: SavedHospitalSearch = {
    version: 1,
    savedAt: now,
    areaLabel: cleanText(areaLabel, 120) ?? '',
    radiusKm,
    hospitals: hospitals.slice(0, MAX_HOSPITALS).map(toSavedHospital),
  };
  try {
    localStorage.setItem(lastHospitalSearchStorageKey(), JSON.stringify(payload));
  } catch {
    /* storage unavailable: offline cache simply will not persist */
  }
}

export function clearLastHospitalSearch(): void {
  try {
    localStorage.removeItem(lastHospitalSearchStorageKey());
  } catch {
    /* storage unavailable */
  }
}

export function loadLastHospitalSearch(
  now = Date.now(),
): SavedHospitalSearch | null {
  // PIN-locked: saved area/results stay hidden, like local search.
  if (hasPin() && !isUnlockedForSession()) return null;
  let raw: string | null;
  try {
    raw = localStorage.getItem(lastHospitalSearchStorageKey());
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const savedAt =
      typeof data.savedAt === 'number' && Number.isFinite(data.savedAt)
        ? data.savedAt
        : 0;
    if (!savedAt || now - savedAt > LAST_HOSPITAL_SEARCH_TTL_MS) {
      clearLastHospitalSearch();
      return null;
    }
    if (!Array.isArray(data.hospitals)) return null;
    const hospitals: SavedHospital[] = [];
    for (const entry of data.hospitals) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const id = cleanText(e.id, 200);
      const name = cleanText(e.name, 200);
      if (!id || !name) continue;
      hospitals.push({
        id,
        name,
        address: cleanText(e.address),
        phone: cleanText(e.phone, 40),
        phoneSource:
          e.phoneSource === 'directory' || e.phoneSource === 'osm'
            ? e.phoneSource
            : undefined,
        phoneSourceDetail: cleanText(e.phoneSourceDetail),
        phoneVerifiedOn: cleanText(e.phoneVerifiedOn, 20),
        emergency: e.emergency === true || undefined,
        tertiary: e.tertiary === true || undefined,
        specialized: e.specialized === true || undefined,
        distanceKm:
          typeof e.distanceKm === 'number' && Number.isFinite(e.distanceKm)
            ? Math.max(0, e.distanceKm)
            : 0,
      });
      if (hospitals.length >= MAX_HOSPITALS) break;
    }
    if (hospitals.length === 0) return null;
    return {
      version: 1,
      savedAt,
      areaLabel: cleanText(data.areaLabel, 120) ?? '',
      radiusKm:
        typeof data.radiusKm === 'number' && Number.isFinite(data.radiusKm)
          ? data.radiusKm
          : 0,
      hospitals,
    };
  } catch {
    return null;
  }
}
