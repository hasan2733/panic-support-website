/**
 * Shown to email/password users who have not verified their email yet.
 * Guest panic help stays reachable so nobody in distress is locked out.
 */
import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { RESEND_COOLDOWN_SECONDS } from '../lib/emailVerification';
import { useLanguage } from '../i18n/LanguageContext';
import { Card, LogoMark, PrimaryButton, SafetyNote } from './ui';

export default function VerifyEmailScreen({
  onGuestHelp,
}: {
  onGuestHelp?: () => void;
}) {
  const { user, sendVerificationEmail, reloadUser, logOut, deleteAccount } = useAuth();
  const { t, tr } = useLanguage();
  const [info, setInfo] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(() => {
    // Persist the resend cooldown across reloads (client-side only;
    // Firebase Auth rate limits are the real backstop).
    try {
      const last = Number(localStorage.getItem('psw_verify_resend_at') || 0);
      const left = RESEND_COOLDOWN_SECONDS - Math.floor((Date.now() - last) / 1000);
      return left > 0 ? left : 0;
    } catch {
      return 0;
    }
  });
  const [deletePassword, setDeletePassword] = useState('');
  const [showDelete, setShowDelete] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const resend = async () => {
    setError('');
    setInfo('');
    setBusy(true);
    try {
      await sendVerificationEmail();
      try {
        localStorage.setItem('psw_verify_resend_at', String(Date.now()));
      } catch {
        /* storage unavailable */
      }
      setInfo(t('auth.verifySent'));
      setCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.somethingWrong'));
    } finally {
      setBusy(false);
    }
  };

  const check = async () => {
    setError('');
    setInfo('');
    setBusy(true);
    try {
      await reloadUser();
      // If still unverified, the gate stays; tell the user gently.
      setInfo(t('auth.verifyNotYet'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.somethingWrong'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[calc(100dvh-3.75rem)] flex flex-col items-center justify-center px-5 py-12">
      <div className="w-full max-w-sm rise-in">
        <div className="text-center mb-9">
          <div className="flex justify-center mb-5">
            <LogoMark size="lg" />
          </div>
          <h1 className="font-display text-3xl text-mist-50 font-medium">
            Panic Support
          </h1>
        </div>

        <Card className="bg-glow-500/5">
          <h2 className="font-display text-xl text-mist-50 mb-3">
            {t('auth.verifyTitle')}
          </h2>
          <p className="text-sm text-mist-500 leading-relaxed mb-5">
            {t('auth.verifyBody')} <strong>{user?.email}</strong>
          </p>

          {error && (
            <p className="text-sm text-rosesoft-300 bg-rosesoft-300/10 border border-rosesoft-300/25 rounded-2xl px-3.5 py-2.5 mb-3">
              {error}
            </p>
          )}
          {info && (
            <p className="text-sm text-glow-300 bg-glow-500/10 border border-glow-500/25 rounded-2xl px-3.5 py-2.5 mb-3">
              {info}
            </p>
          )}

          <PrimaryButton type="button" disabled={busy} onClick={check}>
            {busy ? t('auth.pleaseWait') : t('auth.verifyCheck')}
          </PrimaryButton>
          <button
            type="button"
            disabled={busy || cooldown > 0}
            onClick={resend}
            className="mt-3 w-full rounded-2xl border border-glow-400/30 bg-glow-400/10 px-4 py-3 text-sm font-medium text-glow-300 transition hover:bg-glow-400/20 disabled:opacity-50"
          >
            {cooldown > 0
              ? `${t('auth.verifyResend')} (${tr(`${cooldown}s`, `${cooldown} সেকেন্ড`)})`
              : t('auth.verifyResend')}
          </button>
          {showDelete ? (
            <div className="mt-4 space-y-2">
              <input
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                placeholder={t('auth.password')}
                autoComplete="current-password"
                className="w-full rounded-2xl border border-rosesoft-300/30 bg-transparent px-4 py-3 text-sm text-mist-50"
              />
              <button
                type="button"
                disabled={busy || !deletePassword}
                onClick={async () => {
                  setBusy(true);
                  setError('');
                  try {
                    await deleteAccount(deletePassword);
                  } catch (err) {
                    setError(
                      err instanceof Error ? err.message : t('auth.somethingWrong'),
                    );
                    setBusy(false);
                  }
                }}
                className="w-full rounded-2xl border border-rosesoft-300/40 bg-rosesoft-300/10 px-4 py-3 text-sm font-medium text-rosesoft-300 disabled:opacity-50"
              >
                {t('auth.verifyDelete')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowDelete(true)}
              className="mt-4 block w-full text-center text-sm text-rosesoft-300/80 hover:text-rosesoft-300"
            >
              {t('auth.verifyDelete')}
            </button>
          )}
          <button
            type="button"
            onClick={() => void logOut()}
            className="mt-4 block w-full text-center text-sm text-mist-500 hover:text-mist-300"
          >
            {t('auth.verifySignOut')}
          </button>
        </Card>

        {onGuestHelp && (
          <button
            type="button"
            onClick={onGuestHelp}
            className="mt-5 w-full rounded-2xl border border-glow-400/30 bg-glow-400/10 px-4 py-3.5 text-sm font-medium text-glow-300 transition hover:bg-glow-400/20"
          >
            {t('auth.guestHelp')}
          </button>
        )}

        <SafetyNote />
      </div>
    </div>
  );
}
