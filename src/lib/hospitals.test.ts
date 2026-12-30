import { describe, expect, it, vi } from 'vitest';
import {
  applyDirectory,
  applyHospitalOverride,
  cleanPhone,
  fetchDrivingRoutes,
  fetchModeRoute,
  fetchRouteGeometry,
  formatDurationMin,
  googleMapsDirectionsUrl,
  haversineKm,
  osrmRouteUrl,
  matchDirectory,
  qualityCreditMin,
  rankHospitalsByRoute,
  sortHospitals,
  telHref,
  toHospitals,
  type Hospital,
} from './hospitals';

const origin = { latitude: 23.8103, longitude: 90.4125 };

function hospital(partial: Partial<Hospital>): Hospital {
  return {
    id: partial.id ?? 'h1',
    name: partial.name ?? 'General Hospital',
    latitude: 23.82,
    longitude: 90.42,
    distanceKm: 2,
    ...partial,
  };
}

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

describe('haversine + phone helpers', () => {
  it('measures straight-line distance', () => {
    // Dhaka to Chattogram is roughly 214 km straight-line.
    const km = haversineKm(origin, { latitude: 22.3569, longitude: 91.7832 });
    expect(km).toBeGreaterThan(200);
    expect(km).toBeLessThan(230);
    expect(haversineKm(origin, origin)).toBe(0);
  });

  it('keeps 5-digit hospital hotlines dialable and drops junk', () => {
    expect(cleanPhone('10616')).toBe('10616');
    expect(cleanPhone('+880-2-55165001; 02-999')).toBe('+880-2-55165001');
    expect(cleanPhone('123')).toBeUndefined();
    expect(cleanPhone(undefined)).toBeUndefined();
    expect(telHref('+880-2-55165001')).toBe('tel:+880255165001');
    expect(telHref('10616')).toBe('tel:10616');
  });

  it('builds a Google Maps driving-directions link', () => {
    const url = googleMapsDirectionsUrl(origin, {
      latitude: 23.82,
      longitude: 90.42,
    });
    expect(url).toContain('google.com/maps/dir/?api=1');
    expect(url).toContain('origin=23.8103%2C90.4125');
    expect(url).toContain('destination=23.82%2C90.42');
    expect(url).toContain('travelmode=driving');
  });
});

describe('verified directory', () => {
  it('matches English and Bangla names, specific entry first', () => {
    expect(matchDirectory('Square Hospitals Ltd')?.phone).toBe('10616');
    expect(matchDirectory('ঢাকা মেডিকেল কলেজ হাসপাতাল')?.phone).toBe(
      '02-55165001',
    );
    expect(
      matchDirectory('Ibn Sina Specialized Hospital, Dhanmondi')?.phone,
    ).toBe('09610009630');
    expect(matchDirectory('Ibn Sina Medical College Hospital')?.phone).toBe(
      '10615',
    );
    expect(matchDirectory('United Hospital Limited')?.phone).toBe('10666');
    expect(matchDirectory('Continental Hospital PLC')?.phone).toBe('10666');
    expect(matchDirectory('Some Unknown Clinic Hospital')).toBeUndefined();
  });

  it('fills only missing phones and never overwrites the OSM number', () => {
    const filled = applyDirectory(
      hospital({ name: 'Evercare Hospital Dhaka' }),
    );
    expect(filled.phone).toBe('10678');
    expect(filled.phoneSource).toBe('directory');
    expect(filled.phoneSourceDetail).toBeTruthy();
    expect(filled.phoneVerifiedOn).toBe('2026-12-26');
    expect(filled.tertiary).toBe(true);

    const kept = applyDirectory(
      hospital({
        name: 'Evercare Hospital Dhaka',
        phone: '02-111',
        phoneSource: 'osm',
      }),
    );
    expect(kept.phone).toBe('02-111');
    expect(kept.phoneSource).toBe('osm');
    expect(kept.phoneSourceDetail).toBeUndefined();
    expect(kept.phoneVerifiedOn).toBeUndefined();
  });

  it('adds no phone where the source printed no area code', () => {
    const mitford = applyDirectory(
      hospital({ name: 'Sir Salimullah Medical College Hospital' }),
    );
    expect(mitford.phone).toBeUndefined();
    expect(mitford.tertiary).toBe(true);
  });
});

