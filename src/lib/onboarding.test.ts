import { beforeEach, describe, expect, it } from 'vitest';
import {
  hasSeenOnboarding,
  isNewToDevice,
  markOnboardingSeen,
  readOnboardingCopingTool,
  writeOnboardingCopingTool,
} from './onboarding';

describe('onboarding flag (#202)', () => {
  beforeEach(() => localStorage.clear());

  it('fresh device is new; after marking seen it is not', () => {
    expect(isNewToDevice()).toBe(true);
    expect(hasSeenOnboarding()).toBe(false);
    markOnboardingSeen();
    expect(hasSeenOnboarding()).toBe(true);
    expect(isNewToDevice()).toBe(false);
  });

  it('existing users (prior guest/language/appearance signal) are not new', () => {
    localStorage.setItem('psw_guest_mode', '1');
    expect(isNewToDevice()).toBe(false);
    localStorage.clear();
    localStorage.setItem('psw_language', 'bn');
    expect(isNewToDevice()).toBe(false);
    localStorage.clear();
    localStorage.setItem('psw_appearance', '{"theme":"night"}');
    expect(isNewToDevice()).toBe(false);
  });

  it('coping tool choice round-trips and rejects unknown values', () => {
    expect(readOnboardingCopingTool()).toBeNull();
    writeOnboardingCopingTool('grounding');
    expect(readOnboardingCopingTool()).toBe('grounding');
    localStorage.setItem('psw_onboarding_coping_tool_v1', 'bogus');
    expect(readOnboardingCopingTool()).toBeNull();
  });
});
