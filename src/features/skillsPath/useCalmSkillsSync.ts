/**
 * Local-first hook for Calm Skills Path progress.
 * - Guests: reads/writes scoped localStorage (psw_calm_skills_path_guest).
 * - Signed-in verified accounts: mirrors to users/{uid}/settings/calmSkillsPath
 *   using existing Firestore rules (no firestore.rules change needed).
 */
import { useCallback, useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../../lib/firestore';
import { setUserDoc } from '../../lib/db';
import {
  DATA_SCOPE_CHANGED_EVENT,
  getActiveDataScope,
} from '../../lib/dataStores';
import {
  CALM_SKILLS_SETTINGS_DOC,
  calmSkillsStorageKey,
  mergeCalmSkillsStates,
  normalizeCalmSkillsState,
  readCalmSkillsState,
  writeCalmSkillsState,
  type CalmSkillsState,
} from './calmSkillsStore';

export function useCalmSkillsSync(uid: string | null) {
  const [state, setState] = useState<CalmSkillsState>(() =>
    readCalmSkillsState(uid),
  );
  const [syncError, setSyncError] = useState('');

  // Re-read on account switch / scope change.
  useEffect(() => {
    setState(readCalmSkillsState(uid));
    setSyncError('');
  }, [uid]);

  useEffect(() => {
    const onScopeChange = () => {
      setState(readCalmSkillsState(uid));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === calmSkillsStorageKey(uid)) {
        setState(readCalmSkillsState(uid));
      }
    };
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, onScopeChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, onScopeChange);
      window.removeEventListener('storage', onStorage);
    };
  }, [uid]);

  // Signed-in real-time sync under users/{uid}/settings/calmSkillsPath.
  useEffect(() => {
    if (!uid) return;
    let active = true;
    const unsub = onSnapshot(
      doc(db, 'users', uid, 'settings', CALM_SKILLS_SETTINGS_DOC),
      (snap) => {
        if (!active || getActiveDataScope() !== uid || !snap.exists()) return;
        const remote = normalizeCalmSkillsState(snap.data());
        setState((local) => {
          const merged = mergeCalmSkillsStates(local, remote);
          writeCalmSkillsState(merged, uid);
          return merged;
        });
        setSyncError('');
      },
      () => {
        if (!active) return;
        setSyncError('offline');
      },
    );
    return () => {
      active = false;
      unsub();
    };
  }, [uid]);

  const commit = useCallback(
    (updater: (prev: CalmSkillsState) => CalmSkillsState) => {
      setState((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        writeCalmSkillsState(next, uid);
        if (uid && getActiveDataScope() === uid) {
          void setUserDoc(uid, 'settings', CALM_SKILLS_SETTINGS_DOC, next)
            .then(() => setSyncError(''))
            .catch(() => setSyncError('offline'));
        }
        return next;
      });
    },
    [uid],
  );

  return { state, commit, syncError };
}
