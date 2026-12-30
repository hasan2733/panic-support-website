/**
 * Nearby-hospital logic for EmergencyMap: OpenStreetMap (Nominatim) result
 * shaping, driving-route ranking via the free OSRM public API, a
 * straight-line fallback, and a small verified phone/type directory used
 * only to fill gaps in the OpenStreetMap listing.
 *
 * Ranking (transparent, no invented ratings — OpenStreetMap has no rating
 * data and none is made up here):
 *   score = estimated driving minutes − quality credit, lower is better.
 * The quality credit uses only real listed signals: a listed emergency
 * department (OpenStreetMap `emergency=yes`) earns 3 minutes, and a
 * tertiary/specialized hospital (verified directory below, or an
 * OpenStreetMap `healthcare:speciality` tag) earns 3 minutes, capped at
 * 5 minutes total. So a better-equipped hospital can rank ahead of one
 * only slightly closer, but never ahead of one much closer. When OSRM is
 * unreachable, straight-line (haversine) distance is converted at an
 * assumed 30 km/h purely so the same credit applies; every such result
 * is labelled straight-line in the UI, never presented as a road route.
 */

import type { VerificationMethod } from '../types';
import {
  buildOverrideKey,
  isOverrideApplicable,
  type DirectoryOverrideMap,
} from './directoryProvenance';

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export type RouteSource = 'osrm-driving' | 'straight-line';

export interface HospitalRoute {
  source: RouteSource;
  /** Road distance for OSRM routes; straight-line distance otherwise. */
  distanceKm: number;
  /** Estimated driving minutes; only set for OSRM routes. */
  durationMin?: number;
}

export interface Hospital {
  id: string;
  name: string;
  phone?: string;
  /** Where the phone came from: the OSM listing or the verified directory. */
  phoneSource?: 'osm' | 'directory';
  /** Directory source (URL or named list) when phoneSource is 'directory'. */
  phoneSourceDetail?: string;
  /** ISO date the directory entry was last checked, when known. */
  phoneVerifiedOn?: string;
  /** True when a human-approved directory override supplied the phone (#394). */
  phoneOverrideApplied?: boolean;
  address?: string;
  /** OpenStreetMap lists an emergency department (`emergency=yes`). */
  emergency?: boolean;
  /** Verified tertiary-care hospital (directory below). */
  tertiary?: boolean;
  /** Specialized hospital (directory, or OSM `healthcare:speciality`). */
  specialized?: boolean;
  latitude: number;
  longitude: number;
  /** Straight-line distance from the user, km. */
  distanceKm: number;
  route?: HospitalRoute;
}

export interface NominatimPlace {
  place_id: number;
  osm_type?: string;
  osm_id?: number;
  lat: string;
  lon: string;
  category?: string;
  type?: string;
  name?: string;
  display_name?: string;
  address?: Record<string, string>;
  extratags?: Record<string, string>;
}

export const MAX_HOSPITALS = 6;

/** Quality credit, in minutes of driving time. See header for rationale. */
export const EMERGENCY_CREDIT_MIN = 3;
export const TERTIARY_CREDIT_MIN = 3;
export const MAX_QUALITY_CREDIT_MIN = 5;
/** Assumed speed used only to rank straight-line fallbacks. */
export const FALLBACK_SPEED_KMH = 30;

const OSRM_BASE = 'https://router.project-osrm.org';
export const OSRM_TIMEOUT_MS = 6_000;

export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const radians = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * radians;
  const dLon = (b.longitude - a.longitude) * radians;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.latitude * radians) *
      Math.cos(b.latitude * radians) *
      Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function cleanPhone(raw?: string): string | undefined {
  if (!raw) return undefined;
  // OSM phone tags sometimes list several numbers separated by ';'.
  const first = raw.split(';')[0]?.trim();
  if (!first) return undefined;
  const digits = first.replace(/\D/g, '');
  // 5 digits keeps Bangladeshi hospital hotlines (e.g. 10616) dialable.
  return digits.length >= 5 ? first : undefined;
}

