/**
 * Accessibility preference profiles (blueprint F12, #375).
 *
 * Merged with the existing calm-plan sensory profile: there is ONE
 * profile record, stored inside the encrypted, account-scoped
 * calmSetup store (lib/calmSetup.ts). A preset is only a bundle of
 * the same sensory switches the calm-plan screen edits, so Settings
 * and the calm plan can never disagree or compete. Text size rides
 * the existing appearance control (fontSize); presets also set
 * sensory.largeText so Panic Mode enlarges with the rest of the app.
 *
 * A profile is a display preference only — never a diagnosis — and
 * it never disables an essential function (999, Panic Mode).
 */
import type { SensoryProfile } from './calmSetup';

export type A11yProfileId =
  | 'standard'
  | 'low-stimulation'
  | 'large-text'
  | 'high-contrast'
  | 'screen-reader'
  | 'custom';

export const A11Y_PROFILES: readonly Exclude<A11yProfileId, 'custom'>[] = [
  'standard',
  'low-stimulation',
  'large-text',
  'high-contrast',
  'screen-reader',
];

export const isA11yProfileId = (v: unknown): v is A11yProfileId =>
  v === 'custom' ||
  (typeof v === 'string' && (A11Y_PROFILES as readonly string[]).includes(v));

/** Sensory switches a preset controls (minimalWords/noSound stay the user's). */
export type A11ySwitchKey =
  'reduceMotion' | 'largeText' | 'highContrast' | 'lowDensity' | 'srFriendly';

export const A11Y_SWITCH_KEYS: readonly A11ySwitchKey[] = [
  'reduceMotion',
  'largeText',
  'highContrast',
  'lowDensity',
  'srFriendly',
];

export interface A11yPreset {
  switches: Record<A11ySwitchKey, boolean>;
  /** Appearance text size the preset pairs with. */
  fontSize: 'normal' | 'large' | 'larger';
}

const off: Record<A11ySwitchKey, boolean> = {
  reduceMotion: false,
  largeText: false,
  highContrast: false,
  lowDensity: false,
  srFriendly: false,
};

export const A11Y_PRESETS: Record<
  Exclude<A11yProfileId, 'custom'>,
  A11yPreset
> = {
  standard: { switches: { ...off }, fontSize: 'normal' },
  'low-stimulation': {
    switches: { ...off, reduceMotion: true, largeText: true, lowDensity: true },
    fontSize: 'large',
  },
  'large-text': {
    switches: { ...off, largeText: true },
    fontSize: 'larger',
  },
  'high-contrast': {
    switches: { ...off, largeText: true, highContrast: true },
    fontSize: 'large',
  },
  'screen-reader': {
    switches: { ...off, reduceMotion: true, largeText: true, srFriendly: true },
    fontSize: 'large',
  },
};

/** Apply a preset to a sensory profile, preserving minimalWords/noSound. */
export function applyA11yPreset(
  sensory: SensoryProfile,
  id: Exclude<A11yProfileId, 'custom'>,
): SensoryProfile {
  return { ...sensory, ...A11Y_PRESETS[id].switches };
}

/** Named preset the switches exactly match, else 'custom'. */
export function matchingA11yProfile(sensory: SensoryProfile): A11yProfileId {
  for (const id of A11Y_PROFILES) {
    const preset = A11Y_PRESETS[id].switches;
    if (A11Y_SWITCH_KEYS.every((k) => sensory[k] === preset[k])) return id;
  }
  return 'custom';
}
