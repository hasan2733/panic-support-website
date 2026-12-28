/**
 * Data-saver crisis mode preference + slow-connection detection (#388).
 *
 * The mode itself is the standalone text-first page at /crisis.html
 * (public/crisis.html + public/crisis.js): 999 first, verified
 * helplines, breathing + grounding as pure text, EN/BN toggle, clear
 * exit, and no images/audio/AI/map requests. It is precached by the
 * service worker, so it works offline after the first visit, and its
 * transferred size is budget-tested in CI (<50KB, see
 * scripts/check-bundle-size.mjs).
 *
 * This module only remembers the choice on this device. It is a
 * device preference, not user data: it works the same for guests and
 * signed-in users, is never exported or synced, and survives
 * wipe/logout so a weak-connection device stays light (registered in
 * dataStores as device-only, like guestMode).
 */

export const DATA_SAVER_KEY = 'psw_data_saver';
export const CRISIS_PAGE_PATH = '/crisis.html';

export interface DataSaverPreference {
  /** User opted in: panic entry points open the text-first page. */
  on: boolean;
  /** User dismissed the slow-connection suggestion; do not nag again. */
  suggestionDismissed: boolean;
}

const DEFAULT_PREFERENCE: DataSaverPreference = {
  on: false,
  suggestionDismissed: false,
};

export function readDataSaverPreference(): DataSaverPreference {
  try {
    const raw = localStorage.getItem(DATA_SAVER_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCE };
    const parsed = JSON.parse(raw) as Partial<DataSaverPreference>;
    return {
      on: parsed.on === true,
      suggestionDismissed: parsed.suggestionDismissed === true,
    };
  } catch {
    return { ...DEFAULT_PREFERENCE };
  }
}

export function writeDataSaverPreference(
  patch: Partial<DataSaverPreference>,
): DataSaverPreference {
  const next = { ...readDataSaverPreference(), ...patch };
  try {
    localStorage.setItem(DATA_SAVER_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable: the choice still applies via navigation */
  }
  return next;
}

export function isDataSaverOn(): boolean {
  return readDataSaverPreference().on;
}

/** Minimal shape of the Network Information API we rely on. */
export interface ConnectionLike {
  effectiveType?: string;
  saveData?: boolean;
  downlink?: number;
}

/**
 * True when the connection looks 2G-class or the user asked the
 * browser to save data. Unknown/absent API (Safari, Firefox) is not
 * treated as slow: no suggestion without evidence.
 */
export function isSlowConnection(
  connection: ConnectionLike | undefined | null,
): boolean {
  if (!connection) return false;
  if (connection.saveData === true) return true;
  const type = connection.effectiveType;
  if (type === 'slow-2g' || type === '2g') return true;
  // effectiveType can lag reality; a very low measured downlink on a
  // nominally-3g link is still a crisis-page connection.
  if (
    type === '3g' &&
    typeof connection.downlink === 'number' &&
    connection.downlink > 0 &&
    connection.downlink < 0.4
  ) {
    return true;
  }
  return false;
}

export function currentConnection(): ConnectionLike | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as Navigator & { connection?: ConnectionLike })
    .connection;
}

/**
 * Whether to suggest data-saver mode right now: slow connection, not
 * already on, and not previously dismissed.
 */
export function shouldSuggestDataSaver(
  preference: DataSaverPreference,
  connection: ConnectionLike | undefined | null,
): boolean {
  if (preference.on || preference.suggestionDismissed) return false;
  return isSlowConnection(connection);
}

/** Navigate to the standalone text-first crisis page. */
export function openCrisisPage(): void {
  window.location.assign(CRISIS_PAGE_PATH);
}
