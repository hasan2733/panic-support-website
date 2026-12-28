import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import {
  DEFAULT_CALM_SETUP,
  calmSetupStorageKey,
  clearCalmSetupCache,
  flushCalmSetupWrites,
  readCalmSetupAsync,
  saveCalmSetup,
} from '../lib/calmSetup';
import { __resetActiveDataScopeForTests } from '../lib/dataStores';
import { useCalmSetup } from './useCalmSetup';

const stored = {
  ...structuredClone(DEFAULT_CALM_SETUP),
  plan: ['orient', 'card'] as const,
  cardMessage: 'please stay near me',
  preferNonBreathing: true,
};

describe('useCalmSetup encrypted hydration (issue #381)', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    __resetActiveDataScopeForTests();
    clearCalmSetupCache(null);
  });

  it('hydrates the plan after reload and refuses stale saves while pending', async () => {
    saveCalmSetup({ ...stored, plan: [...stored.plan] }, null);
    await flushCalmSetupWrites(null);
    const rawBefore = localStorage.getItem(calmSetupStorageKey(null));
    expect(rawBefore).not.toContain('stay near me');

    // Reload: memory cache gone, decryption has not landed yet.
    clearCalmSetupCache(null);
    const { result } = renderHook(() => useCalmSetup());
    expect(result.current[2]).toBe(true);
    // A stale-default save during pending must not overwrite the card.
    act(() => {
      result.current[1](structuredClone(DEFAULT_CALM_SETUP));
    });
    await waitFor(() => expect(result.current[2]).toBe(false));
    expect(result.current[0].cardMessage).toBe('please stay near me');
    expect(result.current[0].plan).toEqual(['orient', 'card']);
    expect(result.current[0].preferNonBreathing).toBe(true);
    await expect(readCalmSetupAsync(null)).resolves.toMatchObject({
      cardMessage: 'please stay near me',
    });

    // Once hydrated, updates persist (encrypted) as before.
    act(() => {
      result.current[1]({ ...result.current[0], discreet: true });
    });
    await flushCalmSetupWrites(null);
    expect(localStorage.getItem(calmSetupStorageKey(null))).not.toContain(
      'stay near me',
    );
    clearCalmSetupCache(null);
    await expect(readCalmSetupAsync(null)).resolves.toMatchObject({
      cardMessage: 'please stay near me',
      discreet: true,
    });
  });

  it('enabled=false never reads or saves the stored setup', async () => {
    saveCalmSetup({ ...stored, plan: [...stored.plan] }, null);
    await flushCalmSetupWrites(null);
    clearCalmSetupCache(null);
    const { result } = renderHook(() => useCalmSetup(false));
    expect(result.current[0]).toEqual(DEFAULT_CALM_SETUP);
    expect(result.current[2]).toBe(false);
    act(() => {
      result.current[1]({
        ...structuredClone(DEFAULT_CALM_SETUP),
        cardMessage: 'should not save',
      });
    });
    await flushCalmSetupWrites(null);
    clearCalmSetupCache(null);
    await expect(readCalmSetupAsync(null)).resolves.toMatchObject({
      cardMessage: 'please stay near me',
    });
  });
});
