import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Card, PageHeader, PrimaryButton, Screen } from './ui';
import { IconGround } from './icons';

interface Location {
  latitude: number;
  longitude: number;
  accuracy?: number;
}

interface Hospital {
  id: string;
  name: string;
  phone?: string;
  address?: string;
  emergency?: boolean;
  latitude: number;
  longitude: number;
  distanceKm: number;
}

interface NominatimPlace {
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

type Status = 'idle' | 'locating' | 'searching' | 'done' | 'error';

const TILE_SIZE = 256;
const MAP_WIDTH = TILE_SIZE * 3;
const MAP_HEIGHT = TILE_SIZE * 2;
// Start small and cheap: in a city the nearest hospitals are within a few
// kilometres, and a 5 km query is far lighter on the search service than
// 20 km. Expand only when too few hospitals were found.
const SEARCH_RADII_METRES = [5_000, 20_000, 50_000];
const MAX_RESULTS = 6;
// Hospital search uses Nominatim (OpenStreetMap's geocoder), not Overpass.
// Verified 2026-12-08 from Dhaka coordinates: the public Overpass instances
// timed out / closed the connection on this app's 5 km query, while
// Nominatim answered in ~1-2 s with CORS `Access-Control-Allow-Origin: *`,
// so it works directly from the browser. Respect its usage policy: one
// request at a time, at most one per second (the expansion loop below
// waits between radii), results only for this lookup, nothing stored.
const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
const MAPS_FALLBACK_URL = 'https://www.google.com/maps/search/hospital+near+me/';

function worldPoint({ latitude, longitude }: Location, zoom: number) {
  const scale = TILE_SIZE * 2 ** zoom;
  const mapLatitude = Math.max(-85.0511, Math.min(85.0511, latitude));
  const sinLatitude = Math.sin((mapLatitude * Math.PI) / 180);
  return {
    x: ((longitude + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sinLatitude) / (1 - sinLatitude)) / (4 * Math.PI)) * scale,
  };
}

