/**
 * Optional slim rating after a completed Panic Mode exercise.
 *
 * Lazy-loaded from PanicMode so it never weighs down the panic
 * chunk. Shown only inside the completed exercise's card, below
 * the crisis section (999 stays above and untouched). Everything
 * is optional, nothing autofocuses, and "Not now" dismisses it
 * without saving. Writes only — it never reads rating history.
 * The caller owns the privacy gate and the once-per-technique
 * session set; this component just collects one entry
 * (source 'panic') or a skip.
 */
import { useEffect, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import type { DataScope } from '../lib/dataStores';
import type { HelpfulAnswer } from '../lib/copingEffectiveness';
import { addCopingEntry } from '../lib/copingFeedback';

function DistressRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  const { tr } = useLanguage();
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-sm font-medium text-mist-100">
        {label}
      </legend>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
        {Array.from({ length: 11 }, (_, n) => (
          <button
            key={n}
            type="button"
            aria-pressed={value === n}
            aria-label={tr(
              `${label}: ${n} of 10${n === 0 ? ' (calm)' : n === 10 ? ' (worst)' : ''}`,
              `${label}: 10-এর মধ্যে ${n}${n === 0 ? ' (শান্ত)' : n === 10 ? ' (সবচেয়ে খারাপ)' : ''}`,
            )}
            onClick={() => onChange(value === n ? null : n)}
            className={`min-h-11 min-w-11 rounded-full border px-2 text-sm font-semibold ${
              value === n
                ? 'border-glow-400 bg-glow-500/25 text-glow-300'
                : 'border-night-700 text-mist-300 hover:border-glow-400/50 hover:text-mist-100'
            }`}
          >
            {n}
          </button>
        ))}
      </div>
      <p className="mt-1 text-xs text-mist-500">
        {tr('0 = calm · 10 = worst.', '0 = শান্ত · 10 = সবচেয়ে খারাপ।')}
      </p>
    </fieldset>
  );
}

export default function PanicCopingCapture({
  scope,
  techniqueId,
  onDone,
}: {
  scope: DataScope;
  techniqueId: 'grounding-54321' | 'slow-breathing';
  onDone: (result: 'saved' | 'skipped') => void;
}) {
  const { tr } = useLanguage();
  // All unselected: nothing is prefilled or assumed.
  const [before, setBefore] = useState<number | null>(null);
  const [after, setAfter] = useState<number | null>(null);
  const [helpful, setHelpful] = useState<HelpfulAnswer | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const hasAny = before !== null || after !== null || helpful !== null;

  // Escape dismisses this optional prompt first (#427), without
  // closing Calm space: capture-phase + stopPropagation runs before
  // the modal dialog's Escape-to-close handler. A second Escape
  // (prompt gone) closes Calm space as before. Saves nothing.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onDone('skipped');
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [onDone]);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const saved = await addCopingEntry(scope, {
        techniqueId,
        kind: 'technique',
        distressBefore: before,
        distressAfter: after,
        helpful,
        source: 'panic',
      });
      if (!saved) throw new Error('invalid');
      onDone('saved');
    } catch {
      setError(
        tr(
          'That rating could not be saved. You can tap “Not now” — nothing else is affected.',
          'সেই রেটিংটি সংরক্ষণ করা যায়নি। আপনি “এখন নয়” চাপতে পারেন — আর কিছুতে প্রভাব পড়বে না।',
        ),
      );
      setSaving(false);
    }
  };

  const helpfulOptions: { id: HelpfulAnswer; en: string; bn: string }[] = [
    { id: 'yes', en: 'Yes', bn: 'হ্যাঁ' },
    { id: 'somewhat', en: 'A little', bn: 'একটু' },
    { id: 'no', en: 'No', bn: 'না' },
  ];

  return (
    <div
      role="region"
      aria-label={tr('Optional rating', 'ঐচ্ছিক রেটিং')}
      className="mt-4 rounded-2xl border border-night-700/60 bg-night-950/50 p-4 text-left"
    >
      <h3 className="font-semibold text-mist-100">
        {tr('If you want, note how this felt', 'চাইলে, কেমন লেগেছে লিখে রাখুন')}
      </h3>
      <p className="mb-4 mt-1 text-sm leading-relaxed text-mist-500">
        {scope
          ? tr(
              'Optional, and only for you. It saves encrypted on this device and syncs to your account.',
              'ঐচ্ছিক, এবং শুধু আপনার জন্য। এটি এই ডিভাইসে এনক্রিপ্ট করে সংরক্ষিত হয় এবং আপনার অ্যাকাউন্টে সিঙ্ক হয়।',
            )
          : tr(
              'Optional, and only for you. As a guest it saves encrypted on this device only.',
              'ঐচ্ছিক, এবং শুধু আপনার জন্য। অতিথি হিসেবে এটি শুধু এই ডিভাইসে এনক্রিপ্ট করে সংরক্ষিত হয়।',
            )}
      </p>
      <div className="grid gap-4">
        <DistressRow
          label={tr(
            'Distress before you started (0–10)',
            'শুরু করার আগে অস্বস্তি (0–10)',
          )}
          value={before}
          onChange={setBefore}
        />
        <DistressRow
          label={tr('Distress now, after (0–10)', 'এখন, পরে অস্বস্তি (0–10)')}
          value={after}
          onChange={setAfter}
        />
        <fieldset className="min-w-0">
          <legend className="mb-1.5 text-sm font-medium text-mist-100">
            {tr('Did it feel helpful?', 'এটি কি সহায়ক মনে হয়েছে?')}
          </legend>
          <div className="flex flex-wrap gap-1.5">
            {helpfulOptions.map((o) => (
              <button
                key={o.id}
                type="button"
                aria-pressed={helpful === o.id}
                onClick={() => setHelpful(helpful === o.id ? null : o.id)}
                className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${
                  helpful === o.id
                    ? 'border-glow-400 bg-glow-500/25 text-glow-300'
                    : 'border-night-700 text-mist-300 hover:border-glow-400/50 hover:text-mist-100'
                }`}
              >
                {tr(o.en, o.bn)}
              </button>
            ))}
          </div>
        </fieldset>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-rosesoft-300">
          {error}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void save()}
          disabled={!hasAny || saving}
          className="min-h-11 rounded-full border border-glow-400/40 bg-glow-500/20 px-5 text-sm font-semibold text-glow-300 hover:bg-glow-500/30 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {tr('Save rating', 'রেটিং সংরক্ষণ করুন')}
        </button>
        <button
          type="button"
          onClick={() => onDone('skipped')}
          className="min-h-11 rounded-full border border-night-700/70 px-5 text-sm font-medium text-mist-100 hover:bg-night-850"
        >
          {tr('Not now', 'এখন নয়')}
        </button>
      </div>
    </div>
  );
}
