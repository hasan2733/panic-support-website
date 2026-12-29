import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import {
  CARD_MESSAGE_BN,
  CARD_MESSAGE_EN,
  DEFAULT_CALM_SETUP,
  calmSetupStorageKey,
  cardVoiceLang,
  clearCalmSetupCache,
  flushCalmSetupWrites,
  hasBengaliScript,
  movePlanStep,
  readCalmSetup,
  readCalmSetupAsync,
  sanitizeCalmSetup,
  sanitizePlan,
  saveCalmSetup,
  togglePlanStep,
} from './calmSetup';
import {
  clearLocalData,
  exportLocalData,
  importLocalData,
} from './dataStores';

beforeAll(() => installFakeIndexedDb());
beforeEach(() => {
  localStorage.clear();
  clearCalmSetupCache(null);
  clearCalmSetupCache('uid-1');
  clearCalmSetupCache('uid-2');
});

describe('sanitizePlan', () => {
  it('keeps known steps once, in order, capped at five', () => {
    expect(
      sanitizePlan(['card', 'nope', 'card', 'orient', 'grounding', 'breathing', 'contact', 'non-breathing']),
    ).toEqual(['card', 'orient', 'grounding', 'breathing', 'contact']);
  });
  it('rejects non-arrays', () => {
    expect(sanitizePlan('card')).toEqual([]);
    expect(sanitizePlan(null)).toEqual([]);
  });
});

describe('sanitizeCalmSetup', () => {
  it('falls back to defaults for malformed data', () => {
    expect(sanitizeCalmSetup(null)).toEqual(DEFAULT_CALM_SETUP);
    expect(sanitizeCalmSetup('x')).toEqual(DEFAULT_CALM_SETUP);
  });
  it('only true booleans count and the card message is capped', () => {
    const setup = sanitizeCalmSetup({
      plan: ['orient'],
      cardMessage: 'a'.repeat(600),
      preferNonBreathing: 'yes',
      sensory: { largeText: true, noSound: 1 },
      discreet: true,
    });
    expect(setup.preferNonBreathing).toBe(false);
    expect(setup.sensory.largeText).toBe(true);
    expect(setup.sensory.noSound).toBe(false);
    expect(setup.discreet).toBe(true);
    expect(setup.cardMessage).toHaveLength(500);
  });
});

