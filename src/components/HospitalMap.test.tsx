import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HospitalMap } from './HospitalMap';
import type { Hospital } from '../lib/hospitals';

// Leaflet needs real layout, so mock the surface HospitalMap uses and
// capture the markers it creates: clustering decisions, badge labels,
// tap-to-zoom and the identical-coordinates list are ours to assert.
interface MockMarker {
  latlng: [number, number];
  options: {
    title?: string;
    alt?: string;
    keyboard?: boolean;
    icon?: { className?: string; html?: string };
  };
  handlers: Record<string, () => void>;
  popup: HTMLElement | null;
  element: HTMLElement;
  openPopup: ReturnType<typeof vi.fn>;
}

const state = vi.hoisted(() => ({
  zoom: 15,
  markers: [] as MockMarker[],
  mapHandlers: {} as Record<string, () => void>,
  fitBounds: vi.fn(),
  setView: vi.fn(),
  invalidateSize: vi.fn(),
  resizeCb: null as null | (() => void),
}));

vi.mock('leaflet/dist/leaflet.css', () => ({}));
vi.mock('leaflet', () => {
  const layer = () => {
    const group: {
      __markers: MockMarker[];
      addTo: ReturnType<typeof vi.fn>;
      clearLayers: () => void;
      on: ReturnType<typeof vi.fn>;
      setLatLngs: ReturnType<typeof vi.fn>;
      setStyle: ReturnType<typeof vi.fn>;
    } = {
      __markers: [],
      addTo: vi.fn().mockReturnThis(),
      // Mirror Leaflet: clearing a layer group removes its markers, so
      // rebuilds on zoom/selection replace rather than accumulate.
      clearLayers: () => {
        state.markers = state.markers.filter(
          (m) => !group.__markers.includes(m),
        );
        group.__markers = [];
      },
      on: vi.fn().mockReturnThis(),
      setLatLngs: vi.fn(),
      setStyle: vi.fn(),
    };
    return group;
  };
  const map = {
    attributionControl: { setPrefix: vi.fn() },
    fitBounds: state.fitBounds,
    setView: state.setView,
    getZoom: () => state.zoom,
    getSize: () => ({ x: 360, y: 420 }),
    invalidateSize: state.invalidateSize,
    remove: vi.fn(),
    on: (event: string, cb: () => void) => {
      state.mapHandlers[event] = cb;
    },
  };
  return {
    default: {
      map: vi.fn(() => map),
      tileLayer: vi.fn(layer),
      layerGroup: vi.fn(layer),
      polyline: vi.fn(layer),
      circle: vi.fn(layer),
      marker: vi.fn(
        (latlng: [number, number], options: MockMarker['options']) => {
          const marker: MockMarker = {
            latlng,
            options,
            handlers: {},
            popup: null,
            element: document.createElement('div'),
            openPopup: vi.fn(),
          };
          const api = {
            addTo: (target: { __markers?: MockMarker[] }) => {
              target.__markers?.push(marker);
              return api;
            },
            on: (event: string, cb: () => void) => {
              marker.handlers[event] = cb;
              return api;
            },
            bindPopup: (popup: HTMLElement) => {
              marker.popup = popup;
              return api;
            },
            openPopup: marker.openPopup,
            getPopup: () => ({ getElement: () => undefined }),
            getLatLng: () => ({ lat: latlng[0], lng: latlng[1] }),
            getElement: () => marker.element,
          };
          state.markers.push(marker);
          return api;
        },
      ),
      divIcon: vi.fn((options: unknown) => options),
      control: { zoom: vi.fn(() => ({ addTo: vi.fn() })) },
      latLngBounds: vi.fn((points: unknown) => points),
    },
  };
});

const LOCATION = { latitude: 23.81, longitude: 90.4125 };

function hospital(
  id: string,
  name: string,
  latitude: number,
  longitude = 90.4125,
): Hospital {
  return { id, name, latitude, longitude, distanceKm: 1, phone: '10616' };
}

// A and B are ~111 m apart: overlapping discs at zoom 15, separate at 17.
const NEAR = [
  hospital('a', 'Alpha Hospital', 23.81),
  hospital('b', 'Beta Hospital', 23.811),
  hospital('c', 'Far Hospital', 23.85, 90.45),
];
const IDENTICAL = [
  hospital('a', 'Alpha Hospital', 23.81),
  hospital('b', 'Beta Hospital', 23.81),
];

function renderMap(hospitals: Hospital[], onSelect = vi.fn()) {
  render(
    <HospitalMap
      location={LOCATION}
      hospitals={hospitals}
      selectedId={hospitals[0].id}
      routePath={null}
      distanceLabel={() => '≈ 5 min drive · 1.0 km'}
      onSelect={onSelect}
      onUnavailable={vi.fn()}
    />,
  );
  return onSelect;
}

const hospitalMarkers = () =>
  state.markers.filter(
    (m) => m.options.icon?.className !== 'hospital-map-user-icon',
  );

// Leaflet loads via dynamic import and markers are built in an effect after
// `ready` flips, so the "My location" button can appear a tick before any
// marker exists (this raced on main CI). Always wait for the markers.
const waitForHospitalMarkers = async (count: number) => {
  await waitFor(() => expect(hospitalMarkers()).toHaveLength(count));
  return hospitalMarkers();
};

