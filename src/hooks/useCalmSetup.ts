import { useEffect, useRef, useState } from 'react';
import { DATA_SCOPE_CHANGED_EVENT } from '../lib/dataStores';
import {
  DEFAULT_CALM_SETUP,
  readCalmSetup,
  saveCalmSetup,
  subscribeCalmSetup,
  type CalmSetup,
} from '../lib/calmSetup';

/**
 * Live calm-plan setup state, persisted on every change.
 * `enabled=false` (PIN-lock / verify-email / guest rendering of a
 * signed-in account) never reads the stored setup into state and
 * never saves: the caller gets the built-in defaults, so a personal
 * plan, card message, sensory or discreet profile cannot leak to
 * whoever is holding the locked phone.
 *
 * The store is AES-GCM encrypted (issue #381): after a reload the
 * first read may be `pending` with defaults while decryption
 * lands. We subscribe so the real plan/card re-renders as soon as
 * it hydrates (Panic Mode included), and updates are refused while
 * pending so a stale-default save can never overwrite the stored
 * card message.
 */
export function useCalmSetup(
  enabled = true,
): [CalmSetup, (next: CalmSetup) => boolean, boolean] {
  const [state, setState] = useState<{ setup: CalmSetup; pending: boolean }>(
    () =>
      enabled
        ? readCalmSetup()
        : { setup: structuredClone(DEFAULT_CALM_SETUP), pending: false },
  );
  const pendingRef = useRef(state.pending);
  pendingRef.current = state.pending;
  useEffect(() => {
    if (!enabled) {
      setState({
        setup: structuredClone(DEFAULT_CALM_SETUP),
        pending: false,
      });
      return;
    }
    const refresh = () => setState(readCalmSetup());
    refresh();
    const unsubscribe = subscribeCalmSetup(refresh);
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, refresh);
    return () => {
      unsubscribe();
      window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, refresh);
    };
  }, [enabled]);
  // Returns false when the save was refused (locked/pending) or the
  // store threw, so callers never show a false "Saved" (#213).
  const update = (next: CalmSetup): boolean => {
    if (!enabled || pendingRef.current) return false;
    try {
      saveCalmSetup(next);
    } catch {
      return false;
    }
    setState({ setup: next, pending: false });
    return true;
  };
  return [state.setup, update, state.pending];
}