describe('storage (AES-GCM encrypted, issue #381)', () => {
  it('stores an encrypted envelope, never the card text, scoped per account', async () => {
    const setup = {
      ...structuredClone(DEFAULT_CALM_SETUP),
      plan: ['orient', 'card'] as const,
      cardMessage: 'আমার নিজের গোপন কথা',
      discreet: true,
    };
    saveCalmSetup({ ...setup, plan: [...setup.plan] }, 'uid-1');
    await flushCalmSetupWrites('uid-1');
    const raw = localStorage.getItem(calmSetupStorageKey('uid-1'));
    expect(raw).toBeTruthy();
    expect(raw).not.toContain('গোপন');
    expect(raw).not.toContain('cardMessage');
    expect(JSON.parse(raw as string)).toMatchObject({ v: 1 });
    expect(localStorage.getItem(calmSetupStorageKey('uid-2'))).toBeNull();
    expect(localStorage.getItem(calmSetupStorageKey(null))).toBeNull();
    // Simulate a reload: drop the memory cache, decrypt from storage.
    clearCalmSetupCache('uid-1');
    expect(readCalmSetup('uid-1').pending).toBe(true);
    const restored = await readCalmSetupAsync('uid-1');
    expect(restored.cardMessage).toBe('আমার নিজের গোপন কথা');
    expect(restored.plan).toEqual(['orient', 'card']);
    expect(restored.discreet).toBe(true);
    expect(readCalmSetup('uid-2').setup.cardMessage).toBe('');
    expect(readCalmSetup(null).setup.cardMessage).toBe('');
  });

  it('migrates legacy plaintext on read and re-saves encrypted', async () => {
    const legacy = {
      ...structuredClone(DEFAULT_CALM_SETUP),
      plan: ['grounding', 'card'],
      cardMessage: 'please stay near me quietly',
    };
    localStorage.setItem(calmSetupStorageKey(null), JSON.stringify(legacy));
    // Served immediately (Panic Mode never waits on migration)…
    const first = readCalmSetup(null);
    expect(first.pending).toBe(false);
    expect(first.setup.cardMessage).toBe('please stay near me quietly');
    await flushCalmSetupWrites(null);
    // …then the stored copy is ciphertext only.
    const raw = localStorage.getItem(calmSetupStorageKey(null));
    expect(raw).not.toContain('stay near me');
    expect(JSON.parse(raw as string)).toMatchObject({ v: 1 });
    clearCalmSetupCache(null);
    await expect(readCalmSetupAsync(null)).resolves.toMatchObject({
      cardMessage: 'please stay near me quietly',
      plan: ['grounding', 'card'],
    });
  });

  it('survives corrupted storage', () => {
    localStorage.setItem('psw_calm_setup', '{broken');
    expect(readCalmSetup(null).setup).toEqual(DEFAULT_CALM_SETUP);
  });

  it('export decrypts and import re-encrypts (round-trip restorable)', async () => {
    const setup = {
      ...structuredClone(DEFAULT_CALM_SETUP),
      plan: ['orient', 'contact'] as const,
      cardMessage: 'please stay near me',
      preferNonBreathing: true,
    };
    saveCalmSetup({ ...setup, plan: [...setup.plan] }, 'uid-1');
    await flushCalmSetupWrites('uid-1');
    const exported = await exportLocalData('uid-1');
    // Backup carries the readable setup, never ciphertext.
    expect(exported.calmSetup).toMatchObject({
      cardMessage: 'please stay near me',
      plan: ['orient', 'contact'],
      preferNonBreathing: true,
    });
    expect(JSON.stringify(exported.calmSetup)).not.toContain('"iv"');

    localStorage.clear();
    clearCalmSetupCache('uid-1');
    await importLocalData('uid-1', { calmSetup: exported.calmSetup });
    const raw = localStorage.getItem(calmSetupStorageKey('uid-1'));
    expect(raw).not.toContain('stay near me');
    expect(JSON.parse(raw as string)).toMatchObject({ v: 1 });
    clearCalmSetupCache('uid-1');
    await expect(readCalmSetupAsync('uid-1')).resolves.toMatchObject({
      cardMessage: 'please stay near me',
      plan: ['orient', 'contact'],
    });
  });

  it('imports an old plaintext backup value and stores it encrypted', async () => {
    await importLocalData(null, {
      calmSetup: {
        ...structuredClone(DEFAULT_CALM_SETUP),
        cardMessage: 'old backup words',
      },
    });
    const raw = localStorage.getItem(calmSetupStorageKey(null));
    expect(raw).not.toContain('old backup');
    clearCalmSetupCache(null);
    await expect(readCalmSetupAsync(null)).resolves.toMatchObject({
      cardMessage: 'old backup words',
    });
  });

  it('is removed on logout and wipe, other scopes untouched', async () => {
    const setup = {
      ...structuredClone(DEFAULT_CALM_SETUP),
      cardMessage: 'please stay near me',
    };
    saveCalmSetup(setup, 'uid-1');
    saveCalmSetup(setup, 'uid-2');
    await flushCalmSetupWrites('uid-1');
    await flushCalmSetupWrites('uid-2');
    await clearLocalData('uid-1', { reason: 'logout' });
    expect(localStorage.getItem(calmSetupStorageKey('uid-1'))).toBeNull();
    expect(readCalmSetup('uid-1').setup.cardMessage).toBe('');
    expect(localStorage.getItem(calmSetupStorageKey('uid-2'))).toBeTruthy();

    saveCalmSetup(setup, null);
    await flushCalmSetupWrites(null);
    await clearLocalData(null, { reason: 'wipe' });
    expect(localStorage.getItem(calmSetupStorageKey(null))).toBeNull();
    expect(readCalmSetup(null).setup.cardMessage).toBe('');
  });
});

describe('cardVoiceLang', () => {
  it('reads a custom Bangla message with a Bangla voice', () => {
    expect(cardVoiceLang('আমি অসুস্থ বোধ করছি', false, true)).toBe('bn-BD');
    expect(cardVoiceLang('আমি অসুস্থ বোধ করছি', true, true)).toBe('bn-BD');
  });
  it('reads a custom English message with an English voice', () => {
    expect(cardVoiceLang('Please stay near me', true, true)).toBe('en-US');
    expect(cardVoiceLang('Please stay near me', false, true)).toBe('en-US');
  });
  it('uses bn-BD for mixed Bangla/English custom text', () => {
    expect(cardVoiceLang('Please আমার পাশে থাকুন', false, true)).toBe('bn-BD');
  });
  it('follows the toggle for the built-in card', () => {
    expect(cardVoiceLang(CARD_MESSAGE_BN, true, false)).toBe('bn-BD');
    expect(cardVoiceLang(CARD_MESSAGE_EN, false, false)).toBe('en-US');
  });
  it('detects Bengali script only', () => {
    expect(hasBengaliScript('আমি')).toBe(true);
    expect(hasBengaliScript('ami valo achi 123')).toBe(false);
    expect(hasBengaliScript('')).toBe(false);
  });
});

describe('plan editing', () => {
  it('toggles steps and stops at five', () => {
    let plan = togglePlanStep([], 'orient');
    plan = togglePlanStep(plan, 'card');
    expect(plan).toEqual(['orient', 'card']);
    expect(togglePlanStep(plan, 'orient')).toEqual(['card']);
    const full = ['orient', 'grounding', 'breathing', 'card', 'contact'] as const;
    expect(togglePlanStep(full, 'non-breathing')).toEqual([...full]);
  });
  it('moves steps within bounds only', () => {
    expect(movePlanStep(['orient', 'card'], 'card', -1)).toEqual(['card', 'orient']);
    expect(movePlanStep(['orient', 'card'], 'orient', -1)).toEqual(['orient', 'card']);
  });
});

