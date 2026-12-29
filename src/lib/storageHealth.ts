/**
 * On-device storage health (#515): how much space this app is using
 * on this device, and whether the browser has marked that storage
 * persistent (protected from automatic eviction under storage
 * pressure).
 *
 * Rules kept here:
 * - Persistence is requested ONLY from an explicit user action (the
 *   Settings button) — never on first paint, never automatically.
 *   Some browsers show a permission prompt for persist(); a surprise
 *   prompt during a calm moment would be hostile.
 * - Everything degrades silently where the Storage API is missing
 *   (older Safari) or throws: callers get `supported: false` /
 *   nulls, never an exception, and the UI simply says so.
 * - No user data leaves the device: estimate() returns byte counts
 *   only, and nothing here touches the network or analytics.
 */

export interface StorageHealth {
  /** navigator.storage with estimate() exists in this browser. */
  supported: boolean;
  /** Approximate bytes used by this origin; null when unknown. */
  usageBytes: number | null;
  /** Approximate bytes available to this origin; null when unknown. */
  quotaBytes: number | null;
  /**
   * true = browser will not auto-evict; false = may evict under
   * pressure; null = cannot tell (API missing or it threw).
   */
  persisted: boolean | null;
  /** Whether this browser offers a persist() request at all. */
  canRequestPersist: boolean;
}

interface StorageManagerLike {
  estimate?: () => Promise<{ usage?: number; quota?: number }>;
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
}

function storageManager(): StorageManagerLike | null {
  try {
    const candidate = navigator.storage as StorageManagerLike | undefined;
    return candidate && typeof candidate === 'object' ? candidate : null;
  } catch {
    return null;
  }
}

const finiteOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : null;

/** Read current usage + persistence state. Never throws. */
export async function readStorageHealth(): Promise<StorageHealth> {
  const manager = storageManager();
  const canRequestPersist = typeof manager?.persist === 'function';
  if (!manager || typeof manager.estimate !== 'function') {
    return {
      supported: false,
      usageBytes: null,
      quotaBytes: null,
      persisted: null,
      canRequestPersist,
    };
  }

  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;
  try {
    const estimate = await manager.estimate();
    usageBytes = finiteOrNull(estimate?.usage);
    quotaBytes = finiteOrNull(estimate?.quota);
  } catch {
    // Estimate refused: usage stays unknown, persistence may still read.
  }

  let persisted: boolean | null = null;
  if (typeof manager.persisted === 'function') {
    try {
      persisted = Boolean(await manager.persisted());
    } catch {
      persisted = null;
    }
  }

  return {
    supported: true,
    usageBytes,
    quotaBytes,
    persisted,
    canRequestPersist,
  };
}

/**
 * Ask the browser to protect this app's on-device storage from
 * automatic eviction. Call ONLY from an explicit user action.
 * Resolves to the resulting persisted state, or null when the API is
 * unavailable/throws. A `false` answer is final for this attempt —
 * callers must not nag or retry on their own.
 */
export async function requestPersistentStorage(): Promise<boolean | null> {
  const manager = storageManager();
  if (!manager || typeof manager.persist !== 'function') return null;
  try {
    return Boolean(await manager.persist());
  } catch {
    return null;
  }
}