describe('toHospitals from Nominatim places', () => {
  it('keeps hospitals only, reads emergency/speciality tags, fills directory phone', () => {
    const result = toHospitals(
      [
        {
          place_id: 1,
          osm_type: 'way',
          osm_id: 10,
          lat: '23.7528',
          lon: '90.3816',
          type: 'hospital',
          name: 'Square Hospital',
          extratags: { emergency: 'yes' },
          address: { road: 'Panthapath', city: 'Dhaka' },
        },
        {
          place_id: 2,
          lat: '23.81',
          lon: '90.41',
          type: 'clinic',
          name: 'Not A Hospital',
        },
        {
          place_id: 3,
          osm_type: 'node',
          osm_id: 30,
          lat: '23.815',
          lon: '90.415',
          type: 'hospital',
          name: 'Heart Institute Hospital',
          extratags: {
            'healthcare:speciality': 'cardiology',
            phone: '02-1234567',
          },
        },
      ],
      origin,
      20_000,
    );
    expect(result).toHaveLength(2);
    const square = result.find((h) => h.name === 'Square Hospital');
    expect(square?.emergency).toBe(true);
    expect(square?.tertiary).toBe(true);
    expect(square?.phone).toBe('10616');
    expect(square?.phoneSource).toBe('directory');
    const heart = result.find((h) => h.name.startsWith('Heart'));
    expect(heart?.specialized).toBe(true);
    expect(heart?.phone).toBe('02-1234567');
    expect(heart?.phoneSource).toBe('osm');
  });
});

describe('ranking: driving time with a capped quality credit', () => {
  const routed = (partial: Partial<Hospital>, durationMin: number) =>
    hospital({
      ...partial,
      route: {
        source: 'osrm-driving',
        durationMin,
        distanceKm: durationMin / 2,
      },
    });

  it('caps the credit at 5 minutes', () => {
    expect(qualityCreditMin(hospital({}))).toBe(0);
    expect(qualityCreditMin(hospital({ emergency: true }))).toBe(3);
    expect(qualityCreditMin(hospital({ tertiary: true }))).toBe(3);
    expect(
      qualityCreditMin(
        hospital({ emergency: true, tertiary: true, specialized: true }),
      ),
    ).toBe(5);
  });

  it('sorts by driving time, not straight-line distance', () => {
    const nearButSlow = routed({ id: 'a', distanceKm: 1 }, 25);
    const farButFast = routed({ id: 'b', distanceKm: 5 }, 12);
    expect(sortHospitals([nearButSlow, farButFast]).map((h) => h.id)).toEqual([
      'b',
      'a',
    ]);
  });

  it('lets a tertiary emergency hospital pass one only slightly closer', () => {
    const plain = routed({ id: 'plain' }, 14);
    const better = routed(
      { id: 'better', emergency: true, tertiary: true },
      18,
    );
    // 18 - 5 credit = 13 < 14, so the better-equipped hospital leads.
    expect(sortHospitals([plain, better]).map((h) => h.id)).toEqual([
      'better',
      'plain',
    ]);
  });

  it('never lets the credit pass a much closer hospital', () => {
    const close = routed({ id: 'close' }, 6);
    const betterButFar = routed(
      { id: 'far', emergency: true, tertiary: true },
      20,
    );
    expect(sortHospitals([betterButFar, close]).map((h) => h.id)).toEqual([
      'close',
      'far',
    ]);
  });
});

