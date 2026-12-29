/**
 * "My Calm Card" (#213): one screen, huge readable words — the
 * user's own three steps, trusted person and calming line, readable
 * mid-panic and showable to someone nearby.
 *
 * Data lives in the existing encrypted, account/guest-scoped calm
 * setup store (lib/calmSetup); the calming line is `cardMessage`,
 * shared with the communication card. The editor is lazy so the
 * precached Panic Mode chunk only carries this view. The trusted
 * number is tap-to-call only (an ordinary link the user taps);
 * nothing here ever auto-dials, and there is deliberately no
 * tel:999 here — the parent screen owns the single 999 link and
 * passes an Emergency callback instead.
 */
import { Suspense, lazy, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  calmCardTelHref,
  isCalmCardEmpty,
  type CalmSetup,
} from '../lib/calmSetup';

const CalmCardEditor = lazy(() => import('./CalmCardEditor'));

export default function CalmCard({
  setup,
  onSave,
  editable = true,
  pending = false,
  onEmergency,
  trustedScope = null,
}: {
  setup: CalmSetup;
  /** Return false when the save was refused/failed (never fake "Saved"). */
  onSave?: (next: CalmSetup) => boolean | void;
  /** False in locked/guest-rendering views: no personal card, no edit. */
  editable?: boolean;
  /** Encrypted store still hydrating: editing/saving is paused. */
  pending?: boolean;
  onEmergency?: () => void;
  /** Scope for trusted-contact prefill: uid when signed in, else null. */
  trustedScope?: string | null;
}) {
  const { tr } = useLanguage();
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const card = setup.calmCard;
  const calmingLine = setup.cardMessage.trim();
  const empty = isCalmCardEmpty(card, calmingLine);
  const steps = card.steps
    .map((step, i) => ({ step: step.trim(), n: i + 1 }))
    .filter((s) => s.step);
  const tel = card.trustedPhone.trim()
    ? calmCardTelHref(card.trustedPhone)
    : null;

  const handleSave = (next: CalmSetup): boolean => {
    if (!editable || pending || !onSave) return false;
    const ok = onSave(next) !== false;
    if (ok) {
      setEditing(false);
      setSaved(true);
    }
    return ok;
  };

  return (
    <section
      aria-label={tr('My Calm Card', 'আমার শান্ত কার্ড')}
      className="min-w-0"
    >
      <h3 className="break-words font-display text-3xl font-medium leading-tight text-mist-50 sm:text-4xl">
        {tr('When panic comes, I will…', 'প্যানিক এলে আমি…')}
      </h3>

      {editing && editable ? (
        <Suspense
          fallback={
            <p className="mt-4 text-sm text-mist-300" aria-busy="true">
              {tr('Opening the editor…', 'সম্পাদক খুলছে…')}
            </p>
          }
        >
          <CalmCardEditor
            setup={setup}
            pending={pending}
            trustedScope={trustedScope}
            onSave={handleSave}
            onCancel={() => setEditing(false)}
          />
        </Suspense>
      ) : (
        <>
          {!editable ? (
            <p className="mt-4 break-words text-lg leading-relaxed text-mist-300">
              {tr(
                'Your personal card is hidden in this view.',
                'এই ভিউতে আপনার ব্যক্তিগত কার্ড দেখানো হয় না।',
              )}
            </p>
          ) : empty ? (
            <div className="mt-4">
              <p className="break-words text-lg leading-relaxed text-mist-300">
                {tr(
                  'Set up your card while you feel steady: three steps that help you, one trusted person, and a calming line. Then it is one tap away in a hard moment.',
                  'মন স্থির থাকতে আপনার কার্ড সাজান: আপনাকে সাহায্য করে এমন তিনটি ধাপ, একজন বিশ্বস্ত মানুষ, আর একটি শান্ত করার লাইন। তারপর কঠিন মুহূর্তে এক স্পর্শেই পাবেন।',
                )}
              </p>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  setSaved(false);
                  setEditing(true);
                }}
                className="mt-4 inline-flex min-h-12 items-center justify-center rounded-full bg-glow-400 px-6 text-base font-semibold text-on-accent hover:bg-glow-300 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {tr('Set up my calm card', 'আমার শান্ত কার্ড সাজাই')}
              </button>
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {steps.length > 0 && (
                <ol className="space-y-3">
                  {steps.map(({ step, n }) => (
                    <li
                      key={n}
                      className="flex min-w-0 items-start gap-3 text-xl leading-relaxed text-mist-50 sm:text-2xl"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-full border border-glow-400/50 text-base font-semibold text-glow-300"
                      >
                        {n}
                      </span>
                      <span className="min-w-0 break-words whitespace-pre-line">
                        {step}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              {calmingLine && (
                <p className="break-words whitespace-pre-line rounded-3xl border border-glow-400/30 bg-glow-500/10 px-5 py-4 text-xl leading-relaxed text-mist-50 sm:text-2xl">
                  {calmingLine}
                </p>
              )}
              {(card.trustedName.trim() || card.trustedPhone.trim()) && (
                <div className="min-w-0">
                  <p className="break-words text-lg leading-relaxed text-mist-100">
                    {tr('My trusted person:', 'আমার বিশ্বস্ত মানুষ:')}{' '}
                    <span className="font-semibold">
                      {card.trustedName.trim() || card.trustedPhone.trim()}
                    </span>
                    {card.trustedName.trim() && card.trustedPhone.trim() && (
                      <span className="break-words text-mist-300">
                        {' '}
                        · {card.trustedPhone.trim()}
                      </span>
                    )}
                  </p>
                  {tel && (
                    <a
                      href={tel}
                      className="mt-2 inline-flex min-h-12 items-center justify-center rounded-full border border-glow-400/50 bg-glow-500/15 px-6 text-base font-semibold text-glow-300 hover:bg-glow-500/25"
                    >
                      {tr(
                        `Call ${card.trustedName.trim() || card.trustedPhone.trim()}`,
                        `${card.trustedName.trim() || card.trustedPhone.trim()}-কে কল করুন`,
                      )}
                    </a>
                  )}
                  <p className="mt-2 break-words text-xs leading-relaxed text-mist-500">
                    {tr(
                      'Saved on this card. It does not update automatically from your contacts — edit the card if the number changes.',
                      'এই কার্ডেই সংরক্ষিত। আপনার যোগাযোগ থেকে এটি নিজে নিজে হালনাগাদ হয় না — নম্বর বদলালে কার্ডটি সম্পাদনা করুন।',
                    )}
                  </p>
                </div>
              )}
              {editable && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setSaved(false);
                    setEditing(true);
                  }}
                  className="inline-flex min-h-11 items-center justify-center rounded-full border border-night-700/70 px-5 text-sm font-semibold text-mist-100 hover:bg-night-850 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {tr('Edit my calm card', 'আমার শান্ত কার্ড সম্পাদনা করুন')}
                </button>
              )}
            </div>
          )}
          {pending && editable && (
            <p className="mt-3 text-sm text-mist-300" aria-busy="true">
              {tr('Loading your saved card…', 'আপনার সংরক্ষিত কার্ড লোড হচ্ছে…')}
            </p>
          )}
          {saved && !empty && (
            <p role="status" className="mt-3 text-sm font-medium text-glow-300">
              {tr('Saved on this device', 'এই ডিভাইসে সংরক্ষিত')}
            </p>
          )}
        </>
      )}

      {/* Fixed safety line: always shown — empty, locked and editing
          states included. Emergency help goes through the parent's
          callback; this card never adds a second tel:999. */}
      <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-rosesoft-300/30 pt-4">
        <p className="min-w-0 flex-1 break-words text-base font-medium leading-relaxed text-rosesoft-300">
          {tr(
            'If you feel unsafe, seek urgent help',
            'অনিরাপদ বোধ করলে জরুরি সাহায্য নিন',
          )}
        </p>
        {onEmergency && (
          <button
            type="button"
            onClick={onEmergency}
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border border-rosesoft-300/50 bg-rosesoft-300/15 px-5 text-sm font-semibold text-rosesoft-300 hover:bg-rosesoft-300/25"
          >
            {tr('Emergency help', 'জরুরি সাহায্য')}
          </button>
        )}
      </div>
    </section>
  );
}
