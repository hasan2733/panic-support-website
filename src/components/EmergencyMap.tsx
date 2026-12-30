import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Card, PageHeader, PrimaryButton, Screen, NewTabHint } from './ui';
import { useLanguage } from '../i18n/LanguageContext';
import { isConsentGranted } from '../lib/consent';
import { IconGround } from './icons';
import { HospitalMap } from './HospitalMap';
import { isProvenanceStale } from '../lib/directoryProvenance';
import { useDirectoryOverrides } from '../hooks/useDirectoryOverrides';
import {
  clearLastHospitalSearch,
  loadLastHospitalSearch,
  saveLastHospitalSearch,
  type SavedHospitalSearch,
} from '../lib/hospitalCache';
import { formatDateTime } from '../i18n/format';
import {
  applyHospitalOverride,
  dedupeHospitals,
  fetchModeRoute,
  formatDurationMin,
  googleMapsDirectionsUrl,
  hospitalCopyText,
  MAX_HOSPITALS,
  rankHospitalsByRoute,
  sortHospitals,
  telHref,
  toHospitals,
  type GeoPoint,
  type Hospital,
  type NominatimPlace,
  type ModeRoute,
  type RouteSource,
  type TravelMode,
} from '../lib/hospitals';

interface Location extends GeoPoint {
  accuracy?: number;
}

type Status = 'idle' | 'locating' | 'searching' | 'done' | 'error';

// Start small and cheap: in a city the nearest hospitals are within a few
// kilometres, and a 5 km query is far lighter on the search service than
// 20 km. Expand only when too few hospitals were found.
const SEARCH_RADII_METRES = [5_000, 20_000, 50_000];
// Hospital search uses Nominatim (OpenStreetMap's geocoder), not Overpass.
// Verified 2026-12-08 from Dhaka coordinates: the public Overpass instances
// timed out / closed the connection on this app's 5 km query, while
// Nominatim answered in ~1-2 s with CORS `Access-Control-Allow-Origin: *`,
// so it works directly from the browser. Respect its usage policy: one
// request at a time, at most one per second (the expansion loop below
// waits between radii), results only for this lookup, nothing stored.
const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
const MAPS_FALLBACK_URL = 'https://www.google.com/maps/search/hospital+near+me/';

function formatDistance(
  km: number,
  tr: (en: string, bn: string) => string,
) {
  if (km < 1) {
    const metres = Math.max(50, Math.round((km * 1000) / 50) * 50);
    return tr(`${metres} m away`, `${metres} মি. দূরে`);
  }
  return tr(`${km.toFixed(1)} km away`, `${km.toFixed(1)} কিমি দূরে`);
}





function formatDrive(
  hospital: Hospital,
  tr: (en: string, bn: string) => string,
) {
  const route = hospital.route;
  if (route?.source === 'osrm-driving' && route.durationMin !== undefined) {
    const minutes = Math.max(1, Math.round(route.durationMin));
    const km = route.distanceKm.toFixed(1);
    return tr(
      `≈ ${minutes} min drive · ${km} km by road`,
      `≈ ${minutes} মিনিট গাড়িতে · সড়কপথে ${km} কিমি`,
    );
  }
  // No road route (routing service unreachable or no route found): say so
  // plainly instead of presenting a straight line as a driving distance.
  return `${formatDistance(hospital.distanceKm, tr)}${tr(
    ' (straight-line; driving route unavailable)',
    ' (সরলরেখায়; গাড়ির রুট পাওয়া যায়নি)',
  )}`;
}

function CopyHospitalButton({ text }: { text: string }) {
  const { tr } = useLanguage();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard');
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2">
      <button
        type="button"
        onClick={copy}
        className="inline-flex min-h-11 items-center text-sm font-medium text-glow-300 underline"
      >
        {tr('Copy hospital details', 'হাসপাতালের তথ্য কপি করুন')}
      </button>
      {state === 'copied' && (
        <span role="status" className="text-sm text-mist-300">
          {tr('Copied', 'কপি হয়েছে')}
        </span>
      )}
      {state === 'failed' && (
        <span className="flex w-full flex-col gap-1">
          <span role="status" className="text-sm text-mist-300">
            {tr(
              'Copy did not work here — select this text instead:',
              'এখানে কপি কাজ করেনি — এই লেখাটি বেছে নিন:',
            )}
          </span>
          <textarea
            readOnly
            value={text}
            rows={Math.min(6, text.split('\n').length)}
            onClick={(e) => e.stopPropagation()}
            onFocus={(e) => e.currentTarget.select()}
            aria-label={tr('Hospital details to copy', 'কপি করার হাসপাতালের তথ্য')}
            className="w-full rounded-xl border border-night-700/60 bg-night-900/70 p-2 text-sm text-mist-100"
          />
        </span>
      )}
    </span>
  );
}

const TRAVEL_MODES: {
  mode: TravelMode;
  en: string;
  bn: string;
  /** Simple line-icon path (24x24, stroke). */
  path: string;
}[] = [
  { mode: 'driving', en: 'Driving', bn: 'গাড়ি', path: 'M5 16l1.5-5A2 2 0 0 1 8.4 9.5h7.2a2 2 0 0 1 1.9 1.5L19 16M5 16h14M5 16v3m14-3v3M7.5 13h.01M16.5 13h.01' },
  { mode: 'bike', en: 'Bike', bn: 'সাইকেল', path: 'M6 17a3 3 0 1 0 0.01 0M18 17a3 3 0 1 0 0.01 0M6 17l3-7h4l2 4m3 3l-3-7h-2' },
  { mode: 'walking', en: 'Walking', bn: 'হেঁটে', path: 'M13 4a1.5 1.5 0 1 0 0.01 0M10 20l2-5-1-3 2-4 3 2 2 1M11 12l-3 2M13 8l-3 1-1 3' },
  { mode: 'transit', en: 'Bus', bn: 'বাস', path: 'M5 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM5 11h14M8 19v-3m8 3v-3M8.5 14h.01M15.5 14h.01' },
];

function modeLabel(mode: TravelMode, tr: (en: string, bn: string) => string) {
  const found = TRAVEL_MODES.find((m) => m.mode === mode);
  return found ? tr(found.en, found.bn) : mode;
}

/** Selected-mode summary, e.g. "≈ 25 min by bike · 4.2 km". */
function formatModeRoute(
  mode: TravelMode,
  route: ModeRoute | null,
  hospital: Hospital,
  tr: (en: string, bn: string) => string,
) {
  if (mode === 'transit') {
    return `${formatDistance(hospital.distanceKm, tr)}${tr(
      ' (straight-line; bus times in Google Maps)',
      ' (সরলরেখায়; বাসের সময় Google Maps-এ)',
    )}`;
  }
  if (!route) {
    return `${formatDistance(hospital.distanceKm, tr)}${tr(
      ` (straight-line; ${modeLabel(mode, tr).toLowerCase()} route unavailable)`,
      ' (সরলরেখায়; রুট পাওয়া যায়নি)',
    )}`;
  }
  const by =
    mode === 'driving'
      ? tr('by car', 'গাড়িতে')
      : mode === 'bike'
        ? tr('by bike', 'সাইকেলে')
        : tr('walking', 'হেঁটে');
  return `${formatDurationMin(route.durationMin, tr)} ${by} · ${route.distanceKm.toFixed(1)} km`;
}

