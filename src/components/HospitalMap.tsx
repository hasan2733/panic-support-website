import { useEffect, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import { useLanguage } from '../i18n/LanguageContext';
import {
  googleMapsDirectionsUrl,
  telHref,
  type GeoPoint,
  type Hospital,
  type TravelMode,
} from '../lib/hospitals';

/**
 * Interactive nearby-hospitals map (Leaflet + OpenStreetMap tiles).
 *
 * Why Leaflet: free, BSD-2-Clause, no API key or billing, and the same
 * OpenStreetMap data the hospital search already uses. It is loaded with a
 * dynamic import inside this already-lazy screen, so nobody downloads the
 * map library until they open Nearby hospitals and get results.
 *
 * The previous map was a hand-rolled static 3x2 tile image: no pan/zoom,
 * markers that could not be tapped, and tiles stretched blurry across wide
 * desktop screens. This is a real map: pan, zoom, tappable numbered
 * markers synced with the list, a user-location marker with its accuracy
 * circle, and the driving route to the selected hospital.
 */

function cssToken(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

export interface HospitalMapLocation extends GeoPoint {
  accuracy?: number;
}

export interface HospitalRoutePath {
  hospitalId: string;
  points: GeoPoint[];
  source: 'osrm-route' | 'straight-line';
}

interface HospitalMapProps {
  location: HospitalMapLocation;
  hospitals: Hospital[];
  selectedId: string | null;
  routePath: HospitalRoutePath | null;
  /** Human distance label for a hospital, e.g. "≈ 10 min drive · 5.0 km". */
  distanceLabel: (hospital: Hospital) => string;
  travelMode?: TravelMode;
  onSelect: (hospitalId: string) => void;
  /** Tiles/library failed: parent shows its fallback map + list stays. */
  onUnavailable: () => void;
}

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function HospitalMap({
  location,
  hospitals,
  selectedId,
  routePath,
  distanceLabel,
  travelMode = 'driving',
  onSelect,
  onUnavailable,
}: HospitalMapProps) {
  const { tr } = useLanguage();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const leafletRef = useRef<typeof Leaflet | null>(null);
  const markerLayerRef = useRef<Leaflet.LayerGroup | null>(null);
  const markersRef = useRef(new Map<string, Leaflet.Marker>());
  const routeLineRef = useRef<Leaflet.Polyline | null>(null);
  const userLayerRef = useRef<Leaflet.LayerGroup | null>(null);
  const [ready, setReady] = useState(false);
  const [popupOpen, setPopupOpen] = useState(false);
  const [zoom, setZoom] = useState<number | null>(null);
  // Latest props for use inside Leaflet callbacks without re-binding.
  const propsRef = useRef({ location, hospitals, selectedId, onSelect });
  propsRef.current = { location, hospitals, selectedId, onSelect };
  // distanceLabel/tr get new identities on parent renders; keeping them
  // in a ref stops the marker layer rebuilding (and closing popups) on
  // unrelated re-renders.
  const labelRef = useRef({ distanceLabel, tr });
  labelRef.current = { distanceLabel, tr };
  const fittedForRef = useRef<string>('');
  // Last fitted bounds + whether the user has moved the map themselves.
  // If the container settles at a different size after creation (screen
  // animation, fonts, rotation), Leaflet's cached size is stale and the
  // tiles/markers sit offset from the real coordinates — the list below
  // reads correct while the map shows the wrong place. Re-measure and,
  // until the user takes over, refit so both agree.
  const fittedBoundsRef = useRef<Leaflet.LatLngBounds | null>(null);
  const userMovedRef = useRef(false);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const programmaticFitAtRef = useRef(0);
  const lastSelectedRef = useRef<string | null>(null);
  const focusRestoreRef = useRef<string | null>(null);

  // Create the map once. Leaflet (and its CSS) is a dynamic import so it
  // ships as its own chunk, fetched only when this map first renders.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [leaflet] = await Promise.all([
          import('leaflet'),
          import('leaflet/dist/leaflet.css'),
        ]);
        if (cancelled || !containerRef.current || mapRef.current) return;
        const L = leaflet.default ?? leaflet;
        leafletRef.current = L;
        const { location: start } = propsRef.current;
        const map = L.map(containerRef.current, {
          center: [start.latitude, start.longitude],
          zoom: 13,
          // Zoom control added below with localised titles.
          zoomControl: false,
          attributionControl: true,
          // Calm under stress: no inertia fling, gentle zoom steps.
          zoomSnap: 0.25,
          wheelPxPerZoomLevel: 90,
        });
        map.attributionControl.setPrefix(false);
        // The recenter button overlays the map; hide it while a popup is
        // open so it never covers the hospital name on narrow screens.
        map.on('popupopen', (e: Leaflet.LeafletEvent) => {
          setPopupOpen(true);
          (e as { popup?: { getElement?: () => HTMLElement | undefined } }).popup
            ?.getElement?.()
            ?.querySelector('.leaflet-popup-close-button')
            ?.setAttribute('aria-label', labelRef.current.tr('Close hospital details', 'হাসপাতালের বিবরণ বন্ধ করুন'));
        });
        map.on('popupclose', () => setPopupOpen(false));
        setZoom(map.getZoom());
        map.on('zoomend', () => setZoom(map.getZoom()));
        // Top-right: bottom controls hide behind the mobile bottom bar.
        // Localised titles so Bangla mode has no English-only controls
        // (Leaflet's defaults are "Zoom in"/"Zoom out").
        L.control
          .zoom({
            position: 'topright',
            zoomInTitle: labelRef.current.tr('Zoom in', 'জুম ইন'),
            zoomOutTitle: labelRef.current.tr('Zoom out', 'জুম আউট'),
          })
          .addTo(map);
        let tileErrors = 0;
        let tilesLoaded = 0;
        const tiles = L.tileLayer(
          'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          {
            maxZoom: 19,
            attribution:
              '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
            // OSM tile policy needs a Referer; send only the origin, never
            // the full page URL (the site header is otherwise no-referrer).
            referrerPolicy: 'strict-origin-when-cross-origin',
          },
        );
        tiles.on('tileload', () => {
          tilesLoaded += 1;
        });
        tiles.on('tileerror', () => {
          tileErrors += 1;
          // A few missing tiles are normal at map edges; only give up
          // (parent swaps in its fallback) when nothing is loading.
          if (tilesLoaded === 0 && tileErrors >= 6 && !cancelled) {
            onUnavailable();
          }
        });
        tiles.addTo(map);
        userLayerRef.current = L.layerGroup().addTo(map);
        routeLineRef.current = L.polyline([], {
          color: cssToken('--map-user-accent', '#1976d2'),
          weight: 5,
          opacity: 0.9,
          lineCap: 'round',
          lineJoin: 'round',
          dashArray: '1 10',
          className: 'hospital-route-line',
        }).addTo(map);
        markerLayerRef.current = L.layerGroup().addTo(map);
        mapRef.current = map;
        // A drag, or a zoom that is not our own fitBounds, means the
        // user owns the view now: later resizes only re-measure.
        map.on('dragstart', () => {
          userMovedRef.current = true;
        });
        map.on('zoomstart', () => {
          if (Date.now() - programmaticFitAtRef.current > 800) {
            userMovedRef.current = true;
          }
        });
        setReady(true);
        // The container can change size when the screen animation,
        // fonts or layout settle — a single early invalidateSize missed
        // that and left tiles offset from the markers' coordinates.
        // Re-measure on every real size change and refit until the
        // user moves the map.
        const settle = () => {
          if (cancelled) return;
          map.invalidateSize({ pan: false });
          if (!userMovedRef.current && fittedBoundsRef.current) {
            programmaticFitAtRef.current = Date.now();
            map.fitBounds(fittedBoundsRef.current, {
              padding: [64, 64],
              maxZoom: 15,
              animate: false,
            });
          }
        };
        [50, 300, 700].forEach((ms) => window.setTimeout(settle, ms));
        if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
          let first = true;
          const observer = new ResizeObserver(() => {
            // The initial callback just reports the creation size.
            if (first) {
              first = false;
              return;
            }
            settle();
          });
          observer.observe(containerRef.current);
          resizeObserverRef.current = observer;
        }
      } catch {
        if (!cancelled) onUnavailable();
      }
    })();
    const markers = markersRef.current;
    return () => {
      cancelled = true;
      resizeObserverRef.current?.disconnect();
      resizeObserverRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
      leafletRef.current = null;
      markers.clear();
      fittedForRef.current = '';
      lastSelectedRef.current = null;
    };
    // onUnavailable is stable enough for this one-time setup; re-running
    // would tear down a working map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // User marker + accuracy circle, and fit bounds when the result set
  // (or the location) changes. Selecting a hospital must not refit.
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!ready || !L || !map || !userLayerRef.current) return;
    userLayerRef.current.clearLayers();
    if (location.accuracy && location.accuracy > 30) {
      L.circle([location.latitude, location.longitude], {
        radius: location.accuracy,
        color: cssToken('--map-user-accent', '#1976d2'),
        weight: 1,
        opacity: 0.5,
        fillColor: cssToken('--map-user-accent', '#1976d2'),
        fillOpacity: 0.12,
        interactive: false,
      }).addTo(userLayerRef.current);
    }
    L.marker([location.latitude, location.longitude], {
      icon: L.divIcon({
        className: 'hospital-map-user-icon',
        html: '<span class="hospital-map-user-dot"><span></span></span>',
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      }),
      keyboard: false,
      interactive: false,
      zIndexOffset: 1000,
    }).addTo(userLayerRef.current);

    const fitKey = [
      location.latitude.toFixed(5),
      location.longitude.toFixed(5),
      // Order-insensitive: re-ranking the same set must not refit.
      ...hospitals.map((h) => h.id).sort(),
    ].join('|');
    if (fitKey !== fittedForRef.current) {
      fittedForRef.current = fitKey;
      const bounds = L.latLngBounds([
        [location.latitude, location.longitude],
        ...hospitals.map((h) => [h.latitude, h.longitude] as [number, number]),
      ]);
      fittedBoundsRef.current = bounds;
      userMovedRef.current = false;
      programmaticFitAtRef.current = Date.now();
      map.invalidateSize({ pan: false });
      map.fitBounds(bounds, {
        padding: [64, 64],
        maxZoom: 15,
        animate: !prefersReducedMotion(),
      });
    }
  }, [ready, location, hospitals]);

  // Numbered hospital markers, synced with the list. Clicking/Enter on a
  // marker selects that hospital (route redraws) and opens its popup.
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!ready || !L || !map || !markerLayerRef.current) return;
    const active = document.activeElement;
    focusRestoreRef.current = active?.closest('.leaflet-popup, .hospital-map-marker-icon') ? selectedId : null;
    markerLayerRef.current.clearLayers();
    markersRef.current.clear();
    hospitals.forEach((hospital, index) => {
      const selected = hospital.id === selectedId;
      const displayName =
        hospital.name === 'Hospital (name unavailable)'
          ? labelRef.current.tr(
              'Hospital (name unavailable)',
              'হাসপাতাল (নাম পাওয়া যায়নি)',
            )
          : hospital.name;
      const marker = L.marker([hospital.latitude, hospital.longitude], {
        icon: L.divIcon({
          className: 'hospital-map-marker-icon',
          html: `<span class="hospital-map-marker${selected ? ' is-selected' : ''}">${index + 1}</span>`,
          iconSize: [44, 44],
          iconAnchor: [22, 22],
        }),
        title: `${index + 1}. ${displayName}`,
        alt: `${index + 1}. ${displayName}`,
        keyboard: true,
        zIndexOffset: selected ? 900 : 0,
      });
      const popup = document.createElement('div');
      popup.className = 'hospital-map-popup';
      const title = document.createElement('strong');
      title.textContent = `${index + 1}. ${displayName}`;
      popup.append(title);
      const meta = document.createElement('p');
      meta.textContent = labelRef.current.distanceLabel(hospital);
      popup.append(meta);
      if (hospital.address) {
        const address = document.createElement('p');
        address.textContent = hospital.address;
        popup.append(address);
      }
      const actions = document.createElement('p');
      actions.className = 'hospital-map-popup-actions';
      const directions = document.createElement('a');
      directions.href = googleMapsDirectionsUrl(location, hospital, travelMode);
      directions.target = '_blank';
      directions.rel = 'noopener noreferrer';
      directions.textContent = labelRef.current.tr('Directions', 'দিকনির্দেশ');
      actions.append(directions);
      if (hospital.phone) {
        const call = document.createElement('a');
        call.href = telHref(hospital.phone);
        call.textContent = labelRef.current.tr(
          `Call ${hospital.phone}`,
          `কল করুন ${hospital.phone}`,
        );
        actions.append(call);
      }
      popup.append(actions);
      marker.bindPopup(popup, {
        closeButton: true,
        maxWidth: Math.min(280, Math.max(220, map.getSize().x - 56)),
        autoPanPadding: [24, 24],
      });
      marker.on('click', () => propsRef.current.onSelect(hospital.id));
      marker.addTo(markerLayerRef.current!);
      markersRef.current.set(hospital.id, marker);
    });
  }, [ready, hospitals, selectedId, location, travelMode]);

  // Route line to the selected hospital. Solid-feel animated dashes for a
  // real road route; grey for the labelled straight-line fallback.
  useEffect(() => {
    const line = routeLineRef.current;
    if (!ready || !line) return;
    if (!routePath || routePath.hospitalId !== selectedId) {
      line.setLatLngs([]);
      return;
    }
    line.setLatLngs(
      routePath.points.map(
        (p) => [p.latitude, p.longitude] as [number, number],
      ),
    );
    line.setStyle({
      color:
        routePath.source === 'osrm-route'
          ? cssToken('--map-user-accent', '#1976d2')
          : cssToken('--map-route-fallback', '#6b7280'),
    });
  }, [ready, routePath, selectedId]);

  // List -> map sync: when selection changes after first render, pan to
  // that marker and open its popup. Initial selection does not yank the
  // fitted view.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !selectedId) return;
    if (lastSelectedRef.current === null) {
      lastSelectedRef.current = selectedId;
      return;
    }
    if (lastSelectedRef.current === selectedId) return;
    lastSelectedRef.current = selectedId;
    const marker = markersRef.current.get(selectedId);
    if (!marker) return;
    // Focus, not just pan: bring the chosen hospital to a readable zoom
    // so tapping list item 2/3/... visibly moves the map to it.
    map.setView(marker.getLatLng(), Math.max(map.getZoom(), 14), {
      animate: !prefersReducedMotion(),
    });
    // Markers are rebuilt on selection change, which closes any popup
    // Leaflet just opened; reopen once the pan settles.
    const timer = window.setTimeout(() => {
      marker.openPopup();
      if (focusRestoreRef.current === selectedId) {
        focusRestoreRef.current = null;
        marker.getPopup()?.getElement()?.querySelector<HTMLElement>('.leaflet-popup-close-button')?.focus();
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [ready, selectedId]);

  const recenter = () => {
    const map = mapRef.current;
    if (!map) return;
    map.setView(
      [location.latitude, location.longitude],
      Math.max(map.getZoom(), 14),
      {
        animate: !prefersReducedMotion(),
      },
    );
  };

  return (
    <div
      className="relative isolate h-[420px] w-full overflow-hidden rounded-2xl bg-night-900 sm:h-[480px] lg:h-[560px]"
      data-testid="hospital-map"
      data-route-source={routePath?.source ?? 'none'}
      data-zoom={zoom ?? undefined}
    >
      <div
        ref={containerRef}
        className="absolute inset-0 z-0"
        role="region"
        aria-label={tr(
          `Interactive map showing your location and ${hospitals.length} nearby hospitals. Use the list below for the same hospitals in order.`,
          `আপনার লোকেশন ও কাছের ${hospitals.length}টি হাসপাতাল দেখানো ইন্টারঅ্যাক্টিভ মানচিত্র। একই হাসপাতালগুলো ক্রম অনুযায়ী নিচের তালিকায়ও আছে।`,
        )}
      />
      {!ready && (
        <div
          role="status"
          className="absolute inset-0 z-10 grid place-items-center bg-night-900"
        >
          <span className="flex items-center gap-3 text-sm text-mist-300">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-glow-300/30 border-t-glow-300" />
            {tr('Loading map…', 'মানচিত্র লোড হচ্ছে…')}
          </span>
        </div>
      )}
      {ready && !popupOpen && (
        <button
          type="button"
          onClick={recenter}
          className="absolute left-3 top-3 z-[500] flex min-h-11 items-center gap-2 rounded-full border border-night-700/60 bg-[var(--map-overlay-bg)] px-4 text-sm font-medium text-[var(--map-overlay-fg)] shadow-md"
        >
          <span
            aria-hidden="true"
            className="relative grid h-4 w-4 place-items-center"
          >
            <span className="absolute h-4 w-4 rounded-full border-2 border-[var(--map-user-accent)]" />
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--map-user-accent)]" />
          </span>
          {tr('My location', 'আমার লোকেশন')}
        </button>
      )}
      {/* Route element kept for tests/screen-reader parity with the legend. */}
      <span
        hidden
        data-testid="hospital-route"
        data-route-source={routePath?.source ?? 'none'}
      />
    </div>
  );
}
