/**
 * Optional 60-second guided 5-4-3-2-1 grounding (held PR #145), offered as
 * an alternative style inside the existing grounding card — never stacked
 * below the tap-through walkthrough. Guest-safe: no storage, no account.
 */
import { useEffect, useRef, useState } from 'react';
import { GhostButton, PrimaryButton } from './ui';
import { useLanguage } from '../i18n/LanguageContext';

const STEPS = [
  { count: 5, sense: 'see', duration: 15, prompt: 'Notice 5 things you can see.', promptBn: 'দেখতে পাওয়া 5টি জিনিস লক্ষ করুন।' },
  { count: 4, sense: 'feel', duration: 12, prompt: 'Notice 4 things you can feel.', promptBn: 'অনুভব করতে পারা 4টি জিনিস লক্ষ করুন।' },
  { count: 3, sense: 'hear', duration: 12, prompt: 'Notice 3 sounds you can hear.', promptBn: 'শুনতে পাওয়া 3টি শব্দ লক্ষ করুন।' },
  { count: 2, sense: 'smell', duration: 11, prompt: 'Notice 2 things you can smell, or fresh air.', promptBn: 'গন্ধ পাওয়া 2টি জিনিস, অথবা তাজা বাতাস লক্ষ করুন।' },
  { count: 1, sense: 'taste', duration: 10, prompt: 'Notice 1 thing you can taste, or sip water.', promptBn: 'স্বাদ পাওয়া 1টি জিনিস লক্ষ করুন, অথবা পানি খান।' },
] as const;

type Status = 'ready' | 'running' | 'paused' | 'finished';

export default function TimedGroundingExercise({
  onClose,
  onFinished,
}: {
  onClose: () => void;
  /** Fired once when the 60 seconds complete (optional capture). */
  onFinished?: () => void;
}) {
  const { tr } = useLanguage();
  const [status, setStatus] = useState<Status>('ready');
  const [remaining, setRemaining] = useState(60);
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
            : tr(`${step.count} things you can ${step.sense}. ${step.prompt}`, step.promptBn)}
      </span>
      {status === 'ready' && (
        <PrimaryButton onClick={start}>{tr('Start 60-second exercise', '60-সেকেন্ডের অনুশীলন শুরু করুন')}</PrimaryButton>
      )}
      {(status === 'running' || status === 'paused') && (
        <>
          <p aria-hidden="true" className="mb-1 font-mono text-3xl text-glow-300">{clock}</p>
          <p className="mb-4 leading-relaxed text-mist-100">
            {step.count} — {tr(step.prompt, step.promptBn)}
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
      <div className="mt-4">
        <GhostButton onClick={onClose}>{tr('Exit timed exercise', 'সময়ভিত্তিক অনুশীলন থেকে বেরিয়ে যান')}</GhostButton>
      </div>
    </div>
  );
}