export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

export type TravelMode = 'driving' | 'bike' | 'walking' | 'transit';

const GOOGLE_TRAVELMODE: Record<TravelMode, string> = {
  driving: 'driving',
  bike: 'bicycling',
  walking: 'walking',
  transit: 'transit',
};

export function googleMapsDirectionsUrl(
  from: GeoPoint,
  to: GeoPoint,
  mode: TravelMode = 'driving',
): string {
  return (
    'https://www.google.com/maps/dir/?api=1' +
    `&origin=${from.latitude}%2C${from.longitude}` +
    `&destination=${to.latitude}%2C${to.longitude}` +
    `&travelmode=${GOOGLE_TRAVELMODE[mode]}`
  );
}

/* ------------------------------------------------------------------ */
/* Verified directory: fills phone/type gaps in OSM listings only.     */
/* Every number below was checked on 2026-12-26 against the source    */
/* named in `source` (the hospital's own site or the DGHS list).       */
/* Numbers change: the UI still says listings may be out of date.      */
/* ------------------------------------------------------------------ */

/** Date every directory entry below was checked (see header comment). */
export const DIRECTORY_VERIFIED_ON = '2026-12-26';

export interface DirectoryEntry {
  /** Stable identifier for provenance overrides and the review queue. */
  id: string;
  /** Lowercase name fragments (English and Bangla) that identify it. */
  match: string[];
  phone?: string;
  tertiary?: boolean;
  specialized?: boolean;
  /** Where the phone/type was verified (display text or URL). */
  source: string;
  /** Structured provenance metadata (#383). */
  sourceName: string;
  sourceUrl: string;
  verifiedBy: string;
  verifiedOn: string;
  verificationMethod: VerificationMethod;
}

const DIRECTORY_VERIFIED_BY = 'maintainer-manual-check';
const DGHS_TERTIARY_LIST =
  'DGHS "Tertiary level hospital" list, hospitaldghs.gov.bd (checked 2026-12-26)';
const DGHS_TERTIARY_NAME = 'DGHS Tertiary Level Hospital List';
const DGHS_TERTIARY_URL = 'https://hospitaldghs.gov.bd';

