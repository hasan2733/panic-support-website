import { describe, expect, it } from 'vitest';
import {
  A11Y_PRESETS,
  A11Y_PROFILES,
  applyA11yPreset,
  isA11yProfileId,
  matchingA11yProfile,
} from './accessibility';
import { DEFAULT_CALM_SETUP, sanitizeCalmSetup } from './calmSetup';

describe('accessibility profiles (F12, merged into calmSetup sensory)', () => {
  it('every preset matches itself; a flipped switch is custom', () => {
    for (const id of A11Y_PROFILES) {
      const sensory = applyA11yPreset(DEFAULT_CALM_SETUP.sensory, id);
      expect(matchingA11yProfile(sensory)).toBe(id);
    }
    const flipped = {
      ...applyA11yPreset(DEFAULT_CALM_SETUP.sensory, 'standard'),
      reduceMotion: true,
    };
    expect(matchingA11yProfile(flipped)).toBe('custom');
  });

  it('presets preserve minimalWords/noSound (calm-plan choices)', () => {
    const sensory = {
      ...DEFAULT_CALM_SETUP.sensory,
      minimalWords: true,
      noSound: true,
    };
    const next = applyA11yPreset(sensory, 'low-stimulation');
    expect(next.minimalWords).toBe(true);
    expect(next.noSound).toBe(true);
    expect(next.reduceMotion).toBe(true);
    expect(next.lowDensity).toBe(true);
  });

  it('preset details: motion, contrast, text, screen reader', () => {
    expect(A11Y_PRESETS['screen-reader'].switches.srFriendly).toBe(true);
    expect(A11Y_PRESETS['large-text'].fontSize).toBe('larger');
    expect(A11Y_PRESETS['large-text'].switches.largeText).toBe(true);
    expect(A11Y_PRESETS['high-contrast'].switches.highContrast).toBe(true);
    expect(A11Y_PRESETS.standard.fontSize).toBe('normal');
  });

  it('profile id sanitizes inside calmSetup; legacy records default', () => {
    expect(isA11yProfileId('low-stimulation')).toBe(true);
    expect(isA11yProfileId('bogus')).toBe(false);
    expect(sanitizeCalmSetup({ a11yProfile: 'bogus' }).a11yProfile).toBe(
      'standard',
    );
    expect(sanitizeCalmSetup({}).a11yProfile).toBe('standard');
    expect(
      sanitizeCalmSetup({
        a11yProfile: 'screen-reader',
        sensory: { srFriendly: true, lowDensity: 'yes' },
      }),
    ).toMatchObject({
      a11yProfile: 'screen-reader',
      sensory: { srFriendly: true, lowDensity: false },
    });
  });
});
