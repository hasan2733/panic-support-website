/**
 * One-Minute Reset: a one-tap guided panic reset for Calm Games.
 *
 * Deliberately NOT another 5-4-3-2-1 walkthrough (Panic Mode already has
 * that tab). This is a short body-first sequence: drop the shoulders,
 * three slow breaths, an optional cold/temperature cue, feet on the
 * floor + name one colour, then reassurance.
 *
 * No timer pressure, no score, no fail state: every step can be skipped,
 * gone back from, or exited. Local state only — reaching the done
 * step reports one count-only session to the parent (#345). With
 * prefers-reduced-motion the breathing circle stays
 * still and a plain seconds countdown carries the pacing instead.
 */
import { useEffect, useRef, useState } from 'react';
import { useLanguage, type StringKey } from '../i18n/LanguageContext';
import { gentleHaptic } from '../lib/comfortPrefs';

type Stage = 'intro' | 'shoulders' | 'breath' | 'cold' | 'feet' | 'done';
type BreathPhase = 'in' | 'out';

const ORDER: Stage[] = ['shoulders', 'breath', 'cold', 'feet', 'done'];
const TOTAL_BREATHS = 3;
const BREATHE_IN_SECONDS = 4;
const BREATHE_OUT_SECONDS = 6;

const STEP_TEXT: Record<
  Exclude<Stage, 'intro'>,
  { title: StringKey; body: StringKey }
> = {
  shoulders: { title: 'reset.shouldersTitle', body: 'reset.shouldersBody' },
  breath: { title: 'reset.breathTitle', body: 'reset.breathBody' },
  cold: { title: 'reset.coldTitle', body: 'reset.coldBody' },
  feet: { title: 'reset.feetTitle', body: 'reset.feetBody' },
  done: { title: 'reset.doneTitle', body: 'reset.doneBody' },
};