export const VERIFIED_DIRECTORY: DirectoryEntry[] = [
  {
    id: 'dmch',
    // Source: dmch.gov.bd lists 02-55165001 (also UK govt medical
    // facilities list for Bangladesh); DGHS tertiary list for type.
    match: ['dhaka medical college', 'dmch', 'ঢাকা মেডিকেল কলেজ'],
    phone: '02-55165001',
    tertiary: true,
    source: 'https://dmch.gov.bd',
    sourceName: 'Dhaka Medical College Hospital',
    sourceUrl: 'https://dmch.gov.bd',
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-website',
  },
  {
    id: 'bmu-bsmmu',
    // Source: Bangladesh Medical University (formerly BSMMU) official
    // contact page, bmu.ac.bd — telephone exchange +88-02-55165761.
    match: [
      'bangabandhu sheikh mujib medical',
      'bangladesh medical university',
      'bsmmu',
      'বঙ্গবন্ধু শেখ মুজিব মেডিকেল',
      'বাংলাদেশ মেডিকেল বিশ্ববিদ্যালয়',
    ],
    phone: '+880-2-55165761',
    tertiary: true,
    specialized: true,
    source: 'https://bmu.ac.bd',
    sourceName: 'Bangladesh Medical University (formerly BSMMU)',
    sourceUrl: 'https://bmu.ac.bd',
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-website',
  },
  {
    id: 'square-dhaka',
    // Source: squarehospital.com — "For appointment, emergency, billing
    // & information: 10616"; site describes a tertiary care hospital.
    match: ['square hospital', 'স্কয়ার হাসপাতাল'],
    phone: '10616',
    tertiary: true,
    source: 'https://www.squarehospital.com',
    sourceName: 'Square Hospitals Ltd.',
    sourceUrl: 'https://www.squarehospital.com',
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-website',
  },
  {
    id: 'evercare-dhaka',
    // Source: evercarebd.com — hotline 10678, "super-specialty tertiary
    // care hospital". Apollo Hospitals Dhaka is its former name.
    match: [
      'evercare hospital',
      'apollo hospitals dhaka',
      'এভারকেয়ার হাসপাতাল',
    ],
    phone: '10678',
    tertiary: true,
    specialized: true,
    source: 'https://www.evercarebd.com/en/dhaka',
    sourceName: 'Evercare Hospital Dhaka',
    sourceUrl: 'https://www.evercarebd.com/en/dhaka',
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-website',
  },
  {
    id: 'united-continental-dhaka',
    // Source: uhlbd.com / continental.health — 24/7 hotline 10666.
    // United Hospital was renamed Continental Hospital PLC in 2026.
    match: ['united hospital', 'continental hospital', 'ইউনাইটেড হাসপাতাল'],
    phone: '10666',
    tertiary: true,
    source: 'https://uhlbd.com',
    sourceName: 'United / Continental Hospital Dhaka',
    sourceUrl: 'https://uhlbd.com',
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-website',
  },
  {
    id: 'labaid-dhaka',
    // Source: labaid.com.bd — group hotline 10606; LABAID Specialized
    // Hospital describes itself as a tertiary care hospital.
    match: ['labaid', 'ল্যাবএইড'],
    phone: '10606',
    tertiary: true,
    source: 'https://www.labaid.com.bd',
    sourceName: 'LABAID Specialized Hospital',
    sourceUrl: 'https://www.labaid.com.bd',
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-website',
  },
  {
    id: 'ibn-sina-specialized',
    // Source: ibnsinatrust.com contact page — Ibn Sina Specialized
    // Hospital, Dhanmondi: information & doctor serial 09610009630.
    // Listed before the generic Ibn Sina entry so it wins for that name.
    match: ['ibn sina specialized hospital', 'ইবনে সিনা স্পেশালাইজড'],
    phone: '09610009630',
    specialized: true,
    source: 'https://ibnsinatrust.com/contact.php',
    sourceName: 'Ibn Sina Trust (Specialized Hospital)',
    sourceUrl: 'https://ibnsinatrust.com/contact.php',
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-website',
  },
  {
    id: 'ibn-sina-general',
    // Source: ibnsinatrust.com — Ibn Sina Trust general hotline 10615.
    match: ['ibn sina', 'ইবনে সিনা'],
    phone: '10615',
    source: 'https://ibnsinatrust.com/contact.php',
    sourceName: 'Ibn Sina Trust hotline',
    sourceUrl: 'https://ibnsinatrust.com/contact.php',
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-website',
  },
  {
    id: 'kurmitola-general',
    // Source: kgh.gov.bd — information centre 02-55062388 (24 hours).
    match: ['kurmitola', 'কুর্মিটোলা'],
    phone: '02-55062388',
    tertiary: true,
    source: 'https://kgh.gov.bd',
    sourceName: 'Kurmitola General Hospital',
    sourceUrl: 'https://kgh.gov.bd',
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-website',
  },
  {
    id: 'mugda-medical',
    // Source: mumc.gov.bd contact page — phone 02-222253223.
    match: ['mugda medical', 'মুগদা মেডিকেল'],
    phone: '02-222253223',
    tertiary: true,
    source: 'https://mumc.gov.bd',
    sourceName: 'Mugda Medical College Hospital',
    sourceUrl: 'https://mumc.gov.bd',
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-website',
  },
  {
    id: 'suhrawardy-medical',
    // Source: shsmch.gov.bd about page — 02-55026708; site calls it a
    // tertiary level hospital.
    match: ['suhrawardy medical', 'সোহরাওয়ার্দী মেডিকেল'],
    phone: '02-55026708',
    tertiary: true,
    source: 'https://shsmch.gov.bd/about-us/',
    sourceName: 'Shaheed Suhrawardy Medical College Hospital',
    sourceUrl: 'https://shsmch.gov.bd/about-us/',
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-website',
  },
  {
    id: 'holy-family',
    // Source: holyfamily.com.bd — hospital phone 02-41031875; described
    // as a tertiary hospital.
    match: ['holy family', 'হলি ফ্যামিলি'],
    phone: '02-41031875',
    tertiary: true,
    source: 'https://holyfamily.com.bd',
    sourceName: 'Holy Family Red Crescent Medical College Hospital',
    sourceUrl: 'https://holyfamily.com.bd',
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-website',
  },
  // Divisional government medical college hospitals: phone + tertiary
  // type from the DGHS tertiary-level list (see DGHS_TERTIARY_LIST).
  {
    id: 'chattogram-medical',
    match: [
      'chittagong medical college',
      'chattogram medical college',
      'চট্টগ্রাম মেডিকেল কলেজ',
    ],
    phone: '031-630179',
    tertiary: true,
    source: DGHS_TERTIARY_LIST,
    sourceName: DGHS_TERTIARY_NAME,
    sourceUrl: DGHS_TERTIARY_URL,
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-list',
  },
  {
    id: 'rajshahi-medical',
    match: ['rajshahi medical college', 'রাজশাহী মেডিকেল কলেজ'],
    phone: '0721-775651',
    tertiary: true,
    source: DGHS_TERTIARY_LIST,
    sourceName: DGHS_TERTIARY_NAME,
    sourceUrl: DGHS_TERTIARY_URL,
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-list',
  },
  {
    id: 'khulna-medical',
    match: ['khulna medical college', 'খুলনা মেডিকেল কলেজ'],
    phone: '041-762601',
    tertiary: true,
    source: DGHS_TERTIARY_LIST,
    sourceName: DGHS_TERTIARY_NAME,
    sourceUrl: DGHS_TERTIARY_URL,
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-list',
  },
  {
    id: 'sylhet-osmani',
    match: ['sylhet m a g osmani', 'sylhet mag osmani', 'সিলেট এম এ জি ওসমানী'],
    phone: '0821-714613',
    tertiary: true,
    source: DGHS_TERTIARY_LIST,
    sourceName: DGHS_TERTIARY_NAME,
    sourceUrl: DGHS_TERTIARY_URL,
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-list',
  },
  {
    id: 'rangpur-medical',
    match: ['rangpur medical college', 'রংপুর মেডিকেল কলেজ'],
    phone: '0521-63630',
    tertiary: true,
    source: DGHS_TERTIARY_LIST,
    sourceName: DGHS_TERTIARY_NAME,
    sourceUrl: DGHS_TERTIARY_URL,
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-list',
  },
  {
    id: 'mymensingh-medical',
    match: ['mymensingh medical college', 'ময়মনসিংহ মেডিকেল কলেজ'],
    phone: '091-66061',
    tertiary: true,
    source: DGHS_TERTIARY_LIST,
    sourceName: DGHS_TERTIARY_NAME,
    sourceUrl: DGHS_TERTIARY_URL,
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-list',
  },
  {
    id: 'mitford-ssmc',
    // DGHS list prints no area code for these two, so no phone is added
    // rather than guessing one; only the verified tertiary type is used.
    match: [
      'sir salimullah medical',
      'mitford hospital',
      'স্যার সলিমুল্লাহ মেডিকেল',
    ],
    tertiary: true,
    source: DGHS_TERTIARY_LIST,
    sourceName: DGHS_TERTIARY_NAME,
    sourceUrl: DGHS_TERTIARY_URL,
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-list',
  },
  {
    id: 'sher-e-bangla-medical',
    match: [
      'sher-e-bangla medical college',
      'sher e bangla medical college',
      'শের-ই-বাংলা মেডিকেল',
    ],
    tertiary: true,
    source: DGHS_TERTIARY_LIST,
    sourceName: DGHS_TERTIARY_NAME,
    sourceUrl: DGHS_TERTIARY_URL,
    verifiedBy: DIRECTORY_VERIFIED_BY,
    verifiedOn: DIRECTORY_VERIFIED_ON,
    verificationMethod: 'official-list',
  },
];

