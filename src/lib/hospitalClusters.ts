import type { GeoPoint } from './hospitals';

/**
 * Hand-rolled hospital-marker clustering (issue #431).
 *
 * No clustering dependency or paid service: with at most MAX_HOSPITALS
 * (6) results, a pairwise screen-space check is plenty. Two markers
 * group when their centres would sit closer than CLUSTER_OVERLAP_PX
 * screen pixels at the current zoom — the numbered discs are 44px
 * tap targets, so anything nearer overlaps and is hard to tap.
 * Because pixel distance doubles with each zoom level, clusters
 * naturally split as the user zooms in and re-form zooming out;
 * sparse results never group and look exactly as before. Hospitals
 * sharing identical coordinates overlap at every zoom, so they always
 * group (the map lists them instead of zooming forever).
 */

export const CLUSTER_OVERLAP_PX = 52;

export interface ClusteredItem<T> {
  item: T;
  /** Position in the original (ranked) list, for the numbered marker. */
  index: number;
}

export interface MarkerCluster<T> {
  items: ClusteredItem<T>[];
  /** Centroid the cluster badge sits on. */
  latitude: number;
  longitude: number;
  /** Every member shares the exact same coordinates. */
  identical: boolean;
}

/** Web-Mercator pixel position at a zoom level (Leaflet's CRS). */
function project(point: GeoPoint, zoom: number): { x: number; y: number } {
  const worldSize = 256 * 2 ** zoom;
  const lat = Math.max(-85.05112878, Math.min(85.05112878, point.latitude));
  const sin = Math.sin((lat * Math.PI) / 180);
  return {
    x: ((point.longitude + 180) / 360) * worldSize,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * worldSize,
  };
}

/**
 * Group points whose markers would overlap at `zoom`. Groups keep the
 * original list order (cluster order = first member's rank), so the
 * numbered markers and the list below the map stay in sync.
 */
export function clusterMarkers<T extends GeoPoint>(
  items: T[],
  zoom: number,
  overlapPx: number = CLUSTER_OVERLAP_PX,
): MarkerCluster<T>[] {
  const pixels = items.map((item) => project(item, zoom));
  // Union-find over overlapping pairs (n <= 6, so O(n^2) is trivial).
  // Chaining is deliberate: A overlaps B and B overlaps C means all
  // three discs collide on screen even if A and C are further apart.
  const parent = items.map((_, i) => i);
  const find = (i: number): number =>
    parent[i] === i ? i : (parent[i] = find(parent[i]));
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      const dx = pixels[i].x - pixels[j].x;
      const dy = pixels[i].y - pixels[j].y;
      if (dx * dx + dy * dy < overlapPx * overlapPx) {
        parent[find(j)] = find(i);
      }
    }
  }

  const groups = new Map<number, ClusteredItem<T>[]>();
  items.forEach((item, index) => {
    const root = find(index);
    const group = groups.get(root) ?? [];
    group.push({ item, index });
    groups.set(root, group);
  });

  return [...groups.values()]
    .sort((a, b) => a[0].index - b[0].index)
    .map((group) => ({
      items: group,
      latitude:
        group.reduce((sum, { item }) => sum + item.latitude, 0) / group.length,
      longitude:
        group.reduce((sum, { item }) => sum + item.longitude, 0) /
        group.length,
      identical: group.every(
        ({ item }) =>
          item.latitude === group[0].item.latitude &&
          item.longitude === group[0].item.longitude,
      ),
    }));
}