function vibrate() {
  // #197: opt-in only — gentleHaptic is a no-op unless the user
  // enabled "Gentle vibration" in Settings (default off), and only
  // ever uses the specified step-complete pattern.
  gentleHaptic('stepComplete');
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export default function OneMinuteReset({
  onSessionComplete,
}: {
  /** Called once per completed run (count only, no content). */
  onSessionComplete?: (count: number) => void;
} = {}) {
  const { t } = useLanguage();
  const [stage, setStage] = useState<Stage>('intro');
  const [breath, setBreath] = useState(1);
  const [phase, setPhase] = useState<BreathPhase>('in');
  const [secondsLeft, setSecondsLeft] = useState(BREATHE_IN_SECONDS);
  const [paused, setPaused] = useState(false);
  const [reducedMotion] = useState(prefersReducedMotion);
  const reportedRef = useRef(false);

  const goTo = (next: Stage) => {
    if (next === 'intro' || next === 'shoulders') reportedRef.current = false;
    if (next === 'done' && !reportedRef.current) {
      reportedRef.current = true;
      onSessionComplete?.(1);
    }
    if (next === 'breath') {
      setBreath(1);
      setPhase('in');
      setSecondsLeft(BREATHE_IN_SECONDS);
      setPaused(false);
    }
    setStage(next);
    vibrate();
  };

  const stepIndex = ORDER.indexOf(stage); // -1 on intro
  const next = () => goTo(ORDER[Math.min(stepIndex + 1, ORDER.length - 1)]);
  const back = () => goTo(stepIndex <= 0 ? 'intro' : ORDER[stepIndex - 1]);

  // Breathing pacer: 4s in / 6s out, three breaths, then auto-advance.
  // Pausing simply stops the countdown; there is nothing to fail.
  useEffect(() => {
    if (stage !== 'breath' || paused) return;
    const id = window.setTimeout(() => {
      if (secondsLeft > 1) {
        setSecondsLeft(secondsLeft - 1);
      } else if (phase === 'in') {
        setPhase('out');
        setSecondsLeft(BREATHE_OUT_SECONDS);
      } else if (breath < TOTAL_BREATHS) {
        setBreath(breath + 1);
        setPhase('in');
        setSecondsLeft(BREATHE_IN_SECONDS);
      } else {
        goTo('cold');
      }
    }, 1000);
    return () => window.clearTimeout(id);
    // goTo is stable enough for this pacer; re-running on its identity
    // would reset the one-second tick.
  }, [stage, paused, secondsLeft, phase, breath]);

  if (stage === 'intro') {
    return (
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-mist-300">
          {t('reset.intro')}
        </p>
        <button
          type="button"
          onClick={() => goTo('shoulders')}
          className="min-h-[72px] w-full rounded-3xl bg-glow-400 px-6 text-lg font-semibold text-on-accent hover:bg-glow-300"
        >
          {t('reset.start')}
        </button>
        <p className="text-xs text-mist-500">{t('reset.privacy')}</p>
      </div>
    );
  }

  const { title, body } = STEP_TEXT[stage];
  const isDone = stage === 'done';

  return (
    <div className="space-y-5">
      {/* Progress dots — position only, never a score. */}
      <div
        className="flex items-center justify-center gap-2"
        role="img"
        aria-label={t('reset.stepOf', {
          current: stepIndex + 1,
          total: ORDER.length,
        })}
      >
        {ORDER.map((s, i) => (
          <span
            key={s}
            aria-hidden="true"
            className={`h-2.5 w-2.5 rounded-full ${
              i <= stepIndex ? 'bg-glow-400' : 'bg-night-700'
            }`}
          />
        ))}
      </div>

      <div className="text-center">
        <h3 className="font-display text-2xl text-mist-50">{t(title)}</h3>
        <p className="mx-auto mt-2 max-w-sm text-base leading-relaxed text-mist-300">
          {t(body)}
        </p>
      </div>

      {stage === 'breath' && (
        <div className="flex flex-col items-center gap-3">
          <div
            aria-hidden="true"
            className="flex h-36 w-36 items-center justify-center rounded-full border border-glow-400/50 bg-glow-500/20"
            style={
              reducedMotion
                ? undefined
                : {
                    transform: phase === 'in' ? 'scale(1.25)' : 'scale(1)',
                    transitionProperty: 'transform',
                    transitionDuration: `${
                      phase === 'in'
                        ? BREATHE_IN_SECONDS
                        : BREATHE_OUT_SECONDS
                    }s`,
                    transitionTimingFunction: 'ease-in-out',
                  }
            }
          >
            <span className="text-3xl font-semibold text-glow-300">
              {secondsLeft}
            </span>
          </div>
          <p className="text-lg font-medium text-mist-50">
            {phase === 'in' ? t('reset.breatheIn') : t('reset.breatheOut')}
          </p>
          <p className="text-sm text-mist-500">
            {t('reset.breathCount', { current: breath, total: TOTAL_BREATHS })}
          </p>
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="min-h-14 rounded-2xl border border-night-700 px-6 text-base font-medium text-mist-100 hover:border-glow-400/60"
          >
            {paused ? t('reset.resume') : t('reset.pause')}
          </button>
        </div>
      )}

      {stage === 'cold' && (
        <p className="text-center text-sm text-mist-500">
          {t('reset.coldOptional')}
        </p>
      )}

      {/* One huge Next target — easy to hit with shaky hands. */}
      {!isDone && (
        <button
          type="button"
          onClick={next}
          className="min-h-[72px] w-full rounded-3xl bg-glow-400 px-6 text-lg font-semibold text-on-accent hover:bg-glow-300"
        >
          {t('reset.next')}
        </button>
      )}

      {isDone && (
        <button
          type="button"
          onClick={() => goTo('shoulders')}
          className="min-h-[72px] w-full rounded-3xl bg-glow-400 px-6 text-lg font-semibold text-on-accent hover:bg-glow-300"
        >
          {t('reset.restart')}
        </button>
      )}

      <div className="flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={back}
          className="min-h-14 rounded-2xl border border-night-700 px-5 text-base font-medium text-mist-300 hover:text-mist-50"
        >
          {t('reset.back')}
        </button>
        {!isDone && (
          <button
            type="button"
            onClick={next}
            className="min-h-14 rounded-2xl border border-night-700 px-5 text-base font-medium text-mist-300 hover:text-mist-50"
          >
            {t('reset.skip')}
          </button>
        )}
        <button
          type="button"
          onClick={() => goTo('intro')}
          className="min-h-14 rounded-2xl border border-night-700 px-5 text-base font-medium text-mist-300 hover:text-mist-50"
        >
          {t('reset.exit')}
        </button>
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {stage === 'breath'
          ? `${t(title)}. ${phase === 'in' ? t('reset.breatheIn') : t('reset.breatheOut')}. ${t('reset.breathCount', { current: breath, total: TOTAL_BREATHS })}`
          : `${t(title)}. ${t(body)}`}
      </p>
    </div>
  );
}
