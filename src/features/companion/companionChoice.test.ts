import { beforeEach, describe, expect, it } from 'vitest';
import {
  COMPANION_PREFS_VERSION,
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
    expect(readCompanionPrefs().enabled).toBe(true);
    expect(readCompanionPrefs().captionsOn).toBe(true);
    // 3D + live mic are opt-in only; reply language mirrors by default.
    expect(readCompanionPrefs().avatar3d).toBe(false);
    expect(readCompanionPrefs().liveMic).toBe(false);
    expect(readCompanionPrefs().replyLanguage).toBe('auto');
  });

  it('round-trips prefs under the scoped key', () => {
    const prefs = {
      prefsVersion: COMPANION_PREFS_VERSION,
      needsVoiceReconsent: false,
      enabled: false,
      muted: true,
      captionsOn: false,
      captionSize: 'large' as const,
      captionHighlight: false,
      reducedMotion: true,
      lowData: true,
      onlineVoice: true,
      voiceChoiceRecorded: true,
      avatar3d: true,
      replyLanguage: 'rb' as const,
      liveMic: true,
      aiSending: true,
      aiConsentSeen: true,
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

  it('migration: legacy muted + online-off asks once, never silently flips', () => {
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true, onlineVoice: false }),
    );
    const prefs = readCompanionPrefs();
    expect(prefs.needsVoiceReconsent).toBe(true);
    // Neither value is flipped by reading/migrating.
    expect(prefs.muted).toBe(true);
    expect(prefs.onlineVoice).toBe(false);
    expect(prefs.prefsVersion).toBeLessThan(COMPANION_PREFS_VERSION);
    // Reading does not rewrite storage either.
    expect(JSON.parse(localStorage.getItem('psw_companion_prefs')!)).toEqual({
      muted: true,
      onlineVoice: false,
    });
  });

  it('migration: other legacy combos do not ask', () => {
    for (const legacy of [
      { muted: false, onlineVoice: false },
      { muted: true, onlineVoice: true },
      { muted: false, onlineVoice: true },
      { prefsVersion: 1, muted: false, onlineVoice: false },
    ]) {
      localStorage.setItem('psw_companion_prefs', JSON.stringify(legacy));
      expect(readCompanionPrefs().needsVoiceReconsent).toBe(false);
    }
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ prefsVersion: 1, muted: true, onlineVoice: false }),
    );
    expect(readCompanionPrefs().needsVoiceReconsent).toBe(true);
  });

  it('migration: versioned post-migration choices are honoured, not re-asked', () => {
    // "Keep captions only" after the banner: muted + online off,
    // but versioned with the flag cleared — never ask again.
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({
        prefsVersion: COMPANION_PREFS_VERSION,
        needsVoiceReconsent: false,
        muted: true,
        onlineVoice: false,
      }),
    );
    const prefs = readCompanionPrefs();
    expect(prefs.needsVoiceReconsent).toBe(false);
    expect(prefs.muted).toBe(true);
    expect(prefs.onlineVoice).toBe(false);
  });

  it('migration: every new write is versioned; unrelated writes keep the ask', () => {
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true, onlineVoice: false }),
    );
    const legacy = readCompanionPrefs();
    // An unrelated toggle writes the current version but must not
    // silently drop the one-time reconsent ask.
    writeCompanionPrefs({ ...legacy, reducedMotion: true });
    const stored = JSON.parse(localStorage.getItem('psw_companion_prefs')!);
    expect(stored.prefsVersion).toBe(COMPANION_PREFS_VERSION);
    expect(readCompanionPrefs().needsVoiceReconsent).toBe(true);
    expect(readCompanionPrefs().muted).toBe(true);
    // An explicit choice clears it and is honoured on re-read.
    writeCompanionPrefs({
      ...readCompanionPrefs(),
      muted: true,
      onlineVoice: false,
      needsVoiceReconsent: false,
    });
    expect(readCompanionPrefs().needsVoiceReconsent).toBe(false);
    expect(readCompanionPrefs().prefsVersion).toBe(COMPANION_PREFS_VERSION);
  });

  it('voiceChoiceRecorded: legacy/default prefs have no recorded voice choice', () => {
    expect(readCompanionPrefs().voiceChoiceRecorded).toBe(false);
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: false, onlineVoice: false }),
    );
    // Online-off here is a default, not a decision: the panel may
    // ask once if the device has no voice for the language.
    expect(readCompanionPrefs().voiceChoiceRecorded).toBe(false);
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ onlineVoice: false, voiceChoiceRecorded: true }),
    );
    expect(readCompanionPrefs().voiceChoiceRecorded).toBe(true);
  });

  it('first run: defaults are versioned with no reconsent ask', () => {
    expect(readCompanionPrefs().prefsVersion).toBe(COMPANION_PREFS_VERSION);
    expect(readCompanionPrefs().needsVoiceReconsent).toBe(false);
  });
});
