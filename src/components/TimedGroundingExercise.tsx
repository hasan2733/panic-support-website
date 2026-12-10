
import { useEffect, useRef, useState } from 'react';

const STEPS = [
  {
    count: 5,
    sense: 'Things you can see',
    instruction: 'Look around and gently notice five things you can see.',
    duration: 15,
  },
  {
    count: 4,
    sense: 'Things you can touch',
    instruction: 'Notice four things you can feel, such as a surface or your clothing.',
    duration: 12,
  },
  {
    count: 3,
    sense: 'Things you can hear',
    instruction: 'Listen for three sounds around you.',
    duration: 12,
  },
  {
    count: 2,
    sense: 'Things you can smell',
    instruction: 'Notice two scents, if any are present. There is no need to search for them.',
    duration: 10,
  },
  {
    count: 1,
    sense: 'Taste or breath',
    instruction: 'Notice one taste, or simply notice your natural breathing.',
    duration: 11,
  },
];

type Status = 'ready' | 'running' | 'paused' | 'finished';

export default function TimedGroundingExercise({
  onClose,
}: {
  onClose: () => void;
}) {
  const [status, setStatus] = useState<Status>('ready');
  const [stepIndex, setStepIndex] = useState(0);
  const [remaining, setRemaining] = useState(60);
  const deadline = useRef<number | null>(null);
  const interval = useRef<number | null>(null);
  const step = STEPS[stepIndex];

  const clearTimer = () => {
    if (interval.current !== null) {
      window.clearInterval(interval.current);
      interval.current = null;
    }
  };

  useEffect(() => {
    if (status !== 'running') return;

    deadline.current = Date.now() + remaining * 1000;

    interval.current = window.setInterval(() => {
      const seconds = Math.max(
        0,
        Math.ceil(((deadline.current ?? Date.now()) - Date.now()) / 1000),
      );

      setRemaining(seconds);

      if (seconds <= 0) {
        clearTimer();
        setStatus('finished');
      }
    }, 250);

    return clearTimer;
  }, [status]);

  useEffect(() => {
    if (status !== 'running') return;

    const elapsed = 60 - remaining;
    let total = 0;
    let nextStep = STEPS.length - 1;

    for (let i = 0; i < STEPS.length; i += 1) {
      total += STEPS[i].duration;
      if (elapsed < total) {
        nextStep = i;
        break;
      }
    }

    setStepIndex(nextStep);
  }, [remaining, status]);

  const start = () => {
    setStepIndex(0);
    setRemaining(60);
    setStatus('running');
  };

  const pause = () => {
    clearTimer();
    setStatus('paused');
  };

  const resume = () => setStatus('running');

  const exit = () => {
    clearTimer();
    setStatus('ready');
    onClose();
  };

  const progress = ((60 - remaining) / 60) * 100;

  return (
    <section
      aria-labelledby="timed-grounding-title"
      className="rounded-3xl border border-glow-400/20 bg-night-900/70 p-5 sm:p-6"
    >
      <div className="flex items-start justify-between gap-3 mb-5">
        <div>
          <p className="text-xs uppercase tracking-widest text-glow-300 mb-2">
            Optional calming exercise
          </p>
          <h2
            id="timed-grounding-title"
            className="font-display text-xl text-mist-50"
          >
            60-second grounding
          </h2>
        </div>

        <button
          type="button"
          onClick={exit}
          className="min-h-11 min-w-11 rounded-full border border-white/15 text-mist-300 hover:bg-white/10"
          aria-label="Exit grounding exercise"
        >
          ✕
        </button>
      </div>

      {status === 'ready' ? (
        <div>
          <p className="text-sm text-mist-300 leading-relaxed mb-5">
            Take a short moment to notice your surroundings through five
            senses. You can pause or leave whenever you wish.
          </p>
          <button
            type="button"
            onClick={start}
            className="w-full min-h-14 rounded-2xl bg-glow-400/20 border border-glow-400/40 text-glow-200 font-medium hover:bg-glow-400/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-300"
          >
            Start 60-second exercise
          </button>
        </div>
      ) : status === 'finished' ? (
        <div aria-live="polite" className="py-4 text-center">
          <h3 className="font-display text-xl text-glow-300 mb-2">
            Exercise complete
          </h3>
          <p className="text-sm text-mist-300 mb-5">
            Thank you for taking this moment. You can return whenever you like.
          </p>
          <button
            type="button"
            onClick={start}
            className="min-h-12 px-6 rounded-xl bg-glow-400/20 text-glow-200"
          >
            Start again
          </button>
        </div>
      ) : (
        <div>
          <p
            data-testid="grounding-step-announcement"
            className="sr-only"
            aria-live="polite"
            aria-atomic="true"
          >
            Step {stepIndex + 1} of 5: {step.sense}. {step.instruction}
          </p>

          <div className="flex justify-between items-center mb-3">
            <span className="text-sm text-mist-400">
              Step {stepIndex + 1} of 5
            </span>
            <span
              className="text-2xl font-semibold text-glow-300 tabular-nums"
              aria-label={`${remaining} seconds remaining`}
            >
              00:{String(remaining).padStart(2, '0')}
            </span>
          </div>

          <div
            className="h-2 rounded-full bg-night-600 overflow-hidden mb-6"
            role="progressbar"
            aria-label="Exercise progress"
            aria-valuemin={0}
            aria-valuemax={60}
            aria-valuenow={60 - remaining}
          >
            <div
              className="h-full rounded-full bg-glow-400"
              style={{
                width: `${progress}%`,
                transition: 'none',
              }}
            />
          </div>

          <div className="text-center py-5">
            <p className="text-5xl font-display text-glow-300 mb-3">
              {step.count}
            </p>
            <h3 className="text-xl text-mist-50 font-medium mb-3">
              {step.sense}
            </h3>
            <p className="text-sm text-mist-300 leading-relaxed">
              {step.instruction}
            </p>
          </div>

          <div className="flex gap-3 mt-4">
            <button
              type="button"
              onClick={status === 'running' ? pause : resume}
              className="flex-1 min-h-14 rounded-xl border border-glow-400/30 text-glow-200 hover:bg-glow-400/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-300"
            >
              {status === 'running' ? 'Pause' : 'Resume'}
            </button>
            <button
              type="button"
              onClick={exit}
              className="flex-1 min-h-14 rounded-xl border border-white/15 text-mist-300 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-300"
            >
              Exit
            </button>
          </div>
        </div>
      )}

      <p className="text-xs text-mist-500 leading-relaxed mt-5">
        This is a coping exercise, not medical care. Skip any step that
        feels uncomfortable. You do not need to complete it.
      </p>
    </section>
  );
}