function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[.,'’()-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchDirectory(name: string): DirectoryEntry | undefined {
  const normalized = normalizeName(name);
  return VERIFIED_DIRECTORY.find((entry) =>
    entry.match.some((fragment) =>
      normalized.includes(normalizeName(fragment)),
    ),
  );
}

/**
 * Apply a human-approved directory override (#394) to a hospital whose
 * name matches a verified-directory entry. The approved number wins
 * over both the OSM listing and the built-in directory phone, with
 * its provenance shown; invalid/protected overrides leave the
 * hospital unchanged. OSM data itself never overwrites anything here.
 */
export function applyHospitalOverride<
  T extends Pick<
    Hospital,
    | 'name'
    | 'phone'
    | 'phoneSource'
    | 'phoneSourceDetail'
    | 'phoneVerifiedOn'
    | 'phoneOverrideApplied'
    | 'tertiary'
    | 'specialized'
  >,
>(hospital: T, overrides: DirectoryOverrideMap): T {
  const entry = matchDirectory(hospital.name);
  if (!entry) return hospital;
  const override = overrides.get(buildOverrideKey('hospital', entry.id));
  if (!override || !isOverrideApplicable(override)) return hospital;
  return {
    ...hospital,
    phone: override.phone,
    phoneSource: 'directory',
    phoneSourceDetail: override.sourceUrl || override.sourceName,
    phoneVerifiedOn: override.verifiedOn,
    phoneOverrideApplied: true,
    tertiary: hospital.tertiary || entry.tertiary,
    specialized: hospital.specialized || entry.specialized,
  };
}

