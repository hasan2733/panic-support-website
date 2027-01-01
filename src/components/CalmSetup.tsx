/**
 * "My calm plan" (Phase 1): personal recovery-plan sequence, one-tap
 * communication card, non-breathing support path, sensory-safe
 * profile, and discreet mode + quick exit.
 *
 * Everything is device-local (lib/calmSetup), works for guests, and
 * needs no network or paid service. The plan only reorders existing
 * calm tools; it is not a diagnosis or treatment, and every step can
 * be skipped or stopped.
 */
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { toBengaliDigits } from '../i18n/digits';
import { romanInline } from '../i18n/romanRuntime';
import {
  CARD_MESSAGE_BN,
  CARD_MESSAGE_EN,
  PLAN_MAX_STEPS,
  PLAN_STEPS,
  SUGGESTED_PLAN,
  rehearsalSteps,
  cardVoiceLang,
  moveCalmTool,
  movePlanStep,
  orderedCalmTools,
  tagCalmTool,
  togglePlanStep,
  type CalmSetup,
  type CalmToolId,
  type PlanStepId,
  type SensoryProfile,
} from '../lib/calmSetup';
import { pickVoice, speakInSentences } from '../lib/speech';
import { useCalmSetup } from '../hooks/useCalmSetup';
import { Card, Chip, Field, GhostButton, PageHeader, PrimaryButton, Screen, SectionTitle, Switch } from './ui';
import { CrisisPillStrip, KaanPeteRoiPill } from './CrisisPills';
import CalmCard from './CalmCard';
import WakeLockToggle from './WakeLockToggle';
import { IconCheck, IconClose, IconHeart, IconSpeaker } from './icons';

function stepLabel(step: PlanStepId, tr: (en: string, bn: string) => string): string {
  switch (step) {
    case 'orient':
      return tr('Where am I?', 'আমি কোথায় আছি?');
    case 'grounding':
      return tr('5-4-3-2-1 grounding', '৫-৪-৩-২-১ গ্রাউন্ডিং');
    case 'breathing':
      return tr('Slow breathing', 'ধীর শ্বাস');
    case 'non-breathing':
      return tr('Without breathing focus', 'শ্বাসে মন না দিয়ে');
    case 'card':
      return tr('Show my card', 'আমার কার্ড দেখান');
    case 'contact':
      return tr('Contact my person', 'আমার মানুষকে ডাকুন');
  }
}

function stepBody(step: PlanStepId, tr: (en: string, bn: string) => string): string {
  switch (step) {
    case 'orient':
      return tr(
        'Say where you are, what day it is, and one steady thing near you. You are here, in this moment.',
        'বলুন আপনি কোথায় আছেন, আজ কী বার, আর কাছের একটি স্থির জিনিসের নাম। আপনি এখানেই আছেন, এই মুহূর্তে।',
      );
    case 'grounding':
      return tr(
        'Name 5 things you can see, 4 you can feel, 3 you can hear, 2 you can smell, 1 you can taste.',
        '৫টি দেখতে পাওয়া, ৪টি অনুভব করা, ৩টি শোনা, ২টি গন্ধ আর ১টি স্বাদের জিনিসের নাম বলুন।',
      );
    case 'breathing':
      return tr(
        'Breathe in for 4, out for 6 — easy and unforced. Skip this step any time.',
        '৪ গুনে শ্বাস নিন, ৬ গুনে ছাড়ুন — সহজভাবে, জোর ছাড়া। যেকোনো সময় এই ধাপ বাদ দিন।',
      );
    case 'non-breathing':
      return tr(
        'Look for one colour around you. Feel something solid in your hand. Listen for the furthest sound.',
        'চারপাশে একটি রং খুঁজুন। হাতে শক্ত কিছু অনুভব করুন। সবচেয়ে দূরের শব্দটি শুনুন।',
      );
    case 'card':
      return tr(
        'Show the card below to someone near you, if you want.',
        'চাইলে নিচের কার্ডটি কাছের কাউকে দেখান।',
      );
    case 'contact':
      return tr(
        'Reach your trusted person, or call 999 if you feel unsafe.',
        'আপনার বিশ্বস্ত মানুষের সঙ্গে যোগাযোগ করুন, অনিরাপদ বোধ করলে 999-এ কল করুন।',
      );
  }
}

function toolLabel(tool: CalmToolId, tr: (en: string, bn: string) => string): string {
  switch (tool) {
    case 'plan':
      return tr('My calm plan', 'আমার শান্ত পরিকল্পনা');
    case 'card':
      return tr('My Calm Card', 'আমার শান্ত কার্ড');
    case 'breathe':
      return tr('Breathing', 'শ্বাস-প্রশ্বাস');
    case 'non-breathe':
      return tr('Without breathing', 'শ্বাস ছাড়া');
    case 'games':
      return tr('Calm games', 'শান্ত গেম');
    case 'ground':
      return tr('Grounding', 'গ্রাউন্ডিং');
    case 'contacts':
      return tr('Contacts', 'যোগাযোগ');
  }
}

/* ------------------------------------------------------------------ */
/* Communication card                                                  */
/* ------------------------------------------------------------------ */

