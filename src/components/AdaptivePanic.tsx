/**
 * "For me now" — adaptive suggestions inside Panic Mode.
 *
 * The person taps how this moment feels (everything else optional),
 * plain rules rank the existing calm tools, and each suggestion says
 * why it is there. Starting one shows short steps inline and can open
 * the full existing tool; helped / didn't-help taps are entries in
 * the canonical encrypted coping-feedback store (source
 * 'panic-adaptive', no distress rating invented) and the counts
 * derived from it adjust future ranking (lib/adaptivePanic).
 * Not a diagnosis or treatment; 999 stays one tap away throughout.
 */
import { useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  ENVIRONMENTS,
  FEELINGS,
  STYLES,
  SYMPTOMS,
  deriveAdaptiveFeedback,
  recommend,
  recordFeedback,
  type AdaptiveFeedback,
  type AdaptiveResult,
  type Environment,
  type Feeling,
  type Intensity,
  type PanicToolTab,
  type PreferredStyle,
  type ReasonCode,
  type Symptom,
} from '../lib/adaptivePanic';
import type { DataScope } from '../lib/dataStores';
import {
  addCopingEntry,
  readCopingFeedbackState,
  subscribeCopingFeedback,
} from '../lib/copingFeedback';
import { Chip, GhostButton, PrimaryButton } from './ui';
import { IconHeart } from './icons';

type Pair = [string, string];

const FEELING_LABELS: Record<Feeling, Pair> = {
  panicky: ['Panicky', 'প্যানিক লাগছে'],
  anxious: ['Anxious', 'উদ্বিগ্ন'],
  overwhelmed: ['Overwhelmed', 'সব বেশি লাগছে'],
  numb: ['Numb / far away', 'অসাড় / দূরে লাগছে'],
  restless: ['Restless', 'অস্থির'],
  low: ['Low', 'মন খারাপ'],
};

const SYMPTOM_LABELS: Record<Symptom, Pair> = {
  'racing-heart': ['Heart racing', 'বুক ধড়ফড়'],
  'short-breath': ['Breath feels short', 'শ্বাস ছোট লাগছে'],
  dizzy: ['Dizzy', 'মাথা ঘুরছে'],
  shaky: ['Shaky', 'কাঁপছি'],
  'racing-thoughts': ['Thoughts racing', 'চিন্তা ছুটছে'],
  unreal: ['Things feel unreal', 'সব অবাস্তব লাগছে'],
  tense: ['Body tense', 'শরীর টানটান'],
  nauseous: ['Nauseous', 'বমি ভাব'],
  'chest-pain': ['Chest pain', 'বুকে ব্যথা'],
  'hard-to-breathe': ['Hard to breathe', 'শ্বাস নিতে কষ্ট'],
};

const ENVIRONMENT_LABELS: Record<Environment, Pair> = {
  home: ['At home', 'বাসায়'],
  public: ['In public', 'বাইরে / লোকের মাঝে'],
  transport: ['On transport', 'যানবাহনে'],
  noisy: ['Noisy place', 'শব্দের জায়গায়'],
  'with-people': ['With people', 'মানুষের সঙ্গে'],
  alone: ['Alone', 'একা'],
};

const STYLE_LABELS: Record<PreferredStyle, Pair> = {
  any: ['Anything', 'যেকোনো'],
  breathing: ['Breathing', 'শ্বাস'],
  grounding: ['Grounding', 'গ্রাউন্ডিং'],
  mindfulness: ['Mindfulness', 'মনোযোগ'],
  distraction: ['Distraction', 'মন অন্যদিকে'],
  'non-breathing': ['No breathing focus', 'শ্বাসে মন নয়'],
};

const INTENSITY_LABELS: Record<Intensity, Pair> = {
  low: ['A little', 'একটু'],
  medium: ['Quite a lot', 'বেশ খানিকটা'],
  high: ['Very strong', 'খুব তীব্র'],
};