/** Fill a missing phone / type flags from the verified directory. */
export function applyDirectory(hospital: Hospital): Hospital {
  const entry = matchDirectory(hospital.name);
  if (!entry) return hospital;
  return {
    ...hospital,
    phone: hospital.phone ?? entry.phone,
    phoneSource: hospital.phone
      ? hospital.phoneSource
      : entry.phone
        ? 'directory'
        : hospital.phoneSource,
    phoneSourceDetail:
      !hospital.phone && entry.phone ? entry.source : hospital.phoneSourceDetail,
    phoneVerifiedOn:
      !hospital.phone && entry.phone
        ? DIRECTORY_VERIFIED_ON
        : hospital.phoneVerifiedOn,
    tertiary: hospital.tertiary || entry.tertiary,
    specialized: hospital.specialized || entry.specialized,
  };
}

/* ------------------------------------------------------------------ */
/* Nominatim result shaping (moved from EmergencyMap).                 */
/* ------------------------------------------------------------------ */

function hospitalAddress(place: NominatimPlace): string | undefined {
  const address = place.address ?? {};
  const parts = [
    [address.house_number, address.road].filter(Boolean).join(' '),
    address.suburb || address.neighbourhood || address.city_district,
    address.city || address.town || address.village,
  ].filter(Boolean);
  if (parts.length) return parts.join(', ');
  // Fall back to the middle of the display name (skip the hospital name
  // itself and the trailing country/postcode parts).
  const displayParts = (place.display_name ?? '')
    .split(',')
    .map((part) => part.trim());
  return displayParts.length > 2
    ? displayParts.slice(1, 4).join(', ')
    : undefined;
}

export function dedupeHospitals(hospitals: Hospital[]): Hospital[] {
  const sorted = [...hospitals].sort((a, b) => a.distanceKm - b.distanceKm);
  // The same hospital is often mapped as a node, a building outline, and a
  // relation; without this the nearest list can repeat one hospital.
  const unique: Hospital[] = [];
  for (const hospital of sorted) {
    const duplicate = unique.some(
      (kept) =>
        haversineKm(kept, hospital) < 0.15 &&
        (kept.name.toLowerCase() === hospital.name.toLowerCase() ||
          hospital.name === 'Hospital (name unavailable)'),
    );
    if (!duplicate) unique.push(hospital);
    if (unique.length >= MAX_HOSPITALS) break;
  }
  return unique;
}

