/**
 * Device-local comfort preferences (#195 ambient breathing, #197
 * gentle haptics, #308 breathing phase announcements). All are plain
 * localStorage flags — nothing is sent to a server. Ambient breathing
 * defaults ON; gentle vibration and phase announcements default OFF
 * until the user enables them in Settings. Haptics are a no-op where
 * unsupported (e.g. iOS Safari).
 */

export const AMBIENT_BREATHING_KEY = 'psw_ambient_breathing';
export const GENTLE_VIBRATION_KEY = 'psw_gentle_vibration';
export const BREATHING_ANNOUNCE_KEY = 'psw_breathing_announce';
export const VOICE_NAV_KEY = 'psw_voice_nav';
export const COMFORT_PREFS_CHANGED_EVENT = 'psw:comfort-prefs-changed';

function readFlag(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === '1') return true;
    if (raw === '0') return false;
    return fallback;
  } catch {
    return fallback;
  }
}

function writeFlag(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    /* storage unavailable: the in-memory choice still applies */
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(COMFORT_PREFS_CHANGED_EVENT));
  }
}

/** #195: ambient breathing, default on. */
export function readAmbientBreathing(): boolean {
  return readFlag(AMBIENT_BREATHING_KEY, true);
}

export function setAmbientBreathing(on: boolean): void {
  writeFlag(AMBIENT_BREATHING_KEY, on);
  applyAmbientBreathing(on);
}

/** Reflect the toggle on <html> so CSS can stop the animation. */
export function applyAmbientBreathing(on = readAmbientBreathing()): void {
  if (typeof document === 'undefined') return;
  if (on) document.documentElement.removeAttribute('data-ambient-breathing');
  else document.documentElement.setAttribute('data-ambient-breathing', 'off');
}

/** #197: gentle vibration, default OFF (opt-in only). */
export function readGentleVibration(): boolean {
  return readFlag(GENTLE_VIBRATION_KEY, false);
}

export function setGentleVibration(on: boolean): void {
  writeFlag(GENTLE_VIBRATION_KEY, on);
}

/**
 * The only vibration patterns the app may use (#197): a single soft
 * pulse for a breathing phase, a soft double pulse when a grounding
 * step completes, and one short pulse on save. Never error/alarm
 * patterns. No-op when the toggle is off or vibrate is unsupported.
 */
export const HAPTIC_PATTERNS = {
  breathingPhase: [15],
  stepComplete: [10, 40, 10],
  save: [12],
} as const;

export type HapticKind = keyof typeof HAPTIC_PATTERNS;

export function gentleHaptic(kind: HapticKind): void {
  if (!readGentleVibration()) return;
  try {
    navigator.vibrate?.([...HAPTIC_PATTERNS[kind]]);
  } catch {
    /* haptics are optional */
  }
}

/** #308: announce breathing phases via aria-live, default OFF. */
export function readBreathingAnnounce(): boolean {
  return readFlag(BREATHING_ANNOUNCE_KEY, false);
}

export function setBreathingAnnounce(on: boolean): void {
  writeFlag(BREATHING_ANNOUNCE_KEY, on);
}

/** #455: offline voice navigation opt-in, default OFF. Enabling only
 * shows the mic button; the microphone itself starts solely on an
 * explicit tap, and recognition runs only where the browser can
 * guarantee on-device processing (see lib/voiceNavigation.ts). */
export function readVoiceNavEnabled(): boolean {
  return readFlag(VOICE_NAV_KEY, false);
}

export function setVoiceNavEnabled(on: boolean): void {
  writeFlag(VOICE_NAV_KEY, on);
}
