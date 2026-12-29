import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FAITH_CHOICE_STORAGE_KEY,
  faithPromptSuffix,
  readFaithChoice,
  writeFaithChoice,
} from './faithChoice';
import {
  LOCAL_STORES,
  __resetActiveDataScopeForTests,
  clearLocalData,
  exportLocalData,
  importLocalData,
  validateBackup,
} from './dataStores';

describe('faith choice storage (#350)', () => {
  beforeEach(() => {
    localStorage.clear();
    __resetActiveDataScopeForTests();
  });

  it('nothing is chosen by default, for guest or signed-in scope', () => {
    expect(readFaithChoice(null)).toBeNull();
    expect(readFaithChoice('user-a')).toBeNull();
    expect(localStorage.getItem(FAITH_CHOICE_STORAGE_KEY)).toBeNull();
  });

  it('stores, changes, and clears the choice per scope', () => {
    writeFaithChoice('hinduism', null);
    expect(readFaithChoice(null)).toBe('hinduism');
    // Guest choice never leaks into an account scope, or vice versa.
    expect(readFaithChoice('user-a')).toBeNull();
    writeFaithChoice('christianity', 'user-a');
    expect(readFaithChoice('user-a')).toBe('christianity');
    expect(readFaithChoice(null)).toBe('hinduism');
    expect(localStorage.getItem('psw_faith_choice_user-a')).toBe(
      'christianity',
    );

    writeFaithChoice('secular', null);
    expect(readFaithChoice(null)).toBe('secular');
    writeFaithChoice(null, null);
    expect(readFaithChoice(null)).toBeNull();
    expect(localStorage.getItem(FAITH_CHOICE_STORAGE_KEY)).toBeNull();
  });

  it('keeps the legacy Islamic opt-in in step, true only for Islam', () => {
    writeFaithChoice('islam', null);
    expect(localStorage.getItem('psw_islamic_comfort_opt_in')).toBe('true');
    writeFaithChoice('hinduism', null);
    expect(localStorage.getItem('psw_islamic_comfort_opt_in')).toBe('false');
    writeFaithChoice(null, null);
    expect(localStorage.getItem('psw_islamic_comfort_opt_in')).toBeNull();
  });

  it('a pre-#350 Islamic opt-in reads as that user’s explicit choice', () => {
    localStorage.setItem('psw_islamic_comfort_opt_in', 'true');
    expect(readFaithChoice(null)).toBe('islam');
    // Changing it overrides the legacy value; clearing removes both,
    // so migration cannot resurrect the old opt-in.
    writeFaithChoice('secular', null);
    expect(readFaithChoice(null)).toBe('secular');
    writeFaithChoice(null, null);
    expect(readFaithChoice(null)).toBeNull();
  });

  it('an unknown stored value chooses nothing rather than guessing', () => {
    localStorage.setItem(FAITH_CHOICE_STORAGE_KEY, 'buddhism');
    localStorage.setItem('psw_islamic_comfort_opt_in', 'true');
    expect(readFaithChoice(null)).toBeNull();
  });

  it('is registered for export, import validation, wipe, and logout', async () => {
    const store = LOCAL_STORES.find((s) => s.id === 'faithChoice');
    expect(store?.exportable).toBe(true);
    expect(store?.clearOnWipe).toBe(true);
    expect(store?.clearOnLogout).toBe(true);
    expect(store?.key(null)).toBe(FAITH_CHOICE_STORAGE_KEY);
    expect(store?.key('user-a')).toBe('psw_faith_choice_user-a');

    writeFaithChoice('hinduism', 'user-a');
    const local = await exportLocalData('user-a');
    expect(local.faithChoice).toBe('hinduism');
    expect(local.islamicComfortOptIn).toBe(false);

    // Import restores the choice and keeps the legacy boolean in step.
    localStorage.clear();
    await importLocalData('user-a', { faithChoice: 'christianity' });
    expect(readFaithChoice('user-a')).toBe('christianity');
    expect(localStorage.getItem('psw_islamic_comfort_opt_in_user-a')).toBe(
      'false',
    );
    // An old backup carrying only the boolean still restores Islam.
    await importLocalData('user-a', { islamicComfortOptIn: true });
    expect(readFaithChoice('user-a')).toBe('islam');

    // Validation rejects a value outside the four paths.
    expect(() =>
      validateBackup({
        schemaVersion: 2,
        firestore: {},
        local: { faithChoice: 'buddhism' },
      }),
    ).toThrow(/malformed/);
    expect(
      validateBackup({
        schemaVersion: 2,
        firestore: {},
        local: { faithChoice: 'secular' },
      }).local.faithChoice,
    ).toBe('secular');

    // Delete-all and logout both remove the choice for that scope.
    writeFaithChoice('secular', 'user-a');
    await clearLocalData('user-a', { reason: 'logout' });
    expect(readFaithChoice('user-a')).toBeNull();
    writeFaithChoice('islam', 'user-a');
    await clearLocalData('user-a', { reason: 'wipe' });
    expect(readFaithChoice('user-a')).toBeNull();
    expect(
      localStorage.getItem('psw_islamic_comfort_opt_in_user-a'),
    ).toBeNull();
  });
});

