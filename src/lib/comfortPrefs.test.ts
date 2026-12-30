import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HAPTIC_PATTERNS,
  gentleHaptic,
  readAmbientBreathing,
  readBreathingAnnounce,
  readGentleVibration,
  setAmbientBreathing,
  setBreathingAnnounce,
  setGentleVibration,
} from './comfortPrefs';

describe('comfortPrefs (#195, #197, #308)', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-ambient-breathing');
  });

  it('ambient breathing defaults on and persists the toggle', () => {
    expect(readAmbientBreathing()).toBe(true);
    setAmbientBreathing(false);
    expect(readAmbientBreathing()).toBe(false);
    expect(
      document.documentElement.getAttribute('data-ambient-breathing'),
    ).toBe('off');
    setAmbientBreathing(true);
    expect(readAmbientBreathing()).toBe(true);
    expect(
      document.documentElement.getAttribute('data-ambient-breathing'),
    ).toBeNull();
  });

  it('gentle vibration defaults off and nothing vibrates until enabled', () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', {
      value: vibrate,
      configurable: true,
    });
    expect(readGentleVibration()).toBe(false);
    gentleHaptic('breathingPhase');
    gentleHaptic('stepComplete');
    gentleHaptic('save');
    expect(vibrate).not.toHaveBeenCalled();

    setGentleVibration(true);
    expect(readGentleVibration()).toBe(true);
    gentleHaptic('breathingPhase');
    gentleHaptic('stepComplete');
    gentleHaptic('save');
    expect(vibrate.mock.calls).toEqual([
      [[15]],
      [[10, 40, 10]],
      [[12]],
    ]);
    expect(HAPTIC_PATTERNS.breathingPhase).toEqual([15]);
  });

  it('breathing phase announcements default off and persist opt-in', () => {
    expect(readBreathingAnnounce()).toBe(false);
    setBreathingAnnounce(true);
    expect(readBreathingAnnounce()).toBe(true);
    expect(localStorage.getItem('psw_breathing_announce')).toBe('1');
    setBreathingAnnounce(false);
    expect(readBreathingAnnounce()).toBe(false);
  });
});
