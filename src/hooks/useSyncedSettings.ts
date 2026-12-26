/**
 * Cross-device sync for the OpenRouter API key + model.
 *
 * The key is normally kept in this browser's localStorage. With the
 * "Sync across devices" toggle ON, the key + model are also written to
 * Firestore under your own account tree
 * (users/{uid}/settings/openrouter). Firestore rules restrict that path to
 * you alone, so it is never shared with other users. On another device where
 * you sign in, the same code pulls the stored key back into localStorage.
 *
 * This is opt-in and you can turn it off (or clear the stored key) at any time.
 */
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { onSnapshot, doc } from 'firebase/firestore';
import { db } from '../lib/firestore';
import { getActiveDataScope } from '../lib/dataStores';

const SYNC_PREF = 'psw_sync_key';
const KEY_STORAGE = 'psw_openrouter_key';
const MODEL_STORAGE = 'psw_openrouter_model';
// The unscoped keys above are the ACTIVE account's working slot:
// dataStores.activateDataScope stashes/restores them per account on
// every auth change, so a key entered by one account is never
// visible to another account or to a guest on the same device.
const DEFAULT_MODEL =
  import.meta.env.VITE_OPENROUTER_MODEL || 'openai/gpt-oss-20b:free';

export function getStoredKey(): string {
  return localStorage.getItem(KEY_STORAGE) || '';
}

export function getStoredModel(): string {
  return localStorage.getItem(MODEL_STORAGE) || DEFAULT_MODEL;
}

export function getSyncPref(): boolean {
  return localStorage.getItem(SYNC_PREF) === 'true';
}
export function setSyncPref(on: boolean) {
  localStorage.setItem(SYNC_PREF, String(on));
}

/** Write the active scope's key/model slot (preferred over raw keys). */
export function setStoredKey(key: string) {
  if (key) localStorage.setItem(KEY_STORAGE, key);
  else localStorage.removeItem(KEY_STORAGE);
}

export function setStoredModel(model: string) {
  localStorage.setItem(MODEL_STORAGE, model);
}

/** Pull account-synced settings onto every signed-in device. */
export function useSyncedSettings(uid: string | null) {
  const [enabled, setEnabled] = useState(getSyncPref);
  const [error, setError] = useState('');
  const { tr } = useLanguage();
  // Ref, not an effect dep: the fallback tr is a fresh function each
  // render, so depending on it would resubscribe every render.
  const trRef = useRef(tr);
  trRef.current = tr;

  useEffect(() => {
    if (!uid) {
      setEnabled(false);
      setError('');
      return;
    }

    const unsub = onSnapshot(
      doc(db, 'users', uid, 'settings', 'openrouter'),
      (snap) => {
        // A late snapshot for a previous account must not write its
        // key into the now-active account's slot.
        if (getActiveDataScope() !== uid) return;
        setError('');
        if (!snap.exists()) {
          setSyncPref(false);
          setEnabled(false);
          return;
        }

        const data = snap.data() as { key?: string; model?: string };
        if (typeof data.key === 'string') {
          localStorage.setItem(KEY_STORAGE, data.key);
        }
        if (typeof data.model === 'string') {
          localStorage.setItem(MODEL_STORAGE, data.model);
        }
        setSyncPref(true);
        setEnabled(true);
      },
      (snapshotError) => {
        // Raw Firestore text is developer-facing; log it, show calm copy.
        console.error('Settings sync subscription failed.', snapshotError);
        setError(
          trRef.current(
            'Settings sync hit a problem. Check your connection and try again.',
            'সেটিংস সিঙ্ক করতে সমস্যা হয়েছে। সংযোগ যাচাই করে আবার চেষ্টা করুন।',
          ),
        );
      },
    );
    return unsub;
  }, [uid]);

  return { enabled, error };
}

/** Push the current key/model to Firestore (only when sync is enabled). */
export async function pushSyncedSettings(
  uid: string | null,
  key: string,
  model: string,
) {
  if (!uid || getActiveDataScope() !== uid || !getSyncPref()) return;
  const { setUserDoc } = await import('../lib/db');
  await setUserDoc(uid, 'settings', 'openrouter', {
    key,
    model,
    updatedAt: Date.now(),
  });
}

/** Remove the synced copy from Firestore (keeps the local copy). */
export async function clearSyncedSettings(uid: string | null) {
  if (!uid) return;
  const { deleteItem } = await import('../lib/db');
  await deleteItem(uid, 'settings', 'openrouter');
}
