/**
 * "Was it panic?" — a one-minute reflective check inside the episode
 * log, for the common moment of not being sure. Few taps, chips,
 * "not sure" always available, and it reuses what the form already
 * has (symptoms, context, afterwards) instead of asking twice.
 *
 * The result is qualitative (panic-like / unclear / medical-first)
 * with reasons from the person's own answers. It is not a diagnosis
 * and never labels the episode for them — they still choose the
 * final classification on the form.
 */
import { useMemo, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import type { EpisodeClassification, EpisodeReflection } from '../types';
import {
  ACTION_OPTIONS,
  RED_FLAG_IDS,
  RED_FLAG_OPTIONS,
  THOUGHT_OPTIONS,
  TRIGGER_OPTIONS,
  completeReflection,
  emptyReflectionAnswers,
  evaluateReflection,
  optionLabel,
  reflectionReasonLabel,
  type ReflectionAnswers,
  type ReflectionOption,
} from '../lib/episodeReflection';
import { CrisisPillStrip } from './CrisisPills';
import { CrisisTextBanner, GhostButton, PrimaryButton } from './ui';

export interface ReflectionOutcome {
  reflection: EpisodeReflection;
  symptoms: string[];
  context: string;
  afterwards: string;
  /** Suggested final label; the person can still change it. */
  suggestedClassification: EpisodeClassification;
}

interface Props {
  symptoms: string[];
  symptomOptions: string[];
  symptomLabel: (symptom: string) => string;
  context: string;
  afterwards: string;
  initial?: EpisodeReflection;
  onComplete: (outcome: ReflectionOutcome) => void;
  onCancel: () => void;
}

const chipClass = (active: boolean) =>
  `min-h-11 rounded-full border px-4 py-2 text-left text-sm leading-snug transition-colors ${
    active
      ? 'border-glow-500/60 bg-glow-500/15 text-glow-300'
      : 'border-night-700/60 text-mist-300 hover:border-night-600'
  }`;

function ChipGroup({
  label,
  options,
  selected,
  onToggle,
}: {
  label: string;
  options: { id: string; label: string }[];
  selected: string[];
  onToggle: (id: string) => void;
}) {
  return (
    <div className="mb-5">
      <p className="mb-2 text-sm font-medium text-mist-100">{label}</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={selected.includes(o.id)}
            onClick={() => onToggle(o.id)}
            className={chipClass(selected.includes(o.id))}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const toggleIn = (list: string[], id: string): string[] => {
  if (id === 'none' || id === 'unsure') {
    return list.includes(id) ? [] : [id];
  }
  const withoutExclusive = list.filter((x) => x !== 'none' && x !== 'unsure');
  return withoutExclusive.includes(id)
    ? withoutExclusive.filter((x) => x !== id)
    : [...withoutExclusive, id];
};

export default function EpisodeReflectionFlow({
  symptoms: initialSymptoms,
  symptomOptions,
  symptomLabel,
  context: initialContext,
  afterwards: initialAfterwards,
  initial,
  onComplete,
  onCancel,
}: Props) {
  const { tr, language } = useLanguage();
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<ReflectionAnswers>(() =>
    initial
      ? {
          onset: initial.onset,
          peak: initial.peak,
          duration: initial.duration,
          thoughts: initial.thoughts,
          thoughtText: initial.thoughtText,
          triggers: initial.triggers,
          actions: initial.actions,
          ending: initial.ending,
          similarBefore: initial.similarBefore,
          redFlags: initial.redFlags,
        }
      : emptyReflectionAnswers(),
  );
  const [symptoms, setSymptoms] = useState<string[]>(initialSymptoms);
  const [context, setContext] = useState(initialContext);
  const [afterwards, setAfterwards] = useState(initialAfterwards);

  const set = <K extends keyof ReflectionAnswers>(
    key: K,
    value: ReflectionAnswers[K],
  ) => setAnswers((prev) => ({ ...prev, [key]: value }));

  const evaluation = useMemo(
    () => evaluateReflection(answers, symptoms.length),
    [answers, symptoms.length],
  );
  const hasRedFlag = answers.redFlags.some((id) => RED_FLAG_IDS.includes(id));

  const totalSteps = 6;
  const isResult = step === totalSteps - 1;

  const single = (
    label: string,
    options: { id: string; label: string }[],
    value: string,
    onPick: (id: string) => void,
  ) => (
    <ChipGroup
      label={label}
      options={options}
      selected={[value]}
      onToggle={onPick}
    />
  );

  const multi = (
    label: string,
    options: ReflectionOption[],
    value: string[],
    onChange: (next: string[]) => void,
  ) => (
    <ChipGroup
      label={label}
      options={options.map((o) => ({
        id: o.id,
        label: language === 'bn' ? o.bn : o.en,
      }))}
      selected={value}
      onToggle={(id) => onChange(toggleIn(value, id))}
    />
  );

  const finish = () => {
    const reflection = completeReflection(answers, symptoms.length, Date.now());
    onComplete({
      reflection,
      symptoms,
      context: context.trim(),
      afterwards: afterwards.trim(),
      suggestedClassification:
        reflection.result === 'panic-like' ? 'yes' : 'unsure',
    });
  };

  const thoughtLabels = answers.thoughts
    .filter((id) => id !== 'none' && id !== 'unsure')
    .map((id) => optionLabel(THOUGHT_OPTIONS, id, language));
  const triggerLabels = answers.triggers
    .filter((id) => id !== 'unsure')
    .map((id) => optionLabel(TRIGGER_OPTIONS, id, language));
  const actionLabels = answers.actions
    .filter((id) => id !== 'unsure')
    .map((id) => optionLabel(ACTION_OPTIONS, id, language));

  return (
    <div
      className="mb-5 rounded-panel border border-glow-400/25 bg-night-900/40 p-4"
      data-testid="episode-reflection-flow"
    >
      <div className="mb-1 flex items-center justify-between gap-3">
        <h4 className="font-display text-base text-mist-50">
          {tr(
            'Was it panic? A one-minute check',
            'এটি কি প্যানিক ছিল? এক মিনিটের যাচাই',
          )}
        </h4>
        <span className="shrink-0 text-xs text-mist-600">
          {tr(
            `Step ${step + 1} of ${totalSteps}`,
            `ধাপ ${step + 1} / ${totalSteps}`,
          )}
        </span>
      </div>
      <div
        className="mb-4 h-1.5 overflow-hidden rounded-full bg-night-700/60"
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={totalSteps}
        aria-valuenow={step + 1}
        aria-label={tr('Check progress', 'যাচাইয়ের অগ্রগতি')}
      >
        <div
          className="h-full rounded-full bg-glow-400 transition-[width] duration-300"
          style={{ width: `${((step + 1) / totalSteps) * 100}%` }}
        />
      </div>

      {step === 0 && (
        <>
          <p className="mb-4 text-sm leading-relaxed text-mist-300">
            {tr(
              'No right answers here — “not sure” is always fine. This only helps you look back clearly; it cannot diagnose anything.',
              'এখানে ঠিক-ভুল উত্তর নেই — “নিশ্চিত নই” সবসময়ই ঠিক আছে। এটি শুধু পেছনে তাকিয়ে স্পষ্ট হতে সাহায্য করে; এটি কোনো রোগ নির্ণয় করতে পারে না।',
            )}
          </p>
          {single(
            tr('How did it start?', 'এটি কীভাবে শুরু হয়েছিল?'),
            [
              { id: 'sudden', label: tr('Suddenly', 'হঠাৎ করে') },
              { id: 'gradual', label: tr('Gradually', 'ধীরে ধীরে') },
              { id: 'unsure', label: tr('Not sure', 'নিশ্চিত নই') },
            ],
            answers.onset,
            (id) => set('onset', id as ReflectionAnswers['onset']),
          )}
          {single(
            tr(
              'How quickly was it at its worst?',
              'কত দ্রুত এটি সবচেয়ে খারাপ হয়েছিল?',
            ),
            [
              {
                id: 'minutes',
                label: tr('Within minutes', 'কয়েক মিনিটের মধ্যে'),
              },
              {
                id: 'tens-of-minutes',
                label: tr('After 10–30 minutes', '10–30 মিনিট পর'),
              },
              {
                id: 'hour-plus',
                label: tr('After an hour or more', 'এক ঘণ্টা বা তার বেশি পর'),
              },
              { id: 'unsure', label: tr('Not sure', 'নিশ্চিত নই') },
            ],
            answers.peak,
            (id) => set('peak', id as ReflectionAnswers['peak']),
          )}
        </>
      )}

      {step === 1 && (
        <>
          <ChipGroup
            label={tr(
              'What did you feel in your body? (tap all that fit)',
              'শরীরে কী অনুভব করেছিলেন? (যা যা মেলে সব ট্যাপ করুন)',
            )}
            options={symptomOptions.map((s) => ({
              id: s,
              label: symptomLabel(s),
            }))}
            selected={symptoms}
            onToggle={(id) =>
              setSymptoms((prev) =>
                prev.includes(id)
                  ? prev.filter((x) => x !== id)
                  : [...prev, id],
              )
            }
          />
          {single(
            tr(
              'How long did the worst part last?',
              'সবচেয়ে খারাপ অংশটি কতক্ষণ ছিল?',
            ),
            [
              {
                id: 'under-10',
                label: tr('Under 10 minutes', '10 মিনিটের কম'),
              },
              { id: '10-30', label: tr('10–30 minutes', '10–30 মিনিট') },
              { id: '30-60', label: tr('30–60 minutes', '30–60 মিনিট') },
              { id: 'over-60', label: tr('Over an hour', 'এক ঘণ্টার বেশি') },
              { id: 'unsure', label: tr('Not sure', 'নিশ্চিত নই') },
            ],
            answers.duration,
            (id) => set('duration', id as ReflectionAnswers['duration']),
          )}
        </>
      )}

      {step === 2 && (
        <>
          {multi(
            tr(
              'What were you thinking at the time? (tap all that fit)',
              'তখন আপনি কী ভাবছিলেন? (যা যা মেলে সব ট্যাপ করুন)',
            ),
            THOUGHT_OPTIONS,
            answers.thoughts,
            (next) => set('thoughts', next),
          )}
          <label className="mb-5 block">
            <span className="mb-2 block text-sm font-medium text-mist-100">
              {tr(
                'Anything else in your mind? (optional)',
                'মনে আর কিছু ছিল? (ঐচ্ছিক)',
              )}
            </span>
            <textarea
              rows={2}
              value={answers.thoughtText}
              onChange={(e) => set('thoughtText', e.target.value)}
              placeholder={tr('In your own words…', 'নিজের ভাষায় লিখুন…')}
            />
          </label>
          <CrisisTextBanner text={answers.thoughtText} />
          {multi(
            tr('What was happening just before?', 'ঠিক আগ মুহূর্তে কী ঘটছিল?'),
            TRIGGER_OPTIONS,
            answers.triggers,
            (next) => set('triggers', next),
          )}
          <label className="block">
            <span className="mb-2 block text-sm font-medium text-mist-100">
              {tr('Where were you? (optional)', 'আপনি কোথায় ছিলেন? (ঐচ্ছিক)')}
            </span>
            <textarea
              rows={2}
              value={context}
              onChange={(e) => setContext(e.target.value)}
              placeholder={tr(
                'e.g. On the bus, on the way to work…',
                'যেমন বাসে, কাজে যাওয়ার পথে…',
              )}
            />
          </label>
        </>
      )}

      {step === 3 && (
        <>
          {multi(
            tr('What did you do?', 'আপনি কী করেছিলেন?'),
            ACTION_OPTIONS,
            answers.actions,
            (next) => set('actions', next),
          )}
          {single(
            tr('How did it end?', 'এটি কীভাবে শেষ হলো?'),
            [
              {
                id: 'faded',
                label: tr('It faded on its own', 'নিজে নিজেই কমে গিয়েছিল'),
              },
              {
                id: 'helped',
                label: tr(
                  'Something I did helped it ease',
                  'আমার করা কিছুতে এটি কমেছিল',
                ),
              },
              {
                id: 'still-going',
                label: tr('It had not fully settled', 'এটি পুরোপুরি থামেনি'),
              },
              { id: 'unsure', label: tr('Not sure', 'নিশ্চিত নই') },
            ],
            answers.ending,
            (id) => set('ending', id as ReflectionAnswers['ending']),
          )}
          {single(
            tr(
              'Have you felt something like this before?',
              'আগে কি এমন অনুভূতি পেয়েছেন?',
            ),
            [
              { id: 'yes', label: tr('Yes, similar', 'হ্যাঁ, একই রকম') },
              { id: 'no', label: tr('No, this was new', 'না, এটি নতুন ছিল') },
              { id: 'unsure', label: tr('Not sure', 'নিশ্চিত নই') },
            ],
            answers.similarBefore,
            (id) =>
              set('similarBefore', id as ReflectionAnswers['similarBefore']),
          )}
          <label className="block">
            <span className="mb-2 block text-sm font-medium text-mist-100">
              {tr(
                'What actually happened afterwards? (optional)',
                'এরপর আসলে কী ঘটল? (ঐচ্ছিক)',
              )}
            </span>
            <textarea
              rows={3}
              value={afterwards}
              onChange={(e) => setAfterwards(e.target.value)}
              placeholder={tr(
                'e.g. I sat down, breathed slowly, and it faded. Nothing bad happened.',
                'যেমন আমি বসে পড়লাম, ধীরে শ্বাস নিলাম, তা কমে গেল। খারাপ কিছু ঘটেনি।',
              )}
            />
          </label>
          <CrisisTextBanner text={afterwards} />
        </>
      )}

      {step === 4 && (
        <>
          {multi(
            tr(
              'One safety check — did any of these happen?',
              'একটি নিরাপত্তা যাচাই — এর কোনোটি কি ঘটেছিল?',
            ),
            RED_FLAG_OPTIONS,
            answers.redFlags,
            (next) => set('redFlags', next),
          )}
          {hasRedFlag && (
            <div
              role="alert"
              className="mb-4 rounded-panel border border-rosesoft-300/50 bg-rosesoft-300/10 p-3.5"
            >
              <p className="mb-3 text-sm leading-relaxed text-mist-100">
                {tr(
                  'Please get medical checking first — do not assume this was panic. If it is happening now or you feel unsafe, call 999 first.',
                  'অনুগ্রহ করে আগে চিকিৎসা পরীক্ষা নিন — এটি প্যানিক ছিল ধরে নেবেন না। এখন ঘটলে বা অনিরাপদ বোধ করলে প্রথমে 999-এ কল করুন।',
                )}
              </p>
              <CrisisPillStrip />
            </div>
          )}
        </>
      )}

      {isResult && (
        <div>
          <p className="mb-2 font-display text-lg text-mist-50">
            {evaluation.result === 'panic-like'
              ? tr(
                  'This sounds consistent with a panic-like episode',
                  'এটি প্যানিকের মতো একটি এপিসোডের সাথে মেলে',
                )
              : evaluation.result === 'medical-first'
                ? tr(
                    'Please get medical checking first',
                    'অনুগ্রহ করে আগে চিকিৎসা পরীক্ষা নিন',
                  )
                : tr(
                    'It is still unclear — and that is okay',
                    'এটি এখনও স্পষ্ট নয় — আর সেটি ঠিক আছে',
                  )}
          </p>
          <p className="mb-3 text-sm leading-relaxed text-mist-300">
            {evaluation.result === 'medical-first'
              ? tr(
                  'Because of the warning sign you reported, this check will not call it panic. A clinician who can examine you is the right next step; if it happens again, call 999 first.',
                  'আপনার বলা সতর্ক লক্ষণের কারণে এই যাচাই এটিকে প্যানিক বলবে না। যিনি আপনাকে পরীক্ষা করতে পারবেন এমন চিকিৎসকই সঠিক পরের ধাপ; আবার ঘটলে প্রথমে 999-এ কল করুন।',
                )
              : tr(
                  'This is only a reflection on what you reported — not a diagnosis. You choose the final label below when you save.',
                  'এটি শুধু আপনার বলা কথার একটি প্রতিফলন — রোগ নির্ণয় নয়। সংরক্ষণের সময় চূড়ান্ত লেবেল আপনিই বেছে নেবেন।',
                )}
          </p>
          {evaluation.result === 'medical-first' && (
            <div className="mb-4">
              <CrisisPillStrip />
            </div>
          )}
          <ul className="mb-4 list-disc space-y-1 pl-5 text-sm leading-relaxed text-mist-300">
            {evaluation.reasons.map((id) => (
              <li key={id}>{reflectionReasonLabel(id, language)}</li>
            ))}
          </ul>

          <div className="space-y-3 border-l-2 border-glow-400/40 pl-4 text-sm leading-relaxed">
            <p className="text-mist-300">
              <span className="font-medium text-mist-100">
                {tr('Before: ', 'আগে: ')}
              </span>
              {[context.trim(), ...triggerLabels].filter(Boolean).join(' · ') ||
                tr('Not noted.', 'লেখা হয়নি।')}
            </p>
            <p className="text-mist-300">
              <span className="font-medium text-mist-100">
                {tr('At the peak: ', 'চরম মুহূর্তে: ')}
              </span>
              {[
                ...symptoms.map(symptomLabel),
                ...thoughtLabels,
                answers.thoughtText.trim(),
              ]
                .filter(Boolean)
                .join(' · ') || tr('Not noted.', 'লেখা হয়নি।')}
            </p>
            <p className="text-mist-300">
              <span className="font-medium text-mist-100">
                {tr('After: ', 'পরে: ')}
              </span>
              {[...actionLabels, afterwards.trim()]
                .filter(Boolean)
                .join(' · ') || tr('Not noted.', 'লেখা হয়নি।')}
            </p>
            {(thoughtLabels.length > 0 || afterwards.trim()) && (
              <p className="text-mist-300">
                <span className="font-medium text-mist-100">
                  {tr('Feared vs. happened: ', 'ভয় বনাম যা ঘটল: ')}
                </span>
                {tr(
                  `You feared: ${thoughtLabels.join('; ') || '—'}. What happened: ${afterwards.trim() || actionLabels.join('; ') || '—'}.`,
                  `আপনি ভয় পেয়েছিলেন: ${thoughtLabels.join('; ') || '—'}। যা ঘটল: ${afterwards.trim() || actionLabels.join('; ') || '—'}।`,
                )}
              </p>
            )}
          </div>
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-2">
        {step > 0 ? (
          <div className="min-w-28 flex-1">
            <GhostButton onClick={() => setStep(step - 1)}>
              {tr('Back', 'পেছনে')}
            </GhostButton>
          </div>
        ) : (
          <div className="min-w-28 flex-1">
            <GhostButton onClick={onCancel}>
              {tr('Cancel check', 'যাচাই বাতিল করুন')}
            </GhostButton>
          </div>
        )}
        {!isResult && (
          <div className="min-w-28 flex-1">
            <GhostButton onClick={() => setStep(step + 1)}>
              {tr('Skip', 'এড়িয়ে যান')}
            </GhostButton>
          </div>
        )}
        <div className="min-w-36 flex-[2]">
          {isResult ? (
            <PrimaryButton onClick={finish}>
              {tr('Add this to my log', 'এটি আমার লগে যোগ করুন')}
            </PrimaryButton>
          ) : (
            <PrimaryButton onClick={() => setStep(step + 1)}>
              {step === totalSteps - 2
                ? tr('See reflection', 'প্রতিফলন দেখুন')
                : tr('Next', 'পরের ধাপ')}
            </PrimaryButton>
          )}
        </div>
      </div>
    </div>
  );
}