describe('My Calm Card in the calm setup store (#213)', () => {
  it('sanitizes the card: padded/trimmed/capped steps, junk -> empty', () => {
    const setup = sanitizeCalmSetup({
      calmCard: {
        steps: ['  sit down  ', 42, 'x'.repeat(300), 'extra step dropped'],
        trustedName: '  Sister  ',
        trustedPhone: ' +880 1712-345678 ',
      },
    });
    expect(setup.calmCard.steps[0]).toBe('sit down');
    expect(setup.calmCard.steps[1]).toBe('');
    expect(setup.calmCard.steps[2]).toHaveLength(200);
    expect(setup.calmCard.trustedName).toBe('Sister');
    expect(setup.calmCard.trustedPhone).toBe('+880 1712-345678');
    expect(sanitizeCalmSetup({ calmCard: 'junk' }).calmCard).toEqual(
      DEFAULT_CALM_SETUP.calmCard,
    );
    // Pre-#213 stored setups (no calmCard) migrate to an empty card.
    expect(sanitizeCalmSetup({ cardMessage: 'old words' }).calmCard).toEqual(
      DEFAULT_CALM_SETUP.calmCard,
    );
  });

  it('export carries the card and import restores it encrypted', async () => {
    const setup = {
      ...structuredClone(DEFAULT_CALM_SETUP),
      cardMessage: 'This wave will pass.',
      calmCard: {
        steps: ['Sit down', 'Slow breath out', 'Call Sister'] as [
          string,
          string,
          string,
        ],
        trustedName: 'Sister',
        trustedPhone: '+8801712345678',
      },
    };
    saveCalmSetup(setup, 'uid-1');
    await flushCalmSetupWrites('uid-1');
    const exported = await exportLocalData('uid-1');
    expect(exported.calmSetup).toMatchObject({
      cardMessage: 'This wave will pass.',
      calmCard: { trustedName: 'Sister', steps: ['Sit down', 'Slow breath out', 'Call Sister'] },
    });
    localStorage.clear();
    clearCalmSetupCache('uid-1');
    await importLocalData('uid-1', { calmSetup: exported.calmSetup });
    expect(localStorage.getItem(calmSetupStorageKey('uid-1'))).not.toContain(
      'Sister',
    );
    clearCalmSetupCache('uid-1');
    await expect(readCalmSetupAsync('uid-1')).resolves.toMatchObject({
      calmCard: { trustedName: 'Sister', trustedPhone: '+8801712345678' },
    });
  });
});

describe('rehearsal steps + reflection (#508)', () => {
  it('follows saved order; suggested plan when none saved', async () => {
    const { rehearsalSteps, SUGGESTED_PLAN } = await import('./calmSetup');
    expect(rehearsalSteps(structuredClone(DEFAULT_CALM_SETUP))).toEqual([
      ...SUGGESTED_PLAN,
    ]);
    expect(
      rehearsalSteps({
        ...structuredClone(DEFAULT_CALM_SETUP),
        plan: ['contact', 'orient'],
      }),
    ).toEqual(['contact', 'orient']);
  });

  it('breathing opt-out replaces/drops breathing, never pushes it', async () => {
    const { rehearsalSteps } = await import('./calmSetup');
    expect(
      rehearsalSteps({
        ...structuredClone(DEFAULT_CALM_SETUP),
        plan: ['orient', 'breathing', 'contact'],
        preferNonBreathing: true,
      }),
    ).toEqual(['orient', 'non-breathing', 'contact']);
    expect(
      rehearsalSteps({
        ...structuredClone(DEFAULT_CALM_SETUP),
        plan: ['non-breathing', 'breathing', 'contact'],
        preferNonBreathing: true,
      }),
    ).toEqual(['non-breathing', 'contact']);
  });

  it('reflection sanitizes and round-trips through export/import', async () => {
    const { sanitizeCalmSetup } = await import('./calmSetup');
    expect(
      sanitizeCalmSetup({
        rehearsalReflection: { step: 'grounding', savedAt: 123 },
      }).rehearsalReflection,
    ).toEqual({ step: 'grounding', savedAt: 123 });
    expect(
      sanitizeCalmSetup({ rehearsalReflection: { step: 'nope' } })
        .rehearsalReflection,
    ).toBeNull();
    saveCalmSetup(
      {
        ...structuredClone(DEFAULT_CALM_SETUP),
        rehearsalReflection: { step: 'card', savedAt: 456 },
      },
      'uid-1',
    );
    await flushCalmSetupWrites('uid-1');
    const local = await exportLocalData('uid-1');
    expect(
      (local.calmSetup as { rehearsalReflection?: unknown })
        .rehearsalReflection,
    ).toEqual({ step: 'card', savedAt: 456 });
    await importLocalData('uid-2', {
      calmSetup: {
        ...structuredClone(DEFAULT_CALM_SETUP),
        rehearsalReflection: { step: 'orient', savedAt: 789 },
      },
    });
    expect((await readCalmSetupAsync('uid-2')).rehearsalReflection).toEqual({
      step: 'orient',
      savedAt: 789,
    });
  });
});
