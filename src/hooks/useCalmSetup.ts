import { useEffect, useState } from 'react';
import {
  DEFAULT_CALM_SETUP,
  readCalmSetup,
  saveCalmSetup,
  type CalmSetup,
} from '../lib/calmSetup';

/**
 * Live calm-plan setup state, persisted on every change.
 * `enabled=false` (PIN-lock / verify-email / guest rendering of a
 * signed-in account) never reads the stored setup into state and
 * never saves: the caller gets the built-in defaults, so a personal
 * plan, card message, sensory or discreet profile cannot leak to
 * whoever is holding the locked phone.
 */
export function useCalmSetup(
  enabled = true,
): [CalmSetup, (next: CalmSetup) => void] {
  const [setup, setSetup] = useState<CalmSetup>(() =>
    enabled ? readCalmSetup() : structuredClone(DEFAULT_CALM_SETUP),
  );
  useEffect(() => {
    setSetup(
      enabled ? readCalmSetup() : structuredClone(DEFAULT_CALM_SETUP),
    );
  }, [enabled]);
  const update = (next: CalmSetup) => {
    if (!enabled) return;
    setSetup(next);
    saveCalmSetup(next);
  };
  return [setup, update];
}
