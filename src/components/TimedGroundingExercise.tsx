/**
 * Optional 60-second guided 5-4-3-2-1 grounding (held PR #145), offered as
 * an alternative style inside the existing grounding card — never stacked
 * below the tap-through walkthrough. Guest-safe: no storage, no account.
 */
import { useEffect, useRef, useState } from 'react';
import { GhostButton, PrimaryButton } from './ui';

const STEPS = [
  { count: 5, sense: 'see', duration: 15, prompt: 'Notice 5 things you can see.' },
  { count: 4, sense: 'feel', duration: 12, prompt: 'Notice 4 things you can feel.' },
  { count: 3, sense: 'hear', duration: 12, prompt: 'Notice 3 sounds you can hear.' },
  { count: 2, sense: 'smell', duration: 11, prompt: 'Notice 2 things you can smell, or fresh air.' },
  { count: 1, sense: 'taste', duration: 10, prompt: 'Notice 1 thing you can taste, or sip water.' },
] as const;

type Status = 'ready' | 'running' | 'paused' | 'finished';

export default function TimedGroundingExercise({ onClose }: { onClose: () => void }) {
  const [status, setStatus] = useState<Status>('ready');
  const [remaining, setRemaining] = useState(60);
  const deadline = useRef<number | null>(null);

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
      <h3 className="mb-1 font-medium text-mist-100">60-second guided grounding</h3>
      <p className="mb-3 text-xs leading-relaxed text-mist-600">
        One minute, five senses. Pause or exit any time — there is no score.
      </p>
      <span className="sr-only" aria-live="polite">
        {status === 'finished'
          ? 'Grounding exercise finished. Well done.'
          : status === 'ready'
            ? ''
            : `${step.count} things you can ${step.sense}. ${step.prompt}`}
      </span>
      {status === 'ready' && (
        <PrimaryButton onClick={start}>Start 60-second exercise</PrimaryButton>
      )}
      {(status === 'running' || status === 'paused') && (
        <>
          <p aria-hidden="true" className="mb-1 font-mono text-3xl text-glow-300">{clock}</p>
          <p className="mb-4 leading-relaxed text-mist-100">
            {step.count} — {step.prompt}
          </p>
          <div className="flex gap-2">
            {status === 'running'
              ? <GhostButton onClick={pause}>Pause</GhostButton>
              : <PrimaryButton onClick={resume}>Resume</PrimaryButton>}
          </div>
        </>
      )}
      {status === 'finished' && (
        <div className="py-2 text-center">
          <p className="mb-1 font-display text-lg text-glow-300">Well done.</p>
          <p className="mb-3 text-sm text-mist-500">You are here, in this moment.</p>
          <button type="button" className="text-sm text-glow-300" onClick={start}>
            Do it again
          </button>
        </div>
      )}
      <div className="mt-4">
        <GhostButton onClick={onClose}>Exit timed exercise</GhostButton>
      </div>
    </div>
  );
}
