/**
 * Applies the accessibility profile (F12, #375) app-wide: mirrors the
 * calm-plan sensory switches onto <html> data attributes that
 * index.css keys off. Renders nothing. `enabled=false` (PIN-locked
 * signed-in session) applies the defaults, so a locked phone does
 * not reveal the account's profile — same rule as useCalmSetup.
 */
import { useEffect } from 'react';
import { useCalmSetup } from '../hooks/useCalmSetup';

export default function AccessibilityProfileApplier({
  enabled = true,
}: {
  enabled?: boolean;
}) {
  const [setup] = useCalmSetup(enabled);
  const { reduceMotion, highContrast, lowDensity, srFriendly } = setup.sensory;

  useEffect(() => {
    const root = document.documentElement;
    const set = (name: string, value: string | null) => {
      if (value === null) delete root.dataset[name];
      else root.dataset[name] = value;
    };
    set('motion', reduceMotion ? 'reduced' : null);
    set('contrast', highContrast ? 'high' : null);
    set('density', lowDensity ? 'low' : null);
    set('srFriendly', srFriendly ? 'true' : null);
  }, [reduceMotion, highContrast, lowDensity, srFriendly]);

  return null;
}
