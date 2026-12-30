import { useEffect, useState } from 'react';
import {
  COMFORT_PREFS_CHANGED_EVENT,
  readBreathingAnnounce,
} from '../lib/comfortPrefs';

/**
 * #308: live view of the opt-in breathing phase announcement pref.
 * Updates when Settings toggles it (same tab) or another tab writes
 * the localStorage flag.
 */
export function useBreathingAnnounce(): boolean {
  const [on, setOn] = useState<boolean>(readBreathingAnnounce);
  useEffect(() => {
    const sync = () => setOn(readBreathingAnnounce());
    window.addEventListener(COMFORT_PREFS_CHANGED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(COMFORT_PREFS_CHANGED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return on;
}
