import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_COMPANION_PREFS,
  companionChoiceStorageKey,
  companionPrefsStorageKey,
  readCompanionChoice,
  readCompanionPrefs,
  writeCompanionChoice,
  writeCompanionPrefs,
} from './companionChoice';

describe('companion choice (device-local, nothing pre-selected)', () => {
  beforeEach(() => localStorage.clear());

  it('defaults to no choice', () => {
    expect(readCompanionChoice()).toBeNull();
    expect(readCompanionChoice('uid-1')).toBeNull();
  });

  it('stores, reads back, and clears the guest choice', () => {
    writeCompanionChoice('joya');
    expect(localStorage.getItem('psw_companion_choice')).toBe('joya');
    expect(readCompanionChoice()).toBe('joya');
    writeCompanionChoice(null);
    expect(readCompanionChoice()).toBeNull();
    expect(localStorage.getItem('psw_companion_choice')).toBeNull();
  });

  it('scopes signed-in choices per account, never adopting guest', () => {
    writeCompanionChoice('joy');
    expect(companionChoiceStorageKey('uid-1')).toBe(
      'psw_companion_choice_uid-1',
    );
    expect(readCompanionChoice('uid-1')).toBeNull();
    writeCompanionChoice('joya', 'uid-1');
    expect(readCompanionChoice('uid-1')).toBe('joya');
    expect(readCompanionChoice()).toBe('joy');
  });

  it('treats corrupt stored values as no choice', () => {
    localStorage.setItem('psw_companion_choice', 'someone-else');
    expect(readCompanionChoice()).toBeNull();
  });
});

describe('companion prefs', () => {
  beforeEach(() => localStorage.clear());

  it('defaults: captions on, voice on, motion normal, full data', () => {
    expect(readCompanionPrefs()).toEqual(DEFAULT_COMPANION_PREFS);
    expect(readCompanionPrefs().captionsOn).toBe(true);
    // 3D + live mic are opt-in only; reply language mirrors by default.
    expect(readCompanionPrefs().avatar3d).toBe(false);
    expect(readCompanionPrefs().liveMic).toBe(false);
    expect(readCompanionPrefs().replyLanguage).toBe('auto');
  });

  it('round-trips prefs under the scoped key', () => {
    const prefs = {
      muted: true,
      captionsOn: false,
      reducedMotion: true,
      lowData: true,
      onlineVoice: true,
      avatar3d: true,
      replyLanguage: 'rb' as const,
      liveMic: true,
    };
    writeCompanionPrefs(prefs, 'uid-2');
    expect(companionPrefsStorageKey('uid-2')).toBe('psw_companion_prefs_uid-2');
    expect(readCompanionPrefs('uid-2')).toEqual(prefs);
    expect(readCompanionPrefs()).toEqual(DEFAULT_COMPANION_PREFS);
  });

  it('falls back to defaults on corrupt JSON', () => {
    localStorage.setItem('psw_companion_prefs', '{not json');
    expect(readCompanionPrefs()).toEqual(DEFAULT_COMPANION_PREFS);
  });
});
