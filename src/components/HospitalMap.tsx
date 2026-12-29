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
import { clusterMarkers } from '../lib/hospitalClusters';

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
 *
 * Dense results cluster (issue #431): markers that would overlap at the
 * current zoom group into one count badge (see lib/hospitalClusters).
 * Tapping a badge zooms toward its hospitals so they split apart;
 * hospitals sharing identical coordinates open a list instead, since
 * no zoom can separate them. Sparse results render exactly as before.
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
  // Per-hospital marker lookup for list->map sync: a hospital inside a
  // cluster points at the cluster badge, with its group size so the
  // selection focus can zoom far enough to split it (or list it).
  const markerInfoRef = useRef(
    new Map<
      string,
      {
        marker: Leaflet.Marker;
        clusterSize: number;
        identical: boolean;
        latitude: number;
        longitude: number;
      }
    >(),
  );
  const routeLineRef = useRef<Leaflet.Polyline | null>(null);
  const userLayerRef = useRef<Leaflet.LayerGroup | null>(null);
  const [ready, setReady] = useState(false);
  const [popupOpen, setPopupOpen] = useState(false);
  const popupOpenRef = useRef(false);
  const [zoom, setZoom] = useState<number | null>(null);
  const prevZoomRef = useRef<number | null>(null);
  // Hospitals currently hidden inside a cluster badge (for the hint).
  const [clusteredCount, setClusteredCount] = useState(0);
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
          popupOpenRef.current = true;
          setPopupOpen(true);
          (e as { popup?: { getElement?: () => HTMLElement | undefined } }).popup
            ?.getElement?.()
            ?.querySelector('.leaflet-popup-close-button')
            ?.setAttribute('aria-label', labelRef.current.tr('Close hospital details', 'হাসপাতালের বিবরণ বন্ধ করুন'));
        });
        map.on('popupclose', () => {
          popupOpenRef.current = false;
          setPopupOpen(false);
        });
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
            attribution: `&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap<span class="sr-only"> ${labelRef.current.tr('(opens in a new tab)', '(নতুন ট্যাবে খুলবে)')}</span></a> contributors`,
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
    const markerInfo = markerInfoRef.current;
    return () => {
      cancelled = true;
      resizeObserverRef.current?.disconnect();
      resizeObserverRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
      leafletRef.current = null;
      markers.clear();
      markerInfo.clear();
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
  // Markers that would overlap at the current zoom group into a count
  // badge instead (issue #431); the layer rebuilds on zoomend so
  // clusters split/re-form, restoring focus and any open popup.
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!ready || !L || !map || !markerLayerRef.current) return;
    const effectiveZoom = zoom ?? map.getZoom();
    const zoomChanged =
      prevZoomRef.current !== null && prevZoomRef.current !== effectiveZoom;
    prevZoomRef.current = effectiveZoom;
    const active = document.activeElement;
    focusRestoreRef.current = active?.closest(
      '.leaflet-popup, .hospital-map-marker-icon, .hospital-map-cluster-icon',
    )
      ? selectedId
      : null;
    // Keyboard focus on a marker/badge must survive the rebuild (e.g.
    // Enter on a cluster zooms, the badge is replaced by split markers).
    const focusedIds =
      active instanceof HTMLElement
        ? active
            .closest('.hospital-map-marker-icon, .hospital-map-cluster-icon')
            ?.getAttribute('data-hospital-ids')
            ?.split(' ')
            .filter(Boolean)
        : undefined;
    const popupWasOpen = popupOpenRef.current;
    markerLayerRef.current.clearLayers();
    markersRef.current.clear();
    markerInfoRef.current.clear();

    const displayNameOf = (hospital: Hospital) =>
      hospital.name === 'Hospital (name unavailable)'
        ? labelRef.current.tr(
            'Hospital (name unavailable)',
            'হাসপাতাল (নাম পাওয়া যায়নি)',
          )
        : hospital.name;

    // Details + Directions/Call actions, shared by the single-marker
    // popup and each row of an identical-coordinates cluster list, so
    // grouping never hides directions or phone numbers.
    const appendDetails = (
      parent: HTMLElement,
      hospital: Hospital,
      index: number,
      heading: boolean,
    ) => {
      if (heading) {
        const title = document.createElement('strong');
        title.textContent = `${index + 1}. ${displayNameOf(hospital)}`;
        parent.append(title);
      }
      const meta = document.createElement('p');
      meta.textContent = labelRef.current.distanceLabel(hospital);
      parent.append(meta);
      if (hospital.address) {
        const address = document.createElement('p');
        address.textContent = hospital.address;
        parent.append(address);
      }
      const actions = document.createElement('p');
      actions.className = 'hospital-map-popup-actions';
      const directions = document.createElement('a');
      directions.href = googleMapsDirectionsUrl(location, hospital, travelMode);
      directions.target = '_blank';
      directions.rel = 'noopener noreferrer';
      directions.textContent = labelRef.current.tr('Directions', 'দিকনির্দেশ');
      // Same sr-only new-tab announcement as the React links (#485).
      const newTabHint = document.createElement('span');
      newTabHint.className = 'sr-only';
      newTabHint.textContent = ` ${labelRef.current.tr('(opens in a new tab)', '(নতুন ট্যাবে খুলবে)')}`;
      directions.append(newTabHint);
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
      parent.append(actions);
    };

    const clusters = clusterMarkers(hospitals, effectiveZoom);
    setClusteredCount(
      clusters
        .filter((cluster) => cluster.items.length > 1)
        .reduce((sum, cluster) => sum + cluster.items.length, 0),
    );

    clusters.forEach((cluster) => {
      if (cluster.items.length === 1) {
        const { item: hospital, index } = cluster.items[0];
        const selected = hospital.id === selectedId;
        const marker = L.marker([hospital.latitude, hospital.longitude], {
          icon: L.divIcon({
            className: 'hospital-map-marker-icon',
            html: `<span class="hospital-map-marker${selected ? ' is-selected' : ''}">${index + 1}</span>`,
            iconSize: [44, 44],
            iconAnchor: [22, 22],
          }),
          title: `${index + 1}. ${displayNameOf(hospital)}`,
          alt: `${index + 1}. ${displayNameOf(hospital)}`,
          keyboard: true,
          zIndexOffset: selected ? 900 : 0,
        });
        const popup = document.createElement('div');
        popup.className = 'hospital-map-popup';
        appendDetails(popup, hospital, index, true);
        marker.bindPopup(popup, {
          closeButton: true,
          maxWidth: Math.min(280, Math.max(220, map.getSize().x - 56)),
          autoPanPadding: [24, 24],
        });
        marker.on('click', () => propsRef.current.onSelect(hospital.id));
        marker.addTo(markerLayerRef.current!);
        marker.getElement?.()?.setAttribute('data-hospital-ids', hospital.id);
        markersRef.current.set(hospital.id, marker);
        markerInfoRef.current.set(hospital.id, {
          marker,
          clusterSize: 1,
          identical: false,
          latitude: hospital.latitude,
          longitude: hospital.longitude,
        });
        return;
      }

      // Cluster badge: count is the visible label; title/alt carry the
      // full EN/BN explanation for keyboard and screen-reader users.
      const count = cluster.items.length;
      const containsSelected = cluster.items.some(
        ({ item }) => item.id === selectedId,
      );
      // Identical coordinates can never split, and at max zoom a
      // near-identical group cannot split further either — list those
      // hospitals instead of zooming forever.
      const listInsteadOfZoom = cluster.identical || effectiveZoom >= 18;
      const label = listInsteadOfZoom
        ? labelRef.current.tr(
            `${count} hospitals at the same location. Activate to list them.`,
            `একই জায়গায় ${count}টি হাসপাতাল। তালিকা দেখতে সক্রিয় করুন।`,
          )
        : labelRef.current.tr(
            `${count} hospitals grouped here. Activate to zoom in.`,
            `এখানে ${count}টি হাসপাতাল গ্রুপ করা। জুম করতে সক্রিয় করুন।`,
          );
      const marker = L.marker([cluster.latitude, cluster.longitude], {
        icon: L.divIcon({
          className: 'hospital-map-cluster-icon',
          html: `<span class="hospital-map-cluster${containsSelected ? ' is-selected' : ''}">${count}</span>`,
          iconSize: [52, 52],
          iconAnchor: [26, 26],
        }),
        title: label,
        alt: label,
        keyboard: true,
        zIndexOffset: containsSelected ? 950 : 800,
      });
      if (listInsteadOfZoom) {
        const popup = document.createElement('div');
        popup.className = 'hospital-map-popup hospital-map-cluster-popup';
        const title = document.createElement('strong');
        title.textContent = labelRef.current.tr(
          `${count} hospitals at this location`,
          `এই জায়গায় ${count}টি হাসপাতাল`,
        );
        popup.append(title);
        const list = document.createElement('ul');
        list.className = 'hospital-map-cluster-list';
        cluster.items.forEach(({ item: hospital, index }) => {
          const row = document.createElement('li');
          const choose = document.createElement('button');
          choose.type = 'button';
          choose.className = 'hospital-map-cluster-choose';
          if (hospital.id === selectedId) {
            choose.setAttribute('aria-current', 'true');
          }
          choose.textContent = `${index + 1}. ${displayNameOf(hospital)}`;
          choose.addEventListener('click', () =>
            propsRef.current.onSelect(hospital.id),
          );
          row.append(choose);
          appendDetails(row, hospital, index, false);
          list.append(row);
        });
        popup.append(list);
        marker.bindPopup(popup, {
          closeButton: true,
          maxWidth: Math.min(300, Math.max(220, map.getSize().x - 56)),
          autoPanPadding: [24, 24],
        });
      } else {
        marker.on('click', () => {
          // Tapping a cluster is the user taking over the view: zoom
          // toward its hospitals until the badge splits apart.
          userMovedRef.current = true;
          programmaticFitAtRef.current = Date.now();
          map.fitBounds(
            L.latLngBounds(
              cluster.items.map(
                ({ item }) =>
                  [item.latitude, item.longitude] as [number, number],
              ),
            ),
            {
              padding: [72, 72],
              maxZoom: 18,
              animate: !prefersReducedMotion(),
            },
          );
        });
      }
      marker.addTo(markerLayerRef.current!);
      marker
        .getElement?.()
        ?.setAttribute(
          'data-hospital-ids',
          cluster.items.map(({ item }) => item.id).join(' '),
        );
      cluster.items.forEach(({ item: hospital }) => {
        markersRef.current.set(hospital.id, marker);
        markerInfoRef.current.set(hospital.id, {
          marker,
          clusterSize: count,
          identical: cluster.identical,
          latitude: hospital.latitude,
          longitude: hospital.longitude,
        });
      });
    });

    if (focusedIds?.length) {
      const target = focusedIds
        .map((id) => markerInfoRef.current.get(id)?.marker)
        .find(Boolean);
      target?.getElement?.()?.focus({ preventScroll: true });
    }
    // Rebuilding on zoom closes an open popup; reopen the selected
    // hospital's popup (single marker, or its identical-location list).
    if (zoomChanged && popupWasOpen && selectedId) {
      markerInfoRef.current.get(selectedId)?.marker.openPopup();
    }
  }, [ready, hospitals, selectedId, location, travelMode, zoom]);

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
    const info = markerInfoRef.current.get(selectedId);
    if (!info) return;
    // Focus, not just pan: bring the chosen hospital to a readable zoom
    // so tapping list item 2/3/... visibly moves the map to it. A
    // hospital inside a cluster needs a deeper zoom so its badge splits
    // and its own marker/popup appears; identical coordinates stay
    // grouped and their list popup opens instead.
    const targetZoom =
      info.clusterSize > 1 && !info.identical
        ? Math.max(map.getZoom(), 17)
        : Math.max(map.getZoom(), 14);
    userMovedRef.current = true;
    programmaticFitAtRef.current = Date.now();
    map.setView([info.latitude, info.longitude], targetZoom, {
      animate: !prefersReducedMotion(),
    });
    // Markers are rebuilt on selection change (and on the zoom above),
    // which closes any popup Leaflet just opened; reopen the fresh
    // marker's popup once the pan settles.
    const timer = window.setTimeout(() => {
      const fresh = markerInfoRef.current.get(selectedId)?.marker;
      if (!fresh) return;
      fresh.openPopup();
      if (focusRestoreRef.current === selectedId) {
        focusRestoreRef.current = null;
        fresh.getPopup()?.getElement()?.querySelector<HTMLElement>('.leaflet-popup-close-button')?.focus();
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
      data-clustered={clusteredCount}
    >
      <div
        ref={containerRef}
        className="absolute inset-0 z-0"
        role="region"
        aria-label={tr(
          `Interactive map showing your location and ${hospitals.length} nearby hospitals. Nearby markers may be grouped into a count badge; activate it to zoom in or list them. Use the list below for the same hospitals in order.`,
          `আপনার লোকেশন ও কাছের ${hospitals.length}টি হাসপাতাল দেখানো ইন্টারঅ্যাক্টিভ মানচিত্র। কাছাকাছি মার্কার সংখ্যার ব্যাজে গ্রুপ করা থাকতে পারে; জুম করতে বা তালিকা দেখতে তা সক্রিয় করুন। একই হাসপাতালগুলো ক্রম অনুযায়ী নিচের তালিকায়ও আছে।`,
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
      {ready && !popupOpen && clusteredCount > 0 && (
        <p
          role="status"
          className="pointer-events-none absolute bottom-3 left-3 z-[500] max-w-[calc(100%-7rem)] rounded-full border border-night-700/60 bg-white/95 px-3 py-2 text-xs font-medium text-[#1d2b24] shadow-md"
        >
          {tr(
            'Grouped hospitals: tap a count badge to zoom in or list them.',
            'গ্রুপ করা হাসপাতাল: জুম করতে বা তালিকা দেখতে সংখ্যার ব্যাজে ট্যাপ করুন।',
          )}
        </p>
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
