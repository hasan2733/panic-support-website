/**
 * Voice-first guidance (blueprint F10, #375).
 *
 * Reviewed grounding / breathing / quiet steps read aloud by the
 * browser's own speech synthesis — free, on-device, and only the
 * fixed guide text is ever spoken (never user text, never sent to a
 * third-party TTS service). No autoplay: nothing speaks until the
 * user taps Listen, and Stop is always visible while speaking. The
 * full transcript stays on screen, so unsupported browsers and
 * missing Bangla voices still leave a complete, readable guide.
 */
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { pickVoice } from '../lib/speech';
import { Card } from './ui';
import { IconSpeaker } from './icons';

type GuideId = 'grounding' | 'breathing' | 'quiet';

interface Guide {
  id: GuideId;
  titleEn: string;
  titleBn: string;
  stepsEn: string[];
  stepsBn: string[];
}

/** Fixed, reviewed guide text. No diagnosis, no safety guarantee. */
const VOICE_GUIDES: Guide[] = [
  {
    id: 'grounding',
    titleEn: 'Grounding 5-4-3-2-1',
    titleBn: 'গ্রাউন্ডিং 5-4-3-2-1',
    stepsEn: [
      'Name five things you can see around you.',
      'Notice four things you can feel, like texture or temperature.',
      'Listen for three things you can hear.',
      'Notice two things you can smell.',
      'Name one thing you can taste.',
      'Take your time. You can stop or replay any step.',
    ],
    stepsBn: [
      'চারপাশে দেখতে পান এমন পাঁচটি জিনিসের নাম বলুন।',
      'অনুভব করতে পারেন এমন চারটি জিনিস খেয়াল করুন, যেমন স্পর্শ বা তাপমাত্রা।',
      'শুনতে পান এমন তিনটি শব্দ শুনুন।',
      'গন্ধ পান এমন দুটি জিনিস খেয়াল করুন।',
      'স্বাদ পান এমন একটি জিনিসের নাম বলুন।',
      'সময় নিন। যেকোনো ধাপ থামাতে বা আবার শুনতে পারেন।',
    ],
  },
  {
    id: 'breathing',
    titleEn: 'Slow breathing',
    titleBn: 'ধীর শ্বাস',
    stepsEn: [
      'Sit comfortably and let your shoulders drop.',
      'Breathe in gently for four counts. One. Two. Three. Four.',
      'Breathe out slowly for six counts. One. Two. Three. Four. Five. Six.',
      'Keep the breath easy and unforced. If breath focus feels uncomfortable, stop and try grounding instead.',
      'Continue for a few rounds, or stop whenever you like.',
    ],
    stepsBn: [
      'আরাম করে বসুন এবং কাঁধ ঢিলা করুন।',
      'চার গুনে আস্তে শ্বাস নিন। এক। দুই। তিন। চার।',
      'ছয় গুনে ধীরে শ্বাস ছাড়ুন। এক। দুই। তিন। চার। পাঁচ। ছয়।',
      'শ্বাস সহজ রাখুন, জোর করবেন না। শ্বাসে মন দিতে অস্বস্তি হলে থামুন এবং গ্রাউন্ডিং চেষ্টা করুন।',
      'কয়েকবার করুন, অথবা যখন ইচ্ছা থামুন।',
    ],
  },
  {
    id: 'quiet',
    titleEn: 'Quiet pause',
    titleBn: 'শান্ত বিরতি',
    stepsEn: [
      'Let your hands rest wherever they are comfortable.',
      'Notice the surface supporting you.',
      'There is nothing you have to fix in this moment.',
      'If you have worrying physical symptoms or feel unsafe, call 999 or seek urgent care.',
      'Choose one small, safe next step when you are ready.',
    ],
    stepsBn: [
      'হাত যেখানে আরাম লাগে সেখানে রাখুন।',
      'যে পৃষ্ঠ আপনাকে ধরে রেখেছে তা খেয়াল করুন।',
      'এই মুহূর্তে আপনাকে কিছু ঠিক করতে হবে না।',
      'শারীরিক লক্ষণ নিয়ে দুশ্চিন্তা হলে বা অনিরাপদ বোধ করলে 999 নম্বরে কল করুন বা জরুরি চিকিৎসা নিন।',
      'প্রস্তুত হলে একটি ছোট, নিরাপদ পরের ধাপ বেছে নিন।',
    ],
  },
];

