/**
 * PIN lock screen (issue #80). Shown on a fresh load when a device PIN
 * is set. Calm tools stay reachable without the PIN (guest mode), and a
 * forgotten PIN is recovered by signing out and back in with the
 * account password — nobody is ever locked away from help or their
 * account.
 */
import { useEffect, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { fromBengaliDigits } from '../i18n/format';
import { pinLockoutSeconds, verifyPin } from '../lib/pinLock';
import { Card, Field, LogoMark, PrimaryButton, SafetyNote } from './ui';

export default function PinLockScreen({
  onUnlock,
  onGuestHelp,
  onForgotPin,
}: {
  onUnlock: () => void;
  onGuestHelp: () => void;
  /** Clears the PIN and signs out; signing back in needs the password. */
  onForgotPin: () => void;
}) {
  const { tr } = useLanguage();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmForgot, setConfirmForgot] = useState(false);
  const [waitSeconds, setWaitSeconds] = useState(() => pinLockoutSeconds());

  const waiting = waitSeconds > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(
      () => setWaitSeconds(pinLockoutSeconds()),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [waiting]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinLockoutSeconds() > 0) {
      setWaitSeconds(pinLockoutSeconds());
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (await verifyPin(pin)) {
        setPin('');
        onUnlock();
      } else {
        const wait = pinLockoutSeconds();
        setWaitSeconds(wait);
        setError(
          wait > 0
            ? tr(
                `Too many wrong PINs. Please wait ${wait} seconds and try again. Calm help below stays open.`,
                `অনেকবার ভুল PIN দেওয়া হয়েছে। ${wait} সেকেন্ড অপেক্ষা করে আবার চেষ্টা করুন। নিচের শান্ত সাহায্য খোলা থাকবে।`,
              )
            : tr(
                'That PIN does not match. Please try again.',
                'PIN মেলেনি। আবার চেষ্টা করুন।',
              ),
        );
        setPin('');
      }
    } catch {
      setError(tr('PIN check could not run in this browser context.', 'এই ব্রাউজারে PIN যাচাই চালানো যায়নি।'));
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
            {tr('Locked on this device', 'এই ডিভাইসে লক করা আছে')}
          </h1>
          <p className="text-mist-500 mt-3 text-sm leading-relaxed">
            {tr(
              'Enter your PIN to open your space. This PIN only guards this device — your account password still protects your account.',
              'আপনার জায়গা খুলতে PIN দিন। এই PIN শুধু এই ডিভাইসটিকে পাহারা দেয় — আপনার অ্যাকাউন্টের পাসওয়ার্ডই অ্যাকাউন্টকে রক্ষা করে।',
            )}
          </p>
        </div>

        <Card className="bg-glow-500/5">
          <form onSubmit={submit}>
            <Field label="PIN">
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                required
                value={pin}
                onChange={(e) =>
                  setPin(fromBengaliDigits(e.target.value).replace(/\D/g, '').slice(0, 6))
                }
                placeholder="••••"
                aria-describedby={error ? 'pin-lock-error' : undefined}
              />
            </Field>
            {error && (
              <p
                id="pin-lock-error"
                role="alert"
                className="text-sm text-rosesoft-300 bg-rosesoft-300/10 border border-rosesoft-300/25 rounded-2xl px-3.5 py-2.5 mb-3"
              >
                {error}
              </p>
            )}
            <PrimaryButton
              type="submit"
              disabled={busy || pin.length < 4 || waitSeconds > 0}
            >
              {busy
                ? tr('Checking…', 'যাচাই হচ্ছে…')
                : waitSeconds > 0
                  ? tr(
                      `Wait ${waitSeconds}s`,
                      `${waitSeconds} সেকেন্ড অপেক্ষা করুন`,
                    )
                  : tr('Unlock', 'আনলক করুন')}
            </PrimaryButton>
          </form>

          <div className="mt-5 text-center text-sm space-y-2">
            {!confirmForgot ? (
              <button
                type="button"
                className="text-mist-500 hover:text-mist-300 block w-full"
                onClick={() => setConfirmForgot(true)}
              >
                {tr('Forgot your PIN?', 'PIN ভুলে গেছেন?')}
              </button>
            ) : (
              <div className="rounded-2xl border border-night-700 px-3.5 py-3 text-left">
                <p className="mb-3 text-sm leading-relaxed text-mist-300">
                  {tr(
                    'You can remove this PIN by signing out, then signing back in with your account password. Your data stays in your account.',
                    'সাইন আউট করে অ্যাকাউন্টের পাসওয়ার্ড দিয়ে আবার সাইন ইন করলে এই PIN সরাতে পারবেন। আপনার ডেটা অ্যাকাউন্টেই থাকবে।',
                  )}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="min-h-11 flex-1 rounded-full border border-rosesoft-300/40 bg-rosesoft-300/15 px-3 text-sm font-semibold text-rosesoft-300"
                    onClick={onForgotPin}
                  >
                    {tr('Remove PIN & sign out', 'PIN সরিয়ে সাইন আউট করুন')}
                  </button>
                  <button
                    type="button"
                    className="min-h-11 rounded-full border border-night-700 px-3 text-sm text-mist-300"
                    onClick={() => setConfirmForgot(false)}
                  >
                    {tr('Cancel', 'বাতিল করুন')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </Card>

        <button
          type="button"
          onClick={onGuestHelp}
          className="mt-5 w-full rounded-2xl border border-glow-400/30 bg-glow-400/10 px-4 py-3.5 text-sm font-medium text-glow-300 transition hover:bg-glow-400/20"
        >
          {tr(
            'I need help now — open a calm space without unlocking',
            'আমার এখনই সাহায্য দরকার — আনলক না করেই শান্ত জায়গা খুলুন',
          )}
        </button>

        <SafetyNote />
      </div>
    </div>
  );
}