const TECHNIQUE_COPY: Record<string, { title: Pair; steps: Pair }> = {
  'slow-breathing': {
    title: ['Slow breathing', 'ধীর শ্বাস'],
    steps: [
      'Sit or lie somewhere safe — never while driving. Breathe in for 4, out for 6 — easy and unforced. Stop if you feel faint, dizzy, or worse, and stop any time.',
      'নিরাপদ জায়গায় বসুন বা শুয়ে পড়ুন — গাড়ি চালানোর সময় কখনো নয়। ৪ গুনে শ্বাস নিন, ৬ গুনে ছাড়ুন — সহজভাবে, জোর ছাড়া। অজ্ঞান ভাব, মাথা ঘোরা বা খারাপ লাগলে থামুন; যেকোনো সময় থামতে পারেন।',
    ],
  },
  'grounding-54321': {
    title: ['5-4-3-2-1 grounding', '৫-৪-৩-২-১ গ্রাউন্ডিং'],
    steps: [
      'Name 5 things you can see, 4 you can feel, 3 you can hear, 2 you can smell, 1 you can taste.',
      '৫টি দেখতে পাওয়া, ৪টি অনুভব করা, ৩টি শোনা, ২টি গন্ধ আর ১টি স্বাদের জিনিসের নাম বলুন।',
    ],
  },
  'orient-here': {
    title: ['Where am I?', 'আমি কোথায় আছি?'],
    steps: [
      'Say your name, where you are, what day it is, and one steady thing near you.',
      'আপনার নাম, কোথায় আছেন, আজ কী বার, আর কাছের একটি স্থির জিনিসের নাম বলুন।',
    ],
  },
  'senses-no-breath': {
    title: ['Senses, without breathing focus', 'ইন্দ্রিয়, শ্বাসে মন না দিয়ে'],
    steps: [
      'Find one colour. Feel something solid in your hand. Listen for the furthest sound.',
      'একটি রং খুঁজুন। হাতে শক্ত কিছু অনুভব করুন। সবচেয়ে দূরের শব্দটি শুনুন।',
    ],
  },
  'colour-hunt': {
    title: ['Colour hunt', 'রং খোঁজা'],
    steps: [
      'Pick one colour. Find it three times around you, slowly, one by one.',
      'একটি রং বেছে নিন। চারপাশে ধীরে ধীরে তিনবার সেই রংটি খুঁজুন, একটা একটা করে।',
    ],
  },
  'calm-game': {
    title: ['A calm game', 'একটি শান্ত খেলা'],
    steps: [
      'Follow the slow dot or tap the gentle pattern. Nothing to win, nothing to finish.',
      'ধীর বিন্দুটি অনুসরণ করুন বা নরম প্যাটার্নে ট্যাপ করুন। জেতার কিছু নেই, শেষ করারও কিছু নেই।',
    ],
  },
  'mindful-noticing': {
    title: ['Mindful noticing', 'মন দিয়ে লক্ষ করা'],
    steps: [
      'Notice one sound, then one feeling in your body, then one thought — just name each and let it pass.',
      'একটি শব্দ, তারপর শরীরের একটি অনুভূতি, তারপর একটি চিন্তা লক্ষ করুন — শুধু নাম দিন আর যেতে দিন।',
    ],
  },
  'let-it-be': {
    title: ['Let it be, for a minute', 'এক মিনিট থাকতে দিন'],
    steps: [
      'Let the feelings be present without fighting them. This wave will change; you only need this minute.',
      'অনুভূতিগুলোর সঙ্গে লড়াই না করে সেগুলোকে থাকতে দিন। এই ঢেউ বদলাবে; আপনার শুধু এই মিনিটটাই দরকার।',
    ],
  },
};

const REASON_LABELS: Record<ReasonCode, Pair> = {
  'style-match': [
    'matches the style you picked',
    'আপনার বেছে নেওয়া ধরনের সঙ্গে মেলে',
  ],
  'feeling-match': ['often fits how this feels', 'এই অনুভূতির সঙ্গে প্রায়ই মানায়'],
  'symptom-match': [
    'fits what you tapped above',
    'উপরে যা বেছে নিয়েছেন তার সঙ্গে মানায়',
  ],
  'high-intensity-simple': [
    'simple when it feels very strong',
    'খুব তীব্র লাগলে সহজ',
  ],
  'low-intensity-room': [
    'there is room for a slower one',
    'ধীরে করার মতো সময় আছে',
  ],
  'public-discreet': [
    'quiet and discreet where you are',
    'যেখানে আছেন সেখানে নীরবে করা যায়',
  ],
  'noisy-no-quiet-needed': ['works in a noisy place', 'শব্দের জায়গাতেও কাজ করে'],
  'helped-before': ['helped you before', 'আগে আপনার কাজে লেগেছে'],
  'helped-less-before': [
    'helped less before, so it ranks lower',
    'আগে কম কাজে লেগেছে, তাই নিচে',
  ],
  short: ['only about a minute', 'মাত্র এক মিনিটের মতো'],
};

