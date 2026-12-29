/**
 * Companion on/off gate (#209) — tiny entry-chunk-safe reader.
 *
 * The full companion prefs live in features/companion/companionChoice.ts,
 * which must stay lazy (import boundary). App/Settings only need the
 * `enabled` flag from the same device-local, account-scoped prefs blob,
 * so this helper reads just that field without importing companion code.
 * Default ON (entry points were visible before this toggle existed);
 * only an explicit `enabled: false` turns the companion off. Turning it
 * off hides companion entry points/deep link only — chat and voice in
 * the main app are untouched.
 */
import { scopedKey, type DataScope } from './dataStores';

export const COMPANION_PREFS_STORAGE_KEY = 'psw_companion_prefs';
/** Reuses the existing companion sync event so Settings/App stay in step. */
export const COMPANION_PREFS_CHANGED_EVENT = 'psw-companion-choice-changed';

export function readCompanionEnabled(scope: DataScope): boolean {
  try {
    const raw = localStorage.getItem(
      scopedKey(COMPANION_PREFS_STORAGE_KEY, scope),
    );
    if (!raw) return true;
    const parsed: unknown = JSON.parse(raw);
    return !(
      typeof parsed === 'object' &&
      parsed !== null &&
      (parsed as { enabled?: unknown }).enabled === false
    );
  } catch {
    return true;
  }
}
