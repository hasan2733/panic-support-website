/**
 * Opt-in gate for Islamic comfort content (issue #125).
 *
 * Islamic reflections (Qur'an verses, duas, sheikh notes, dhikr) are hidden
 * by default and shown only after the user explicitly opts in. The choice is
 * stored ONLY in this device's localStorage: it is never synced to the
 * account, never shared, and can be turned off at any time. General
 * motivational content stays completely separate and is unaffected.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  DATA_SCOPE_CHANGED_EVENT,
  getActiveDataScope,
  scopedKey,
  type DataScope,
} from '../lib/dataStores';

export const ISLAMIC_COMFORT_STORAGE_KEY = 'psw_islamic_comfort_opt_in';

/**
 * Account-scoped key; the guest scope keeps the historical key.
 * Opting in on one account never shows Islamic content to another
 * account (or a guest) on the same device.
 */
export const islamicComfortStorageKey = (
  scope: DataScope = getActiveDataScope(),
) => scopedKey(ISLAMIC_COMFORT_STORAGE_KEY, scope);

interface IslamicComfort {
  optedIn: boolean;
  setOptedIn: (optedIn: boolean) => void;
}

const IslamicComfortContext = createContext<IslamicComfort | null>(null);

export function readIslamicComfortOptIn(
  scope: DataScope = getActiveDataScope(),
): boolean {
  try {
    return localStorage.getItem(islamicComfortStorageKey(scope)) === 'true';
  } catch {
    return false;
  }
}

function writeIslamicComfortOptIn(
  optedIn: boolean,
  scope: DataScope = getActiveDataScope(),
) {
  try {
    localStorage.setItem(islamicComfortStorageKey(scope), String(optedIn));
  } catch {
    // Storage unavailable (private mode): the in-memory choice still applies
    // for this session, and content stays hidden on the next visit.
  }
}

export function IslamicComfortProvider({ children }: { children: ReactNode }) {
  const [optedIn, setOptedInState] = useState(() => readIslamicComfortOptIn());

  // Account switch / sign-out: re-read the new scope's choice so the
  // previous account's opt-in never carries over.
  useEffect(() => {
    const onScope = () => setOptedInState(readIslamicComfortOptIn());
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, onScope);
    // Cross-tab: another tab toggling the opt-in updates this tab too.
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === islamicComfortStorageKey()) onScope();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, onScope);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setOptedIn = useCallback((next: boolean) => {
    writeIslamicComfortOptIn(next);
    setOptedInState(next);
  }, []);

  return (
    <IslamicComfortContext.Provider value={{ optedIn, setOptedIn }}>
      {children}
    </IslamicComfortContext.Provider>
  );
}

export function useIslamicComfort(): IslamicComfort {
  const value = useContext(IslamicComfortContext);
  if (value) return value;
  // Safe fallback for isolated renders/tests: hidden by default, and opting
  // in still records the choice on this device.
  return {
    optedIn: readIslamicComfortOptIn(),
    setOptedIn: (next: boolean) => writeIslamicComfortOptIn(next),
  };
}
