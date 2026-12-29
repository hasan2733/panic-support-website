import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmergencyMap } from './EmergencyMap';
import { hospitalCopyText } from '../lib/hospitals';

// Leaflet needs real layout (jsdom has none and throws async errors), so
// mock the small surface HospitalMap uses. Map behaviour itself is
// verified in a real browser; here we assert our integration state.
vi.mock('leaflet/dist/leaflet.css', () => ({}));
vi.mock('leaflet', () => {
  const layer = () => ({
    addTo: vi.fn().mockReturnThis(),
    clearLayers: vi.fn(),
    on: vi.fn().mockReturnThis(),
    setLatLngs: vi.fn(),
    setStyle: vi.fn(),
    bindPopup: vi.fn().mockReturnThis(),
    openPopup: vi.fn(),
    getLatLng: vi.fn(() => ({ lat: 23.81, lng: 90.41 })),
  });
  const map = {
    attributionControl: { setPrefix: vi.fn() },
    fitBounds: vi.fn(),
    panTo: vi.fn(),
    setView: vi.fn(),
    getZoom: vi.fn(() => 13),
    invalidateSize: vi.fn(),
    remove: vi.fn(),
    on: vi.fn(),
    getSize: () => ({ x: 800, y: 560 }),
  };
  return {
    default: {
      map: vi.fn(() => map),
      tileLayer: vi.fn(layer),
      layerGroup: vi.fn(layer),
      polyline: vi.fn(layer),
      circle: vi.fn(layer),
      marker: vi.fn(layer),
      divIcon: vi.fn((options: unknown) => options),
      control: {
        zoom: vi.fn(() => ({ addTo: vi.fn() })),
      },
      latLngBounds: vi.fn((points: unknown) => points),
    },
  };
});


const USER = { latitude: 23.8103, longitude: 90.4125 };

function place(id: number, name: string, lat: number, extratags = {}) {
  return {
    place_id: id,
    osm_type: 'way',
    osm_id: id,
    lat: String(lat),
    lon: String(USER.longitude),
    type: 'hospital',
    name,
    extratags,
    address: { road: 'Test Road', city: 'Dhaka' },
  };
}

// Straight-line order: Plain Near, Filler 1..3, Square, Filler 4.
// Square has no phone in OSM, so the verified directory must fill 10616.
const PLACES = [
  place(1, 'Plain Near Hospital', 23.815),
  place(2, 'Filler One Hospital', 23.82),
  place(3, 'Filler Two Hospital', 23.825),
  place(4, 'Filler Three Hospital', 23.83),
  place(5, 'Square Hospital', 23.79, { emergency: 'yes' }),
  place(6, 'Filler Four Hospital', 23.835),
];

function json(body: unknown): Promise<Response> {
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(body),
  } as Response);
}

