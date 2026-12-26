import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmergencyMap } from './EmergencyMap';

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
    if (parsed.pathname.startsWith('/table/v1/driving/')) {
      if (!osrmWorks) return Promise.reject(new Error('offline'));
      // Durations in straight-line order: Square is fastest by road.
      return json({
        code: 'Ok',
        durations: [[0, 1200, 1500, 1600, 1700, 600, 1800]],
        distances: [[0, 1000, 2000, 3000, 4000, 5000, 6000]],
      });
    }
    if (parsed.pathname.startsWith('/route/v1/driving/')) {
      if (!osrmWorks) return Promise.reject(new Error('offline'));
      return json({
        code: 'Ok',
        routes: [
          {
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
    await waitFor(() =>
      expect(screen.getAllByRole('heading', { level: 3 })[0]).toHaveTextContent(
        'Square Hospital',
      ),
    );
    expect(
      screen.getByText(/≈ 10 min drive · 5\.0 km by road/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Sorted by estimated driving time/),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Tertiary hospital/).length).toBeGreaterThan(0);

    // Missing OSM phone filled from the verified directory, tap-to-call.
    const call = screen.getByRole('link', { name: 'Call 10616' });
    expect(call).toHaveAttribute('href', 'tel:10616');
    expect(
      screen.getByText('(number from official listing)'),
    ).toBeInTheDocument();

    // Google Maps driving directions from the user's location.
    const directions = screen.getAllByRole('link', { name: 'Directions' })[0];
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
    expect(route).toHaveAttribute('data-route-source', 'osrm-driving');
    expect(route.querySelector('polyline.hospital-route-line')).not.toBeNull();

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
  });

  it('falls back to clearly labelled straight-line order when OSRM fails', async () => {
    setupFetch(false);
    render(<EmergencyMap />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Find hospitals near me' }),
    );

    await screen.findAllByRole('heading', { level: 3 });
    await waitFor(() =>
      expect(
        screen.getByText(/Driving routes are unavailable/),
      ).toBeInTheDocument(),
    );
    // Straight-line order with the same capped credit: Square (2.3 km,
    // tertiary + emergency) still leads Plain Near (0.5 km, no credit
    // signals) — and every distance is labelled straight-line.
    expect(screen.getAllByRole('heading', { level: 3 })[0]).toHaveTextContent(
      'Square Hospital',
    );
    expect(
      screen.getAllByText(/straight-line; driving route unavailable/).length,
    ).toBeGreaterThan(0);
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

    await waitFor(() =>
      expect(
        screen.getByText(/আনুমানিক গাড়ির সময় অনুযায়ী সাজানো/),
      ).toBeInTheDocument(),
    );
    expect(screen.getByRole('link', { name: 'কল করুন 10616' })).toHaveAttribute(
      'href',
      'tel:10616',
    );
    expect(
      screen.getAllByRole('button', { name: 'রুট দেখুন' }).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText(/মিনিট গাড়িতে/).length).toBeGreaterThan(0);
  });
});
