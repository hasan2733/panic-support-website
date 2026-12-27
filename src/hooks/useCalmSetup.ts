import { useState } from 'react';
import { readCalmSetup, saveCalmSetup, type CalmSetup } from '../lib/calmSetup';

/** Live calm-plan setup state, persisted on every change. */
export function useCalmSetup(): [CalmSetup, (next: CalmSetup) => void] {
  const [setup, setSetup] = useState<CalmSetup>(() => readCalmSetup());
  const update = (next: CalmSetup) => {
    setSetup(next);
    saveCalmSetup(next);
  };
  return [setup, update];
}