export function toHospitals(
  places: NominatimPlace[],
  current: GeoPoint,
  radiusMetres: number,
): Hospital[] {
  const hospitals = places
    // A free-text "hospital" search can also return buildings or clinics
    // whose name merely contains the word; keep actual hospitals only.
    .filter((place) => place.type === 'hospital')
    .map((place): Hospital | null => {
      const latitude = Number(place.lat);
      const longitude = Number(place.lon);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude))
        return null;
      const distance = haversineKm(current, { latitude, longitude });
      // The viewbox is a square, so its corners reach beyond the radius.
      if (distance * 1000 > radiusMetres) return null;
      const extratags = place.extratags ?? {};
      const phone = cleanPhone(
        extratags.phone ||
          extratags['contact:phone'] ||
          extratags['emergency:phone'],
      );
      const speciality = extratags['healthcare:speciality'];
      return applyDirectory({
        id: `${place.osm_type ?? 'place'}-${place.osm_id ?? place.place_id}`,
        name:
          place.name ||
          place.display_name?.split(',')[0]?.trim() ||
          'Hospital (name unavailable)',
        phone,
        phoneSource: phone ? 'osm' : undefined,
        address: hospitalAddress(place),
        emergency: extratags.emergency === 'yes',
        specialized: Boolean(speciality && speciality !== 'general'),
        latitude,
        longitude,
        distanceKm: distance,
      });
    })
    .filter((hospital): hospital is Hospital => hospital !== null);
  return dedupeHospitals(hospitals);
}

/* ------------------------------------------------------------------ */
/* Ranking.                                                            */
/* ------------------------------------------------------------------ */

export function qualityCreditMin(hospital: Hospital): number {
  let credit = 0;
  if (hospital.emergency) credit += EMERGENCY_CREDIT_MIN;
  if (hospital.tertiary || hospital.specialized) credit += TERTIARY_CREDIT_MIN;
  return Math.min(credit, MAX_QUALITY_CREDIT_MIN);
}

/** Lower is better. Driving minutes when routed, else a labelled estimate. */
export function hospitalScore(hospital: Hospital): number {
  const minutes =
    hospital.route?.source === 'osrm-driving' &&
    hospital.route.durationMin !== undefined
      ? hospital.route.durationMin
      : (hospital.distanceKm / FALLBACK_SPEED_KMH) * 60;
  return minutes - qualityCreditMin(hospital);
}

export function sortHospitals(hospitals: Hospital[]): Hospital[] {
  return [...hospitals].sort(
    (a, b) =>
      hospitalScore(a) - hospitalScore(b) || a.distanceKm - b.distanceKm,
  );
}

/* ------------------------------------------------------------------ */
/* OSRM driving routes (free public API, no key).                      */
/* ------------------------------------------------------------------ */

export interface RouteOptions {
  fetchFn?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}

async function fetchWithTimeout(
  url: string,
  { fetchFn = fetch, signal, timeoutMs = OSRM_TIMEOUT_MS }: RouteOptions,
): Promise<Response> {
  const controller = new AbortController();
  const abortFromParent = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener('abort', abortFromParent, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abortFromParent);
  }
}

interface OsrmTableResponse {
  code?: string;
  durations?: (number | null)[][];
  distances?: (number | null)[][];
}

/**
 * One batch OSRM table request: driving duration/distance from the user
 * to every hospital. Returns a map by hospital id, or null when OSRM is
 * unreachable / times out / errors (caller falls back to straight-line).
 * Hospitals OSRM cannot route to are simply absent from the map.
 */