describe('OSRM table routing with mocked fetch', () => {
  const hospitals = [
    hospital({ id: 'a', latitude: 23.82, longitude: 90.42, distanceKm: 1.4 }),
    hospital({ id: 'b', latitude: 23.75, longitude: 90.38, distanceKm: 7 }),
  ];

  it('batches all hospitals into one table request and parses durations', async () => {
    const fetchFn = vi.fn(() =>
      Promise.resolve(
        jsonResponse({
          code: 'Ok',
          durations: [[0, 600, 1500]],
          distances: [[0, 3000, 9000]],
        }),
      ),
    );
    const routes = await fetchDrivingRoutes(origin, hospitals, {
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const url = String((fetchFn.mock.calls[0] as unknown as [string])[0]);
    expect(url).toContain('router.project-osrm.org/table/v1/driving/');
    expect(url).toContain('90.4125,23.8103;90.42,23.82;90.38,23.75');
    expect(url).toContain('sources=0');
    expect(url).toContain('annotations=duration,distance');
    expect(routes?.get('a')).toEqual({
      source: 'osrm-driving',
      durationMin: 10,
      distanceKm: 3,
    });
    expect(routes?.get('b')?.durationMin).toBe(25);
  });

  it('returns null on HTTP error, bad code, and network failure', async () => {
    const asFetch = (fn: unknown) => fn as typeof fetch;
    expect(
      await fetchDrivingRoutes(origin, hospitals, {
        fetchFn: asFetch(() => Promise.resolve(jsonResponse({}, false, 503))),
      }),
    ).toBeNull();
    expect(
      await fetchDrivingRoutes(origin, hospitals, {
        fetchFn: asFetch(() =>
          Promise.resolve(jsonResponse({ code: 'NoRoute' })),
        ),
      }),
    ).toBeNull();
    expect(
      await fetchDrivingRoutes(origin, hospitals, {
        fetchFn: asFetch(() => Promise.reject(new Error('offline'))),
      }),
    ).toBeNull();
  });

  it('times out instead of hanging', async () => {
    const fetchFn = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        );
      });
    const routes = await fetchDrivingRoutes(origin, hospitals, {
      fetchFn: fetchFn as unknown as typeof fetch,
      timeoutMs: 20,
    });
    expect(routes).toBeNull();
  });

  it('rankHospitalsByRoute falls back to labelled straight-line on OSRM failure', async () => {
    const fetchFn = () => Promise.reject(new Error('offline'));
    const ranked = await rankHospitalsByRoute(origin, hospitals, {
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(ranked.routing).toBe('straight-line');
    expect(ranked.hospitals.map((h) => h.id)).toEqual(['a', 'b']);
    expect(ranked.hospitals[0].route).toEqual({
      source: 'straight-line',
      distanceKm: 1.4,
    });
  });

  it('keeps unroutable hospitals as straight-line while others use roads', async () => {
    const fetchFn = () =>
      Promise.resolve(
        jsonResponse({
          code: 'Ok',
          durations: [[0, null, 900]],
          distances: [[0, null, 6000]],
        }),
      );
    const ranked = await rankHospitalsByRoute(origin, hospitals, {
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(ranked.routing).toBe('osrm-driving');
    const a = ranked.hospitals.find((h) => h.id === 'a');
    const b = ranked.hospitals.find((h) => h.id === 'b');
    expect(a?.route?.source).toBe('straight-line');
    expect(b?.route).toEqual({
      source: 'osrm-driving',
      durationMin: 15,
      distanceKm: 6,
    });
  });
});

describe('OSRM route geometry with mocked fetch', () => {
  it('parses GeoJSON [lon, lat] pairs into points', async () => {
    const fetchFn = vi.fn(() =>
      Promise.resolve(
        jsonResponse({
          code: 'Ok',
          routes: [
            {
              duration: 600,
              distance: 3000,
              geometry: {
                coordinates: [
                  [90.4125, 23.8103],
                  [90.415, 23.815],
                  [90.42, 23.82],
                ],
              },
            },
          ],
        }),
      ),
    );
    const points = await fetchRouteGeometry(
      origin,
      { latitude: 23.82, longitude: 90.42 },
      { fetchFn: fetchFn as unknown as typeof fetch },
    );
    expect(String((fetchFn.mock.calls[0] as unknown as [string])[0])).toContain(
      '/route/v1/driving/',
    );
    expect(points).toEqual([
      { latitude: 23.8103, longitude: 90.4125 },
      { latitude: 23.815, longitude: 90.415 },
      { latitude: 23.82, longitude: 90.42 },
    ]);
  });

  it('returns null when no route is found', async () => {
    const fetchFn = () =>
      Promise.resolve(jsonResponse({ code: 'NoRoute', routes: [] }));
    expect(
      await fetchRouteGeometry(
        origin,
        { latitude: 0, longitude: 0 },
        {
          fetchFn: fetchFn as unknown as typeof fetch,
        },
      ),
    ).toBeNull();
  });
});

describe('travel modes', () => {
  const dest = { latitude: 23.82, longitude: 90.42 };
  it('builds per-mode OSRM URLs; transit has none', () => {
    expect(osrmRouteUrl('driving', origin, dest)).toContain(
      'router.project-osrm.org/route/v1/driving/90.4125,23.8103;90.42,23.82',
    );
    expect(osrmRouteUrl('bike', origin, dest)).toContain(
      'routing.openstreetmap.de/routed-bike/route/v1/driving/',
    );
    expect(osrmRouteUrl('walking', origin, dest)).toContain(
      'routing.openstreetmap.de/routed-foot/route/v1/driving/',
    );
    expect(osrmRouteUrl('transit', origin, dest)).toBeNull();
  });

  it('google directions url carries the mode', () => {
    expect(googleMapsDirectionsUrl(origin, dest, 'transit')).toContain(
      'travelmode=transit',
    );
    expect(googleMapsDirectionsUrl(origin, dest, 'bike')).toContain(
      'travelmode=bicycling',
    );
    expect(googleMapsDirectionsUrl(origin, dest)).toContain(
      'travelmode=driving',
    );
  });

  it('fetchModeRoute returns time/distance; transit and failures are null', async () => {
    const fetchFn = vi.fn(() =>
      Promise.resolve(
        jsonResponse({
          code: 'Ok',
          routes: [
            {
              duration: 1500,
              distance: 4200,
              geometry: { coordinates: [[90.4125, 23.8103], [90.42, 23.82]] },
            },
          ],
        }),
      ),
    );
    const route = await fetchModeRoute('bike', origin, dest, {
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(route?.durationMin).toBe(25);
    expect(route?.distanceKm).toBe(4.2);
    expect(
      await fetchModeRoute('transit', origin, dest, {
        fetchFn: fetchFn as unknown as typeof fetch,
      }),
    ).toBeNull();
    const failing = () => Promise.reject(new Error('offline'));
    expect(
      await fetchModeRoute('walking', origin, dest, {
        fetchFn: failing as unknown as typeof fetch,
      }),
    ).toBeNull();
  });

  it('formats durations in EN and BN', () => {
    const tr = (en: string) => en;
    const trBn = (_en: string, bn: string) => bn;
    expect(formatDurationMin(12.4, tr)).toBe('≈ 12 min');
    expect(formatDurationMin(65, tr)).toBe('≈ 1 h 5 min');
    expect(formatDurationMin(120, tr)).toBe('≈ 2 h');
    expect(formatDurationMin(0.2, trBn)).toBe('≈ 1 মিনিট');
  });
});


describe('hospital directory overrides (#394)', () => {
  const override = {
    entryKind: 'hospital' as const,
    entryId: 'evercare-dhaka',
    phone: '10699',
    sourceName: 'Evercare Hospital Dhaka',
    sourceUrl: 'https://www.evercarebd.com/en/dhaka',
    verifiedOn: '2026-12-29',
    verifiedBy: 'maintainer-manual-check',
    verificationMethod: 'official-website' as const,
    updatedAt: 1000,
    updatedBy: 'admin-uid',
  };

  it('approved override wins over OSM and built-in directory phone', async () => {
    const { buildOverrideMap } = await import('./directoryProvenance');
    const map = buildOverrideMap([override]);
    const osm = applyDirectory(
      hospital({
        name: 'Evercare Hospital Dhaka',
        phone: '02-1111111',
        phoneSource: 'osm',
      }),
    );
    const out = applyHospitalOverride(osm, map);
    expect(out.phone).toBe('10699');
    expect(out.phoneSource).toBe('directory');
    expect(out.phoneVerifiedOn).toBe('2026-12-29');
    expect(out.phoneOverrideApplied).toBe(true);
  });

  it('no override / unmatched hospital stays exactly as verified/OSM', async () => {
    const { buildOverrideMap } = await import('./directoryProvenance');
    const map = buildOverrideMap([override]);
    const other = hospital({ name: 'General Hospital', phone: '02-2222222', phoneSource: 'osm' });
    expect(applyHospitalOverride(other, map)).toEqual(other);
    const matched = applyDirectory(hospital({ name: 'Evercare Hospital Dhaka' }));
    expect(applyHospitalOverride(matched, new Map())).toEqual(matched);
    expect(matched.phone).toBe('10678');
  });
});