beforeEach(() => {
  window.localStorage.clear();
  state.zoom = 15;
  state.markers = [];
  state.mapHandlers = {};
  state.fitBounds.mockClear();
  state.setView.mockClear();
  state.invalidateSize.mockClear();
  state.resizeCb = null;
  // Capture the ResizeObserver callback so tests can fire resizes (#415).
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        state.resizeCb = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

describe('HospitalMap marker clustering (#431)', () => {
  it('groups overlapping markers into a count badge, sparse stay numbered', async () => {
    renderMap(NEAR);
    await screen.findByRole('button', { name: 'My location' });

    const markers = await waitForHospitalMarkers(2);
    const [cluster, single] = markers;
    expect(cluster.options.icon?.className).toBe('hospital-map-cluster-icon');
    expect(cluster.options.icon?.html).toContain('>2<');
    expect(cluster.options.title).toBe(
      '2 hospitals grouped here. Activate to zoom in.',
    );
    expect(cluster.options.alt).toBe(cluster.options.title);
    expect(cluster.options.keyboard).toBe(true);
    expect(single.options.title).toBe('3. Far Hospital');
    await waitFor(() =>
      expect(screen.getByTestId('hospital-map')).toHaveAttribute(
        'data-clustered',
        '2',
      ),
    );
    expect(
      await screen.findByText(/Grouped hospitals: tap a count badge/),
    ).toBeInTheDocument();
  });

  it('tapping a cluster zooms toward its hospitals, then it splits', async () => {
    renderMap(NEAR);
    await screen.findByRole('button', { name: 'My location' });
    state.fitBounds.mockClear();

    const [cluster] = await waitForHospitalMarkers(2);
    act(() => cluster.handlers.click());
    expect(state.fitBounds).toHaveBeenCalledWith(
      [
        [23.81, 90.4125],
        [23.811, 90.4125],
      ],
      expect.objectContaining({ maxZoom: 18 }),
    );

    // Zooming in separates the pair into their numbered markers.
    state.zoom = 17;
    act(() => state.mapHandlers.zoomend());
    await waitFor(() =>
      expect(screen.getByTestId('hospital-map')).toHaveAttribute(
        'data-clustered',
        '0',
      ),
    );
    await waitFor(() =>
      expect(hospitalMarkers().map((m) => m.options.title)).toEqual([
        '1. Alpha Hospital',
        '2. Beta Hospital',
        '3. Far Hospital',
      ]),
    );
  });

  it('lists identical-coordinate hospitals with select + directions', async () => {
    const onSelect = renderMap(IDENTICAL);
    await screen.findByRole('button', { name: 'My location' });

    const markers = await waitForHospitalMarkers(1);
    expect(markers[0].options.title).toBe(
      '2 hospitals at the same location. Activate to list them.',
    );
    const popup = markers[0].popup;
    expect(popup).not.toBeNull();
    expect(popup?.textContent).toContain('2 hospitals at this location');
    const choose = [...(popup?.querySelectorAll('button') ?? [])];
    expect(choose.map((b) => b.textContent)).toEqual([
      '1. Alpha Hospital',
      '2. Beta Hospital',
    ]);
    const directions = [...(popup?.querySelectorAll('a') ?? [])].filter(
      (a) => a.textContent === 'Directions (opens in a new tab)',
    );
    expect(directions).toHaveLength(2);
    expect(directions[0].getAttribute('href')).toContain(
      'google.com/maps/dir/?api=1',
    );
    fireEvent.click(choose[1]);
    expect(onSelect).toHaveBeenCalledWith('b');
  });

  it('labels the cluster badge and hint in Bangla', async () => {
    window.localStorage.setItem('psw_language', 'bn');
    renderMap(NEAR);
    await screen.findByRole('button', { name: 'আমার লোকেশন' });

    const markers = await waitForHospitalMarkers(2);
    expect(markers[0].options.title).toBe(
      'এখানে 2টি হাসপাতাল গ্রুপ করা। জুম করতে সক্রিয় করুন।',
    );
    expect(
      await screen.findByText(/গ্রুপ করা হাসপাতাল: জুম করতে বা তালিকা দেখতে/),
    ).toBeInTheDocument();
  });
});

describe('HospitalMap container resize (#415)', () => {
  it('re-measures (invalidateSize, no pan) on container resize after the initial callback', async () => {
    renderMap(NEAR);
    await screen.findByRole('button', { name: 'My location' });
    await waitFor(() => expect(state.resizeCb).not.toBeNull());
    state.invalidateSize.mockClear();
    // Initial ResizeObserver callback only reports creation size.
    act(() => state.resizeCb?.());
    expect(state.invalidateSize).not.toHaveBeenCalled();
    // A real resize re-measures without panning the user's view.
    act(() => state.resizeCb?.());
    expect(state.invalidateSize).toHaveBeenCalledWith({ pan: false });
    act(() => state.resizeCb?.());
    expect(state.invalidateSize).toHaveBeenCalledTimes(2);
  });
});
