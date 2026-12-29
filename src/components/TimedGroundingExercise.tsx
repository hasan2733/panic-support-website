/**
 * Optional 60-second guided 5-4-3-2-1 grounding (held PR #145), offered as
 * an alternative style inside the existing grounding card — never stacked
 * below the tap-through walkthrough. Guest-safe: no storage, no account.
 */
import { useEffect, useRef, useState } from 'react';
import { GhostButton, PrimaryButton } from './ui';
import { useLanguage } from '../i18n/LanguageContext';
import WakeLockToggle from './WakeLockToggle';

// Original wording plus two gentle variants per sense (#173); each repeat
// run rotates wording. Descriptive only — no medical claims.
const STEPS = [
  { count: 5, sense: 'see', duration: 15, prompts: [
    ['Notice 5 things you can see.', 'দেখতে পাওয়া 5টি জিনিস লক্ষ করুন।'],
    ['Notice the colours of 5 things you can see.', 'দেখতে পাওয়া 5টি জিনিসের রং লক্ষ করুন।'],
    ['Notice 5 things you can see, near and far.', 'কাছের ও দূরের 5টি জিনিস লক্ষ করুন।'],
  ] },
  { count: 4, sense: 'feel', duration: 12, prompts: [
    ['Notice 4 things you can feel.', 'অনুভব করতে পারা 4টি জিনিস লক্ষ করুন।'],
    ['Notice 4 places your body touches something.', 'শরীরের স্পর্শ লাগছে এমন 4টি জায়গা লক্ষ করুন।'],
    ['Notice the texture of 4 things you can feel.', 'অনুভব করা 4টি জিনিসের স্পর্শ লক্ষ করুন।'],
  ] },
  { count: 3, sense: 'hear', duration: 12, prompts: [
    ['Notice 3 sounds you can hear.', 'শুনতে পাওয়া 3টি শব্দ লক্ষ করুন।'],
    ['Listen for 3 sounds, near or far.', 'কাছের বা দূরের 3টি শব্দ শুনুন।'],
    ['Notice 3 layers of sound around you.', 'চারপাশের শব্দের 3টি স্তর লক্ষ করুন।'],
  ] },
  { count: 2, sense: 'smell', duration: 11, prompts: [
    ['Notice 2 things you can smell, or fresh air.', 'গন্ধ পাওয়া 2টি জিনিস, অথবা তাজা বাতাস লক্ষ করুন।'],
    ['Notice 2 scents, or the air you breathe.', '2টি গন্ধ, অথবা শ্বাসের বাতাস লক্ষ করুন।'],
    ['Notice 2 smells. Fresh air is enough.', '2টি গন্ধ লক্ষ করুন। তাজা বাতাসই যথেষ্ট।'],
  ] },
  { count: 1, sense: 'taste', duration: 10, prompts: [
    ['Notice 1 thing you can taste, or sip water.', 'স্বাদ পাওয়া 1টি জিনিস লক্ষ করুন, অথবা পানি খান।'],
    ['Notice 1 taste, or sip water nearby.', '1টি স্বাদ লক্ষ করুন, অথবা কাছে থাকলে পানি খান।'],
    ['Notice 1 taste, or cool air in your mouth.', '1টি স্বাদ, অথবা মুখে ঠান্ডা বাতাস লক্ষ করুন।'],
  ] },
] as const;

type Status = 'ready' | 'running' | 'paused' | 'finished';

