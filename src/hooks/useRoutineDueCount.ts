/**
 * Due-now routine occurrences for surfaces outside the Routine
 * screen (a header notification bell can consume this directly).
 * Recomputes on routine writes, cross-tab changes, account-scope
 * switches, and every 30s for the passage of time.
 */
import { useEffect, useState } from 'react';
import {
  dueOccurrences,
  readRoutineItems,
  readRoutineLog,
  subscribeRoutineChanges,
  type RoutineOccurrence,
} from '../lib/routine';

export function useRoutineDueOccurrences(active = true): RoutineOccurrence[] {
  const [due, setDue] = useState<RoutineOccurrence[]>(() =>
    active ? dueOccurrences(readRoutineItems(), readRoutineLog()) : [],
  );

  useEffect(() => {
    if (!active) {
      setDue([]);
      return;
    }
    const recompute = () =>
      setDue(dueOccurrences(readRoutineItems(), readRoutineLog()));
    recompute();
    const interval = window.setInterval(recompute, 30_000);
    const unsubscribe = subscribeRoutineChanges(recompute);
    return () => {
      window.clearInterval(interval);
      unsubscribe();
    };
  }, [active]);

  return due;
}

export function useRoutineDueCount(active = true): number {
  return useRoutineDueOccurrences(active).length;
}