export async function fetchDrivingRoutes(
  origin: GeoPoint,
  hospitals: Hospital[],
  options: RouteOptions = {},
): Promise<Map<string, HospitalRoute> | null> {
  if (hospitals.length === 0) return new Map();
  const coordinates = [origin, ...hospitals]
    .map((point) => `${point.longitude},${point.latitude}`)
    .join(';');
  const url =
    `${OSRM_BASE}/table/v1/driving/${coordinates}` +
    '?sources=0&annotations=duration,distance';
  try {
    const response = await fetchWithTimeout(url, options);
    if (!response.ok) return null;
    const data = (await response.json()) as OsrmTableResponse;
    if (data.code !== 'Ok' || !Array.isArray(data.durations?.[0])) return null;
    const routes = new Map<string, HospitalRoute>();
    hospitals.forEach((hospital, index) => {
      const durationSec = data.durations?.[0]?.[index + 1];
      const distanceM = data.distances?.[0]?.[index + 1];
      if (
        typeof durationSec === 'number' &&
        Number.isFinite(durationSec) &&
        typeof distanceM === 'number' &&
        Number.isFinite(distanceM)
      ) {
        routes.set(hospital.id, {
          source: 'osrm-driving',
          durationMin: durationSec / 60,
          distanceKm: distanceM / 1000,
        });
      }
    });
    return routes;
  } catch {
    return null;
  }
}

interface OsrmRouteResponse {
  code?: string;
  routes?: {
    duration?: number;
    distance?: number;
    geometry?: { coordinates?: [number, number][] };
  }[];
}

/**
 * OSRM route URL per travel mode. Driving uses the public OSRM demo
 * server; bike/walking use the OpenStreetMap.de OSRM instances, because
 * the demo server only serves the car profile (it answers bike/foot
 * requests with car durations, which would fake the times). Transit has
 * no free routing API, so it returns null and the UI links out to
 * Google Maps transit directions instead of inventing bus times.
 */
export function osrmRouteUrl(
  mode: TravelMode,
  origin: GeoPoint,
  destination: GeoPoint,
): string | null {
  const coordinates =
    `${origin.longitude},${origin.latitude};` +
    `${destination.longitude},${destination.latitude}`;
  const query = '?overview=full&geometries=geojson&steps=false';
  switch (mode) {
    case 'driving':
      return `${OSRM_BASE}/route/v1/driving/${coordinates}${query}`;
    case 'bike':
      return `https://routing.openstreetmap.de/routed-bike/route/v1/driving/${coordinates}${query}`;
    case 'walking':
      return `https://routing.openstreetmap.de/routed-foot/route/v1/driving/${coordinates}${query}`;
    case 'transit':
      return null;
  }
}

export interface ModeRoute {
  points: GeoPoint[];
  durationMin: number;
  distanceKm: number;
}

/** Route geometry + time + distance to one hospital for a travel mode. */
export async function fetchModeRoute(
  mode: TravelMode,
  origin: GeoPoint,
  destination: GeoPoint,
  options: RouteOptions = {},
): Promise<ModeRoute | null> {
  const url = osrmRouteUrl(mode, origin, destination);
  if (!url) return null;
  try {
    const response = await fetchWithTimeout(url, options);
    if (!response.ok) return null;
    const data = (await response.json()) as OsrmRouteResponse;
    const route = data.routes?.[0];
    const coords = route?.geometry?.coordinates;
    if (data.code !== 'Ok' || !Array.isArray(coords) || coords.length < 2)
      return null;
    const points = coords
      .filter(
        (pair): pair is [number, number] =>
          Array.isArray(pair) &&
          Number.isFinite(pair[0]) &&
          Number.isFinite(pair[1]),
      )
      .map(([longitude, latitude]) => ({ latitude, longitude }));
    if (points.length < 2) return null;
    const durationMin =
      typeof route?.duration === 'number' && Number.isFinite(route.duration)
        ? route.duration / 60
        : Number.NaN;
    const distanceKm =
      typeof route?.distance === 'number' && Number.isFinite(route.distance)
        ? route.distance / 1000
        : haversineKm(origin, destination);
    if (!Number.isFinite(durationMin)) return null;
    return { points, durationMin, distanceKm };
  } catch {
    return null;
  }
}