type PlayState = 'idle' | 'speaking' | 'paused';

export default function VoiceGuide() {
  const { language, tr } = useLanguage();
  const [guideId, setGuideId] = useState<GuideId>('grounding');
  const [state, setState] = useState<PlayState>('idle');
  const [step, setStep] = useState(-1);
  const [rate, setRate] = useState(0.9);
  const [bnVoice, setBnVoice] = useState<boolean | null>(null);
  const runRef = useRef(0);

  const supported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;
  const guide = VOICE_GUIDES.find((g) => g.id === guideId) ?? VOICE_GUIDES[0];
  const steps = language === 'bn' ? guide.stepsBn : guide.stepsEn;

  // Honest Bangla-voice availability: many devices have no bn voice,
  // and a wrong-language voice reading Bangla script is worse than
  // the transcript. Check once voices load.
  useEffect(() => {
    if (!supported) return;
    const check = () =>
      setBnVoice(
        pickVoice(window.speechSynthesis.getVoices(), 'bn-BD') !== null,
      );
    check();
    window.speechSynthesis.addEventListener?.('voiceschanged', check);
    return () =>
      window.speechSynthesis.removeEventListener?.('voiceschanged', check);
  }, [supported]);

  const stop = () => {
    runRef.current += 1;
    if (supported) window.speechSynthesis.cancel();
    setState('idle');
    setStep(-1);
  };

  // Never keep speaking after unmount or a guide/language switch.
  useEffect(() => stop, [guideId, language]); // eslint-disable-line react-hooks/exhaustive-deps

  const speakFrom = (index: number) => {
    if (!supported) return;
    const run = ++runRef.current;
    const synth = window.speechSynthesis;
    synth.cancel();
    const speakStep = (i: number) => {
      if (run !== runRef.current) return;
      if (i >= steps.length) {
        setState('idle');
        setStep(-1);
        return;
      }
      setStep(i);
      const utterance = new SpeechSynthesisUtterance(steps[i]);
      utterance.lang = language === 'bn' ? 'bn-BD' : 'en-US';
      utterance.rate = rate;
      const voice = pickVoice(synth.getVoices(), utterance.lang);
      if (voice) utterance.voice = voice;
      utterance.onend = () => speakStep(i + 1);
      utterance.onerror = () => speakStep(i + 1);
      synth.speak(utterance);
    };
    setState('speaking');
    speakStep(index);
  };

  const pause = () => {
    if (!supported) return;
    window.speechSynthesis.pause();
    setState('paused');
  };
  const resume = () => {
    if (!supported) return;
    window.speechSynthesis.resume();
    setState('speaking');
  };

  const bnVoiceMissing = language === 'bn' && supported && bnVoice === false;

  return (
    <Card>
      <h2 className="mb-1 flex items-center gap-2 font-display text-lg text-mist-50">
        <IconSpeaker className="h-4 w-4 text-glow-300" />
        {tr('Listen to guidance', 'নির্দেশনা শুনুন')}
      </h2>
      <p className="mb-3 text-sm leading-relaxed text-mist-400">
        {tr(
          'Fixed, reviewed steps read by your device voice. Nothing plays until you tap Listen, and your own words are never spoken or sent anywhere.',
          'নির্দিষ্ট, যাচাই করা ধাপ আপনার ডিভাইসের কণ্ঠে পড়া হয়। শুনুন না চাপলে কিছুই বাজে না, আর আপনার নিজের লেখা কখনো বলা বা কোথাও পাঠানো হয় না।',
        )}
      </p>

      <div
        className="mb-3 flex flex-wrap gap-2"
        role="group"
        aria-label={tr('Choose a guide', 'গাইড বেছে নিন')}
      >
        {VOICE_GUIDES.map((g) => (
          <button
            key={g.id}
            type="button"
            aria-pressed={guideId === g.id}
            onClick={() => setGuideId(g.id)}
            className={`min-h-11 rounded-full border px-4 py-2 text-sm font-medium ${
              guideId === g.id
                ? 'border-glow-400 bg-glow-500/15 text-glow-300'
                : 'border-night-700/60 text-mist-300 hover:text-mist-50'
            }`}
          >
            {language === 'bn' ? g.titleBn : g.titleEn}
          </button>
        ))}
      </div>

      {!supported && (
        <p className="mb-3 text-sm leading-relaxed text-mist-300">
          {tr(
            'This browser cannot speak aloud. The full steps are below to read.',
            'এই ব্রাউজার জোরে পড়তে পারে না। পুরো ধাপগুলো নিচে পড়ার জন্য দেওয়া আছে।',
          )}
        </p>
      )}
      {bnVoiceMissing && (
        <p className="mb-3 text-sm leading-relaxed text-mist-300">
          {tr(
            'No Bangla voice was found on this device, so listening may sound wrong. The Bangla steps below are complete to read.',
            'এই ডিভাইসে বাংলা কণ্ঠ পাওয়া যায়নি, তাই শুনতে ভুল শোনাতে পারে। নিচের বাংলা ধাপগুলো পড়ার জন্য সম্পূর্ণ দেওয়া আছে।',
          )}
        </p>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {state === 'idle' && (
          <button
            type="button"
            disabled={!supported}
            onClick={() => speakFrom(0)}
            className="min-h-11 rounded-full border border-glow-400/50 bg-glow-500/15 px-5 text-sm font-semibold text-glow-300 disabled:opacity-50"
          >
            {tr('Listen', 'শুনুন')}
          </button>
        )}
        {state === 'speaking' && (
          <button
            type="button"
            onClick={pause}
            className="min-h-11 rounded-full border border-night-700/70 px-5 text-sm font-semibold text-mist-100"
          >
            {tr('Pause', 'থামান')}
          </button>
        )}
        {state === 'paused' && (
          <button
            type="button"
            onClick={resume}
            className="min-h-11 rounded-full border border-glow-400/50 bg-glow-500/15 px-5 text-sm font-semibold text-glow-300"
          >
            {tr('Resume', 'আবার চালান')}
          </button>
        )}
        {state !== 'idle' && (
          <>
            <button
              type="button"
              onClick={stop}
              className="min-h-11 rounded-full border border-rosesoft-300/50 bg-rosesoft-300/10 px-5 text-sm font-semibold text-rosesoft-300"
            >
              {tr('Stop', 'বন্ধ করুন')}
            </button>
            <button
              type="button"
              onClick={() => speakFrom(0)}
              className="min-h-11 rounded-full border border-night-700/70 px-5 text-sm font-semibold text-mist-100"
            >
              {tr('Replay', 'আবার শুরু')}
            </button>
          </>
        )}
        <label className="ml-auto flex min-h-11 items-center gap-2 text-sm text-mist-300">
          {tr('Speed', 'গতি')}
          <select
            value={rate}
            onChange={(e) => setRate(Number(e.target.value))}
            className="min-h-11 rounded-xl border border-night-700/70 bg-night-950/60 px-2 text-sm text-mist-100"
          >
            <option value={0.75}>{tr('Slow', 'ধীর')}</option>
            <option value={0.9}>{tr('Gentle', 'নরম')}</option>
            <option value={1}>{tr('Normal', 'সাধারণ')}</option>
          </select>
        </label>
      </div>

      <p aria-live="polite" className="sr-only">
        {state === 'speaking' && step >= 0
          ? `${tr('Step', 'ধাপ')} ${step + 1} / ${steps.length}`
          : state === 'paused'
            ? tr('Paused', 'থামানো হয়েছে')
            : ''}
      </p>

      <ol className="space-y-2">
        {steps.map((text, i) => (
          <li
            key={i}
            aria-current={i === step ? 'step' : undefined}
            className={`rounded-2xl border px-4 py-3 text-sm leading-relaxed ${
              i === step
                ? 'border-glow-400/60 bg-glow-500/12 font-medium text-mist-50'
                : 'border-night-700/50 text-mist-300'
            }`}
          >
            <span className="mr-2 font-semibold text-glow-300">{i + 1}.</span>
            {text}
          </li>
        ))}
      </ol>
    </Card>
  );
}
