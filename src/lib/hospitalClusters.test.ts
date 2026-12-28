import { describe, expect, it } from 'vitest';
import { clusterMarkers } from './hospitalClusters';

// Dhaka-ish coordinates. At zoom 15 one screen pixel is ~4.4 m, so
// 0.001 degrees of latitude (~111 m) is ~25px — inside the 52px
// overlap threshold; at zoom 17 it is ~100px, so markers separate.
const A = { id: 'a', latitude: 23.81, longitude: 90.4125 };
const NEAR_A = { id: 'b', latitude: 23.811, longitude: 90.4125 };
const FAR = { id: 'c', latitude: 23.85, longitude: 90.45 };

describe('clusterMarkers', () => {
  it('leaves sparse results ungrouped, in list order', () => {
    const clusters = clusterMarkers([A, FAR], 15);
    expect(clusters).toHaveLength(2);
    expect(clusters.map((c) => c.items.map((i) => i.item.id))).toEqual([
      ['a'],
      ['c'],
    ]);
    expect(clusters[0].items[0].index).toBe(0);
    expect(clusters[1].items[0].index).toBe(1);
  });

  it('groups overlapping markers with an accurate count and centroid', () => {
    const clusters = clusterMarkers([A, NEAR_A, FAR], 15);
    expect(clusters).toHaveLength(2);
    const [cluster, single] = clusters;
    expect(cluster.items.map((i) => i.item.id)).toEqual(['a', 'b']);
    expect(cluster.items.map((i) => i.index)).toEqual([0, 1]);
    expect(cluster.latitude).toBeCloseTo((A.latitude + NEAR_A.latitude) / 2);
    expect(cluster.longitude).toBeCloseTo(A.longitude);
    expect(cluster.identical).toBe(false);
    expect(single.items.map((i) => i.item.id)).toEqual(['c']);
  });

  it('splits the same pair when zoomed in, re-groups zoomed out', () => {
    expect(clusterMarkers([A, NEAR_A], 13)).toHaveLength(1);
    expect(clusterMarkers([A, NEAR_A], 15)).toHaveLength(1);
    const split = clusterMarkers([A, NEAR_A], 17);
    expect(split).toHaveLength(2);
    expect(split.every((c) => c.items.length === 1)).toBe(true);
  });

  it('always groups identical coordinates, even at max zoom', () => {
    const same = { id: 'same', latitude: A.latitude, longitude: A.longitude };
    // Zoom 12 is the lowest here: at zoom 10 even FAR (~4.5 km away)
    // would fall inside the 52px overlap radius and join the group.
    for (const zoom of [12, 15, 19]) {
      const clusters = clusterMarkers([A, same, FAR], zoom);
      const cluster = clusters.find((c) => c.items.length > 1);
      expect(cluster?.items.map((i) => i.item.id)).toEqual(['a', 'same']);
      expect(cluster?.identical).toBe(true);
      expect(cluster?.latitude).toBe(A.latitude);
      expect(cluster?.longitude).toBe(A.longitude);
    }
  });

  it('chains A-B-C when each neighbouring pair overlaps', () => {
    const b = { id: 'b', latitude: 23.8115, longitude: 90.4125 };
    const c = { id: 'c', latitude: 23.813, longitude: 90.4125 };
    // A-C are ~333 m apart (~76px at zoom 15, no direct overlap) but
    // both collide with B, so all three must share one badge.
    const clusters = clusterMarkers([A, b, c], 15);
    expect(clusters).toHaveLength(1);
    expect(clusters[0].items).toHaveLength(3);
  });

  it('counts all six dense results in one cluster (MAX_HOSPITALS)', () => {
    const six = [0, 1, 2, 3, 4, 5].map((i) => ({
      id: `h${i}`,
      latitude: 23.81 + i * 0.0004,
      longitude: 90.4125 + i * 0.0004,
    }));
    const clusters = clusterMarkers(six, 14);
    expect(clusters).toHaveLength(1);
    expect(clusters[0].items.map((i) => i.index)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('handles empty and single inputs', () => {
    expect(clusterMarkers([], 15)).toEqual([]);
    expect(clusterMarkers([A], 15)).toHaveLength(1);
  });
});
