/**
 * Cross-device sync for the OpenRouter API key + model.
 *
 * The key is normally kept on this device only, AES-GCM encrypted at
 * rest (lib/apiKeyStorage). With the "Sync across devices" toggle ON,
 * the key + model are also written to Firestore under your own
 * account tree (users/{uid}/settings/openrouter) — that synced copy
 * is NOT end-to-end encrypted; it is stored unencrypted in the
 * account database, protected by Firestore rules that restrict the
 * path to you alone. On another device where you sign in, the same
 * code pulls the stored key back and re-encrypts it locally. The
 * Settings copy says this plainly and nudges toward a spend-limited
 * key.
 *
 * This is opt-in and you can turn it off (or clear the stored key) at any time.
 *
 * Single source of truth: the unscoped localStorage slot below is the
 * ACTIVE account's working copy (dataStores.activateDataScope
 * stashes/restores it per account on every auth change, so a key
 * entered by one account is never visible to another account or to a
 * guest on the same device). Every write goes through the setters
 * here and broadcasts SETTINGS_CHANGED_EVENT, so Settings, AI chat and
 * any other reader re-read the same values immediately instead of
 * keeping a stale copy. Cross-tab writes arrive via `storage`.
 */
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { onSnapshot, doc } from 'firebase/firestore';
import { db } from '../lib/firestore';
import { getActiveDataScope } from '../lib/dataStores';
import {
  SETTINGS_CHANGED_EVENT,
  getStoredKey,
  hydrateStoredKey,
  setStoredKey,
} from '../lib/apiKeyStorage';

export { SETTINGS_CHANGED_EVENT, getStoredKey, hydrateStoredKey, setStoredKey };
import { isConsentGranted } from '../lib/consent';

const SYNC_PREF = 'psw_sync_key';
const MODEL_STORAGE = 'psw_openrouter_model';
const DEFAULT_MODEL =
  import.meta.env.VITE_OPENROUTER_MODEL || 'openai/gpt-oss-20b:free';

export function notifySettingsChanged() {
  try {
    window.dispatchEvent(new Event(SETTINGS_CHANGED_EVENT));
  } catch {
    /* non-DOM environment */
  }
}

function readSlot(key: string): string {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function writeSlot(key: string, value: string | null) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* storage unavailable: the value simply does not persist */
  }
}

export function getStoredModel(): string {
  return readSlot(MODEL_STORAGE) || DEFAULT_MODEL;
}

export function getSyncPref(): boolean {
  return readSlot(SYNC_PREF) === 'true';
}

export function setSyncPref(on: boolean) {
  writeSlot(SYNC_PREF, String(on));
  notifySettingsChanged();
}

export function setStoredModel(model: string) {
  writeSlot(MODEL_STORAGE, model);
  notifySettingsChanged();
}

/** Forget the stored model (reads fall back to the default model). */
export function clearStoredModel() {
  writeSlot(MODEL_STORAGE, null);
  notifySettingsChanged();
}

/** Pull account-synced settings onto every signed-in device. */
export function useSyncedSettings(uid: string | null) {
  const [enabled, setEnabled] = useState(() => Boolean(uid) && getSyncPref());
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
    // Account switch: show THIS account's pref straight away, not the
    // previous account's, while the first snapshot is in flight.
    setEnabled(getSyncPref());

    const unsub = onSnapshot(
      doc(db, 'users', uid, 'settings', 'openrouter'),
      (snap) => {
        void (async () => {
          // A late snapshot for a previous account must not write its
          // key into the now-active account's slot.
          if (getActiveDataScope() !== uid) return;
          // The local key decrypts asynchronously; comparing against a
          // not-yet-hydrated '' would rewrite (and re-broadcast) the
          // same key on every snapshot.
          await hydrateStoredKey();
          if (getActiveDataScope() !== uid) return;
          setError('');
          if (!snap.exists()) {
            // No synced copy (never enabled, or turned off on another
            // device): the toggle must not claim sync is on. Enabling
            // pushes first and only then flips the pref, so this can
            // no longer race a just-started enable (see Settings).
            if (getSyncPref()) setSyncPref(false);
            setEnabled(false);
            return;
          }

          const data = snap.data() as { key?: string; model?: string };
          let changed = false;
          if (typeof data.key === 'string' && data.key !== getStoredKey()) {
            // Encrypts at rest locally; broadcasts on its own.
            void setStoredKey(data.key);
            changed = true;
          }
          if (
            typeof data.model === 'string' &&
            data.model !== readSlot(MODEL_STORAGE)
          ) {
            writeSlot(MODEL_STORAGE, data.model);
            changed = true;
          }
          if (!getSyncPref()) {
            writeSlot(SYNC_PREF, 'true');
            changed = true;
          }
          setEnabled(true);
          // Settings/AI chat keep their own copies of key+model; tell
          // them to re-read so a key synced from another device works
          // immediately, with no reload or remount.
          if (changed) notifySettingsChanged();
        })();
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

/**
 * Push the current key/model to Firestore. Normally only when sync is
 * already enabled; `force` is for the enable toggle itself, which
 * pushes first and flips the pref only after the push succeeds (so a
 * no-doc snapshot can never switch a half-enabled sync back off, and
 * a failed push never leaves the toggle claiming sync is on).
 */
export async function pushSyncedSettings(
  uid: string | null,
  key: string,
  model: string,
  opts?: { force?: boolean },
) {
  if (!uid || getActiveDataScope() !== uid) return;
  // Cloud-sync consent withdrawal (F24) blocks future sync pushes,
  // even a forced one; already-synced data stays until deleted.
  if (!isConsentGranted('cloud-sync', uid)) return;
  if (!opts?.force && !getSyncPref()) return;
  // A caller that read the key before local decryption finished may
  // pass ''; never let that overwrite the synced copy with empty.
  await hydrateStoredKey();
  if (getActiveDataScope() !== uid) return;
  const effectiveKey = key || getStoredKey();
  const { setUserDoc } = await import('../lib/db');
  await setUserDoc(uid, 'settings', 'openrouter', {
    key: effectiveKey,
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