export function CommunicationCard({ setup }: { setup: CalmSetup }) {
  const { tr, language, roman } = useLanguage();
  const [showBn, setShowBn] = useState(language === 'bn' || roman);
  const [speaking, setSpeaking] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const custom = setup.cardMessage.trim();
  // Speak from the Bangla source: Roman Bangla is a reading aid, so
  // read-aloud uses the bn-BD voice instead of reading Latin letters.
  const spoken = custom || (showBn ? CARD_MESSAGE_BN : CARD_MESSAGE_EN);
  const message = custom || !roman ? spoken : romanInline(CARD_MESSAGE_EN, spoken);

  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  const readAloud = () => {
    const synth = window.speechSynthesis;
    if (!synth) {
      setVoiceNote(tr('Read aloud is not supported on this device.', 'এই ডিভাইসে পড়ে শোনানো যায় না।'));
      return;
    }
    if (speaking) {
      synth.cancel();
      setSpeaking(false);
      return;
    }
    // Voice follows the words on the card: a custom message in
    // Bengali script is read with a Bangla voice (bn-BD) even when
    // the built-in card toggle is on English, and an English custom
    // message with an English voice. If the device has no Bangla
    // voice, say so plainly — never read Bangla in an English voice.
    const lang = cardVoiceLang(spoken, showBn, Boolean(custom));
    const voice = pickVoice(synth.getVoices(), lang);
    if (!voice) {
      setVoiceNote(
        lang === 'bn-BD'
          ? tr(
              'No Bangla voice on this device, so the card will not be read aloud in an English voice. The text card still works — you can add a Bangla voice in your device speech settings.',
              'এই ডিভাইসে বাংলা কণ্ঠ নেই, তাই কার্ডটি ইংরেজি কণ্ঠে পড়ে শোনানো হবে না। লেখা কার্ডটি তবু কাজ করবে — ডিভাইসের স্পিচ সেটিংস থেকে বাংলা কণ্ঠ যোগ করতে পারেন।',
            )
          : tr(
              'No voice for this language on this device — the text card still works.',
              'এই ডিভাইসে এই ভাষার কণ্ঠ নেই — লেখা কার্ডটি তবু কাজ করবে।',
            ),
      );
      return;
    }
    setVoiceNote('');
    setSpeaking(true);
    speakInSentences(synth, (text) => new SpeechSynthesisUtterance(text), spoken, {
      lang,
      voice,
      onEnd: () => setSpeaking(false),
    });
  };

  return (
    <div>
      <div
        className="rounded-3xl border border-glow-400/30 bg-glow-500/10 px-5 py-6 text-center"
        aria-label={tr('Communication card', 'যোগাযোগের কার্ড')}
      >
        <p className="font-display text-2xl leading-relaxed text-mist-50 sm:text-3xl">
          {message}
        </p>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
        {!custom && (
          <>
            <Chip active={!showBn} onClick={() => setShowBn(false)}>English</Chip>
            <Chip active={showBn} onClick={() => setShowBn(true)}>বাংলা</Chip>
          </>
        )}
        {!setup.sensory.noSound && (
          <button
            type="button"
            onClick={readAloud}
            aria-pressed={speaking}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-night-700/70 px-4 text-sm font-medium text-mist-100 hover:bg-night-850"
          >
            <IconSpeaker className="h-4 w-4" />
            {speaking ? tr('Stop reading', 'পড়া থামান') : tr('Read aloud', 'পড়ে শোনান')}
          </button>
        )}
      </div>
      {voiceNote && (
        <p role="status" className="mt-2 text-center text-sm text-mist-500">{voiceNote}</p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Non-breathing path                                                  */
/* ------------------------------------------------------------------ */

const NON_BREATHING: { id: string; label: [string, string]; body: [string, string] }[] = [
  {
    id: 'visual',
    label: ['Look', 'দেখুন'],
    body: [
      'Find one colour. Then find it again somewhere else in the room.',
      'একটি রং খুঁজুন। তারপর ঘরের অন্য জায়গায় আবার সেই রংটি খুঁজুন।',
    ],
  },
  {
    id: 'sound',
    label: ['Listen', 'শুনুন'],
    body: [
      'Notice the nearest sound, then the furthest sound you can hear.',
      'সবচেয়ে কাছের শব্দটি লক্ষ করুন, তারপর সবচেয়ে দূরের শব্দটি।',
    ],
  },
  {
    id: 'touch',
    label: ['Feel', 'অনুভব করুন'],
    body: [
      'Hold something solid. Notice its weight, temperature and edges.',
      'শক্ত কিছু হাতে ধরুন। তার ওজন, তাপ আর ধারগুলো লক্ষ করুন।',
    ],
  },
  {
    id: 'orient',
    label: ['Where am I', 'আমি কোথায়'],
    body: [
      'Say your name, where you are, and what time of day it is.',
      'আপনার নাম, কোথায় আছেন, আর দিনের কোন সময় — বলুন।',
    ],
  },
];

export function NonBreathingPath() {
  const { tr } = useLanguage();
  const [active, setActive] = useState(NON_BREATHING[0]);
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label={tr('Choose a sense', 'একটি ইন্দ্রিয় বেছে নিন')}>
        {NON_BREATHING.map((item) => (
          <Chip key={item.id} active={active.id === item.id} onClick={() => setActive(item)}>
            {tr(item.label[0], item.label[1])}
          </Chip>
        ))}
      </div>
      <p aria-live="polite" className="text-base leading-relaxed text-mist-100">
        {tr(active.body[0], active.body[1])}
      </p>
      <p className="mt-3 text-sm text-mist-500">
        {tr('Skip or stop any time. Nothing here must be finished.', 'যেকোনো সময় বাদ দিন বা থামুন। কিছুই শেষ করা বাধ্যতামূলক নয়।')}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Recovery plan runner                                                */
/* ------------------------------------------------------------------ */

export function RecoveryPlanRunner({
  setup,
  onReachSomeone,
  showEmergencyLink = true,
  showWakeLockToggle = true,
  initialIndex = null,
  onIndexChange,
}: {
  setup: CalmSetup;
  onReachSomeone?: () => void;
  showEmergencyLink?: boolean;
  /** Resume checkpoint (#375): step to reopen at, and step reports. */
  initialIndex?: number | null;
  onIndexChange?: (index: number | null) => void;
  /**
   * Panic Mode renders one calm-space "Keep screen on" switch (#507)
   * covering every tool, so it hides this surface's own toggle.
   */
  showWakeLockToggle?: boolean;
}) {
  const { tr } = useLanguage();
  const plan = setup.plan.length >= 2 ? setup.plan : [...SUGGESTED_PLAN];
  const [index, setIndexState] = useState<number | null>(
    initialIndex === null
      ? null
      : Math.min(plan.length - 1, Math.max(0, initialIndex)),
  );
  const setIndex = (next: number | null) => {
    setIndexState(next);
    onIndexChange?.(next);
  };
  const step = index === null ? null : plan[index];
  // Opt-in state lives here so it survives the pre-start -> running
  // branch switch; the lock engages only while a step is showing.
  const [keepScreenOn, setKeepScreenOn] = useState(false);
  const wakeLockToggle = showWakeLockToggle ? (
    <WakeLockToggle
      className="mt-4 border-t border-night-700/70 pt-3"
      sessionActive={index !== null}
      keepOn={keepScreenOn}
      onKeepOnChange={setKeepScreenOn}
    />
  ) : null;

  if (index === null) {
    return (
      <div>
        <ol className="mb-4 space-y-2">
          {plan.map((s, i) => (
            <li key={s} className="flex items-center gap-3 text-sm text-mist-300">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-glow-400/40 text-xs font-semibold text-glow-300">
                {i + 1}
              </span>
              {stepLabel(s, tr)}
            </li>
          ))}
        </ol>
        <PrimaryButton onClick={() => setIndex(0)}>
          {tr('Start my plan', 'আমার পরিকল্পনা শুরু করুন')}
        </PrimaryButton>
        {wakeLockToggle}
      </div>
    );
  }

  const last = index === plan.length - 1;
  return (
    <div>
      <div className="mb-4 flex gap-1.5" aria-hidden="true">
        {plan.map((s, i) => (
          <div key={s} className={`h-1.5 flex-1 rounded-full ${i <= index ? 'bg-glow-400' : 'bg-night-600'}`} />
        ))}
      </div>
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-glow-400">
        {tr(`Step ${index + 1} of ${plan.length}`, `ধাপ ${toBengaliDigits(index + 1)} / ${toBengaliDigits(plan.length)}`)}
      </p>
      <h3 className="mt-1 font-display text-xl text-mist-50">{step && stepLabel(step, tr)}</h3>
      <p aria-live="polite" className="mt-2 leading-relaxed text-mist-300">
        {step && stepBody(step, tr)}
      </p>
      {step === 'card' && (
        <div className="mt-4">
          <CommunicationCard setup={setup} />
        </div>
      )}
      {step === 'non-breathing' && (
        <div className="mt-4">
          <NonBreathingPath />
        </div>
      )}
      {step === 'contact' && (onReachSomeone || showEmergencyLink) && (
        <div className="mt-4 flex flex-wrap gap-2">
          {onReachSomeone && (
            <PrimaryButton onClick={onReachSomeone}>
              {tr('Reach someone', 'কারো সঙ্গে যোগাযোগ করুন')}
            </PrimaryButton>
          )}
          {showEmergencyLink && (
            <a
              href="tel:999"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-rosesoft-300/50 bg-rosesoft-300/15 px-4 text-sm font-semibold text-rosesoft-300"
            >
              <IconHeart className="h-4 w-4" />
              {tr('Call 999 (emergency)', '999-এ কল করুন (জরুরি)')}
            </a>
          )}
        </div>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        {index > 0 && (
          <GhostButton onClick={() => setIndex(index - 1)}>{tr('Back', 'পেছনে')}</GhostButton>
        )}
        {!last && (
          <PrimaryButton onClick={() => setIndex(index + 1)}>{tr('Next step', 'পরের ধাপ')}</PrimaryButton>
        )}
        {!last && (
          <GhostButton onClick={() => setIndex(index + 1)}>{tr('Skip', 'বাদ দিন')}</GhostButton>
        )}
        <GhostButton onClick={() => setIndex(null)}>
          {last ? tr('Finish', 'শেষ করুন') : tr('Stop here', 'এখানেই থামুন')}
        </GhostButton>
      </div>
      {wakeLockToggle}
    </div>
  );
}

/** One-line "what this step is for" hint for rehearsal (#508). */
function stepPurpose(step: PlanStepId, tr: (en: string, bn: string) => string): string {
  switch (step) {
    case 'orient':
      return tr(
        'This step is for reminding yourself where you are right now.',
        'এই ধাপটি এখন আপনি কোথায় আছেন তা নিজেকে মনে করিয়ে দেওয়ার জন্য।',
      );
    case 'grounding':
      return tr(
        'This step is for bringing your attention back to your senses.',
        'এই ধাপটি মনোযোগ আবার ইন্দ্রিয়ের দিকে ফিরিয়ে আনার জন্য।',
      );
    case 'breathing':
      return tr(
        'This step is for slowing your breathing down, gently.',
        'এই ধাপটি ধীরে ধীরে শ্বাস ধীর করার জন্য।',
      );
    case 'non-breathing':
      return tr(
        'This step is for steadying yourself without focusing on breathing.',
        'এই ধাপটি শ্বাসে মন না দিয়ে নিজেকে স্থির করার জন্য।',
      );
    case 'card':
      return tr(
        'This step is for showing someone nearby what you need, without speaking.',
        'এই ধাপটি না বলে কাছের কাউকে আপনার প্রয়োজন দেখানোর জন্য।',
      );
    case 'contact':
      return tr(
        'This step is for reaching a person who can support you.',
        'এই ধাপটি আপনাকে সাহায্য করতে পারেন এমন কারো সঙ্গে যোগাযোগের জন্য।',
      );
  }
}

/* ------------------------------------------------------------------ */
/* Calm-time rehearsal (#508)                                          */
/* ------------------------------------------------------------------ */

/**
 * "Practise my plan": walk the saved steps at a calm pace while
 * steady, so the plan feels familiar before a hard moment. No
 * score, streak, timer or completion percentage; skip or stop any
 * time, and leaving for real help is one tap, never a failure.
 * The end reflection is saved only on an explicit save tap.
 * Works for guests and offline (device-local encrypted setup).
 */
export function PlanRehearsal({
  setup,
  onReachSomeone,
  onSaveReflection,
  onActiveChange,
  sidebarExpanded = false,
}: {
  setup: CalmSetup;
  onReachSomeone?: () => void;
  onSaveReflection?: (step: PlanStepId) => boolean;
  /** Expanded desktop sidebar already shows tel:999: the rehearsal
   *  strip then hides at lg+ (Kaan Pete Roi pill remains), keeping
   *  exactly one visible tel:999. */
  sidebarExpanded?: boolean;
  /** Lets the screen hide its own crisis strip while rehearsing,
   *  so exactly one tel:999 stays visible (this one, first). */
  onActiveChange?: (active: boolean) => void;
}) {
  const { tr } = useLanguage();
  const steps = rehearsalSteps(setup);
  const [index, setIndex] = useState<number | null>(null);
  const [reflecting, setReflecting] = useState(false);
  const [easiest, setEasiest] = useState<PlanStepId | null>(null);
  const [reflectionSaved, setReflectionSaved] = useState(false);
  const discreet = setup.discreet;
  const largeText = setup.sensory.largeText;
  const minimalWords = setup.sensory.minimalWords;

  const setActive = (active: boolean) => onActiveChange?.(active);
  const start = () => {
    setIndex(0);
    setReflecting(false);
    setEasiest(null);
    setReflectionSaved(false);
    setActive(true);
  };
  const stop = () => {
    setIndex(null);
    setReflecting(false);
    setActive(false);
  };
  const finishSteps = () => {
    setIndex(null);
    setReflecting(true);
  };

  if (index === null && !reflecting) {
    return (
      <div>
        <p className="mb-3 text-sm leading-relaxed text-mist-300">
          {discreet
            ? tr(
                'Practise your steps now, at an easy pace. Skip or stop any time.',
                'এখন সহজ গতিতে আপনার ধাপগুলো অনুশীলন করুন। যেকোনো সময় বাদ দিন বা থামুন।',
              )
            : tr(
                'Practise your plan now, while you feel steady, so it feels familiar in a hard moment. There is no score and no timer — skip or stop any time.',
                'মন স্থির থাকতেই আপনার পরিকল্পনাটি অনুশীলন করুন, যাতে কঠিন মুহূর্তে এটি পরিচিত লাগে। কোনো স্কোর বা টাইমার নেই — যেকোনো সময় বাদ দিন বা থামুন।',
              )}
        </p>
        {setup.rehearsalReflection && (
          <p className="mb-3 text-sm text-mist-500">
            {tr(
              `Last time, “${stepLabel(setup.rehearsalReflection.step, tr)}” felt easiest.`,
              `গতবার “${stepLabel(setup.rehearsalReflection.step, tr)}” সবচেয়ে সহজ লেগেছিল।`,
            )}
          </p>
        )}
        {reflectionSaved && (
          <p role="status" className="mb-3 text-sm font-medium text-glow-300">
            {tr(
              'Reflection saved on this device.',
              'ভাবনাটি এই ডিভাইসে সংরক্ষিত হয়েছে।',
            )}
          </p>
        )}
        <PrimaryButton onClick={start}>
          {discreet
            ? tr('Practise', 'অনুশীলন করুন')
            : tr('Practise my plan', 'আমার পরিকল্পনা অনুশীলন করুন')}
        </PrimaryButton>
      </div>
    );
  }

  // Crisis help stays reachable from every rehearsal step: the
  // strip (999 first, Kaan Pete Roi daily 3pm–3am) plus a direct
  // "Reach someone" tap. Leaving for real help is never failure.
  const helpRow = (
    <div className="mt-5 space-y-2 border-t border-night-700/70 pt-4">
      <CrisisPillStrip className={sidebarExpanded ? 'lg:hidden' : ''} />
      {sidebarExpanded && (
        <div className="hidden lg:block">
          <KaanPeteRoiPill compact />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {onReachSomeone && (
          <GhostButton onClick={onReachSomeone}>
            {tr('Reach someone', 'কারো সঙ্গে যোগাযোগ করুন')}
          </GhostButton>
        )}
        <span className="text-xs leading-relaxed text-mist-500">
          {tr(
            'Need real help now? Use these — stopping rehearsal for help is always okay.',
            'এখনই আসল সাহায্য দরকার? এগুলো ব্যবহার করুন — সাহায্যের জন্য অনুশীলন থামানো সবসময় ঠিক আছে।',
          )}
        </span>
      </div>
    </div>
  );

  if (reflecting) {
    return (
      <div>
        <h3 className="font-display text-xl text-mist-50">
          {tr('Which step felt easiest?', 'কোন ধাপটি সবচেয়ে সহজ লেগেছে?')}
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-mist-300">
          {tr(
            'Optional, and only for you. Nothing is saved unless you tap save.',
            'ঐচ্ছিক, আর শুধু আপনার জন্য। সংরক্ষণে স্পর্শ না করলে কিছুই সংরক্ষিত হবে না।',
          )}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {steps.map((step) => (
            <Chip
              key={step}
              active={easiest === step}
              onClick={() => setEasiest(step)}
            >
              {stepLabel(step, tr)}
            </Chip>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <PrimaryButton
            onClick={() => {
              if (easiest && onSaveReflection) {
                setReflectionSaved(onSaveReflection(easiest));
              }
              stop();
            }}
          >
            {easiest
              ? tr('Save reflection', 'ভাবনা সংরক্ষণ করুন')
              : tr('Finish without saving', 'সংরক্ষণ ছাড়া শেষ করুন')}
          </PrimaryButton>
          <GhostButton onClick={stop}>
            {tr('Not now', 'এখন নয়')}
          </GhostButton>
        </div>
        {helpRow}
      </div>
    );
  }

  const step = steps[index as number];
  const last = index === steps.length - 1;
  return (
    <div data-reduced-motion={setup.sensory.reduceMotion || undefined}>
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-glow-400">
        {discreet
          ? tr('Practise', 'অনুশীলন')
          : tr('Practising while calm', 'শান্ত থাকতে অনুশীলন')}
      </p>
      <h3
        className={`mt-1 font-display text-mist-50 ${largeText ? 'text-2xl' : 'text-xl'}`}
      >
        {stepLabel(step, tr)}
      </h3>
      <p
        className={`mt-2 leading-relaxed text-mist-300 ${largeText ? 'text-lg' : ''}`}
      >
        {stepPurpose(step, tr)}
      </p>
      {!minimalWords && (
        <p
          aria-live="polite"
          className={`mt-2 leading-relaxed text-mist-500 ${largeText ? 'text-lg' : ''}`}
        >
          {stepBody(step, tr)}
        </p>
      )}
      {step === 'card' && (
        <div className="mt-4">
          <CommunicationCard setup={setup} />
        </div>
      )}
      {step === 'non-breathing' && (
        <div className="mt-4">
          <NonBreathingPath />
        </div>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        {(index as number) > 0 && (
          <GhostButton onClick={() => setIndex((index as number) - 1)}>
            {tr('Back', 'পেছনে')}
          </GhostButton>
        )}
        {!last && (
          <PrimaryButton onClick={() => setIndex((index as number) + 1)}>
            {tr('Next step', 'পরের ধাপ')}
          </PrimaryButton>
        )}
        {!last && (
          <GhostButton onClick={() => setIndex((index as number) + 1)}>
            {tr('Skip', 'বাদ দিন')}
          </GhostButton>
        )}
        {last && (
          <PrimaryButton onClick={finishSteps}>
            {tr('Finish practising', 'অনুশীলন শেষ করুন')}
          </PrimaryButton>
        )}
        <GhostButton onClick={stop}>{tr('Stop here', 'এখানেই থামুন')}</GhostButton>
      </div>
      {helpRow}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Setup screen                                                        */
/* ------------------------------------------------------------------ */

const SENSORY_ROWS: { key: keyof SensoryProfile; label: [string, string] }[] = [
  { key: 'reduceMotion', label: ['Less movement', 'কম নড়াচড়া'] },
  { key: 'largeText', label: ['Larger text', 'বড় লেখা'] },
  { key: 'highContrast', label: ['Stronger contrast', 'জোরালো কনট্রাস্ট'] },
  { key: 'minimalWords', label: ['Fewer words', 'কম কথা'] },
  { key: 'noSound', label: ['No sound', 'শব্দ ছাড়া'] },
];

export default function CalmSetupScreen({
  onQuickExit,
  onEmergency,
  trustedScope = null,
  sidebarExpanded = false,
}: {
  onQuickExit?: () => void;
  /** Opens the app's Emergency help (no extra tel:999 on this screen). */
  onEmergency?: () => void;
  /** Trusted-contact prefill scope: uid when signed in, else null. */
  trustedScope?: string | null;
  /** True when the desktop expanded sidebar already renders a direct tel:999 link. */
  sidebarExpanded?: boolean;
}) {
  const { tr } = useLanguage();
  const [setup, update, pending] = useCalmSetup();
  const [draftCard, setDraftCard] = useState(setup.cardMessage);
  const draftDirtyRef = useRef(false);
  // Hydration (encrypted store decrypting after reload) lands after
  // first render: mirror the stored card into the editor unless the
  // user has already started typing over it.
  useEffect(() => {
    if (!draftDirtyRef.current) setDraftCard(setup.cardMessage);
  }, [setup.cardMessage]);
  const [saved, setSaved] = useState(false);
  const [rehearsing, setRehearsing] = useState(false);
  const savedTimer = useRef<number | null>(null);

  const flashSaved = () => {
    setSaved(true);
    if (savedTimer.current) window.clearTimeout(savedTimer.current);
    savedTimer.current = window.setTimeout(() => setSaved(false), 2000);
  };
  const change = (next: CalmSetup): boolean => {
    if (pending) return false;
    const ok = update(next);
    if (ok) flashSaved();
    return ok;
  };

  return (
    <Screen>
      <PageHeader
        spacingClass="mb-4 lg:mb-8"
        title={tr('My calm plan', 'আমার শান্ত পরিকল্পনা')}
        sub={tr(
          'Set this up while you feel steady. In a hard moment, one tap starts it.',
          'মন স্থির থাকতে সাজিয়ে রাখুন। কঠিন মুহূর্তে এক স্পর্শেই শুরু হবে।',
        )}
        action={
          saved ? (
            <span role="status" className="inline-flex items-center gap-1.5 text-sm font-medium text-glow-300">
              <IconCheck className="h-4 w-4" /> {tr('Saved on this device', 'এই ডিভাইসে সংরক্ষিত')}
            </span>
          ) : undefined
        }
      />
      {/* Hidden at lg+ only when the expanded sidebar already displays tel:999;
          remains visible on mobile (< lg) and when the desktop sidebar is collapsed. */}
      {/* While rehearsing, the rehearsal itself renders the crisis
          strip on every step, so exactly one tel:999 is visible. */}
      {!rehearsing && (
        <CrisisPillStrip className={sidebarExpanded ? 'mb-4 lg:hidden' : 'mb-4'} />
      )}

      {/* My Calm Card (#213) first: one tap from the Dashboard hero
          lands here with the card at the top. */}
      <Card className="mb-4 border-glow-400/25">
        <CalmCard
          setup={setup}
          onSave={change}
          pending={pending}
          onEmergency={onEmergency}
          trustedScope={trustedScope}
        />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <SectionTitle sub={tr(`Choose 2–${PLAN_MAX_STEPS} steps, in your order.`, `আপনার ক্রমে ২–${String(PLAN_MAX_STEPS).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)])}টি ধাপ বেছে নিন।`)}>
            {tr('My steps', 'আমার ধাপ')}
          </SectionTitle>
          <div className="flex flex-wrap gap-2">
            {PLAN_STEPS.map((step) => (
              <Chip
                key={step}
                active={setup.plan.includes(step)}
                onClick={() => change({ ...setup, plan: togglePlanStep(setup.plan, step) })}
              >
                {stepLabel(step, tr)}
              </Chip>
            ))}
          </div>
          {setup.plan.length > 0 && (
            <ol className="mt-4 space-y-2">
              {setup.plan.map((step, i) => (
                <li key={step} className="flex items-center gap-2 text-sm text-mist-100">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-glow-400/40 text-xs font-semibold text-glow-300">
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1">{stepLabel(step, tr)}</span>
                  <button
                    type="button"
                    aria-label={tr(`Move ${stepLabel(step, tr)} earlier`, `${stepLabel(step, tr)} আগে নিন`)}
                    disabled={i === 0}
                    onClick={() => change({ ...setup, plan: movePlanStep(setup.plan, step, -1) })}
                    className="min-h-11 min-w-11 rounded-full border border-night-700/70 text-mist-300 disabled:opacity-40"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={tr(`Move ${stepLabel(step, tr)} later`, `${stepLabel(step, tr)} পরে নিন`)}
                    disabled={i === setup.plan.length - 1}
                    onClick={() => change({ ...setup, plan: movePlanStep(setup.plan, step, 1) })}
                    className="min-h-11 min-w-11 rounded-full border border-night-700/70 text-mist-300 disabled:opacity-40"
                  >
                    ↓
                  </button>
                </li>
              ))}
            </ol>
          )}
          <label className="mt-4 flex items-center justify-between gap-3 text-sm text-mist-100">
            <span>{tr('Breathing focus is not for me', 'শ্বাসে মন দেওয়া আমার জন্য নয়')}</span>
            <Switch
              checked={setup.preferNonBreathing}
              label={tr('Breathing focus is not for me', 'শ্বাসে মন দেওয়া আমার জন্য নয়')}
              onChange={(v) => change({ ...setup, preferNonBreathing: v })}
            />
          </label>
          <label className="mt-3 flex items-center justify-between gap-3 text-sm text-mist-100">
            <span>{tr('Show breathing less', 'শ্বাসের উপায় কম দেখান')}</span>
            <Switch
              checked={setup.showBreathingLess}
              label={tr('Show breathing less', 'শ্বাসের উপায় কম দেখান')}
              onChange={(v) => change({ ...setup, showBreathingLess: v })}
            />
          </label>
          <p className="mt-2 text-xs leading-relaxed text-mist-500">
            {tr(
              'A softer choice: breathing stays reachable in its own tab, it just leaves the main view and comes after the non-breathing tools. The stronger choice above leads with non-breathing tools instead.',
              'এটি নরম পছন্দ: শ্বাসের উপায় নিজের ট্যাবে থাকবেই, শুধু মূল দৃশ্য থেকে সরে শ্বাস-ছাড়া উপায়গুলোর পরে আসবে। উপরের জোরালো পছন্দটি শ্বাস-ছাড়া উপায় দিয়েই শুরু করে।',
            )}
          </p>
          <div className="mt-5 border-t border-night-700/70 pt-4">
            <RecoveryPlanRunner setup={setup} showEmergencyLink={false} />
          </div>
          <div className="mt-5 border-t border-night-700/70 pt-4">
            <PlanRehearsal
              setup={setup}
              onReachSomeone={onEmergency}
              onActiveChange={setRehearsing}
              sidebarExpanded={sidebarExpanded}
              onSaveReflection={(step) =>
                change({
                  ...setup,
                  rehearsalReflection: { step, savedAt: Date.now() },
                })
              }
            />
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <SectionTitle sub={tr('Show this when words are hard.', 'কথা বলা কঠিন হলে এটি দেখান।')}>
              {tr('My card', 'আমার কার্ড')}
            </SectionTitle>
            <CommunicationCard setup={setup} />
            <div className="mt-4">
              <Field label={tr('Your own words (optional)', 'নিজের ভাষায় (ঐচ্ছিক)')}>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={draftCard}
                  onChange={(e) => {
                    draftDirtyRef.current = true;
                    setDraftCard(e.target.value);
                  }}
                  placeholder={tr('Leave empty to use the card above.', 'খালি রাখলে উপরের কার্ডটি ব্যবহার হবে।')}
                />
              </Field>
              <PrimaryButton
                onClick={() => {
                  draftDirtyRef.current = false;
                  change({ ...setup, cardMessage: draftCard.trim() });
                }}
              >
                {tr('Save my words', 'আমার কথা সংরক্ষণ করুন')}
              </PrimaryButton>
              <p className="mt-3 text-sm leading-relaxed text-mist-500">
                {tr(
                  'Your words are stored only on this device, under your account (or guest) space, encrypted (AES-GCM) — they are not sent anywhere, and the stored copy cannot be read as plain text. Anyone who can open this app on this device could still open it and read them here, though. They are included if you export your data (the export file itself is readable, so keep it somewhere safe), and removed when you delete your data or sign out. Please do not write passwords or anything you must keep secret.',
                  'আপনার কথা শুধু এই ডিভাইসেই, আপনার অ্যাকাউন্ট (বা অতিথি) জায়গায় এনক্রিপ্ট (AES-GCM) করে সংরক্ষিত থাকে — কোথাও পাঠানো হয় না, আর সংরক্ষিত কপিটি সাধারণ লেখা হিসেবে পড়া যায় না। তবে এই ডিভাইসে এই অ্যাপ খুলতে পারলে যে কেউ এখানে খুলে পড়তে পারবে। তথ্য রপ্তানি করলে এগুলোও যাবে (রপ্তানি ফাইলটি নিজে পড়া যায়, তাই নিরাপদ জায়গায় রাখুন), আর তথ্য মুছলে বা সাইন আউট করলে মুছে যাবে। অনুগ্রহ করে পাসওয়ার্ড বা গোপন রাখতেই হবে এমন কিছু লিখবেন না।',
                )}
              </p>
            </div>
          </Card>

          <Card>
            <SectionTitle>{tr('Calm display', 'শান্ত পর্দা')}</SectionTitle>
            <ul className="space-y-1">
              {SENSORY_ROWS.map((row) => (
                <li key={row.key}>
                  <label className="flex items-center justify-between gap-3 text-sm text-mist-100">
                    <span>{tr(row.label[0], row.label[1])}</span>
                    <Switch
                      checked={setup.sensory[row.key]}
                      label={tr(row.label[0], row.label[1])}
                      onChange={(v) =>
                        change({ ...setup, sensory: { ...setup.sensory, [row.key]: v } })
                      }
                    />
                  </label>
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <SectionTitle sub={tr('Neutral words in the calm space, with a quick way out. Your data stays.', 'শান্ত জায়গায় নিরপেক্ষ কথা, দ্রুত বেরোনোর পথসহ। আপনার তথ্য থাকবে।')}>
              {tr('Discreet mode', 'গোপন মোড')}
            </SectionTitle>
            <label className="flex items-center justify-between gap-3 text-sm text-mist-100">
              <span>{tr('Discreet mode', 'গোপন মোড')}</span>
              <Switch
                checked={setup.discreet}
                label={tr('Discreet mode', 'গোপন মোড')}
                onChange={(v) => change({ ...setup, discreet: v })}
              />
            </label>
            {setup.discreet && onQuickExit && (
              <button
                type="button"
                onClick={onQuickExit}
                className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full border border-night-700/70 px-4 text-sm font-medium text-mist-100 hover:bg-night-850"
              >
                <IconClose className="h-4 w-4" />
                {tr('Quick exit', 'দ্রুত বেরিয়ে যান')}
              </button>
            )}
          </Card>
        </div>
      </div>

      {/* Tool order + tags (#375): inside the same encrypted setup,
          so guest choices stay local and are never auto-uploaded. */}
      <Card className="mt-4">
        <SectionTitle
          sub={tr(
            'Put the tools you chose in your order, and tag what feels helpful or not preferred. Not-preferred tools leave the main view but stay reachable in their tab — help is never hidden entirely. Saved encrypted on this device.',
            'আপনার বেছে নেওয়া উপায়গুলো নিজের ক্রমে সাজান, আর কোনটি সহায়ক বা পছন্দ নয় তা চিহ্নিত করুন। পছন্দ-নয় উপায় মূল দৃশ্য থেকে সরবে, তবে নিজের ট্যাবে থাকবেই — সাহায্য কখনো পুরোপুরি লুকানো হয় না। এই ডিভাইসে এনক্রিপ্ট করে সংরক্ষিত থাকে।',
          )}
        >
          {tr('Your tools', 'আপনার উপায়')}
        </SectionTitle>
        <ol className="space-y-2">
          {orderedCalmTools(setup).map((tool, i, all) => {
            const helpful = setup.toolPrefs.helpful.includes(tool);
            const notPreferred =
              setup.toolPrefs.notPreferred.includes(tool);
            return (
              <li
                key={tool}
                className="flex flex-wrap items-center gap-2 text-sm text-mist-100"
              >
                <span className="min-w-0 flex-1">{toolLabel(tool, tr)}</span>
                <Chip
                  active={helpful}
                  onClick={() =>
                    change({
                      ...setup,
                      toolPrefs: tagCalmTool(
                        setup.toolPrefs,
                        tool,
                        helpful ? null : 'helpful',
                      ),
                    })
                  }
                >
                  {tr('Helpful for me', 'আমার জন্য সহায়ক')}
                </Chip>
                <Chip
                  active={notPreferred}
                  onClick={() =>
                    change({
                      ...setup,
                      toolPrefs: tagCalmTool(
                        setup.toolPrefs,
                        tool,
                        notPreferred ? null : 'notPreferred',
                      ),
                    })
                  }
                >
                  {tr('Not preferred', 'পছন্দ নয়')}
                </Chip>
                <button
                  type="button"
                  aria-label={tr(
                    `Move ${toolLabel(tool, tr)} earlier`,
                    `${toolLabel(tool, tr)} আগে নিন`,
                  )}
                  disabled={i === 0 || notPreferred}
                  onClick={() =>
                    change({ ...setup, toolPrefs: moveCalmTool(setup, tool, -1) })
                  }
                  className="min-h-11 min-w-11 rounded-full border border-night-700/70 text-mist-300 disabled:opacity-40"
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label={tr(
                    `Move ${toolLabel(tool, tr)} later`,
                    `${toolLabel(tool, tr)} পরে নিন`,
                  )}
                  disabled={
                    notPreferred ||
                    i === all.length - 1 ||
                    setup.toolPrefs.notPreferred.includes(all[i + 1])
                  }
                  onClick={() =>
                    change({ ...setup, toolPrefs: moveCalmTool(setup, tool, 1) })
                  }
                  className="min-h-11 min-w-11 rounded-full border border-night-700/70 text-mist-300 disabled:opacity-40"
                >
                  ↓
                </button>
              </li>
            );
          })}
        </ol>
      </Card>
    </Screen>
  );
}