describe('faith prompt suffix (#350)', () => {
  it('with no choice, stays neutral and pushes no tradition', () => {
    const suffix = faithPromptSuffix(null);
    expect(suffix).toContain('has not chosen');
    expect(suffix).toContain('stay neutral');
    expect(suffix).toContain('self-select Islam, Hinduism, Christianity');
    expect(suffix).not.toContain('has self-selected');
  });

  it('with a faith path, never names it to the provider', () => {
    for (const choice of ['islam', 'hinduism', 'christianity'] as const) {
      const suffix = faithPromptSuffix(choice);
      expect(suffix).toContain('self-selected a faith reflection path');
      expect(suffix).toContain('never redirect them to a different tradition');
      // The stored religion itself is not disclosed.
      expect(suffix.toLowerCase()).not.toContain(`chosen the ${choice}`);
      expect(suffix).not.toContain('user is a');
    }
  });

  it('secular choice blocks religious redirection', () => {
    const suffix = faithPromptSuffix('secular');
    expect(suffix).toContain('secular/agnostic');
    expect(suffix).toContain('do not introduce religious content');
  });

  it('every suffix forbids quoting scripture and inferring religion', () => {
    for (const choice of [
      null,
      'islam',
      'hinduism',
      'christianity',
      'secular',
    ] as const) {
      const suffix = faithPromptSuffix(choice);
      expect(suffix).toContain('NEVER generate, quote');
      expect(suffix).toContain('Never assume or infer');
    }
  });
});

describe('faith choice privacy promises (#510)', () => {
  beforeEach(() => {
    localStorage.clear();
    __resetActiveDataScopeForTests();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('the prompt suffix is byte-identical for all three faith paths', () => {
    // Identical text cannot reveal which tradition was chosen.
    const suffixes = (['islam', 'hinduism', 'christianity'] as const).map(
      (choice) => faithPromptSuffix(choice),
    );
    expect(suffixes[1]).toBe(suffixes[0]);
    expect(suffixes[2]).toBe(suffixes[0]);
    for (const name of ['Islam', 'Hinduism', 'Christianity', 'Muslim', 'Hindu', 'Christian']) {
      expect(suffixes[0]).not.toContain(name);
    }
    expect(faithPromptSuffix('secular')).not.toBe(suffixes[0]);
    expect(faithPromptSuffix(null)).not.toBe(suffixes[0]);
  });

  it('writing and clearing the choice makes no network/Firestore call', () => {
    const fetchSpy = vi.fn(async () => {
      throw new Error('network must not be used');
    });
    vi.stubGlobal('fetch', fetchSpy);
    for (const choice of ['islam', 'hinduism', 'christianity', 'secular'] as const) {
      writeFaithChoice(choice, 'user-a');
      expect(readFaithChoice('user-a')).toBe(choice);
    }
    writeFaithChoice(null, 'user-a');
    expect(fetchSpy).not.toHaveBeenCalled();
    // Device-local keys only: nothing else was written anywhere.
    expect(localStorage.length).toBe(0);
  });
});
