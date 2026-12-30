/**
 * F25 — Feature flags & kill switch (free, client-side only).
 *
 * Safe defaults ship in code. An admin can publish a `siteContent` item
 * (section `general`, title `feature-flags`, body = JSON like
 * `{"version":1,"flags":{"aiChat":false}}`) through the existing Admin
 * Console; signed-in clients read it via useSiteContent, cache the last
 * good copy on-device, and fall back to defaults offline / as guest
 * (siteContent is readable by verified users only).
 *
 * Crisis surfaces are NEVER flaggable: Panic Mode, 999, helplines and
 * offline tools are not in the flag list, and unknown keys in remote
 * JSON are ignored, so a bad publish cannot switch them off.
 */
export const FEATURE_FLAG_KEYS = [
  'aiChat',
  'mapTiles',
  'autoEmail',
  'learningAi',
] as const;

export type FeatureFlagKey = (typeof FEATURE_FLAG_KEYS)[number];
export type FeatureFlags = Record<FeatureFlagKey, boolean>;

export const FEATURE_FLAGS_VERSION = 1;

export const DEFAULT_FEATURE_FLAGS: FeatureFlags = {
  aiChat: true,
  mapTiles: true,
  autoEmail: true,
  learningAi: true,
};

/** Surfaces that must never be switched off by any flag or remote config. */
export const NEVER_FLAGGABLE = [
  'panicMode',
  'emergency999',
  'helplines',
  'offlineTools',
] as const;

const CACHE_KEY = 'psw_feature_flags_cache_v1';

/**
 * Parse remote/cached JSON into flags. Only known keys with boolean
 * values are honoured; anything else (unknown keys incl. crisis
 * surfaces, wrong types, malformed JSON) falls back to defaults.
 */
export function parseFeatureFlags(raw: unknown): FeatureFlags {
  const flags: FeatureFlags = { ...DEFAULT_FEATURE_FLAGS };
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return flags;
    }
  }
  if (!value || typeof value !== 'object') return flags;
  const record = value as Record<string, unknown>;
  const inner =
    record.flags && typeof record.flags === 'object'
      ? (record.flags as Record<string, unknown>)
      : record;
  for (const key of FEATURE_FLAG_KEYS) {
    if (typeof inner[key] === 'boolean') flags[key] = inner[key];
  }
  return flags;
}

export function readCachedFeatureFlags(
  storage: Pick<Storage, 'getItem'> | null = safeStorage(),
): FeatureFlags {
  if (!storage) return { ...DEFAULT_FEATURE_FLAGS };
  try {
    const raw = storage.getItem(CACHE_KEY);
    return raw ? parseFeatureFlags(raw) : { ...DEFAULT_FEATURE_FLAGS };
  } catch {
    return { ...DEFAULT_FEATURE_FLAGS };
  }
}

export function cacheFeatureFlags(
  flags: FeatureFlags,
  storage: Pick<Storage, 'setItem'> | null = safeStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(
      CACHE_KEY,
      JSON.stringify({ version: FEATURE_FLAGS_VERSION, flags }),
    );
  } catch {
    /* cache is best-effort; defaults remain safe */
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
