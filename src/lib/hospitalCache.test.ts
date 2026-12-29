import { beforeEach, describe, expect, it } from 'vitest';
import {
  LAST_HOSPITAL_SEARCH_TTL_MS,
  clearLastHospitalSearch,
  lastHospitalSearchStorageKey,
  loadLastHospitalSearch,
  saveLastHospitalSearch,
} from './hospitalCache';
import type { Hospital } from './hospitals';
import { clearPin, setPin } from './pinLock';

const hospital = (over: Partial<Hospital> = {}): Hospital => ({
  id: 'osm-1',
  name: 'Square Hospital',
  phone: '10616',
  phoneSource: 'directory',
  phoneSourceDetail: 'https://www.squarehospital.com',
  phoneVerifiedOn: '2026-12-26',
  address: 'Panthapath, Dhaka',
  tertiary: true,
  latitude: 23.7529,
  longitude: 90.3817,
  distanceKm: 2.4,
  ...over,
});

describe('offline last hospital search (#477)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    clearPin();
  });

  it('saves results without any coordinates and loads them back', () => {
    const now = 1_700_000_000_000;
    saveLastHospitalSearch([hospital()], 5, 'Dhaka', now);
    const raw = localStorage.getItem(lastHospitalSearchStorageKey()) ?? '';
    expect(raw).not.toContain('23.7529');
    expect(raw).not.toContain('90.3817');
    expect(raw).not.toContain('latitude');
    expect(raw).not.toContain('longitude');
    const loaded = loadLastHospitalSearch(now + 1000);
    expect(loaded?.areaLabel).toBe('Dhaka');
    expect(loaded?.hospitals).toEqual([
      {
        id: 'osm-1',
        name: 'Square Hospital',
        address: 'Panthapath, Dhaka',
        phone: '10616',
        phoneSource: 'directory',
        phoneSourceDetail: 'https://www.squarehospital.com',
        phoneVerifiedOn: '2026-12-26',
        emergency: undefined,
        tertiary: true,
        specialized: undefined,
        distanceKm: 2.4,
      },
    ]);
  });

  it('expires after the TTL and clears itself', () => {
    const now = 1_700_000_000_000;
    saveLastHospitalSearch([hospital()], 5, 'Dhaka', now);
    expect(loadLastHospitalSearch(now + LAST_HOSPITAL_SEARCH_TTL_MS + 1)).toBeNull();
    expect(localStorage.getItem(lastHospitalSearchStorageKey())).toBeNull();
  });

  it('clear removes the saved search; empty results save nothing', () => {
    saveLastHospitalSearch([], 5, 'Dhaka', 1000);
    expect(loadLastHospitalSearch(1000)).toBeNull();
    saveLastHospitalSearch([hospital()], 5, 'Dhaka', 1000);
    clearLastHospitalSearch();
    expect(loadLastHospitalSearch(1000)).toBeNull();
  });

  it('PIN-locked sessions cannot read the saved search', async () => {
    const now = Date.now();
    saveLastHospitalSearch([hospital()], 5, 'Dhaka', now);
    await setPin('1234');
    sessionStorage.clear();
    expect(loadLastHospitalSearch(now + 1000)).toBeNull();
  });

  it('corrupt saved data loads as nothing', () => {
    localStorage.setItem(lastHospitalSearchStorageKey(), '{not json');
    expect(loadLastHospitalSearch()).toBeNull();
    localStorage.setItem(
      lastHospitalSearchStorageKey(),
      JSON.stringify({ savedAt: Date.now(), hospitals: [{ id: 1 }] }),
    );
    expect(loadLastHospitalSearch()).toBeNull();
  });
});