export default function TimedGroundingExercise({
  onClose,
  onFinished,
  showWakeLockToggle = true,
}: {
  onClose: () => void;
  /** Fired once when the 60 seconds complete (optional capture). */
  onFinished?: () => void;
  /**
   * Panic Mode renders one calm-space "Keep screen on" switch (#507)
   * covering every tool, so it hides this surface's own toggle.
   */
  showWakeLockToggle?: boolean;
}) {
  const { tr } = useLanguage();
  const [status, setStatus] = useState<Status>('ready');
  const [remaining, setRemaining] = useState(60);
  const [variant, setVariant] = useState(0);
  const hasStarted = useRef(false);
  const deadline = useRef<number | null>(null);
  const finishedFired = useRef(false);

  useEffect(() => {
    if (status === 'finished' && !finishedFired.current) {
      finishedFired.current = true;
      onFinished?.();
    }
  }, [status, onFinished]);

  useEffect(() => {
    if (status !== 'running') return;
    const tick = () => {
      if (deadline.current === null) return;
      const left = Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 0) setStatus('finished');
    };
    const id = window.setInterval(tick, 250);
    tick();
    return () => window.clearInterval(id);
  }, [status]);

  const start = () => {
    // Rotate to the next prompt wording on every repeat run.
    if (hasStarted.current) setVariant((v) => (v + 1) % STEPS[0].prompts.length);
    hasStarted.current = true;
    finishedFired.current = false;
    setRemaining(60);
    deadline.current = Date.now() + 60_000;
    setStatus('running');
  };
  const pause = () => setStatus('paused');
  const resume = () => {
    deadline.current = Date.now() + remaining * 1000;
    setStatus('running');
  };

  const elapsed = 60 - remaining;
  let acc = 0;
  const found = STEPS.findIndex((s) => (acc += s.duration) > elapsed);
  const step = STEPS[found === -1 ? STEPS.length - 1 : found];
  const prompt = step.prompts[variant % step.prompts.length];
  const clock = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;

  return (
    <div>
      <h3 className="mb-1 font-medium text-mist-100">{tr('60-second guided grounding', '60-সেকেন্ডের গাইডেড গ্রাউন্ডিং')}</h3>
      <p className="mb-3 text-xs leading-relaxed text-mist-600">
        {tr('One minute, five senses. Pause or exit any time — there is no score.', 'এক মিনিট, পাঁচটি ইন্দ্রিয়। যেকোনো সময় থামাতে বা বেরিয়ে যেতে পারেন — কোনো স্কোর নেই।')}
      </p>
      <span className="sr-only" aria-live="polite">
        {status === 'finished'
          ? tr('Grounding exercise finished. Well done.', 'গ্রাউন্ডিং অনুশীলন শেষ হয়েছে। খুব ভালো।')
          : status === 'ready'
            ? ''
            : tr(`${step.count} things you can ${step.sense}. ${prompt[0]}`, prompt[1])}
      </span>
      {status === 'ready' && (
        <PrimaryButton onClick={start}>{tr('Start 60-second exercise', '60-সেকেন্ডের অনুশীলন শুরু করুন')}</PrimaryButton>
      )}
      {(status === 'running' || status === 'paused') && (
        <>
          <p aria-hidden="true" className="mb-1 font-mono text-3xl text-glow-300">{clock}</p>
          <p className="mb-4 leading-relaxed text-mist-100">
            {step.count} — {tr(prompt[0], prompt[1])}
          </p>
          <div className="flex gap-2">
            {status === 'running'
              ? <GhostButton onClick={pause}>{tr('Pause', 'থামান')}</GhostButton>
              : <PrimaryButton onClick={resume}>{tr('Resume', 'আবার শুরু করুন')}</PrimaryButton>}
          </div>
        </>
      )}
      {status === 'finished' && (
        <div className="py-2 text-center">
          <p className="mb-1 font-display text-lg text-glow-300">{tr('Well done.', 'খুব ভালো।')}</p>
          <p className="mb-3 text-sm text-mist-500">{tr('You are here, in this moment.', 'আপনি এখানে, এই মুহূর্তে আছেন।')}</p>
          <button type="button" className="text-sm text-glow-300" onClick={start}>
            {tr('Do it again', 'আবার করুন')}
          </button>
        </div>
      )}
      {showWakeLockToggle && (
        <WakeLockToggle
          className="mt-4 border-t border-night-700/70 pt-3"
          sessionActive={status === 'running' || status === 'paused'}
        />
      )}
      <div className="mt-4">
        <GhostButton onClick={onClose}>{tr('Exit timed exercise', 'সময়ভিত্তিক অনুশীলন থেকে বেরিয়ে যান')}</GhostButton>
      </div>
    </div>
  );
}
