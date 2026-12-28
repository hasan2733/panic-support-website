// @ts-nocheck
/**
 * Settings → Privacy card for opt-in E2EE cloud sync, Phase 1
 * pilot: daily check-ins only (#331). Off by default; legacy
 * accounts see only this opt-in card and nothing else changes.
 * Enabling requires a separate passphrase (min 12 chars) and
 * mandatory recovery-code confirmation before anything is
 * written or migrated. Unlock is memory-only. Emergency help
 * and 999 are never gated by this.
 */
import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { E2EE_COPY } from '../lib/e2eeCopy';
import type { CreatedVault } from '../lib/e2ee';
import type { E2eeStatus } from '../lib/e2eeVault';

// Lazy-loaded so Settings (and its tests) do not pull Firestore
// in until the E2EE card actually needs it.
const vault = () => import('../lib/e2eeVault');
import { Card, Field, GhostButton, PrimaryButton } from './ui';

export default function E2eeSettings({ uid }: { uid: string | null }) {
  const { tr } = useLanguage();
  const [status, setStatus] = useState<E2eeStatus | null>(null);
  const [checked, setChecked] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [prepared, setPrepared] = useState<CreatedVault | null>(null);
  const [recoveryTyped, setRecoveryTyped] = useState('');
  const [secret, setSecret] = useState('');
  const [viaRecovery, setViaRecovery] = useState(false);
  const [resetArmed, setResetArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    if (!uid) {
      setStatus(null);
      return;
    }
    try {
      setStatus(await (await vault()).loadE2eeStatus(uid));
    } catch {
      setStatus(null);
    }
  }, [uid]);

  useEffect(() => {
    if (!checked) return;
    void refresh();
    let unsubscribe: (() => void) | undefined;
    void vault()
      .then((v) => {
        unsubscribe = v.subscribeE2ee(() => void refresh());
      })
      .catch(() => undefined);
    return () => unsubscribe?.();
  }, [refresh, checked]);

  if (!uid) return null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setMsg('');
    try {
      await fn();
    } catch (err) {
      setError(
        err instanceof Error && err.name === 'E2eeWrongSecretError'
          ? tr(E2EE_COPY.wrongSecret.en, E2EE_COPY.wrongSecret.bn)
          : err instanceof Error
            ? err.message
            : tr('Something went wrong. Nothing was changed.', 'কিছু ভুল হয়েছে। কিছুই বদলায়নি।'),
      );
    } finally {
      setBusy(false);
      void refresh();
    }
  };

  const beginEnable = () =>
    run(async () => {
      if (passphrase !== confirmPassphrase) {
        throw new Error(tr('The two passphrases do not match.', 'দুটি পাসফ্রেজ মেলেনি।'));
      }
      // In memory only until the recovery code is confirmed.
      setPrepared(await (await vault()).prepareEnableE2ee(uid, passphrase));
    });

  const confirmEnable = () =>
    run(async () => {
      if (!prepared) return;
      const typed = recoveryTyped.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
      const actual = prepared.recoveryCode.replace(/-/g, '');
      if (typed !== actual) {
        throw new Error(
          tr(
            'Type the recovery code exactly as shown to confirm you saved it.',
            'সংরক্ষণ করেছেন নিশ্চিত করতে রিকভারি কোডটি হুবহু লিখুন।',
          ),
        );
      }
      const result = await (await vault()).confirmEnableE2ee(uid, prepared, true);
      setPrepared(null);
      setPassphrase('');
      setConfirmPassphrase('');
      setRecoveryTyped('');
      setMsg(
        tr(
          `Encrypted sync is on for daily check-ins. ${result.migrated} existing check-in(s) encrypted${result.remaining ? `, ${result.remaining} still to migrate` : ''}.`,
          `দৈনিক চেক-ইনের জন্য এনক্রিপ্ট করা সিঙ্ক চালু হয়েছে। ${result.migrated}টি বিদ্যমান চেক-ইন এনক্রিপ্ট হয়েছে${result.remaining ? `, ${result.remaining}টি বাকি` : ''}।`,
        ),
      );
    });

  return (
    <Card>
      <h3 className="mb-1 font-display text-lg text-mist-50">
        {tr('End-to-end encrypted sync (daily check-ins)', 'এন্ড-টু-এন্ড এনক্রিপ্ট করা সিঙ্ক (দৈনিক চেক-ইন)')}
      </h3>
      <p className="mb-3 text-xs leading-relaxed text-mist-400">
        {tr(E2EE_COPY.enableWarning.en, E2EE_COPY.enableWarning.bn)}
      </p>

      {!checked && (
        <GhostButton disabled={busy} onClick={() => setChecked(true)}>
          {tr('Check status / set up encrypted sync', 'অবস্থা দেখুন / এনক্রিপ্ট করা সিঙ্ক সেট আপ করুন')}
        </GhostButton>
      )}
      {checked && status === null && (
        <p className="text-sm text-mist-400">{tr('Checking…', 'যাচাই হচ্ছে…')}</p>
      )}

      {status?.kind === 'legacy' && !prepared && (
        <div className="space-y-3">
          <Field
            label={tr('New E2EE passphrase (separate from your account password)', 'নতুন E2EE পাসফ্রেজ (অ্যাকাউন্ট পাসওয়ার্ড থেকে আলাদা)')}
            hint={tr('At least 12 characters. A long phrase is best.', 'কমপক্ষে 12 অক্ষর। লম্বা বাক্যাংশ সবচেয়ে ভালো।')}
          >
            <input
              type="password"
              autoComplete="new-password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
            />
          </Field>
          <Field label={tr('Confirm passphrase', 'পাসফ্রেজ নিশ্চিত করুন')}>
            <input
              type="password"
              autoComplete="new-password"
              value={confirmPassphrase}
              onChange={(e) => setConfirmPassphrase(e.target.value)}
            />
          </Field>
          <PrimaryButton disabled={busy} onClick={() => void beginEnable()}>
            {tr('Continue to recovery code', 'রিকভারি কোডে যান')}
          </PrimaryButton>
        </div>
      )}

      {prepared && (
        <div className="space-y-3">
          <p className="text-sm leading-relaxed text-mist-100">
            {tr(
              'Save this recovery code somewhere safe. It is shown once. Nothing is encrypted or migrated until you confirm it below.',
              'এই রিকভারি কোডটি নিরাপদ জায়গায় রাখুন। এটি একবারই দেখানো হয়। নিচে নিশ্চিত না করা পর্যন্ত কিছুই এনক্রিপ্ট বা মাইগ্রেট হবে না।',
            )}
          </p>
          <p className="break-all rounded-2xl border border-night-600/60 px-4 py-3 font-mono text-base tracking-wider text-mist-50">
            {prepared.recoveryCode}
          </p>
          <Field label={tr('Type the recovery code to confirm you saved it', 'সংরক্ষণ করেছেন নিশ্চিত করতে রিকভারি কোডটি লিখুন')}>
            <input
              type="text"
              autoComplete="off"
              value={recoveryTyped}
              onChange={(e) => setRecoveryTyped(e.target.value)}
            />
          </Field>
          <PrimaryButton disabled={busy} onClick={() => void confirmEnable()}>
            {tr('I saved it — turn on encrypted sync', 'সংরক্ষণ করেছি — এনক্রিপ্ট করা সিঙ্ক চালু করুন')}
          </PrimaryButton>
          <GhostButton
            disabled={busy}
            onClick={() => {
              setPrepared(null);
              setRecoveryTyped('');
            }}
          >
            {tr('Cancel (nothing will be changed)', 'বাতিল (কিছুই বদলাবে না)')}
          </GhostButton>
        </div>
      )}

      {status?.kind === 'locked' && (
        <div className="space-y-3">
          <p role="status" className="text-sm leading-relaxed text-mist-100">
            {tr(E2EE_COPY.locked.en, E2EE_COPY.locked.bn)}
          </p>
          <Field
            label={
              viaRecovery
                ? tr('Recovery code', 'রিকভারি কোড')
                : tr('E2EE passphrase', 'E2EE পাসফ্রেজ')
            }
          >
            <input
              type={viaRecovery ? 'text' : 'password'}
              autoComplete={viaRecovery ? 'off' : 'current-password'}
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
            />
          </Field>
          <PrimaryButton
            disabled={busy || !secret}
            onClick={() =>
              void run(async () => {
                await (await vault()).unlockE2ee(uid, secret, viaRecovery ? 'recovery' : 'passphrase');
                setSecret('');
                setMsg(tr('Unlocked for this session only.', 'শুধু এই সেশনের জন্য আনলক হয়েছে।'));
              })
            }
          >
            {tr('Unlock', 'আনলক করুন')}
          </PrimaryButton>
          <GhostButton disabled={busy} onClick={() => setViaRecovery((v) => !v)}>
            {viaRecovery
              ? tr('Use passphrase instead', 'পরিবর্তে পাসফ্রেজ ব্যবহার করুন')
              : tr('Use recovery code instead', 'পরিবর্তে রিকভারি কোড ব্যবহার করুন')}
          </GhostButton>
        </div>
      )}

      {status?.kind === 'unlocked' && (
        <div className="space-y-3">
          <p role="status" className="text-sm text-mist-100">
            {tr(
              'Encrypted sync is on for daily check-ins and unlocked for this session.',
              'দৈনিক চেক-ইনের জন্য এনক্রিপ্ট করা সিঙ্ক চালু এবং এই সেশনে আনলক করা আছে।',
            )}
          </p>
          <GhostButton
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const result = await (await vault()).migrateDailyCheckins(uid);
                setMsg(
                  tr(
                    `Migration check complete: ${result.migrated} newly encrypted, ${result.remaining} remaining.`,
                    `মাইগ্রেশন যাচাই সম্পূর্ণ: ${result.migrated}টি নতুন এনক্রিপ্ট, ${result.remaining}টি বাকি।`,
                  ),
                );
              })
            }
          >
            {tr('Finish encrypting existing check-ins', 'বিদ্যমান চেক-ইন এনক্রিপ্ট শেষ করুন')}
          </GhostButton>
          <GhostButton disabled={busy} onClick={() => void vault().then((v) => v.lockE2ee(uid))}>
            {tr('Lock now', 'এখনই লক করুন')}
          </GhostButton>
        </div>
      )}

      {status && status.kind !== 'legacy' && (
        <div className="mt-4 space-y-2 border-t border-night-700/60 pt-3">
          {!resetArmed ? (
            <GhostButton danger disabled={busy} onClick={() => setResetArmed(true)}>
              {tr('Delete encrypted check-ins and start over', 'এনক্রিপ্ট করা চেক-ইন মুছে নতুন করে শুরু করুন')}
            </GhostButton>
          ) : (
            <>
              <p className="text-xs leading-relaxed text-rosesoft-300">
                {tr(
                  'This permanently deletes your encrypted daily check-ins and the encryption setup. It does not recover anything. This cannot be undone.',
                  'এতে আপনার এনক্রিপ্ট করা দৈনিক চেক-ইন ও এনক্রিপশন সেটআপ স্থায়ীভাবে মুছে যাবে। এতে কিছুই ফিরে পাওয়া যাবে না। এটি ফেরানো যাবে না।',
                )}
              </p>
              <GhostButton
                danger
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await (await vault()).destructiveResetE2ee(uid);
                    setResetArmed(false);
                    setMsg(tr('Encrypted check-ins deleted.', 'এনক্রিপ্ট করা চেক-ইন মুছে ফেলা হয়েছে।'));
                  })
                }
              >
                {tr('Yes, permanently delete', 'হ্যাঁ, স্থায়ীভাবে মুছুন')}
              </GhostButton>
              <GhostButton disabled={busy} onClick={() => setResetArmed(false)}>
                {tr('Keep my data', 'আমার তথ্য রাখুন')}
              </GhostButton>
            </>
          )}
        </div>
      )}

      {msg && (
        <p role="status" className="mt-3 text-xs leading-relaxed text-mist-400">
          {msg}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-xs leading-relaxed text-rosesoft-300">
          {error}
        </p>
      )}
    </Card>
  );
}