async function fetchHospitals(
  current: Location,
  radiusMetres: number,
  parentSignal: AbortSignal,
): Promise<Hospital[]> {
  const latDelta = radiusMetres / 111_320;
  const lonDelta =
    radiusMetres /
    (111_320 * Math.max(0.2, Math.cos((current.latitude * Math.PI) / 180)));
  const params = new URLSearchParams({
    format: 'jsonv2',
    q: 'hospital',
    // viewbox order is left,top,right,bottom (min lon, max lat, max lon,
    // min lat); bounded=1 restricts results to that box.
    viewbox: [
      current.longitude - lonDelta,
      current.latitude + latDelta,
      current.longitude + lonDelta,
      current.latitude - latDelta,
    ].join(','),
    bounded: '1',
    limit: '30',
    extratags: '1',
    addressdetails: '1',
  });

  let lastError: unknown = null;
  // One attempt, plus a single retry after a short wait for a transient
  // network failure. No endpoint hammering: Nominatim's policy allows at
  // most one request per second.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (parentSignal.aborted) throw new DOMException('Aborted', 'AbortError');
    if (attempt > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, 1_100));
      if (parentSignal.aborted) throw new DOMException('Aborted', 'AbortError');
    }
    const controller = new AbortController();
    const abortFromParent = () => controller.abort();
    parentSignal.addEventListener('abort', abortFromParent, { once: true });
    const timer = window.setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await fetch(`${NOMINATIM_SEARCH_URL}?${params}`, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Hospital search failed (${response.status}).`);
      const data = (await response.json()) as NominatimPlace[];
      return toHospitals(Array.isArray(data) ? data : [], current, radiusMetres);
    } catch (error) {
      if (parentSignal.aborted) throw error;
      lastError = error;
    } finally {
      window.clearTimeout(timer);
      parentSignal.removeEventListener('abort', abortFromParent);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Hospital search failed.');
}

export function EmergencyMap() {
  const { tr, language } = useLanguage();
  const [location, setLocation] = useState<Location | null>(null);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<{ en: string; bn: string } | null>(null);
  const [notice, setNotice] = useState<{ en: string; bn: string } | null>(null);
  const [radiusKm, setRadiusKm] = useState(SEARCH_RADII_METRES[0] / 1000);
  const [manualPlace, setManualPlace] = useState('');
  // Offline last search (#477): loaded on open, no location requested.
  const [savedSearch, setSavedSearch] = useState<SavedHospitalSearch | null>(
    () => loadLastHospitalSearch(),
  );
  const [tilesFailed, setTilesFailed] = useState(false);
  const [mapRetryKey, setMapRetryKey] = useState(0);
  const mapCardRef = useRef<HTMLDivElement | null>(null);
  // How the current list was ranked: real OSRM driving routes, or the
  // labelled straight-line fallback when routing was unreachable.
  const [routing, setRouting] = useState<RouteSource>('straight-line');
  const [routingPending, setRoutingPending] = useState(false);
  // Hospital whose route is drawn on the map (defaults to the top result).
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [routePath, setRoutePath] = useState<{
    hospitalId: string;
    points: GeoPoint[];
    source: 'osrm-route' | 'straight-line';
  } | null>(null);
  const [travelMode, setTravelMode] = useState<TravelMode>('driving');
  const [modeRoute, setModeRoute] = useState<{
    hospitalId: string;
    mode: TravelMode;
    route: ModeRoute | null;
  } | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  // Per hospital+mode route cache for this session.
  const modeRouteCacheRef = useRef(new Map<string, ModeRoute | null>());
  const requestIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  // Last successful results for this session only (in memory, never
  // persisted), so a transient refresh failure keeps showing them instead
  // of blanking the screen with an error.
  const searchAreaLabelRef = useRef('');
  const lastGoodRef = useRef<{
    location: Location;
    hospitals: Hospital[];
    radiusKm: number;
    routing: RouteSource;
  } | null>(null);

  // Show the found hospitals immediately (straight-line order), then
  // re-rank by real driving route when OSRM answers. Routing failure
  // keeps the straight-line order, labelled as such — never an error.
  const showRanked = useCallback(
    (
      current: Location,
      found: Hospital[],
      radiusKmValue: number,
      signal: AbortSignal,
      isCurrent: () => boolean,
    ) => {
      const initial = sortHospitals(found);
      setHospitals(initial);
      setRouting('straight-line');
      setSelectedId((previous) =>
        initial.some((h) => h.id === previous) ? previous : (initial[0]?.id ?? null),
      );
      lastGoodRef.current = {
        location: current,
        hospitals: initial,
        radiusKm: radiusKmValue,
        routing: 'straight-line',
      };
      if (initial.length > 0) {
        saveLastHospitalSearch(
          initial,
          radiusKmValue,
          searchAreaLabelRef.current,
        );
        setSavedSearch(loadLastHospitalSearch());
      }
      if (found.length === 0) return;
      setRoutingPending(true);
      void rankHospitalsByRoute(current, found, { signal }).then((ranked) => {
        if (!isCurrent()) return;
        setRoutingPending(false);
        setHospitals(ranked.hospitals);
        setRouting(ranked.routing);
        setSelectedId((previous) =>
          ranked.hospitals.some((h) => h.id === previous)
            ? previous
            : (ranked.hospitals[0]?.id ?? null),
        );
        lastGoodRef.current = {
          location: current,
          hospitals: ranked.hospitals,
          radiusKm: radiusKmValue,
          routing: ranked.routing,
        };
      });
    },
    [],
  );

  // Stop any in-flight search and ignore late results after unmount.
  useEffect(
    () => () => {
      requestIdRef.current += 1;
      abortRef.current?.abort();
    },
    [],
  );

  // Warm connections to the free map/search/routing services so the
  // first tile and search response are not paying DNS+TLS latency.
  useEffect(() => {
    for (const href of [
      'https://tile.openstreetmap.org',
      'https://nominatim.openstreetmap.org',
      'https://router.project-osrm.org',
      'https://routing.openstreetmap.de',
    ]) {
      if (document.head.querySelector(`link[rel="preconnect"][href="${href}"]`)) continue;
      const link = document.createElement('link');
      link.rel = 'preconnect';
      link.href = href;
      document.head.append(link);
    }
  }, []);

  // List -> map: selecting any hospital (card tap or Show route) focuses
  // the map on it with popup + route, and brings the map into view on
  // phones where the list sits below it.
  const selectFromList = useCallback((hospitalId: string) => {
    setSelectedId(hospitalId);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    try {
      mapCardRef.current?.scrollIntoView({
        behavior: reduced ? 'auto' : 'smooth',
        block: 'center',
      });
    } catch {
      // Non-browser/test environments may not implement scrolling.
    }
  }, []);

  const findHospitals = useCallback(() => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const isCurrent = () => requestIdRef.current === requestId;

    setError(null);
    setNotice(null);
    setTilesFailed(false);
    // Keep any previous results on screen while refreshing; they are only
    // replaced by a successful new search.
    const restorePrevious = (message: { en: string; bn: string }) => {
      const previous = lastGoodRef.current;
      if (!previous) return false;
      setLocation(previous.location);
      setHospitals(previous.hospitals);
      setRadiusKm(previous.radiusKm);
      setRouting(previous.routing);
      setSelectedId(previous.hospitals[0]?.id ?? null);
      setStatus('done');
      setNotice(message);
      return true;
    };

    if (!isConsentGranted('location')) {
      setStatus('error');
      setError({
        en: 'Location is off in Settings → Privacy Center, so your location was not requested. Turn it on there, or open a map search below.',
        bn: 'সেটিংস → গোপনীয়তা কেন্দ্রে অবস্থান বন্ধ আছে, তাই আপনার অবস্থান চাওয়া হয়নি। সেখানে চালু করুন, অথবা নিচে মানচিত্র অনুসন্ধান খুলুন।',
      });
      return;
    }
    if (!window.isSecureContext || !navigator.geolocation) {
      setStatus('error');
      setError({
        en: 'Location is not available in this browser. You can still open a map search below.',
        bn: 'এই ব্রাউজারে লোকেশন পাওয়া যাচ্ছে না। আপনি নিচে মানচিত্র অনুসন্ধান খুলতে পারবেন।',
      });
      return;
    }

    const searchFromLocation = (current: Location) => {
        if (!isCurrent()) return;
        searchAreaLabelRef.current = '';
        setLocation(current);
        setStatus('searching');

        void (async () => {
          try {
            let found: Hospital[] = [];
            let foundRadiusKm = SEARCH_RADII_METRES[0] / 1000;
            let anySearchSucceeded = false;
            let lastSearchError: unknown = null;
            for (const [index, radius] of SEARCH_RADII_METRES.entries()) {
              if (index > 0) {
                // Nominatim allows at most one request per second.
                await new Promise((resolve) => window.setTimeout(resolve, 1_100));
                if (!isCurrent()) return;
              }
              try {
                const result = await fetchHospitals(current, radius, controller.signal);
                if (!isCurrent()) return;
                anySearchSucceeded = true;
                // Merge rather than replace: a wider search returns its
                // own top results and must not drop nearer hospitals a
                // smaller search already found.
                found = dedupeHospitals([...found, ...result]);
                foundRadiusKm = radius / 1000;
                setRadiusKm(radius / 1000);
                if (found.length >= MAX_HOSPITALS) break;
              } catch (searchError) {
                if (!isCurrent() || controller.signal.aborted) return;
                lastSearchError = searchError;
                // Partial results beat an error screen: a successful
                // smaller-radius search is never discarded because a
                // larger-radius expansion failed.
                if (found.length > 0) break;
              }
            }
            if (!anySearchSucceeded && found.length === 0) {
              throw lastSearchError instanceof Error
                ? lastSearchError
                : new Error('Hospital search failed.');
            }
            if (!isCurrent()) return;
            showRanked(current, found, foundRadiusKm, controller.signal, isCurrent);
            setStatus('done');
            if (current.accuracy && current.accuracy > 2000) {
              const approxKm = Math.round(current.accuracy / 1000);
              setNotice({
                en: `Your location is approximate (within about ${approxKm} km), which is common on laptops. Distances may be off, so please also check the map search.`,
                bn: `আপনার লোকেশন আনুমানিক (প্রায় ${approxKm} কিমি-এর মধ্যে), ল্যাপটপে এমনটা সাধারণ। দূরত্ব ভুল হতে পারে, তাই মানচিত্র অনুসন্ধানটিও দেখুন।`,
              });
            }

          } catch {
            if (!isCurrent() || controller.signal.aborted) return;
            if (
              restorePrevious({
                en: "Couldn't refresh just now, so these are your previous results. Check your connection and try Refresh location again, or open a map search below.",
                bn: 'এখন আবার খোঁজা যায়নি, তাই এগুলো আপনার আগের ফলাফল। সংযোগ দেখে আবার লোকেশন রিফ্রেশ করুন, অথবা নিচে মানচিত্র অনুসন্ধান খুলুন।',
              })
            ) {
              return;
            }
            setStatus('error');
            setError({
              en: 'Could not load the hospital list right now, so a Google Maps hospital search near you is shown below. You can also try again.',
              bn: 'এখন হাসপাতালের তালিকা লোড করা যায়নি, তাই নিচে আপনার কাছের হাসপাতালের Google Maps অনুসন্ধান দেখানো হচ্ছে। আপনি আবারও চেষ্টা করতে পারেন।',
            });
          }
        })();
    };

    setStatus('locating');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (!isCurrent()) return;
        const firstFix: Location = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        };
        const firstAccuracy = firstFix.accuracy;
        if (!firstAccuracy || firstAccuracy <= 2000) {
          searchFromLocation(firstFix);
          return;
        }
        // Laptops often return a very approximate Wi-Fi/IP fix first. Give
        // the browser one high-accuracy attempt, then use whichever fix is
        // more accurate; a retry failure keeps the original fix.
        navigator.geolocation.getCurrentPosition(
          (retryPosition) => {
            if (!isCurrent()) return;
            const retryFix: Location = {
              latitude: retryPosition.coords.latitude,
              longitude: retryPosition.coords.longitude,
              accuracy: retryPosition.coords.accuracy,
            };
            searchFromLocation(
              retryFix.accuracy && retryFix.accuracy < firstAccuracy
                ? retryFix
                : firstFix,
            );
          },
          () => {
            if (isCurrent()) searchFromLocation(firstFix);
          },
          { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
        );
      },
      (locationError) => {
        if (!isCurrent()) return;
        if (
          restorePrevious({
            en: "Couldn't get your location again, so these are your previous results. Try Refresh location again, or open a map search below.",
            bn: 'আবার আপনার লোকেশন পাওয়া যায়নি, তাই এগুলো আপনার আগের ফলাফল। আবার লোকেশন রিফ্রেশ করুন, অথবা নিচে মানচিত্র অনুসন্ধান খুলুন।',
          })
        ) {
          return;
        }
        setStatus('error');
        setError(
          locationError.code === locationError.PERMISSION_DENIED
            ? {
                en: 'Location access was denied, so nearby hospitals cannot be listed here. Allow location for this site in your browser settings, or open a map search below.',
                bn: 'লোকেশনের অনুমতি দেওয়া হয়নি, তাই এখানে কাছের হাসপাতালের তালিকা দেখানো যাচ্ছে না। ব্রাউজার সেটিংসে এই সাইটের জন্য লোকেশন অনুমতি দিন, অথবা নিচে মানচিত্র অনুসন্ধান খুলুন।',
              }
            : locationError.code === locationError.TIMEOUT
              ? {
                  en: 'Getting your location took too long. Try again, or open a map search below.',
                  bn: 'আপনার লোকেশন পেতে অনেক সময় লেগেছে। আবার চেষ্টা করুন, অথবা নিচে মানচিত্র অনুসন্ধান খুলুন।',
                }
              : {
                  en: 'Your location could not be found. Try again, or open a map search below.',
                  bn: 'আপনার লোকেশন পাওয়া যায়নি। আবার চেষ্টা করুন, অথবা নিচে মানচিত্র অনুসন্ধান খুলুন।',
                },
        );
      },
      // Approximate location is enough to rank hospitals and is faster and
      // more reliable indoors than forcing high accuracy.
      { enableHighAccuracy: false, timeout: 20_000, maximumAge: 60_000 },
    );
  }, [showRanked]);

  // Manual fallback: type a place name or "latitude, longitude". The typed
  // location is used only for this lookup and is never stored.
  const findFromManualPlace = async () => {
    const text = manualPlace.trim();
    if (!text) return;
    setError(null);
    setNotice(null);
    setTilesFailed(false);
    setStatus('searching');
    try {
      let current: Location | null = null;
      const coords = text.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
      if (coords) {
        const latitude = Number(coords[1]);
        const longitude = Number(coords[2]);
        if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
          throw new Error(tr('Those coordinates look out of range. Try "23.8103, 90.4125" or a place name.', 'কোঅর্ডিনেটগুলো সীমার বাইরে মনে হচ্ছে। "23.8103, 90.4125" বা জায়গার নাম দিয়ে চেষ্টা করুন।'));
        }
        current = { latitude, longitude };
      } else {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(text)}`,
          { headers: { Accept: 'application/json' } },
        );
        if (!res.ok) throw new Error(tr('Place search failed. Check your connection and try again.', 'জায়গা খোঁজা যায়নি। সংযোগ দেখে আবার চেষ্টা করুন।'));
        const data = (await res.json()) as { lat?: string; lon?: string }[];
        const first = Array.isArray(data) ? data[0] : undefined;
        if (!first?.lat || !first?.lon) {
          throw new Error(tr('That place was not found. Try a nearby town or city name, or paste coordinates.', 'জায়গাটি পাওয়া যায়নি। কাছের শহর বা নগরের নাম দিয়ে চেষ্টা করুন, অথবা কোঅর্ডিনেট বসান।'));
        }
        current = { latitude: Number(first.lat), longitude: Number(first.lon) };
      }
      searchAreaLabelRef.current = coords ? '' : text;
      setLocation(current);
      const controller = new AbortController();
      let found: Hospital[] = [];
      let foundRadiusKm = SEARCH_RADII_METRES[0] / 1000;
      for (const [index, radius] of SEARCH_RADII_METRES.entries()) {
        if (index > 0) await new Promise((r) => window.setTimeout(r, 1_100));
        try {
          const result = await fetchHospitals(current, radius, controller.signal);
          found = dedupeHospitals([...found, ...result]);
          foundRadiusKm = radius / 1000;
          if (found.length >= MAX_HOSPITALS) break;
        } catch {
          if (found.length > 0) break;
        }
      }
      setRadiusKm(foundRadiusKm);
      showRanked(current, found, foundRadiusKm, controller.signal, () => true);
      setStatus('done');
      setNotice({
        en: 'Showing hospitals near the place you typed. It was used only for this lookup and was not saved.',
        bn: 'আপনার লেখা জায়গার কাছের হাসপাতাল দেখানো হচ্ছে। এটি শুধু এই খোঁজের জন্যই ব্যবহৃত হয়েছে, সংরক্ষিত হয়নি।',
      });
    } catch (e) {
      setStatus('error');
      // Manual-search errors above are already in the chosen language.
      const message =
        e instanceof Error
          ? e.message
          : tr('Could not search from that place. Please try again.', 'ওই জায়গা থেকে খোঁজা যায়নি। আবার চেষ্টা করুন।');
      setError({ en: message, bn: message });
    }
  };

  const loading = status === 'locating' || status === 'searching';

  // Approved directory overrides (#394) win over OSM/built-in phones
  // for matched verified-directory hospitals, provenance shown.
  const directoryOverrides = useDirectoryOverrides();
  const displayHospitals = useMemo(
    () => hospitals.map((h) => applyHospitalOverride(h, directoryOverrides)),
    [hospitals, directoryOverrides],
  );
  const displaySavedHospitals = useMemo(
    () =>
      (savedSearch?.hospitals ?? []).map((h) =>
        applyHospitalOverride(h, directoryOverrides),
      ),
    [savedSearch, directoryOverrides],
  );
  const selectedHospital =
    hospitals.find((h) => h.id === selectedId) ?? hospitals[0] ?? null;
  const selectedLat = selectedHospital?.latitude;
  const selectedLon = selectedHospital?.longitude;
  const selectedHospitalId = selectedHospital?.id;
  const locationLat = location?.latitude;
  const locationLon = location?.longitude;

  // Route line + time for the selected hospital in the chosen travel
  // mode. Driving/bike/walking use OSRM (bike/foot via the
  // OpenStreetMap.de instances with real profiles); transit has no free
  // routing API, so it draws the labelled straight line and links out
  // to Google Maps transit directions — bus times are never invented.
  useEffect(() => {
    if (
      locationLat === undefined ||
      locationLon === undefined ||
      selectedLat === undefined ||
      selectedLon === undefined ||
      !selectedHospitalId
    ) {
      setRoutePath(null);
      setModeRoute(null);
      return;
    }
    const from = { latitude: locationLat, longitude: locationLon };
    const to = { latitude: selectedLat, longitude: selectedLon };
    if (travelMode === 'transit') {
      setRouteLoading(false);
      setModeRoute({ hospitalId: selectedHospitalId, mode: travelMode, route: null });
      setRoutePath({
        hospitalId: selectedHospitalId,
        points: [from, to],
        source: 'straight-line',
      });
      return;
    }
    const cacheKey = `${selectedHospitalId}:${travelMode}:${locationLat},${locationLon}`;
    const cached = modeRouteCacheRef.current.get(cacheKey);
    if (cached !== undefined) {
      setRouteLoading(false);
      setModeRoute({ hospitalId: selectedHospitalId, mode: travelMode, route: cached });
      setRoutePath(
        cached
          ? { hospitalId: selectedHospitalId, points: cached.points, source: 'osrm-route' }
          : { hospitalId: selectedHospitalId, points: [from, to], source: 'straight-line' },
      );
      return;
    }
    const controller = new AbortController();
    setRouteLoading(true);
    void fetchModeRoute(travelMode, from, to, { signal: controller.signal }).then((route) => {
      if (controller.signal.aborted) return;
      // Cache successes only: a transient routing failure must be
      // retryable by re-selecting, not stuck for the whole session.
      if (route) modeRouteCacheRef.current.set(cacheKey, route);
      setRouteLoading(false);
      setModeRoute({ hospitalId: selectedHospitalId, mode: travelMode, route });
      setRoutePath(
        route
          ? { hospitalId: selectedHospitalId, points: route.points, source: 'osrm-route' }
          : { hospitalId: selectedHospitalId, points: [from, to], source: 'straight-line' },
      );
    });
    return () => controller.abort();
  }, [locationLat, locationLon, selectedLat, selectedLon, selectedHospitalId, travelMode]);

  // If the hospital list cannot load (or none are listed) but we know the
  // user's location, a Google Maps hospital search embed still shows a
  // working map instead of a dead error screen.
  // Even without a location (permission denied / timeout, common on
  // laptops), still embed a Google Maps "hospital near me" search so the
  // user gets a working map instead of only an error message. Google
  // resolves "near me" from the browser/network itself.
  const googleMapsEmbedUrl = location
    ? `https://www.google.com/maps?q=${encodeURIComponent(
        `hospital near ${location.latitude},${location.longitude}`,
      )}&output=embed`
    : 'https://www.google.com/maps?q=hospital+near+me&output=embed';
  const showGoogleMapsEmbed =
    status === 'error' ||
    (status === 'done' && (hospitals.length === 0 || tilesFailed));
  const showManualPlaceForm =
    status === 'idle' ||
    status === 'error' ||
    (status === 'done' &&
      (hospitals.length === 0 || (location?.accuracy ?? 0) > 2000));

  return (
    <Screen>
      <PageHeader
        kicker={tr('Emergency support', 'জরুরি সহায়তা')}
        title={tr('Nearby hospitals', 'কাছের হাসপাতাল')}
        sub={tr(
          'Find hospitals near you, ranked by driving route. Your location is only requested when you tap the button below, is sent to the OpenStreetMap search, map-tile and routing services (OSRM and routing.openstreetmap.de) for this lookup (and to Google Maps only if the fallback map is shown or you tap Directions), and is not saved by this app. Only the result list (names, addresses, phone numbers) is saved on this device for offline viewing — never your coordinates — and you can clear it below.',
          'গাড়ির রুট অনুযায়ী সাজানো কাছের হাসপাতাল খুঁজুন। নিচের বোতামে ট্যাপ করলেই কেবল আপনার লোকেশন চাওয়া হয়, এই খোঁজের জন্য তা OpenStreetMap অনুসন্ধান, মানচিত্র-টাইল ও রুটিং সেবায় (OSRM ও routing.openstreetmap.de) পাঠানো হয় (এবং Google Maps-এ কেবল তখনই, যখন বিকল্প মানচিত্র দেখানো হয় বা আপনি দিকনির্দেশে ট্যাপ করেন), আর এই অ্যাপ তা সংরক্ষণ করে না। শুধু ফলাফলের তালিকা (নাম, ঠিকানা, ফোন নম্বর) অফলাইনে দেখার জন্য এই ডিভাইসে সংরক্ষিত হয় — আপনার কোঅর্ডিনেট কখনো নয় — এবং নিচে তা মুছে ফেলতে পারবেন।',
        )}
      />

      <Card className="mb-4 border-rosesoft-300/30">
        <p className="text-sm font-medium text-mist-100">
          {tr('If this is an emergency, call 999 first.', 'এটি জরুরি পরিস্থিতি হলে প্রথমে 999-এ কল করুন।')}
        </p>
        <p className="mt-1 text-sm text-mist-500">
          {tr('This page helps you find nearby care; it does not replace emergency help.', 'এই পৃষ্ঠা কাছের চিকিৎসা খুঁজতে সাহায্য করে; এটি জরুরি সাহায্যের বিকল্প নয়।')}
        </p>
        <a
          className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-glow-300 underline"
          href="tel:999"
        >
          {tr('Call 999 (emergency)', '999-এ কল করুন (জরুরি)')}
        </a>
      </Card>

      {status === 'idle' && (
        <Card className="mb-4">
          <p className="mb-4 text-sm leading-relaxed text-mist-300">
            {tr(
              'Tap below and allow location access, and the nearest hospitals will be listed with distance, phone number where listed, and directions.',
              'নিচে ট্যাপ করে লোকেশনের অনুমতি দিন, তাহলে সবচেয়ে কাছের হাসপাতালগুলো দূরত্ব, তালিকায় থাকলে ফোন নম্বর ও দিকনির্দেশসহ দেখানো হবে।',
            )}
          </p>
          <PrimaryButton onClick={findHospitals}>{tr('Find hospitals near me', 'আমার কাছের হাসপাতাল খুঁজুন')}</PrimaryButton>
          <a
            className="mt-2 flex min-h-11 items-center justify-center rounded-2xl px-4 text-sm font-medium text-glow-300 underline"
            href={MAPS_FALLBACK_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            {tr('Or open a map search instead', 'অথবা বদলে মানচিত্র অনুসন্ধান খুলুন')}
           <NewTabHint /></a>
        </Card>
      )}

      {savedSearch && status !== 'done' && (
        <Card className="mb-4 border-rosesoft-300/30">
          <p role="status" className="text-sm leading-relaxed text-mist-100">
            {tr(
              `Saved results from ${formatDateTime(savedSearch.savedAt, language)}${savedSearch.areaLabel ? ` near ${savedSearch.areaLabel}` : ''} — may be out of date. Distances are from that saved search, not from where you are now. In an emergency, call 999 first.`,
              `সংরক্ষিত ফলাফল ${formatDateTime(savedSearch.savedAt, language)} থেকে${savedSearch.areaLabel ? `, ${savedSearch.areaLabel}-এর কাছে` : ''} — পুরনো হতে পারে। দূরত্বগুলো সেই সংরক্ষিত খোঁজ থেকে, এখন আপনি যেখানে আছেন সেখান থেকে নয়। জরুরি পরিস্থিতিতে প্রথমে 999-এ কল করুন।`,
            )}
          </p>
          <a
            className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-glow-300 underline"
            href="tel:999"
          >
            {tr('Call 999 (emergency)', '999-এ কল করুন (জরুরি)')}
          </a>
          <div className="mt-2 space-y-3">
            {displaySavedHospitals.map((hospital, index) => (
              <div key={hospital.id} className="rounded-2xl border border-night-700/60 p-3.5">
                <h3 className="font-medium text-mist-100">
                  {index + 1}. {hospital.name === 'Hospital (name unavailable)' ? tr('Hospital (name unavailable)', 'হাসপাতাল (নাম পাওয়া যায়নি)') : hospital.name}
                </h3>
                <p className="mt-1 text-xs text-mist-500">
                  {tr(
                    `About ${hospital.distanceKm.toFixed(1)} km away in the saved search`,
                    `সংরক্ষিত খোঁজে প্রায় ${hospital.distanceKm.toFixed(1)} কিমি দূরে ছিল`,
                  )}
                  {hospital.emergency ? tr(' · Emergency department listed', ' · জরুরি বিভাগ তালিকাভুক্ত আছে') : ''}
                  {hospital.tertiary ? tr(' · Tertiary hospital', ' · টারশিয়ারি হাসপাতাল') : ''}
                </p>
                {hospital.address && (
                  <p className="mt-1 text-sm text-mist-500">{hospital.address}</p>
                )}
                {hospital.phone ? (
                  <a
                    className="inline-flex min-h-11 items-center text-sm font-medium text-glow-300 underline"
                    href={telHref(hospital.phone)}
                  >
                    {tr(`Call ${hospital.phone}`, `কল করুন ${hospital.phone}`)}
                  </a>
                ) : (
                  <span className="inline-flex min-h-11 items-center text-xs text-mist-500">
                    {tr('Phone number not listed', 'ফোন নম্বর দেওয়া নেই')}
                  </span>
                )}
                {hospital.phone && hospital.phoneSource === 'directory' && (
                  <p className="text-xs text-mist-500">
                    {tr('Number from official listing', 'অফিসিয়াল তালিকা থেকে নম্বর')}
                    {hospital.phoneOverrideApplied
                      ? tr(
                          ' · updated after human review',
                          ' · মানব পর্যালোচনার পর হালনাগাদ',
                        )
                      : ''}
                    {hospital.phoneVerifiedOn &&
                    isProvenanceStale(hospital.phoneVerifiedOn)
                      ? tr(
                          ' · This listing may be out of date — call 999 if unreachable',
                          ' · এই তালিকা পুরনো হতে পারে — না পেলে 999-এ কল করুন',
                        )
                      : ''}
                    {hospital.phoneVerifiedOn
                      ? tr(` · last verified ${hospital.phoneVerifiedOn}`, ` · সর্বশেষ যাচাই ${hospital.phoneVerifiedOn}`)
                      : ''}
                    {hospital.phoneSourceDetail
                      ? ` · ${tr('Source:', 'উৎস:')} ${hospital.phoneSourceDetail.replace(/^https?:\/\//, '')}`
                      : ''}
                  </p>
                )}
                {hospital.phone && hospital.phoneSource === 'osm' && (
                  <p className="text-xs text-mist-500">
                    {tr(
                      'Number from the OpenStreetMap listing — not verified by us; it may be out of date',
                      'নম্বরটি OpenStreetMap তালিকা থেকে — আমাদের যাচাই করা নয়; পুরনো হতে পারে',
                    )}
                  </p>
                )}
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              clearLastHospitalSearch();
              setSavedSearch(null);
            }}
            className="mt-3 flex min-h-11 items-center justify-center rounded-2xl border border-night-700/60 px-4 text-sm font-medium text-mist-100"
          >
            {tr('Clear saved results', 'সংরক্ষিত ফলাফল মুছে ফেলুন')}
          </button>
        </Card>
      )}

      {loading && hospitals.length === 0 && (
        <Card className="mb-4 overflow-hidden !p-2" aria-hidden="true">
          <div className="relative h-[420px] w-full animate-pulse overflow-hidden rounded-2xl bg-night-800/60 sm:h-[480px] lg:h-[560px]">
            <div className="absolute left-1/2 top-1/2 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-night-700/70">
              <span className="h-3 w-3 rounded-full bg-glow-300" />
            </div>
          </div>
        </Card>
      )}

      {loading && (
        <Card className="mb-4">
          <div role="status" aria-live="polite" className="flex items-center gap-3 text-sm text-mist-300">
            <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-glow-300/30 border-t-glow-300" />
            {status === 'locating'
              ? tr('Finding your location…', 'আপনার লোকেশন খোঁজা হচ্ছে…')
              : tr('Searching for hospitals near you…', 'আপনার কাছের হাসপাতাল খোঁজা হচ্ছে…')}
          </div>
        </Card>
      )}

      {status === 'error' && (
        <Card className="mb-4 border-rosesoft-300/30">
          <p role="alert" className="text-sm leading-relaxed text-mist-100">
            {error ? tr(error.en, error.bn) : ''}
          </p>
          <div className="mt-4 space-y-2">
            <PrimaryButton onClick={findHospitals}>{tr('Try again', 'আবার চেষ্টা করুন')}</PrimaryButton>
            <a
              className="flex min-h-11 items-center justify-center rounded-2xl border border-night-700/60 px-4 text-sm font-medium text-mist-100"
              href={MAPS_FALLBACK_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              {tr('Open map search for hospitals near me', 'আমার কাছের হাসপাতালের জন্য মানচিত্র অনুসন্ধান খুলুন')}
             <NewTabHint /></a>
          </div>
        </Card>
      )}

      {showManualPlaceForm && (
        <Card className="mb-4">
          <h3 className="mb-1 font-display text-lg text-mist-50">
            {status === 'done' ? tr('Location looks off? Type a place', 'লোকেশন ভুল মনে হচ্ছে? জায়গার নাম লিখুন') : tr('No location access? Type a place', 'লোকেশনের অনুমতি নেই? জায়গার নাম লিখুন')}
          </h3>
          <p className="mb-3 text-sm leading-relaxed text-mist-500">
            {tr(
              'Enter a town or city name, or paste coordinates like 23.8103, 90.4125. The typed location is used only for this lookup and is not saved.',
              'শহর বা নগরের নাম লিখুন, অথবা 23.8103, 90.4125-এর মতো কোঅর্ডিনেট বসান। লেখা লোকেশনটি শুধু এই খোঁজের জন্যই ব্যবহৃত হয়, সংরক্ষিত হয় না।',
            )}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={manualPlace}
              onChange={(e) => setManualPlace(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void findFromManualPlace(); }}
              placeholder={tr('Place name or latitude, longitude', 'জায়গার নাম বা অক্ষাংশ, দ্রাঘিমাংশ')}
              aria-label={tr('Place name or coordinates', 'জায়গার নাম বা কোঅর্ডিনেট')}
              className="min-h-11 min-w-0 flex-1 rounded-2xl border border-night-700/60 bg-night-900/60 px-4 text-sm text-mist-100"
            />
            <PrimaryButton
              onClick={() => void findFromManualPlace()}
              disabled={!manualPlace.trim()}
              className="sm:w-auto sm:shrink-0 sm:px-6"
            >
              {tr('Search hospitals there', 'সেখানে হাসপাতাল খুঁজুন')}
            </PrimaryButton>
          </div>
        </Card>
      )}

      {tilesFailed && hospitals.length > 0 && (
        <Card className="mb-4 border-rosesoft-300/30">
          <p role="alert" className="text-sm leading-relaxed text-mist-100">
            {tr(
              'The interactive map could not load its tiles. Your hospital list below still works — or retry the map.',
              'ইন্টারঅ্যাক্টিভ মানচিত্রের টাইল লোড করা যায়নি। নিচের হাসপাতালের তালিকা ঠিকই কাজ করছে — অথবা মানচিত্র আবার চেষ্টা করুন।',
            )}
          </p>
          <button
            type="button"
            onClick={() => {
              setTilesFailed(false);
              setMapRetryKey((k) => k + 1);
            }}
            className="mt-3 flex min-h-11 items-center justify-center rounded-2xl border border-night-700/60 px-4 text-sm font-medium text-mist-100"
          >
            {tr('Retry interactive map', 'ইন্টারঅ্যাক্টিভ মানচিত্র আবার চেষ্টা করুন')}
          </button>
        </Card>
      )}

      {showGoogleMapsEmbed && (
        <Card className="mb-4 overflow-hidden !p-2">
          <iframe
            title={tr('Google Maps search for hospitals near you', 'আপনার কাছের হাসপাতালের জন্য Google Maps অনুসন্ধান')}
            src={googleMapsEmbedUrl}
            className="block h-96 w-full rounded-2xl border-0"
            loading="eager"
            referrerPolicy="strict-origin-when-cross-origin"
          />
          <p className="px-2 pt-3 text-xs leading-relaxed text-mist-500">
            {location
              ? tr('Google Maps hospital search near your location. Your location was sent to Google for this map only and is not saved by this app.', 'আপনার লোকেশনের কাছের হাসপাতালের Google Maps অনুসন্ধান। আপনার লোকেশন শুধু এই মানচিত্রের জন্য Google-এ পাঠানো হয়েছে, এই অ্যাপ তা সংরক্ষণ করে না।')
              : tr('Google Maps hospital search. Allow location access above for hospitals ranked by distance from you.', 'হাসপাতালের Google Maps অনুসন্ধান। আপনার থেকে দূরত্ব অনুযায়ী সাজানো হাসপাতালের জন্য উপরে লোকেশনের অনুমতি দিন।')}
          </p>
        </Card>
      )}

      {location && !tilesFailed && status !== 'idle' && status !== 'error' && !(status === 'done' && hospitals.length === 0) && (
        <Card className="mb-4 overflow-hidden !p-2">
          <div
            role="group"
            aria-label={tr('Travel mode', 'যাতায়াতের মাধ্যম')}
            className="flex flex-wrap gap-2 px-2 pb-2 pt-1"
          >
            {TRAVEL_MODES.map(({ mode, en, bn, path }) => (
              <button
                key={mode}
                type="button"
                aria-pressed={travelMode === mode}
                onClick={() => setTravelMode(mode)}
                className={`flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-medium ${
                  travelMode === mode
                    ? 'border-glow-300 bg-glow-300/15 text-mist-50'
                    : 'border-night-700/60 text-mist-300'
                }`}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d={path} />
                </svg>
                {tr(en, bn)}
              </button>
            ))}
            {routeLoading && (
              <span role="status" className="flex min-h-11 items-center gap-2 text-xs text-mist-500">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-glow-300/30 border-t-glow-300" />
                {tr('Finding route…', 'রুট খোঁজা হচ্ছে…')}
              </span>
            )}
          </div>
          <div ref={mapCardRef}>
          <HospitalMap
            key={mapRetryKey}
            location={location}
            hospitals={displayHospitals}
            selectedId={selectedHospital?.id ?? null}
            routePath={routePath}
            travelMode={travelMode}
            distanceLabel={(hospital) =>
              hospital.id === selectedHospital?.id &&
              modeRoute?.hospitalId === hospital.id &&
              modeRoute.mode === travelMode
                ? formatModeRoute(travelMode, modeRoute.route, hospital, tr)
                : formatDrive(hospital, tr)
            }
            onSelect={setSelectedId}
            onUnavailable={() => setTilesFailed(true)}
          />
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-2 px-2 pt-3 text-xs text-mist-500">
            <span className="inline-flex items-center gap-2">
              <span className="h-3 w-3 rounded-full bg-[var(--map-user-accent)]" />
              {tr('Your location', 'আপনার লোকেশন')}
              {location.accuracy
                ? tr(` (approx. within ${Math.round(location.accuracy)} m)`, ` (প্রায় ${Math.round(location.accuracy)} মি.-এর মধ্যে)`)
                : ''}
            </span>
            {hospitals.length > 0 && (
              <span className="inline-flex items-center gap-2">
                <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-[var(--map-marker-border)] bg-[var(--map-marker-bg)] text-[10px] font-bold text-[var(--map-marker-fg)] shadow">
                  1
                </span>
                {tr('Hospital, numbered as in the list', 'হাসপাতাল, তালিকার মতোই নম্বর দেওয়া')}
              </span>
            )}
          </div>
          {routePath && selectedHospital && (
            <p className="px-2 pt-2 text-xs text-mist-500" role="status">
              {routePath.source === 'osrm-route' && modeRoute?.route
                ? tr(
                    `Blue line: ${modeLabel(travelMode, tr).toLowerCase()} route to ${selectedHospital.name} — ${formatModeRoute(travelMode, modeRoute.route, selectedHospital, tr)}. Tap “Show route” on another hospital to change it.`,
                    `নীল রেখা: ${selectedHospital.name}-এ যাওয়ার রুট — ${formatModeRoute(travelMode, modeRoute.route, selectedHospital, tr)}। বদলাতে অন্য হাসপাতালে “রুট দেখুন”-এ ট্যাপ করুন।`,
                  )
                : travelMode === 'transit'
                  ? tr(
                      `Grey line: straight line to ${selectedHospital.name}. Bus times are in Google Maps — tap Directions.`,
                      `ধূসর রেখা: ${selectedHospital.name} পর্যন্ত সরলরেখা। বাসের সময় Google Maps-এ — দিকনির্দেশে ট্যাপ করুন।`,
                    )
                  : tr(
                      `Grey line: straight line to ${selectedHospital.name} (${modeLabel(travelMode, tr).toLowerCase()} route unavailable).`,
                      `ধূসর রেখা: ${selectedHospital.name} পর্যন্ত সরলরেখা (রুট পাওয়া যায়নি)।`,
                    )}
            </p>
          )}
          <p className="px-2 pt-2 text-xs text-mist-500">
            {tr(
              'Routing by OSRM · Tap a numbered marker, or “Show route” in the list, to see its route. Drag to move the map; pinch or scroll to zoom.',
              'রুটিং OSRM দিয়ে · রুট দেখতে নম্বর দেওয়া মার্কারে, বা তালিকায় “রুট দেখুন”-এ ট্যাপ করুন। মানচিত্র সরাতে টানুন; জুম করতে পিঞ্চ বা স্ক্রল করুন।',
            )}
          </p>
        </Card>
      )}

      {status === 'done' && notice && (
        <Card className="mb-4 border-rosesoft-300/30">
          <p role="status" className="text-sm leading-relaxed text-mist-100">
            {tr(notice.en, notice.bn)}
          </p>
          <a
            className="mt-2 flex min-h-11 items-center justify-center rounded-2xl border border-night-700/60 px-4 text-sm font-medium text-mist-100"
            href={MAPS_FALLBACK_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            {tr('Open map search for hospitals near me', 'আমার কাছের হাসপাতালের জন্য মানচিত্র অনুসন্ধান খুলুন')}
           <NewTabHint /></a>
        </Card>
      )}

      {status === 'done' && (
        <section aria-labelledby="hospital-results-title">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2
              id="hospital-results-title"
              className="flex items-center gap-2 font-display text-xl text-mist-50"
            >
              <IconGround className="h-5 w-5 text-glow-300" />
              {tr('Nearest hospitals', 'সবচেয়ে কাছের হাসপাতাল')}
            </h2>
            <button
              type="button"
              onClick={findHospitals}
              className="min-h-11 rounded-full border border-night-700/60 px-4 text-sm font-medium text-mist-100"
            >
              {tr('Refresh location', 'লোকেশন রিফ্রেশ করুন')}
            </button>
          </div>

          {hospitals.length > 0 && (
            <p className="mb-3 text-xs leading-relaxed text-mist-500" role="status">
              {routingPending
                ? tr(
                    'Checking driving routes… the order may change in a moment.',
                    'গাড়ির রুট যাচাই করা হচ্ছে… ক্রমটি কিছুক্ষণে বদলাতে পারে।',
                  )
                : routing === 'osrm-driving'
                  ? tr(
                      'Sorted by estimated driving time (OSRM road routes, no live traffic). A hospital with a listed emergency department, or a tertiary/specialized hospital, gets up to 5 minutes of credit, so it can rank ahead of one only slightly closer — never ahead of one much closer. No ratings are used.',
                      'আনুমানিক গাড়ির সময় অনুযায়ী সাজানো (OSRM সড়ক রুট, সরাসরি যানজট ছাড়া)। তালিকাভুক্ত জরুরি বিভাগ থাকলে, বা টারশিয়ারি/বিশেষায়িত হাসপাতাল হলে সর্বোচ্চ ৫ মিনিট ছাড় পায়, তাই সামান্য কাছের হাসপাতালের আগে আসতে পারে — অনেক কাছের হাসপাতালের আগে কখনো নয়। কোনো রেটিং ব্যবহার করা হয়নি।',
                    )
                  : tr(
                      'Driving routes are unavailable right now, so this list is sorted by straight-line distance. A hospital with a listed emergency department, or a tertiary/specialized hospital, gets a small credit. No ratings are used.',
                      'এখন গাড়ির রুট পাওয়া যাচ্ছে না, তাই এই তালিকা সরলরেখার দূরত্ব অনুযায়ী সাজানো। তালিকাভুক্ত জরুরি বিভাগ থাকলে, বা টারশিয়ারি/বিশেষায়িত হাসপাতাল হলে সামান্য ছাড় পায়। কোনো রেটিং ব্যবহার করা হয়নি।',
                    )}
            </p>
          )}

          {hospitals.length === 0 ? (
            <Card>
              <p className="text-sm leading-relaxed text-mist-300">
                {tr(
                  `No hospitals were found within ${radiusKm} km in OpenStreetMap listings. Listings can be incomplete, so please also try a map search. If this is an emergency, contact your local emergency service.`,
                  `OpenStreetMap তালিকায় ${radiusKm} কিমি-এর মধ্যে কোনো হাসপাতাল পাওয়া যায়নি। তালিকা অসম্পূর্ণ হতে পারে, তাই মানচিত্র অনুসন্ধানও করে দেখুন। এটি জরুরি পরিস্থিতি হলে আপনার স্থানীয় জরুরি সেবায় যোগাযোগ করুন।`,
                )}
              </p>
              <a
                className="mt-3 flex min-h-11 items-center justify-center rounded-2xl border border-night-700/60 px-4 text-sm font-medium text-mist-100"
                href={MAPS_FALLBACK_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                {tr('Open map search for hospitals near me', 'আমার কাছের হাসপাতালের জন্য মানচিত্র অনুসন্ধান খুলুন')}
               <NewTabHint /></a>
            </Card>
          ) : (
            <div className="space-y-3">
              {displayHospitals.map((hospital, index) => (
                <div
                  key={hospital.id}
                  id={`hospital-card-${hospital.id}`}
                  data-selected={hospital.id === selectedHospital?.id || undefined}
                  onClick={() => selectFromList(hospital.id)}
                >
                <Card
                  className={`flex cursor-pointer items-start gap-3 ${hospital.id === selectedHospital?.id ? 'border-glow-300/70 ring-2 ring-glow-300/40' : ''}`}
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-rosesoft-300/15 font-semibold text-rosesoft-300">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-medium text-mist-100">{hospital.name === 'Hospital (name unavailable)' ? tr('Hospital (name unavailable)', 'হাসপাতাল (নাম পাওয়া যায়নি)') : hospital.name}</h3>
                    <p className="mt-1 text-xs text-mist-500">
                      {hospital.id === selectedHospital?.id &&
                      modeRoute?.hospitalId === hospital.id &&
                      modeRoute.mode === travelMode
                        ? formatModeRoute(travelMode, modeRoute.route, hospital, tr)
                        : formatDrive(hospital, tr)}
                      {hospital.emergency ? tr(' · Emergency department listed', ' · জরুরি বিভাগ তালিকাভুক্ত আছে') : ''}
                      {hospital.tertiary ? tr(' · Tertiary hospital', ' · টারশিয়ারি হাসপাতাল') : ''}
                      {!hospital.tertiary && hospital.specialized
                        ? tr(' · Specialized hospital', ' · বিশেষায়িত হাসপাতাল')
                        : ''}
                    </p>
                    {hospital.address && (
                      <p className="mt-1 text-sm text-mist-500">{hospital.address}</p>
                    )}
                    <div className="mt-1 flex flex-wrap gap-x-4">
                      {hospital.phone ? (
                        <a
                          className="inline-flex min-h-11 items-center text-sm font-medium text-glow-300 underline"
                          href={telHref(hospital.phone)}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {tr(`Call ${hospital.phone}`, `কল করুন ${hospital.phone}`)}
                        </a>
                      ) : (
                        <span className="inline-flex min-h-11 items-center text-xs text-mist-500">
                          {tr('Phone number not listed', 'ফোন নম্বর দেওয়া নেই')}
                        </span>
                      )}
                      {hospital.phone && hospital.phoneSource === 'directory' && (
                        <span className="inline-flex min-h-11 flex-wrap items-center gap-x-1.5 text-xs text-mist-500">
                          <span>
                            {tr(
                              'Number from official listing',
                              'অফিসিয়াল তালিকা থেকে নম্বর',
                            )}
                            {hospital.phoneOverrideApplied &&
                              tr(
                                ' · updated after human review',
                                ' · মানব পর্যালোচনার পর হালনাগাদ',
                              )}
                            {hospital.phoneVerifiedOn
                              ? tr(
                                  ` · last verified ${hospital.phoneVerifiedOn}`,
                                  ` · সর্বশেষ যাচাই ${hospital.phoneVerifiedOn}`,
                                )
                              : ''}
                            {' · '}
                            {tr('Source:', 'উৎস:')}
                          </span>
                          {hospital.phoneSourceDetail?.startsWith('http') ? (
                            <a
                              href={hospital.phoneSourceDetail}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="underline"
                            >
                              {hospital.phoneSourceDetail.replace(
                                /^https?:\/\//,
                                '',
                              )}
                             <NewTabHint /></a>
                          ) : (
                            <span>{hospital.phoneSourceDetail}</span>
                          )}
                          {hospital.phoneVerifiedOn &&
                            isProvenanceStale(hospital.phoneVerifiedOn) && (
                              <span className="text-rosesoft-300">
                                {tr(
                                  ' · This listing may be out of date — call 999 if unreachable',
                                  ' · এই তালিকা পুরনো হতে পারে — না পেলে 999-এ কল করুন',
                                )}
                              </span>
                            )}
                        </span>
                      )}
                      {hospital.phone && hospital.phoneSource === 'osm' && (
                        <span className="inline-flex min-h-11 items-center text-xs text-mist-500">
                          {tr(
                            'Number from the OpenStreetMap listing — not verified by us; it may be out of date',
                            'নম্বরটি OpenStreetMap তালিকা থেকে — আমাদের যাচাই করা নয়; পুরনো হতে পারে',
                          )}
                        </span>
                      )}
                      <button
                        type="button"
                        aria-pressed={hospital.id === selectedHospital?.id}
                        onClick={(e) => { e.stopPropagation(); selectFromList(hospital.id); }}
                        className="inline-flex min-h-11 items-center text-sm font-medium text-glow-300 underline"
                      >
                        {hospital.id === selectedHospital?.id
                          ? tr('Route shown on map', 'মানচিত্রে রুট দেখানো হচ্ছে')
                          : tr('Show route', 'রুট দেখুন')}
                      </button>
                      {location && (
                        <a
                          className="inline-flex min-h-11 items-center text-sm font-medium text-glow-300 underline"
                          href={googleMapsDirectionsUrl(location, hospital, travelMode)}
                          onClick={(e) => e.stopPropagation()}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {tr('Directions', 'দিকনির্দেশ')} <NewTabHint />
                        </a>
                      )}
                      <a
                        className="inline-flex min-h-11 items-center text-sm text-glow-300 underline"
                        href={`https://www.google.com/maps/search/?api=1&query=${hospital.latitude}%2C${hospital.longitude}`}
                        onClick={(e) => e.stopPropagation()}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {tr('Open map', 'মানচিত্র খুলুন')} <NewTabHint />
                      </a>
                      <CopyHospitalButton
                        text={hospitalCopyText(
                          hospital,
                          hospital.id === selectedHospital?.id &&
                            modeRoute?.hospitalId === hospital.id &&
                            modeRoute.mode === travelMode
                            ? formatModeRoute(
                                travelMode,
                                modeRoute.route,
                                hospital,
                                tr,
                              )
                            : formatDrive(hospital, tr),
                          tr,
                        )}
                      />
                    </div>
                  </div>
                </Card>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <p className="mt-4 text-xs leading-relaxed text-mist-500">
        {tr(
          'Hospital listings come from OpenStreetMap and may be incomplete or out of date; a few well-known hospitals have a phone number added from their official listing where OpenStreetMap has none. Driving times are estimates from the OSRM routing service and do not include live traffic. For a medical emergency, contact your local emergency number.',
          'হাসপাতালের তালিকা OpenStreetMap থেকে আসে এবং অসম্পূর্ণ বা পুরনো হতে পারে; কয়েকটি পরিচিত হাসপাতালের ক্ষেত্রে OpenStreetMap-এ নম্বর না থাকলে অফিসিয়াল তালিকা থেকে ফোন নম্বর যোগ করা হয়েছে। গাড়ির সময় OSRM রুটিং সেবার আনুমানিক হিসাব, এতে সরাসরি যানজটের তথ্য নেই। চিকিৎসা-সংক্রান্ত জরুরি পরিস্থিতিতে আপনার স্থানীয় জরুরি নম্বরে যোগাযোগ করুন।',
        )}
      </p>
      {/* Extra clearance so the floating Need help button cannot cover the
          last card or link at the bottom of this screen. */}
      <div aria-hidden="true" className="h-16" />
    </Screen>
  );
}
