import { describe, expect, it } from 'vitest';
import {
  cacheFeatureFlags,
  DEFAULT_FEATURE_FLAGS,
  NEVER_FLAGGABLE,
  parseFeatureFlags,
  readCachedFeatureFlags,
} from './featureFlags';

describe('F25 feature flags', () => {
  it('defaults everything on', () => {
    expect(parseFeatureFlags(null)).toEqual(DEFAULT_FEATURE_FLAGS);
    expect(parseFeatureFlags('not json')).toEqual(DEFAULT_FEATURE_FLAGS);
    expect(parseFeatureFlags(42)).toEqual(DEFAULT_FEATURE_FLAGS);
  });

  it('honours known boolean flags from remote JSON', () => {
    expect(
      parseFeatureFlags(
        '{"version":1,"flags":{"aiChat":false,"mapTiles":false}}',
      ),
    ).toEqual({ ...DEFAULT_FEATURE_FLAGS, aiChat: false, mapTiles: false });
  });

  it('ignores unknown keys — crisis surfaces can never be flagged off', () => {
    const parsed = parseFeatureFlags({
      flags: {
        panicMode: false,
        emergency999: false,
        helplines: false,
        offlineTools: false,
        autoEmail: 'no',
        learningAi: false,
      },
    }) as Record<string, unknown>;
    for (const key of NEVER_FLAGGABLE) expect(parsed[key]).toBeUndefined();
    expect(parsed.autoEmail).toBe(true); // non-boolean ignored
    expect(parsed.learningAi).toBe(false);
  });

  it('round-trips through the on-device cache', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    cacheFeatureFlags({ ...DEFAULT_FEATURE_FLAGS, aiChat: false }, storage);
    expect(readCachedFeatureFlags(storage).aiChat).toBe(false);
    expect(readCachedFeatureFlags(null)).toEqual(DEFAULT_FEATURE_FLAGS);
  });
});
