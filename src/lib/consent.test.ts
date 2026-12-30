import { beforeEach, describe, expect, it } from 'vitest';
import {
  CONSENT_POLICY_VERSION,
  consentStorageKey,
  isConsentGranted,
  latestConsent,
  mergeConsentRecords,
  purposesNeedingReconsent,
  readConsentLedger,
  setConsent,
} from './consent';
import { exportLocalData, validateBackup } from './dataStores';

beforeEach(() => {
  localStorage.clear();
});

describe('consent ledger (F24)', () => {
  it('defaults: explicit-action purposes allowed, share-links off', () => {
    expect(isConsentGranted('ai-sharing', null)).toBe(true);
    expect(isConsentGranted('location', null)).toBe(true);
    expect(isConsentGranted('reminders', null)).toBe(true);
    expect(isConsentGranted('cloud-sync', 'user-1')).toBe(true);
    expect(isConsentGranted('share-links', null)).toBe(false);
  });

  it('withdrawal blocks, re-grant unblocks, history is kept', () => {
    setConsent('ai-sharing', false, null, 1000);
    expect(isConsentGranted('ai-sharing', null)).toBe(false);
    expect(latestConsent('ai-sharing', null)?.revokedAt).toBe(1000);
    setConsent('ai-sharing', true, null, 2000);
    expect(isConsentGranted('ai-sharing', null)).toBe(true);
    const ledger = readConsentLedger(null);
    expect(ledger).toHaveLength(2);
    expect(ledger[0].policyVersion).toBe(CONSENT_POLICY_VERSION);
    expect(ledger[0].scope).toBe('guest');
  });

  it('scopes are separate: guest withdrawal does not affect account', () => {
    setConsent('location', false, null, 1000);
    expect(isConsentGranted('location', null)).toBe(false);
    expect(isConsentGranted('location', 'user-1')).toBe(true);
    setConsent('location', false, 'user-1', 1000);
    expect(readConsentLedger('user-1')[0].scope).toBe('user-1');
    expect(consentStorageKey(null)).not.toBe(consentStorageKey('user-1'));
  });

  it('stale policy-version grant needs re-consent and does not grant', () => {
    localStorage.setItem(
      consentStorageKey(null),
      JSON.stringify({
        records: [
          {
            id: 'ai-sharing-1',
            purpose: 'ai-sharing',
            scope: 'guest',
            policyVersion: CONSENT_POLICY_VERSION - 1,
            grantedAt: 1,
            revokedAt: null,
          },
        ],
      }),
    );
    expect(isConsentGranted('ai-sharing', null)).toBe(false);
    expect(purposesNeedingReconsent(null)).toEqual(['ai-sharing']);
  });

  it('corrupt ledger reads as empty, never throws', () => {
    localStorage.setItem(consentStorageKey(null), '{not json');
    expect(readConsentLedger(null)).toEqual([]);
    localStorage.setItem(
      consentStorageKey(null),
      JSON.stringify({ records: [{ purpose: 'nope' }, 42, null] }),
    );
    expect(readConsentLedger(null)).toEqual([]);
  });

  it('merging account records: cross-device withdrawal wins, dedupe by id', () => {
    const local = setConsent('ai-sharing', true, 'user-1', 1000);
    const remote = [
      { ...local },
      { id: 'ai-sharing-2000', purpose: 'ai-sharing', scope: 'user-1', policyVersion: 1, grantedAt: 2000, revokedAt: 2000 },
      { id: 'bad', purpose: 'nope', scope: 'user-1', policyVersion: 1, grantedAt: 3000, revokedAt: null },
    ];
    expect(mergeConsentRecords(remote, 'user-1')).toBe(1);
    expect(isConsentGranted('ai-sharing', 'user-1')).toBe(false);
    expect(mergeConsentRecords(remote, 'user-1')).toBe(0);
    expect(readConsentLedger('user-1')).toHaveLength(2);
  });

  it('ledger is exported and a backup carrying it validates', async () => {
    setConsent('reminders', false, null, 1000);
    const local = await exportLocalData(null);
    expect(local.consents).toBeTruthy();
    const validated = validateBackup({
      schemaVersion: 2,
      app: 'panic-support-website',
      exportedAt: 1,
      firestore: {},
      local,
    });
    expect(validated.local.consents).toBeTruthy();
  });
});