function distanceKm(a: Location, b: Location) {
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

function formatDistance(km: number) {
  if (km < 1) return `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m away`;
  return `${km.toFixed(1)} km away`;
}

function cleanPhone(raw?: string) {
  if (!raw) return undefined;
  // OSM phone tags sometimes list several numbers separated by ';'.
  const first = raw.split(';')[0]?.trim();
  if (!first) return undefined;
  const dialable = first.replace(/[^\d+]/g, '');
  return dialable.replace(/\D/g, '').length >= 6 ? first : undefined;
}

function hospitalAddress(place: NominatimPlace) {
  const address = place.address ?? {};
  const parts = [
    [address.house_number, address.road].filter(Boolean).join(' '),
    address.suburb || address.neighbourhood || address.city_district,
    address.city || address.town || address.village,
  ].filter(Boolean);
  if (parts.length) return parts.join(', ');
  // Fall back to the middle of the display name (skip the hospital name
  // itself and the trailing country/postcode parts).
  const displayParts = (place.display_name ?? '').split(',').map((part) => part.trim());
  return displayParts.length > 2 ? displayParts.slice(1, 4).join(', ') : undefined;
}

function dedupeHospitals(hospitals: Hospital[]): Hospital[] {
  const sorted = [...hospitals].sort((a, b) => a.distanceKm - b.distanceKm);
  // The same hospital is often mapped as a node, a building outline, and a
  // relation; without this the nearest list can repeat one hospital.
  const unique: Hospital[] = [];
  for (const hospital of sorted) {
    const duplicate = unique.some(
      (kept) =>
        distanceKm(kept, hospital) < 0.15 &&
        (kept.name.toLowerCase() === hospital.name.toLowerCase() ||
          hospital.name === 'Hospital (name unavailable)'),
    );
    if (!duplicate) unique.push(hospital);
    if (unique.length >= MAX_RESULTS) break;
  }
  return unique;
}

function toHospitals(
  places: NominatimPlace[],
  current: Location,
  radiusMetres: number,
): Hospital[] {
  const hospitals = places
    // A free-text "hospital" search can also return buildings or clinics
    // whose name merely contains the word; keep actual hospitals only.
    .filter((place) => place.type === 'hospital')
    .map((place): Hospital | null => {
      const latitude = Number(place.lat);
      const longitude = Number(place.lon);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
      const distance = distanceKm(current, { latitude, longitude });
      // The viewbox is a square, so its corners reach beyond the radius.
      if (distance * 1000 > radiusMetres) return null;
      const extratags = place.extratags ?? {};
      const rawPhone =
        extratags.phone || extratags['contact:phone'] || extratags['emergency:phone'];
      return {
        id: `${place.osm_type ?? 'place'}-${place.osm_id ?? place.place_id}`,
        name:
          place.name ||
          place.display_name?.split(',')[0]?.trim() ||
          'Hospital (name unavailable)',
        phone: cleanPhone(rawPhone),
        address: hospitalAddress(place),
        emergency: extratags.emergency === 'yes',
        latitude,
        longitude,
        distanceKm: distance,
      };
    })
    .filter((hospital): hospital is Hospital => hospital !== null);
  return dedupeHospitals(hospitals);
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
  const [location, setLocation] = useState<Location | null>(null);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [radiusKm, setRadiusKm] = useState(SEARCH_RADII_METRES[0] / 1000);
  const requestIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  // Last successful results for this session only (in memory, never
  // persisted), so a transient refresh failure keeps showing them instead
  // of blanking the screen with an error.
  const lastGoodRef = useRef<{
    location: Location;
    hospitals: Hospital[];
    radiusKm: number;
  } | null>(null);

  // Stop any in-flight search and ignore late results after unmount.
  useEffect(
    () => () => {
      requestIdRef.current += 1;
      abortRef.current?.abort();
    },
    [],
  );

  const findHospitals = useCallback(() => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const isCurrent = () => requestIdRef.current === requestId;

    setError('');
    setNotice('');
    // Keep any previous results on screen while refreshing; they are only
    // replaced by a successful new search.
    const restorePrevious = (message: string) => {
      const previous = lastGoodRef.current;
      if (!previous) return false;
      setLocation(previous.location);
      setHospitals(previous.hospitals);
      setRadiusKm(previous.radiusKm);
      setStatus('done');
      setNotice(message);
      return true;
    };

    if (!window.isSecureContext || !navigator.geolocation) {
      setStatus('error');
      setError(
        'Location is not available in this browser. You can still open a map search below.',
      );
      return;
    }

    setStatus('locating');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (!isCurrent()) return;
        const current: Location = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        };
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
                if (found.length >= MAX_RESULTS) break;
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
            setHospitals(found);
            setStatus('done');
            lastGoodRef.current = {
              location: current,
              hospitals: found,
              radiusKm: foundRadiusKm,
            };
          } catch {
            if (!isCurrent() || controller.signal.aborted) return;
            if (
              restorePrevious(
                "Couldn't refresh just now, so these are your previous results. Check your connection and try Refresh location again, or open a map search below.",
              )
            ) {
              return;
            }
            setStatus('error');
            setError(
              'Could not load the hospital list right now, so a Google Maps hospital search near you is shown below. You can also try again.',
            );
          }
        })();
      },
      (locationError) => {
        if (!isCurrent()) return;
        if (
          restorePrevious(
            "Couldn't get your location again, so these are your previous results. Try Refresh location again, or open a map search below.",
          )
        ) {
          return;
        }
        setStatus('error');
        setError(
          locationError.code === locationError.PERMISSION_DENIED
            ? 'Location access was denied, so nearby hospitals cannot be listed here. Allow location for this site in your browser settings, or open a map search below.'
            : locationError.code === locationError.TIMEOUT
              ? 'Getting your location took too long. Try again, or open a map search below.'
              : 'Your location could not be found. Try again, or open a map search below.',
        );
      },
      // Approximate location is enough to rank hospitals and is faster and
      // more reliable indoors than forcing high accuracy.
      { enableHighAccuracy: false, timeout: 12_000, maximumAge: 60_000 },
    );
  }, []);

  const loading = status === 'locating' || status === 'searching';

  // If the hospital list cannot load (or none are listed) but we know the
  // user's location, a Google Maps hospital search embed still shows a
  // working map instead of a dead error screen.
  const googleMapsEmbedUrl = location
    ? `https://maps.google.com/maps?q=${encodeURIComponent(
        `hospital near ${location.latitude},${location.longitude}`,
      )}&output=embed`
    : null;
  const showGoogleMapsEmbed =
    googleMapsEmbedUrl !== null &&
    (status === 'error' || (status === 'done' && hospitals.length === 0));

  // Fit the map to the user plus every listed hospital. A fixed zoom 14
  // only covers a few kilometres, so most markers used to fall off the map.
  const mapView = useMemo(() => {
    if (!location) return null;
    const points = [location, ...hospitals];
    let zoom = 9;
    for (let candidate = 15; candidate >= 9; candidate -= 1) {
      const projected = points.map((point) => worldPoint(point, candidate));
      const xs = projected.map((point) => point.x);
      const ys = projected.map((point) => point.y);
      if (
        Math.max(...xs) - Math.min(...xs) <= MAP_WIDTH - 96 &&
        Math.max(...ys) - Math.min(...ys) <= MAP_HEIGHT - 96
      ) {
        zoom = candidate;
        break;
      }
    }
    const projected = points.map((point) => worldPoint(point, zoom));
    const xs = projected.map((point) => point.x);
    const ys = projected.map((point) => point.y);
    const center = {
      x: (Math.min(...xs) + Math.max(...xs)) / 2,
      y: (Math.min(...ys) + Math.max(...ys)) / 2,
    };
    const maxTile = 2 ** zoom;
    const firstTileX = Math.floor((center.x - MAP_WIDTH / 2) / TILE_SIZE);
    const lastTileX = Math.floor((center.x + MAP_WIDTH / 2 - 1) / TILE_SIZE);
    const firstTileY = Math.max(0, Math.floor((center.y - MAP_HEIGHT / 2) / TILE_SIZE));
    const lastTileY = Math.min(
      maxTile - 1,
      Math.floor((center.y + MAP_HEIGHT / 2 - 1) / TILE_SIZE),
    );
    const tiles = [];
    for (let tileY = firstTileY; tileY <= lastTileY; tileY += 1) {
      for (let tileX = firstTileX; tileX <= lastTileX; tileX += 1) {
        const wrappedX = ((tileX % maxTile) + maxTile) % maxTile;
        tiles.push({
          key: `${tileX}-${tileY}`,
          x: tileX * TILE_SIZE - center.x + MAP_WIDTH / 2,
          y: tileY * TILE_SIZE - center.y + MAP_HEIGHT / 2,
          url: `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${tileY}.png`,
        });
      }
    }
    const toSvg = (point: Location) => {
      const projectedPoint = worldPoint(point, zoom);
      return {
        x: projectedPoint.x - center.x + MAP_WIDTH / 2,
        y: projectedPoint.y - center.y + MAP_HEIGHT / 2,
      };
    };
    return { zoom, tiles, toSvg };
  }, [location, hospitals]);

  return (
    <Screen>
      <PageHeader
        kicker="Emergency support"
        title="Nearby hospitals"
        sub="Find hospitals near you. Your location is only requested when you tap the button below, is sent to the OpenStreetMap search service for this lookup (and to Google Maps only if the fallback map is shown or you tap Directions), and is not saved by this app."
      />

      <Card className="mb-4 border-rosesoft-300/30">
        <p className="text-sm font-medium text-mist-100">
          If this is an emergency, call your local emergency services first.
        </p>
        <p className="mt-1 text-sm text-mist-500">
          This page helps you find nearby care; it does not replace emergency help.
        </p>
      </Card>

      {status === 'idle' && (
        <Card className="mb-4">
          <p className="mb-4 text-sm leading-relaxed text-mist-300">
            Tap below and allow location access, and the nearest hospitals will be listed
            with distance, phone number where listed, and directions.
          </p>
          <PrimaryButton onClick={findHospitals}>Find hospitals near me</PrimaryButton>
          <a
            className="mt-2 flex min-h-11 items-center justify-center rounded-2xl px-4 text-sm font-medium text-glow-300 underline"
            href={MAPS_FALLBACK_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            Or open a map search instead
          </a>
        </Card>
      )}

      {loading && (
        <Card className="mb-4">
          <div role="status" aria-live="polite" className="flex items-center gap-3 text-sm text-mist-300">
            <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-glow-300/30 border-t-glow-300" />
            {status === 'locating'
              ? 'Finding your location…'
              : 'Searching for hospitals near you…'}
          </div>
        </Card>
      )}

      {status === 'error' && (
        <Card className="mb-4 border-rosesoft-300/30">
          <p role="alert" className="text-sm leading-relaxed text-mist-100">
            {error}
          </p>
          <div className="mt-4 space-y-2">
            <PrimaryButton onClick={findHospitals}>Try again</PrimaryButton>
            <a
              className="flex min-h-11 items-center justify-center rounded-2xl border border-white/10 px-4 text-sm font-medium text-mist-100"
              href={MAPS_FALLBACK_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open map search for hospitals near me
            </a>
          </div>
        </Card>
      )}

      {showGoogleMapsEmbed && (
        <Card className="mb-4 overflow-hidden !p-2">
          <iframe
            title="Google Maps search for hospitals near you"
            src={googleMapsEmbedUrl}
            className="block h-96 w-full rounded-2xl border-0"
            loading="lazy"
          />
          <p className="px-2 pt-3 text-xs leading-relaxed text-mist-500">
            Google Maps hospital search near your location. Your location was sent to
            Google for this map only and is not saved by this app.
          </p>
        </Card>
      )}

      {location && mapView && status !== 'idle' && status !== 'error' && !(status === 'done' && hospitals.length === 0) && (
        <Card className="mb-4 overflow-hidden !p-2">
          <div className="relative">
          <svg
            viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
            className="block w-full rounded-2xl bg-night-900"
            role="img"
            aria-label={`Map showing your location and ${hospitals.length} nearby hospitals`}
          >
            <title>Your location and nearby hospitals</title>
            {mapView.tiles.map((tile) => (
              <image
                key={tile.key}
                href={tile.url}
                x={tile.x}
                y={tile.y}
                width={TILE_SIZE}
                height={TILE_SIZE}
              />
            ))}
          </svg>
          {/* Markers are HTML overlays, not SVG shapes: the SVG viewBox is
              768 units wide, so SVG marker text shrank to a few pixels on
              phones and the numbers were unreadable (and easily confused
              with the red hospital crosses baked into the map tiles).
              Fixed-size badges keep the list number readable at any width. */}
          {hospitals.map((hospital, index) => {
            const { x, y } = mapView.toSvg(hospital);
            return (
              <span
                key={hospital.id}
                aria-hidden="true"
                title={hospital.name}
                className="absolute grid h-8 w-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-[3px] border-white bg-[#9f3948] text-sm font-bold text-white shadow-md"
                style={{
                  left: `${(x / MAP_WIDTH) * 100}%`,
                  top: `${(y / MAP_HEIGHT) * 100}%`,
                }}
              >
                {index + 1}
              </span>
            );
          })}
          {(() => {
            const { x, y } = mapView.toSvg(location);
            return (
              <span
                aria-hidden="true"
                className="absolute grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-[3px] border-white bg-[#1976d2] shadow-md"
                style={{
                  left: `${(x / MAP_WIDTH) * 100}%`,
                  top: `${(y / MAP_HEIGHT) * 100}%`,
                }}
              >
                <span className="h-2 w-2 rounded-full bg-white" />
              </span>
            );
          })()}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-2 px-2 pt-3 text-xs text-mist-500">
            <span className="inline-flex items-center gap-2">
              <span className="h-3 w-3 rounded-full bg-blue-600" />
              Your location
              {location.accuracy
                ? ` (approx. within ${Math.round(location.accuracy)} m)`
                : ''}
            </span>
            {hospitals.length > 0 && (
              <span className="inline-flex items-center gap-2">
                <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-white bg-[#9f3948] text-[10px] font-bold text-white shadow">
                  1
                </span>
                Hospital, numbered as in the list
              </span>
            )}
          </div>
          <p className="px-2 pt-2 text-[11px] text-mist-500">
            Map data © OpenStreetMap contributors
          </p>
        </Card>
      )}

      {status === 'done' && notice && (
        <Card className="mb-4 border-rosesoft-300/30">
          <p role="status" className="text-sm leading-relaxed text-mist-100">
            {notice}
          </p>
          <a
            className="mt-2 flex min-h-11 items-center justify-center rounded-2xl border border-white/10 px-4 text-sm font-medium text-mist-100"
            href={MAPS_FALLBACK_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open map search for hospitals near me
          </a>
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
              Nearest hospitals
            </h2>
            <button
              type="button"
              onClick={findHospitals}
              className="min-h-11 rounded-full border border-white/10 px-4 text-sm font-medium text-mist-100"
            >
              Refresh location
            </button>
          </div>

          {hospitals.length === 0 ? (
            <Card>
              <p className="text-sm leading-relaxed text-mist-300">
                No hospitals were found within {radiusKm} km in OpenStreetMap listings.
                Listings can be incomplete, so please also try a map search. If this is an
                emergency, contact your local emergency service.
              </p>
              <a
                className="mt-3 flex min-h-11 items-center justify-center rounded-2xl border border-white/10 px-4 text-sm font-medium text-mist-100"
                href={MAPS_FALLBACK_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open map search for hospitals near me
              </a>
            </Card>
          ) : (
            <div className="space-y-3">
              {hospitals.map((hospital, index) => (
                <Card key={hospital.id} className="flex items-start gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-rosesoft-300/15 font-semibold text-rosesoft-300">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-medium text-mist-100">{hospital.name}</h3>
                    <p className="mt-1 text-xs text-mist-500">
                      {formatDistance(hospital.distanceKm)}
                      {hospital.emergency ? ' · Emergency department listed' : ''}
                    </p>
                    {hospital.address && (
                      <p className="mt-1 text-sm text-mist-500">{hospital.address}</p>
                    )}
                    <div className="mt-1 flex flex-wrap gap-x-4">
                      {hospital.phone ? (
                        <a
                          className="inline-flex min-h-11 items-center text-sm font-medium text-glow-300 underline"
                          href={`tel:${hospital.phone.replace(/[^\d+]/g, '')}`}
                        >
                          Call {hospital.phone}
                        </a>
                      ) : (
                        <span className="inline-flex min-h-11 items-center text-xs text-mist-500">
                          Phone number not listed
                        </span>
                      )}
                      {location && (
                        <a
                          className="inline-flex min-h-11 items-center text-sm font-medium text-glow-300 underline"
                          href={`https://www.google.com/maps/dir/?api=1&origin=${location.latitude}%2C${location.longitude}&destination=${hospital.latitude}%2C${hospital.longitude}`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Directions
                        </a>
                      )}
                      <a
                        className="inline-flex min-h-11 items-center text-sm text-glow-300 underline"
                        href={`https://www.google.com/maps/search/?api=1&query=${hospital.latitude}%2C${hospital.longitude}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open map
                      </a>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </section>
      )}

      <p className="mt-4 text-xs leading-relaxed text-mist-500">
        Hospital listings come from OpenStreetMap and may be incomplete or out of date.
        Distances are straight-line estimates. For a medical emergency, contact your local
        emergency number.
      </p>
      {/* Extra clearance so the floating Need help button cannot cover the
          last card or link at the bottom of this screen. */}
      <div aria-hidden="true" className="h-16" />
    </Screen>
  );
}