/** Road-path geometry to one hospital, for drawing the animated route. */
export async function fetchRouteGeometry(
  origin: GeoPoint,
  destination: GeoPoint,
  options: RouteOptions = {},
): Promise<GeoPoint[] | null> {
  const route = await fetchModeRoute('driving', origin, destination, options);
  return route?.points ?? null;
}

/** "≈ 12 min" / "≈ 1 h 5 min" for a mode duration. */
export function formatDurationMin(
  minutes: number,
  tr: (en: string, bn: string) => string,
): string {
  const total = Math.max(1, Math.round(minutes));
  if (total < 60) return tr(`≈ ${total} min`, `≈ ${total} মিনিট`);
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0
    ? tr(`≈ ${hours} h`, `≈ ${hours} ঘণ্টা`)
    : tr(`≈ ${hours} h ${rest} min`, `≈ ${hours} ঘণ্টা ${rest} মিনিট`);
}

export interface RankedHospitals {
  hospitals: Hospital[];
  /** 'osrm-driving' if at least one hospital got a road route. */
  routing: RouteSource;
}

/**
 * Attach driving routes (OSRM table) where available, straight-line
 * fallback elsewhere, then rank. Never throws: any OSRM failure simply
 * yields the straight-line ranking, labelled as such per hospital.
 */
export async function rankHospitalsByRoute(
  origin: GeoPoint,
  hospitals: Hospital[],
  options: RouteOptions = {},
): Promise<RankedHospitals> {
  const routes = await fetchDrivingRoutes(origin, hospitals, options);
  const enriched = hospitals.map((hospital) => ({
    ...hospital,
    route: routes?.get(hospital.id) ?? {
      source: 'straight-line' as const,
      distanceKm: hospital.distanceKm,
    },
  }));
  return {
    hospitals: sortHospitals(enriched),
    routing: enriched.some((h) => h.route.source === 'osrm-driving')
      ? 'osrm-driving'
      : 'straight-line',
  };
}

/**
 * Plain text copied from a hospital card (#473): only data already
 * shown on the card — name, address/phone if listed (with directory
 * source/last-verified wording kept), and the distance/route summary
 * as displayed. Never user GPS coordinates.
 */
export function hospitalCopyText(
  hospital: Hospital,
  distanceLabel: string,
  tr: (en: string, bn: string) => string,
): string {
  const lines = [
    hospital.name === 'Hospital (name unavailable)'
      ? tr('Hospital (name unavailable)', 'হাসপাতাল (নাম পাওয়া যায়নি)')
      : hospital.name,
  ];
  if (hospital.address) lines.push(hospital.address);
  if (hospital.phone) {
    let phoneLine = tr(`Phone: ${hospital.phone}`, `ফোন: ${hospital.phone}`);
    if (hospital.phoneSource === 'directory') {
      phoneLine += tr(
        ' (number from official listing',
        ' (অফিসিয়াল তালিকা থেকে নম্বর',
      );
      if (hospital.phoneVerifiedOn) {
        phoneLine += tr(
          `, last verified ${hospital.phoneVerifiedOn}`,
          `, সর্বশেষ যাচাই ${hospital.phoneVerifiedOn}`,
        );
      }
      phoneLine += ')';
    } else if (hospital.phoneSource === 'osm') {
      phoneLine += tr(
        ' (number from the OpenStreetMap listing — not verified; may be out of date)',
        ' (নম্বরটি OpenStreetMap তালিকা থেকে — যাচাই করা নয়; পুরনো হতে পারে)',
      );
    }
    lines.push(phoneLine);
  }
  if (distanceLabel) lines.push(distanceLabel);
  return lines.join('\n');
}

