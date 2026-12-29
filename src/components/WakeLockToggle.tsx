/**
 * "Keep screen on" opt-in toggle for guided calm sessions (#507).
 *
 * Off by default and never persisted: the user chooses it for this
 * session, on this surface. The lock itself is held by
 * `useWakeLock` only while the session is active, so it releases
 * when the session ends, the surface unmounts, or the 30-minute cap
 * is reached. Unsupported browsers get a short honest note instead
 * of an error, and the battery cost is stated up front (EN/BN).
 *
 * Reduced-motion and discreet mode are unaffected: this is a plain
 * switch with no animation and neutral wording.
 */
import { useEffect, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { useWakeLock } from '../hooks/useWakeLock';
import { Switch } from './ui';

export default function WakeLockToggle({
  sessionActive,
  keepOn: controlledKeepOn,
  onKeepOnChange,
  className = '',
}: {
  /** True while the guided session is actually running/open. */
  sessionActive: boolean;
  /** Controlled opt-in state (e.g. Panic Mode keeps it across views). */
  keepOn?: boolean;
  onKeepOnChange?: (next: boolean) => void;
  className?: string;
}) {
  const { tr } = useLanguage();
  const [ownKeepOn, setOwnKeepOn] = useState(false);
  const keepOn = controlledKeepOn ?? ownKeepOn;
  const setKeepOn = (next: boolean) => {
    if (controlledKeepOn === undefined) setOwnKeepOn(next);
    onKeepOnChange?.(next);
  };
  const [cappedNote, setCappedNote] = useState(false);
  const { supported, held, capped, failed } = useWakeLock(
    keepOn && sessionActive,
  );

  // The cap auto-released the lock: turn the switch back off so the
  // control tells the truth, and keep a calm note until the user
  // chooses again.
  useEffect(() => {
    if (capped) {
      setCappedNote(true);
      setKeepOn(false);
    }
    // setKeepOn is stable enough for this one-way transition; the
    // effect must run only when the cap fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capped]);

  const label = tr('Keep screen on', 'পর্দা চালু রাখুন');
  const status = !supported
    ? tr(
        "This browser can't keep the screen on, so your screen may sleep as usual. Everything here still works.",
        'এই ব্রাউজার পর্দা চালু রাখতে পারে না, তাই পর্দা স্বাভাবিকভাবেই ঘুমিয়ে যেতে পারে। এখানকার সবকিছু তবু চলবে।',
      )
    : cappedNote
      ? tr(
          'Keep screen on turned itself off after 30 minutes to save battery. Turn it on again if you still need it.',
          'ব্যাটারি বাঁচাতে ৩০ মিনিট পর পর্দা চালু রাখা নিজে বন্ধ হয়ে গেছে। এখনো দরকার হলে আবার চালু করুন।',
        )
      : keepOn && sessionActive && failed
        ? tr(
            "Your device didn't allow keeping the screen on just now, so it may sleep as usual.",
            'আপনার ডিভাইস এখন পর্দা চালু রাখতে দেয়নি, তাই পর্দা স্বাভাবিকভাবেই ঘুমিয়ে যেতে পারে।',
          )
        : keepOn && held
          ? tr(
              'Screen will stay on for this session.',
              'এই সেশনের জন্য পর্দা চালু থাকবে।',
            )
          : keepOn && !sessionActive
            ? tr(
                'It will start when the session starts.',
                'সেশন শুরু হলে এটি চালু হবে।',
              )
            : null;

  return (
    <div className={className}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-mist-100">{label}</span>
        <Switch
          checked={keepOn && supported}
          label={label}
          disabled={!supported}
          onChange={(next) => {
            setCappedNote(false);
            setKeepOn(next);
          }}
        />
      </div>
      <p className="mt-1 text-xs leading-relaxed text-mist-500">
        {tr(
          'Keeping the screen on uses more battery. It turns off when this session ends, or after 30 minutes.',
          'পর্দা চালু রাখলে ব্যাটারি বেশি খরচ হয়। এই সেশন শেষ হলে, বা ৩০ মিনিট পর, এটি নিজে বন্ধ হয়ে যাবে।',
        )}
      </p>
      {status && (
        <p aria-live="polite" className="mt-1 text-xs leading-relaxed text-mist-500">
          {status}
        </p>
      )}
    </div>
  );
}
