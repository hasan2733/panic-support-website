/**
 * Settings card for the optional device PIN lock (issue #80).
 * Off by default; set/change/remove here, plus "Lock now".
 */
import { useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  clearPin,
  hasPin,
  isValidPinFormat,
  requestLockNow,
  setPin,
  verifyPin,
} from '../lib/pinLock';
import { Card, Field, PrimaryButton } from './ui';

export default function PinLockSettings() {
  const { tr } = useLanguage();
  const [enabled, setEnabled] = useState(hasPin);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const digitsOnly = (value: string) =>
    value.replace(/\D/g, '').slice(0, 6);

  const save = async () => {
    setMsg('');
    setError('');
    if (!isValidPinFormat(newPin)) {
      setError(tr('Use a PIN of 4 to 6 digits.', '4 থেকে 6 অঙ্কের PIN ব্যবহার করুন।'));
      return;
    }
    if (newPin !== confirmPin) {
      setError(tr('The two PINs do not match.', 'দুটি PIN মেলেনি।'));
      return;
    }
    setBusy(true);
    try {
      if (enabled && !(await verifyPin(currentPin))) {
        setError(tr('Your current PIN does not match.', 'আপনার বর্তমান PIN মেলেনি।'));
        return;
      }
      await setPin(newPin);
      setEnabled(true);
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setMsg(
        tr('PIN lock is on for this device. You will be asked for it when the app loads fresh.', 'এই ডিভাইসে PIN লক চালু হয়েছে। অ্যাপ নতুন করে লোড হলে PIN চাওয়া হবে।'),
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : tr('PIN could not be saved.', 'PIN সংরক্ষণ করা যায়নি।'),
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setMsg('');
    setError('');
    setBusy(true);
    try {
      if (!(await verifyPin(currentPin))) {
        setError(tr('Enter your current PIN to remove the lock.', 'লক সরাতে বর্তমান PIN দিন।'));
        return;
      }
      clearPin();
      setEnabled(false);
      setCurrentPin('');
      setMsg(tr('PIN lock is off on this device.', 'এই ডিভাইসে PIN লক বন্ধ হয়েছে।'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <h3 className="mb-1 font-display text-lg text-mist-50">
        {tr('PIN lock on this device', 'এই ডিভাইসে PIN লক')}
      </h3>
      <p className="mb-4 text-sm leading-relaxed text-mist-500">
        {tr(
          'Optional privacy screen for a shared device. It is off unless you set a PIN, the PIN is never stored or synced (only a salted hash stays on this device), and calm tools remain reachable from the lock screen without it. If you forget the PIN, signing out and back in with your account password removes it.',
          'ভাগ করে ব্যবহার করা ডিভাইসের জন্য ঐচ্ছিক গোপনীয়তার পর্দা। PIN না দিলে এটি বন্ধ থাকে, PIN কখনো সংরক্ষিত বা সিঙ্ক হয় না (শুধু একটি সল্টেড হ্যাশ এই ডিভাইসে থাকে), এবং PIN ছাড়াই লক স্ক্রিন থেকে মন শান্ত করার টুলগুলো পাওয়া যায়। PIN ভুলে গেলে সাইন আউট করে অ্যাকাউন্টের পাসওয়ার্ড দিয়ে আবার সাইন ইন করলে তা সরে যাবে।',
        )}
      </p>

      {enabled && (
        <Field label={tr('Current PIN', 'বর্তমান PIN')}>
          <input
            type="password"
            inputMode="numeric"
            autoComplete="off"
            value={currentPin}
            onChange={(e) => setCurrentPin(digitsOnly(e.target.value))}
            placeholder="••••"
          />
        </Field>
      )}
      <Field label={enabled ? tr('New PIN (4–6 digits)', 'নতুন PIN (4–6 অঙ্ক)') : tr('PIN (4–6 digits)', 'PIN (4–6 অঙ্ক)')}>
        <input
          type="password"
          inputMode="numeric"
          autoComplete="new-password"
          value={newPin}
          onChange={(e) => setNewPin(digitsOnly(e.target.value))}
          placeholder="••••"
        />
      </Field>
      <Field label={tr('Repeat PIN', 'PIN আবার দিন')}>
        <input
          type="password"
          inputMode="numeric"
          autoComplete="new-password"
          value={confirmPin}
          onChange={(e) => setConfirmPin(digitsOnly(e.target.value))}
          placeholder="••••"
        />
      </Field>

      {error && (
        <p role="alert" className="mb-3 text-sm text-rosesoft-300">
          {error}
        </p>
      )}
      {msg && (
        <p role="status" className="mb-3 text-sm text-glow-300">
          {msg}
        </p>
      )}

      <PrimaryButton onClick={save} disabled={busy}>
        {busy
          ? tr('Saving…', 'সংরক্ষণ হচ্ছে…')
          : enabled
            ? tr('Change PIN', 'PIN বদলান')
            : tr('Turn on PIN lock', 'PIN লক চালু করুন')}
      </PrimaryButton>

      {enabled && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={requestLockNow}
            className="min-h-11 rounded-full border border-glow-400/35 bg-glow-500/15 px-4 py-2 text-sm font-semibold text-glow-300"
          >
            {tr('Lock now', 'এখনই লক করুন')}
          </button>
          <button
            type="button"
            onClick={remove}
            disabled={busy}
            className="min-h-11 rounded-full border border-rosesoft-300/40 bg-rosesoft-300/10 px-4 py-2 text-sm font-semibold text-rosesoft-300 disabled:opacity-50"
          >
            {tr('Remove PIN lock', 'PIN লক সরান')}
          </button>
        </div>
      )}
    </Card>
  );
}
