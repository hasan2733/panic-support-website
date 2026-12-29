import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearLocalData,
  exportLocalData,
  LOCAL_ONLY_STORE_IDS,
  LOCAL_STORES,
  scopedKey,
  validateLocalValue,
} from '../../lib/dataStores';
import {
  companionMicConsentStorageKey,
  purgeCompanionOfflineCache,
  readCompanionMicConsent,
  writeCompanionMicConsent,
} from './companionChoice';

describe('companion lifecycle: mic consent scope, export, purge', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('mic consent is scoped per guest/account, never shared', () => {
    writeCompanionMicConsent(true, null);
    expect(readCompanionMicConsent(null)).toBe(true);
    expect(readCompanionMicConsent('user-a')).toBe(false);
    writeCompanionMicConsent(true, 'user-a');
    expect(companionMicConsentStorageKey(null)).not.toBe(
      companionMicConsentStorageKey('user-a'),
    );
    writeCompanionMicConsent(false, null);
    expect(readCompanionMicConsent(null)).toBe(false);
    expect(readCompanionMicConsent('user-a')).toBe(true);
  });

  it('choice/prefs/mic-consent are local-only and never exported', async () => {
    for (const id of ['companionChoice', 'companionPrefs', 'companionMicConsent']) {
      const store = LOCAL_STORES.find((s) => s.id === id)!;
      expect(store, id).toBeTruthy();
      expect(store.exportable, id).toBe(false);
      expect(LOCAL_ONLY_STORE_IDS).toContain(id);
    }
    localStorage.setItem(scopedKey('psw_companion_choice', 'user-a'), 'joya');
    writeCompanionMicConsent(true, 'user-a');
    const exported = await exportLocalData('user-a');
    const text = JSON.stringify(exported);
    expect(text).not.toContain('companionChoice');
    expect(text).not.toContain('companionMicConsent');
    expect(text).not.toContain('joya');
  });

  it('import validation: mic consent only exactly 1, choice only joya/joy', () => {
    const mic = LOCAL_STORES.find((s) => s.id === 'companionMicConsent')!;
    expect(() => validateLocalValue(mic, '1')).not.toThrow();
    expect(() => validateLocalValue(mic, 'yes')).toThrow();
    expect(() => validateLocalValue(mic, '1;evil')).toThrow();
    const choice = LOCAL_STORES.find((s) => s.id === 'companionChoice')!;
    expect(() => validateLocalValue(choice, 'joya')).not.toThrow();
    expect(() => validateLocalValue(choice, 'abid')).toThrow();
  });

  it('logout and wipe purge ALL psw-companion-* cache versions + scoped keys', async () => {
    for (const reason of ['logout', 'wipe'] as const) {
      const deleted: string[] = [];
      vi.stubGlobal('caches', {
        keys: async () => ['psw-shell-x', 'psw-companion-v1', 'psw-companion-v0'],
        delete: async (k: string) => {
          deleted.push(k);
          return true;
        },
      });
      localStorage.setItem(scopedKey('psw_companion_choice', 'user-a'), 'joy');
      writeCompanionMicConsent(true, 'user-a');
      await clearLocalData('user-a', { reason });
      expect(deleted.sort()).toEqual(['psw-companion-v0', 'psw-companion-v1']);
      expect(localStorage.getItem(scopedKey('psw_companion_choice', 'user-a'))).toBeNull();
      expect(readCompanionMicConsent('user-a')).toBe(false);
      vi.unstubAllGlobals();
    }
  });

  it('purgeCompanionOfflineCache deletes every companion version only', async () => {
    const deleted: string[] = [];
    vi.stubGlobal('caches', {
      keys: async () => ['psw-companion-v2', 'psw-audio-v1', 'psw-companion-v1'],
      delete: async (k: string) => {
        deleted.push(k);
        return true;
      },
    });
    await purgeCompanionOfflineCache();
    expect(deleted.sort()).toEqual(['psw-companion-v1', 'psw-companion-v2']);
  });
});

describe('rollback flag wiring', () => {
  it('App gates every entry on COMPANION_ENABLED and purges caches when off', async () => {
    // @ts-expect-error node builtins have no types in this project
    const { readFileSync } = await import('node:fs');
    const app = readFileSync('src/App.tsx', 'utf8');
    expect(app).toContain('export const COMPANION_ENABLED = true;');
    expect(app).toContain('if (!COMPANION_ENABLED) void purgeCompanionCaches();');
    expect(app).toMatch(/COMPANION_ENABLED &&\s+companionEnabled &&\s+companionOpen/);
    expect(app).not.toContain('who=');
  });
});