export default function AdaptivePanic({
  preferNonBreathing = false,
  canUsePersonalData = false,
  scope = null,
  onOpenTool,
  hideMobileTopEmergency = false,
  suppressedFeedbackIds,
  onFeedbackGiven,
}: {
  preferNonBreathing?: boolean;
  /**
   * Same gate as Panic Mode's local personal data: a true guest
   * (guest scope) and the normal signed-in shell (account scope)
   * opt in. PIN-locked / verify-email renderings must never read
   * or write personal feedback (privacy), so when this is false
   * the store is not touched at all — feedback stays empty
   * in-memory and taps are not saved.
   */
  canUsePersonalData?: boolean;
  /**
   * Explicit data scope for the canonical helped store (uid, or
   * null for guest). Never defaulted from the active scope: while
   * PIN-locked the active scope is still the account's.
   */
  scope?: DataScope;
  onOpenTool?: (tool: PanicToolTab) => void;
  /** Hide the top 999 button below `sm:` when a parent card already shows one. */
  hideMobileTopEmergency?: boolean;
  /**
   * Technique ids already settled by the post-exercise coping
   * capture in this Panic Mode mount — never ask "Did this help?"
   * again for them.
   */
  suppressedFeedbackIds?: ReadonlySet<string>;
  /** Report an answered helped tap so the capture stays suppressed too. */
  onFeedbackGiven?: (techniqueId: string) => void;
}) {
  const { tr } = useLanguage();
  const [feeling, setFeeling] = useState<Feeling | undefined>();
  const [symptoms, setSymptoms] = useState<Symptom[]>([]);
  const [intensity, setIntensity] = useState<Intensity | undefined>();
  const [environment, setEnvironment] = useState<Environment | undefined>();
  const [style, setStyle] = useState<PreferredStyle>('any');
  const [showOptional, setShowOptional] = useState(false);
  const [startedId, setStartedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<AdaptiveFeedback>(() => {
    if (!canUsePersonalData) return {};
    const { state } = readCopingFeedbackState(scope);
    return deriveAdaptiveFeedback(state.entries, state.legacyCounts);
  });
  const [thankedIds, setThankedIds] = useState<ReadonlySet<string>>(new Set());
  // Frozen ranking: once shown, feedback taps and chip changes never
  // re-rank under the user, so the started card (and its thank-you)
  // cannot vanish. "Update suggestions" re-ranks explicitly and pins
  // the started technique in the list.
  const [snapshot, setSnapshot] = useState<AdaptiveResult | null>(null);
  const [snapshotKey, setSnapshotKey] = useState('');

  useEffect(() => {
    if (!canUsePersonalData) {
      setFeedback({});
      return;
    }
    // Re-derive when decryption / legacy migration lands, or a
    // Practice rating changes the same store.
    const refresh = () => {
      const { state } = readCopingFeedbackState(scope);
      setFeedback(deriveAdaptiveFeedback(state.entries, state.legacyCounts));
    };
    refresh();
    return subscribeCopingFeedback(refresh);
  }, [canUsePersonalData, scope]);

  const input = useMemo(
    () => ({
      feeling,
      symptoms,
      intensity,
      environment,
      style,
      preferNonBreathing,
    }),
    [feeling, symptoms, intensity, environment, style, preferNonBreathing],
  );
  const inputKey = JSON.stringify(input);
  // Urgent is always live (medical-first), even over a frozen snapshot.
  const urgent = useMemo(() => recommend(input, {}).urgent, [input]);
  const result = snapshot;

  const showSuggestions = () => {
    const next = recommend(input, feedback, 8);
    let recommendations = next.recommendations.slice(0, 3);
    if (
      startedId &&
      !recommendations.some((r) => r.technique.id === startedId)
    ) {
      const started = next.recommendations.find(
        (r) => r.technique.id === startedId,
      );
      if (started) recommendations = [...recommendations, started];
    }
    setSnapshot({ recommendations, urgent: next.urgent });
    setSnapshotKey(inputKey);
  };

  const toggleSymptom = (symptom: Symptom) =>
    setSymptoms((prev) =>
      prev.includes(symptom)
        ? prev.filter((s) => s !== symptom)
        : [...prev, symptom],
    );

  const giveFeedback = (techniqueId: string, helped: boolean) => {
    // Optimistic in-memory count; the tap itself is one entry in
    // the canonical encrypted store (no distress rating was asked
    // here, so both stay null). Gate off = nothing is written.
    setFeedback(recordFeedback(feedback, techniqueId, helped));
    if (canUsePersonalData) {
      void addCopingEntry(scope, {
        techniqueId,
        kind: 'technique',
        distressBefore: null,
        distressAfter: null,
        helpful: helped ? 'yes' : 'no',
        source: 'panic-adaptive',
      }).catch(() => {
        /* storage unavailable: feedback lasts until the page closes */
      });
    }
    setThankedIds((prev) => new Set(prev).add(techniqueId));
    onFeedbackGiven?.(techniqueId);
  };

  return (
    <div>
      <p className="mb-4 text-sm leading-relaxed text-mist-300">
        {tr(
          'Tap how this moment feels. Simple rules — shown with each suggestion — rank the calm tools for you. Skip anything; nothing here is a diagnosis or treatment.',
          'এই মুহূর্তটা কেমন লাগছে বেছে নিন। সহজ নিয়মে — প্রতিটি পরামর্শের সঙ্গে কারণ দেখিয়ে — শান্ত টুলগুলো সাজানো হবে। যেকোনো কিছু বাদ দিতে পারেন; এখানে কিছুই রোগ নির্ণয় বা চিকিৎসা নয়।',
        )}
      </p>

      <a
        href="tel:999"
        className={`mb-5 ${hideMobileTopEmergency ? 'hidden sm:flex' : 'flex'} min-h-14 items-center justify-center gap-2 rounded-2xl border border-rosesoft-300/50 bg-rosesoft-300/20 px-4 text-base font-bold text-rosesoft-300 hover:bg-rosesoft-300/30`}
      >
        <IconHeart className="h-5 w-5 shrink-0" />
        {tr('Emergency — dial 999 now', 'জরুরি — এখনই 999 ডায়াল করুন')}
      </a>

      <h3 className="mb-2 text-sm font-semibold text-mist-100">
        {tr('How does it feel right now?', 'এখন কেমন লাগছে?')}
      </h3>
      <div
        className="mb-4 flex flex-wrap gap-2"
        role="group"
        aria-label={tr('How it feels', 'কেমন লাগছে')}
      >
        {FEELINGS.map((item) => (
          <Chip
            key={item}
            active={feeling === item}
            onClick={() => setFeeling(feeling === item ? undefined : item)}
          >
            {tr(...FEELING_LABELS[item])}
          </Chip>
        ))}
      </div>

      <h3 className="mb-2 text-sm font-semibold text-mist-100">
        {tr(
          'Anything in your body? (optional)',
          'শরীরে কিছু অনুভব হচ্ছে? (ঐচ্ছিক)',
        )}
      </h3>
      <div
        className="mb-4 flex flex-wrap gap-2"
        role="group"
        aria-label={tr('Body feelings', 'শরীরের অনুভূতি')}
      >
        {SYMPTOMS.map((item) => (
          <Chip
            key={item}
            active={symptoms.includes(item)}
            onClick={() => toggleSymptom(item)}
          >
            {tr(...SYMPTOM_LABELS[item])}
          </Chip>
        ))}
      </div>

      {urgent && (
        <div
          role="alert"
          className="mb-4 rounded-2xl border border-rosesoft-300/50 bg-rosesoft-300/15 px-4 py-3 text-sm font-semibold leading-relaxed text-rosesoft-300"
        >
          <p>
            {tr(
              'Chest pain or trouble breathing can need urgent medical care. Please call 999 first or seek urgent care — do not wait for a calm exercise. Suggestions are paused while this is selected.',
              'বুকে ব্যথা বা শ্বাসকষ্টে জরুরি চিকিৎসা লাগতে পারে। দয়া করে প্রথমে 999-এ কল করুন বা জরুরি চিকিৎসা নিন — শান্ত করার অনুশীলনের জন্য অপেক্ষা করবেন না। এটি বেছে নেওয়া থাকলে পরামর্শ বন্ধ থাকবে।',
            )}
          </p>
          <a
            href="tel:999"
            className="mt-3 flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-rosesoft-300/50 bg-rosesoft-300/20 px-4 text-center text-base font-bold text-rosesoft-300 hover:bg-rosesoft-300/30"
          >
            <IconHeart className="h-5 w-5 shrink-0" />
            {tr('Call 999 now', 'এখনই 999-এ কল করুন')}
          </a>
        </div>
      )}

      <button
        type="button"
        aria-expanded={showOptional}
        onClick={() => setShowOptional(!showOptional)}
        className="mb-4 min-h-11 text-sm font-medium text-glow-300"
      >
        {showOptional
          ? tr('Hide extra choices', 'অতিরিক্ত পছন্দ লুকান')
          : tr(
              'More choices (strength, place, style)',
              'আরও পছন্দ (তীব্রতা, জায়গা, ধরন)',
            )}
      </button>

      {showOptional && (
        <div className="mb-4 space-y-4">
          <div>
            <h3 className="mb-2 text-sm font-semibold text-mist-100">
              {tr('How strong is it?', 'কতটা তীব্র?')}
            </h3>
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label={tr('How strong', 'কতটা তীব্র')}
            >
              {(Object.keys(INTENSITY_LABELS) as Intensity[]).map((item) => (
                <Chip
                  key={item}
                  active={intensity === item}
                  onClick={() =>
                    setIntensity(intensity === item ? undefined : item)
                  }
                >
                  {tr(...INTENSITY_LABELS[item])}
                </Chip>
              ))}
            </div>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold text-mist-100">
              {tr('Where are you?', 'কোথায় আছেন?')}
            </h3>
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label={tr('Where you are', 'কোথায় আছেন')}
            >
              {ENVIRONMENTS.map((item) => (
                <Chip
                  key={item}
                  active={environment === item}
                  onClick={() =>
                    setEnvironment(environment === item ? undefined : item)
                  }
                >
                  {tr(...ENVIRONMENT_LABELS[item])}
                </Chip>
              ))}
            </div>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold text-mist-100">
              {tr('What style suits you?', 'কোন ধরনটা আপনার জন্য ভালো?')}
            </h3>
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label={tr('Preferred style', 'পছন্দের ধরন')}
            >
              {STYLES.map((item) => (
                <Chip
                  key={item}
                  active={style === item}
                  onClick={() => setStyle(item)}
                >
                  {tr(...STYLE_LABELS[item])}
                </Chip>
              ))}
            </div>
          </div>
        </div>
      )}

      {urgent ? null : !result ? (
        <PrimaryButton onClick={showSuggestions}>
          {tr('Show suggestions for me', 'আমার জন্য পরামর্শ দেখান')}
        </PrimaryButton>
      ) : (
        <div aria-live="polite">
          <h3 className="mb-3 text-sm font-semibold text-mist-100">
            {tr('Suggested for this moment', 'এই মুহূর্তের জন্য পরামর্শ')}
          </h3>
          <ol className="space-y-3">
            {result.recommendations.map(({ technique, reasons }, index) => {
              const copy = TECHNIQUE_COPY[technique.id];
              const started = startedId === technique.id;
              return (
                <li
                  key={technique.id}
                  className="rounded-3xl border border-night-700/60 bg-night-950/40 px-4 py-4"
                >
                  <p className="font-display text-lg text-mist-50">
                    {index + 1}. {tr(...copy.title)}
                    <span className="ml-2 text-xs font-normal text-mist-500">
                      {tr(
                        `about ${technique.minutes} min`,
                        `প্রায় ${technique.minutes} মিনিট`,
                      )}
                    </span>
                  </p>
                  {reasons.length > 0 && (
                    <details className="mt-1">
                      <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-glow-300">
                        {tr('Why this tool?', 'কেন এই টুলটি?')}
                      </summary>
                      <div className="rounded-2xl border border-night-700/60 bg-night-900/40 px-3 py-2">
                        <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-mist-300">
                          {reasons.map((reason) => (
                            <li key={reason}>{tr(...REASON_LABELS[reason])}</li>
                          ))}
                        </ul>
                        <p className="mt-2 text-xs leading-relaxed text-mist-500">
                          {tr(
                            'Based only on your answers here and your own past ratings on this device — not a diagnosis or medical advice. You can always choose a different tool.',
                            'শুধু এখানে আপনার উত্তর আর এই ডিভাইসে আপনার নিজের আগের রেটিংয়ের ভিত্তিতে — কোনো রোগ নির্ণয় বা চিকিৎসা পরামর্শ নয়। আপনি সবসময় অন্য টুল বেছে নিতে পারেন।',
                          )}
                        </p>
                      </div>
                    </details>
                  )}
                  {started && (
                    <p className="mt-3 leading-relaxed text-mist-100">
                      {tr(...copy.steps)}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {!started ? (
                      <PrimaryButton onClick={() => setStartedId(technique.id)}>
                        {tr('Start this', 'এটি শুরু করুন')}
                      </PrimaryButton>
                    ) : (
                      <>
                        {technique.tool && onOpenTool && (
                          <PrimaryButton
                            onClick={() => onOpenTool(technique.tool!)}
                          >
                            {tr('Open the full tool', 'পুরো টুলটি খুলুন')}
                          </PrimaryButton>
                        )}
                        <GhostButton onClick={() => setStartedId(null)}>
                          {tr('Stop', 'থামুন')}
                        </GhostButton>
                      </>
                    )}
                  </div>
                  {started &&
                    (thankedIds.has(technique.id) ? (
                      <p role="status" className="mt-3 text-sm text-glow-300">
                        {canUsePersonalData
                          ? tr(
                              'Thank you — next time, suggestions will take this into account.',
                              'ধন্যবাদ — পরের বার পরামর্শে এটি বিবেচনা করা হবে।',
                            )
                          : tr(
                              'Thank you. In this view this tap is not saved.',
                              'ধন্যবাদ। এই ভিউতে এই ট্যাপ সংরক্ষণ করা হয় না।',
                            )}
                      </p>
                    ) : suppressedFeedbackIds?.has(technique.id) ? null : (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <span className="text-sm text-mist-500">
                          {tr('Did this help?', 'এটি কি কাজে লেগেছে?')}
                        </span>
                        <Chip
                          active={false}
                          onClick={() => giveFeedback(technique.id, true)}
                        >
                          {tr('Helped', 'কাজে লেগেছে')}
                        </Chip>
                        <Chip
                          active={false}
                          onClick={() => giveFeedback(technique.id, false)}
                        >
                          {tr("Didn't help", 'কাজে লাগেনি')}
                        </Chip>
                      </div>
                    ))}
                </li>
              );
            })}
          </ol>
          {snapshotKey !== inputKey && (
            <div className="mt-3">
              <GhostButton onClick={showSuggestions}>
                {tr('Update suggestions', 'পরামর্শ হালনাগাদ করুন')}
              </GhostButton>
            </div>
          )}
          <p className="mt-3 text-xs leading-relaxed text-mist-600">
            {canUsePersonalData
              ? tr(
                  "Helped / didn't-help taps are saved encrypted on this device with your coping ratings, to order future suggestions. You can remove them any time by deleting your data.",
                  'কাজে লেগেছে / লাগেনি ট্যাপ আপনার কোপিং রেটিংয়ের সঙ্গে এই ডিভাইসে এনক্রিপ্ট করে সংরক্ষিত হয়, পরের পরামর্শ সাজানোর জন্য। ডেটা মুছে ফেললেই এগুলোও মুছে যাবে।',
                )
              : tr(
                  "In this view, helped / didn't-help taps are not saved and no past feedback is used.",
                  'এই ভিউতে কাজে লেগেছে / লাগেনি ট্যাপ সংরক্ষণ করা হয় না এবং আগের কোনো মতামত ব্যবহার করা হয় না।',
                )}
          </p>
        </div>
      )}
    </div>
  );
}
