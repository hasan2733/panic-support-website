/**
 * My Calm Card editor (#213), lazy-loaded by CalmCard so the
 * precached Panic Mode chunk carries only the readable view.
 * Cancel discards the draft; clear needs an explicit confirmation
 * and clears only the calm card + calming line (plan, sensory
 * profile and discreet mode are untouched). A refused/failed save
 * keeps the editor open with the draft intact — never a false
 * "Saved".
 */
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  DEFAULT_CALM_CARD,
  calmCardTelHref,
  type CalmSetup,
} from '../lib/calmSetup';
import { Field, GhostButton, PrimaryButton } from './ui';

const inputClass =
  'w-full min-w-0 rounded-2xl border border-night-700/70 bg-night-950/40 px-4 py-3 text-base leading-relaxed text-mist-50';

export default function CalmCardEditor({
  setup,
  pending = false,
  trustedScope = null,
  onSave,
  onCancel,
}: {
  setup: CalmSetup;
  pending?: boolean;
  trustedScope?: string | null;
  onSave: (next: CalmSetup) => boolean;
  onCancel: () => void;
}) {
  const { tr } = useLanguage();
  const [steps, setSteps] = useState<[string, string, string]>([
    ...setup.calmCard.steps,
  ]);
  const [trustedName, setTrustedName] = useState(setup.calmCard.trustedName);
  const [trustedPhone, setTrustedPhone] = useState(setup.calmCard.trustedPhone);
  const [calmingLine, setCalmingLine] = useState(setup.cardMessage);
  const [prefilled, setPrefilled] = useState(false);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [error, setError] = useState('');
  const touchedRef = useRef(false);

  // Prefill the trusted person from existing on-device trusted
  // contacts when the card has none yet. This copies the name/number
  // onto the card on save (labelled below) — it is not a live sync,
  // so a later contact edit does not silently change the card.
  // Anything the user has already typed always wins.
  useEffect(() => {
    if (setup.calmCard.trustedName.trim() || setup.calmCard.trustedPhone.trim())
      return;
    let cancelled = false;
    void import('../lib/trustedContacts')
      .then(({ readLocalTrustedContacts }) =>
        readLocalTrustedContacts(trustedScope),
      )
      .then((contacts) => {
        if (cancelled || touchedRef.current) return;
        const first = contacts.find((c) => c.phone?.trim() || c.name?.trim());
        if (!first) return;
        setTrustedName(first.name ?? '');
        setTrustedPhone(first.phone ?? '');
        setPrefilled(true);
      })
      .catch(() => {
        /* prefill is best-effort; manual entry always works */
      });
    return () => {
      cancelled = true;
    };
    // Mount-only: the editor is created fresh each time it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const touch = () => {
    touchedRef.current = true;
  };

  const save = (next: CalmSetup) => {
    if (pending) return;
    if (!onSave(next)) {
      setError(
        tr(
          'Your card could not be saved just now. Your words are still here — please try again.',
          'আপনার কার্ড এখন সংরক্ষণ করা যায়নি। আপনার লেখা এখানেই আছে — আবার চেষ্টা করুন।',
        ),
      );
    }
  };

  const phoneHint =
    trustedPhone.trim() && !calmCardTelHref(trustedPhone)
      ? tr(
          'This number does not look callable, so it will show as text only, without a call button.',
          'এই নম্বরটি কল করার মতো মনে হচ্ছে না, তাই এটি শুধু লেখা হিসেবে দেখাবে, কল বোতাম ছাড়া।',
        )
      : undefined;

  return (
    <div className="mt-4 min-w-0">
      {([0, 1, 2] as const).map((i) => (
        <Field key={i} label={tr(`Step ${i + 1}`, `ধাপ ${'১২৩'[i]}`)}>
          <textarea
            rows={2}
            maxLength={200}
            value={steps[i]}
            onChange={(e) => {
              touch();
              const next: [string, string, string] = [...steps];
              next[i] = e.target.value;
              setSteps(next);
            }}
            placeholder={tr(
              'One small thing that helps you',
              'আপনাকে সাহায্য করে এমন একটি ছোট কাজ',
            )}
            className={inputClass}
          />
        </Field>
      ))}
      <Field
        label={tr('Trusted person’s name', 'বিশ্বস্ত মানুষের নাম')}
        hint={
          prefilled
            ? tr(
                'Filled from your saved contacts. Check or edit it — saving copies it onto this card, and it will not update automatically if the contact changes.',
                'আপনার সংরক্ষিত যোগাযোগ থেকে নেওয়া। দেখে নিন বা বদলান — সংরক্ষণ করলে এটি এই কার্ডে কপি হবে, আর যোগাযোগ বদলালে নিজে নিজে হালনাগাদ হবে না।',
              )
            : undefined
        }
      >
        <input
          type="text"
          maxLength={80}
          value={trustedName}
          onChange={(e) => {
            touch();
            setTrustedName(e.target.value);
          }}
          className={inputClass}
        />
      </Field>
      <Field
        label={tr('Trusted person’s phone number', 'বিশ্বস্ত মানুষের ফোন নম্বর')}
        hint={phoneHint}
      >
        <input
          type="tel"
          maxLength={32}
          value={trustedPhone}
          onChange={(e) => {
            touch();
            setTrustedPhone(e.target.value);
          }}
          className={inputClass}
        />
      </Field>
      <Field label={tr('Calming line (optional)', 'শান্ত করার লাইন (ঐচ্ছিক)')}>
        <textarea
          rows={2}
          maxLength={500}
          value={calmingLine}
          onChange={(e) => {
            touch();
            setCalmingLine(e.target.value);
          }}
          placeholder={tr(
            'Words that steady you, in your own language',
            'আপনাকে স্থির করে এমন কথা, নিজের ভাষায়',
          )}
          className={inputClass}
        />
      </Field>

      {error && (
        <p
          role="alert"
          className="mb-4 break-words rounded-2xl border border-rosesoft-300/25 bg-rosesoft-300/10 px-3.5 py-2.5 text-sm leading-relaxed text-rosesoft-300"
        >
          {error}
        </p>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <PrimaryButton
          disabled={pending}
          onClick={() =>
            save({
              ...setup,
              cardMessage: calmingLine.trim(),
              calmCard: {
                steps: [steps[0].trim(), steps[1].trim(), steps[2].trim()],
                trustedName: trustedName.trim(),
                trustedPhone: trustedPhone.trim(),
              },
            })
          }
        >
          {tr('Save my calm card', 'আমার শান্ত কার্ড সংরক্ষণ করুন')}
        </PrimaryButton>
        <GhostButton onClick={onCancel}>
          {tr('Cancel', 'বাতিল করুন')}
        </GhostButton>
      </div>

      <div className="mt-5 border-t border-night-700/70 pt-4">
        {confirmingClear ? (
          <div>
            <p className="mb-3 break-words text-sm leading-relaxed text-mist-100">
              {tr(
                'Clear your calm card and calming line? Your calm plan and display settings stay.',
                'আপনার শান্ত কার্ড ও শান্ত করার লাইন মুছবেন? আপনার শান্ত পরিকল্পনা ও পর্দার সেটিংস থাকবে।',
              )}
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <GhostButton
                danger
                disabled={pending}
                onClick={() =>
                  save({
                    ...setup,
                    cardMessage: '',
                    calmCard: structuredClone(DEFAULT_CALM_CARD),
                  })
                }
              >
                {tr('Yes, clear my card', 'হ্যাঁ, আমার কার্ড মুছুন')}
              </GhostButton>
              <GhostButton onClick={() => setConfirmingClear(false)}>
                {tr('Keep my card', 'আমার কার্ড রাখুন')}
              </GhostButton>
            </div>
          </div>
        ) : (
          <GhostButton danger onClick={() => setConfirmingClear(true)}>
            {tr('Clear my calm card', 'আমার শান্ত কার্ড মুছুন')}
          </GhostButton>
        )}
      </div>
    </div>
  );
}