function setupFetch(osrmWorks: boolean) {
  const fetchMock = vi.fn((url: string) => {
    const parsed = new URL(url);
    if (parsed.hostname === 'nominatim.openstreetmap.org') return json(PLACES);
    if (
      parsed.hostname === 'router.project-osrm.org' &&
      parsed.pathname.startsWith('/table/v1/driving/')
    ) {
      if (!osrmWorks) return Promise.reject(new Error('offline'));
      // Durations in straight-line order: Square is fastest by road.
      return json({
        code: 'Ok',
        durations: [[0, 1200, 1500, 1600, 1700, 600, 1800]],
        distances: [[0, 1000, 2000, 3000, 4000, 5000, 6000]],
      });
    }
    if (
      (parsed.hostname === 'router.project-osrm.org' &&
        parsed.pathname.startsWith('/route/v1/driving/')) ||
      (parsed.hostname === 'routing.openstreetmap.de' &&
        (parsed.pathname.startsWith('/routed-bike/route/v1/driving/') ||
          parsed.pathname.startsWith('/routed-foot/route/v1/driving/')))
    ) {
      if (!osrmWorks) return Promise.reject(new Error('offline'));
      return json({
        code: 'Ok',
        routes: [
          {
            duration: 900,
            distance: 5000,
            geometry: {
              coordinates: [
                [USER.longitude, USER.latitude],
                [90.41, 23.8],
                [USER.longitude, 23.79],
              ],
            },
          },
        ],
      });
    }
    return Promise.reject(new Error(`unexpected fetch ${url}`));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  window.localStorage.clear();
  Object.defineProperty(window, 'isSecureContext', {
    value: true,
    configurable: true,
  });
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: (success: PositionCallback) =>
        success({
          coords: { ...USER, accuracy: 20 },
        } as GeolocationPosition),
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('EmergencyMap hospital ranking', () => {
  it('ranks by OSRM driving time, fills verified phone, draws animated route', async () => {
    const fetchMock = setupFetch(true);
    render(<EmergencyMap />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Find hospitals near me' }),
    );

    // Square (10 min drive, tertiary + emergency credit) beats the
    // straight-line-nearest Plain Near Hospital (20 min drive).
    await screen.findAllByRole('heading', { level: 3 });
    await waitFor(
      () =>
        expect(
          screen.getAllByRole('heading', { level: 3 })[0],
        ).toHaveTextContent('Square Hospital'),
      { timeout: 5000 },
    );
    // Travel-time text lands after the ranking heading (async OSRM
    // table), so wait for it instead of asserting synchronously —
    // the synchronous assert flaked in CI.
    await waitFor(
      () =>
        expect(
          screen.getAllByText(/≈ 15 min by car · 5\.0 km/)[0],
        ).toBeInTheDocument(),
      { timeout: 5000 },
    );
    await waitFor(() =>
      expect(
        screen.getByText(/Sorted by estimated driving time/),
      ).toBeInTheDocument(),
    );
    expect(screen.getAllByText(/Tertiary hospital/).length).toBeGreaterThan(0);

    // Missing OSM phone filled from the verified directory, tap-to-call.
    const call = await screen.findByRole('link', { name: 'Call 10616' });
    expect(call).toHaveAttribute('href', 'tel:10616');
    await waitFor(() =>
      expect(
        screen.getByText(/Number from official listing · last verified 2026-12-26/),
      ).toBeInTheDocument(),
    );

    // Google Maps driving directions from the user's location.
    const directions = screen.getAllByRole('link', { name: 'Directions (opens in a new tab)' })[0];
    expect(directions.getAttribute('href')).toContain(
      'google.com/maps/dir/?api=1',
    );
    expect(directions.getAttribute('href')).toContain('travelmode=driving');

    // One batch OSRM table request, and the animated road route is drawn.
    const tableCalls = fetchMock.mock.calls.filter(([url]) =>
      new URL(String(url)).pathname.startsWith('/table/v1/driving/'),
    );
    expect(tableCalls).toHaveLength(1);
    const route = await screen.findByTestId('hospital-route');
    expect(route).toHaveAttribute('data-route-source', 'osrm-route');
    // Interactive Leaflet map shell renders (tiles/markers are Leaflet's
    // own DOM; jsdom has no layout, so assert the shell + route state).
    await waitFor(() =>
      expect(screen.getByTestId('hospital-map')).toHaveAttribute(
        'data-route-source',
        'osrm-route',
      ),
    );
    // Map finished its async Leaflet setup (recenter control appears).
    expect(
      await screen.findByRole('button', { name: 'My location' }),
    ).toBeInTheDocument();

    // Show route switches the selected hospital.
    const plainCard = screen
      .getByRole('heading', { name: 'Plain Near Hospital' })
      .closest('div')?.parentElement as HTMLElement;
    fireEvent.click(
      within(plainCard).getByRole('button', { name: 'Show route' }),
    );
    expect(
      within(plainCard).getByRole('button', { name: 'Route shown on map' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(plainCard.closest('[data-selected]')).not.toBeNull();

    // Selecting a third hospital from the list also focuses it.
    const fillerCard = screen
      .getByRole('heading', { name: 'Filler One Hospital' })
      .closest('div')?.parentElement as HTMLElement;
    fireEvent.click(
      within(fillerCard).getByRole('button', { name: 'Show route' }),
    );
    expect(
      within(fillerCard).getByRole('button', { name: 'Route shown on map' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() =>
      expect(screen.getByTestId('hospital-map')).toHaveAttribute(
        'data-route-source',
        'osrm-route',
      ),
    );
  });

  it('switches travel mode: bike route fetched, bus links to Google transit', async () => {
    const fetchMock = setupFetch(true);
    render(<EmergencyMap />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Find hospitals near me' }),
    );
    await screen.findAllByRole('heading', { level: 3 });
    const bike = await screen.findByRole('button', { name: /Bike/ });
    fireEvent.click(bike);
    expect(bike).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([url]) => {
          const parsed = new URL(String(url));
          return (
            parsed.hostname === 'routing.openstreetmap.de' &&
            parsed.pathname.startsWith('/routed-bike/route/v1/driving/')
          );
        }),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(screen.getAllByText(/by bike/).length).toBeGreaterThan(0),
    );
    fireEvent.click(screen.getByRole('button', { name: /Bus/ }));
    await waitFor(
      () =>
        expect(
          screen.getAllByText(/bus times in Google Maps/).length,
        ).toBeGreaterThan(0),
      { timeout: 5000 },
    );
    // Transit directions links render with the mode switch; wait for
    // them instead of asserting synchronously (same race as ranking).
    await waitFor(() => {
      const directions = screen.getAllByRole('link', { name: 'Directions (opens in a new tab)' });
      expect(
        directions.some((a) => {
          const href = a.getAttribute('href');
          return (
            href !== null &&
            new URL(href).searchParams.get('travelmode') === 'transit'
          );
        }),
      ).toBe(true);
    });
  });

  it('falls back to clearly labelled straight-line order when OSRM fails', async () => {
    setupFetch(false);
    render(<EmergencyMap />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Find hospitals near me' }),
    );

    await screen.findAllByRole('heading', { level: 3 });
    await waitFor(
      () =>
        expect(
          screen.getByText(/Driving routes are unavailable/),
        ).toBeInTheDocument(),
      { timeout: 5000 },
    );
    // Straight-line order with the same capped credit: Square (2.3 km,
    // tertiary + emergency) still leads Plain Near (0.5 km, no credit
    // signals) — and every distance is labelled straight-line. Heading
    // order/labels land with the async fallback, so wait for them.
    await waitFor(() =>
      expect(screen.getAllByRole('heading', { level: 3 })[0]).toHaveTextContent(
        'Square Hospital',
      ),
    );
    await waitFor(() =>
      expect(
        screen.getAllByText(/straight-line; driving route unavailable/).length,
      ).toBeGreaterThan(0),
    );
    const route = await screen.findByTestId('hospital-route');
    expect(route).toHaveAttribute('data-route-source', 'straight-line');
  });

  it('shows the ranking explanation and controls in Bangla', async () => {
    window.localStorage.setItem('psw_language', 'bn');
    setupFetch(true);
    render(<EmergencyMap />);
    fireEvent.click(
      screen.getByRole('button', { name: 'আমার কাছের হাসপাতাল খুঁজুন' }),
    );

    await waitFor(
      () =>
        expect(
          screen.getByText(/আনুমানিক গাড়ির সময় অনুযায়ী সাজানো/),
        ).toBeInTheDocument(),
      { timeout: 5000 },
    );
    // Call link + travel-time text arrive with the async route fetch
    // (the race that flaked in the English ranking test) — wait for
    // them instead of asserting synchronously.
    const call = await screen.findByRole('link', { name: 'কল করুন 10616' });
    expect(call).toHaveAttribute('href', 'tel:10616');
    await waitFor(() =>
      expect(
        screen.getAllByRole('button', { name: 'রুট দেখুন' }).length,
      ).toBeGreaterThan(0),
    );
    await waitFor(
      () =>
        expect(screen.getAllByText(/মিনিট গাড়িতে/).length).toBeGreaterThan(0),
      { timeout: 5000 },
    );
  });
});

describe('hospitalCopyText (#473)', () => {
  const tr = (en: string) => en;
  it('copies only card data, keeps source wording, no coordinates', () => {
    const text = hospitalCopyText(
      {
        id: 'h1',
        name: 'Example Hospital',
        address: '1 Road, Dhaka',
        phone: '01712345678',
        phoneSource: 'directory',
        phoneVerifiedOn: '2026-12-28',
        latitude: 23.81,
        longitude: 90.41,
        distanceKm: 1.2,
      },
      '1.2 km away',
      tr,
    );
    expect(text).toContain('Example Hospital');
    expect(text).toContain('1 Road, Dhaka');
    expect(text).toContain('01712345678');
    expect(text).toContain('last verified 2026-12-28');
    expect(text).toContain('1.2 km away');
    expect(text).not.toContain('23.81');
    expect(text).not.toContain('90.41');
  });

  it('omits missing address/phone instead of inventing them', () => {
    const text = hospitalCopyText(
      {
        id: 'h2',
        name: 'No Phone Hospital',
        latitude: 23.8,
        longitude: 90.4,
        distanceKm: 2,
      },
      '2.0 km away',
      tr,
    );
    expect(text).toBe('No Phone Hospital\n2.0 km away');
  });
});
