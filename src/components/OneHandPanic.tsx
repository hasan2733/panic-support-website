/**
 * One-hand Panic Mode — everything reachable with one thumb, shaky
 * hands, almost no reading. Rendered inside PanicMode (which hides
 * its usual sections while this is open, so exactly one 999 link is
 * in the DOM). Static import only: this must stay in the precached
 * PanicMode chunk so it works offline and for guests.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  ONE_HAND_STORAGE_KEY,
  readOneHandSide,
  type OneHandSide,
} from '../lib/oneHand';
import { gentleHaptic } from '../lib/comfortPrefs';
import { useBreathingAnnounce } from '../hooks/useBreathingAnnounce';

// Own wording: the walkthrough prompts say "tap each thing", but
// here there is deliberately nothing to tap except one big Next.
const GROUNDING = [
  {
    count: 5,
    en: 'Name 5 things you can see.',
    bn: 'দেখতে পাচ্ছেন এমন ৫টি জিনিসের নাম বলুন।',
  },
  {
    count: 4,
    en: 'Name 4 things you can feel.',
    bn: 'অনুভব করতে পারছেন এমন ৪টি জিনিসের নাম বলুন।',
  },
  {
    count: 3,
    en: 'Name 3 sounds you can hear.',
    bn: 'শুনতে পাচ্ছেন এমন ৩টি শব্দের নাম বলুন।',
  },
  {
    count: 2,
    en: 'Name 2 things you can smell.',
    bn: 'গন্ধ পাচ্ছেন এমন ২টি জিনিসের নাম বলুন।',
  },
  {
    count: 1,
    en: 'Name 1 thing you can taste.',
    bn: 'স্বাদ পাচ্ছেন এমন ১টি জিনিসের নাম বলুন।',
  },
];

type Screen = 'home' | 'breathe' | 'ground' | 'better';

function buzz() {
  // #197: opt-in only — gentleHaptic is a no-op unless the user
  // enabled "Gentle vibration" in Settings (default off); the
  // breathing-phase pattern is the same single 15ms pulse as before.
  gentleHaptic('breathingPhase');
}

export default function OneHandPanic({
  guest = false,
  onExit,
  onClose,
  onLogEpisode,
  onReachSomeone,
}: {
  guest?: boolean;
  /** Back to the full Calm space tools. */
  onExit: () => void;
  onClose: () => void;
  onLogEpisode?: () => void;
  onReachSomeone?: () => void;
}) {
  const { t, tr } = useLanguage();
  const announcePhases = useBreathingAnnounce();
  const [screen, setScreen] = useState<Screen>('home');
  const [side, setSide] = useState<OneHandSide>(readOneHandSide);
  const [phase, setPhase] = useState<'in' | 'out'>('in');
  const [phaseSecond, setPhaseSecond] = useState(1);
  const [cycles, setCycles] = useState(0);
  const [stepIdx, setStepIdx] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [screen]);

  // Calm 4–6 breathing starts the moment the screen opens: one tap
  // from the one-hand home is the whole flow, no pattern picker.
  useEffect(() => {
    if (screen !== 'breathe') return;
    const timer = window.setTimeout(
      () => {
        buzz();
        if (phase === 'out') setCycles((c) => c + 1);
        setPhase(phase === 'in' ? 'out' : 'in');
      },
      phase === 'in' ? 4000 : 6000,
    );
    return () => window.clearTimeout(timer);
  }, [screen, phase]);

  useEffect(() => {
    if (screen !== 'breathe') {
      setPhaseSecond(1);
      return;
    }
    setPhaseSecond(1);
    const maxCount = phase === 'in' ? 4 : 6;
    const tick = window.setInterval(() => {
      setPhaseSecond((s) => (s < maxCount ? s + 1 : s));
    }, 1000);
    return () => window.clearInterval(tick);
  }, [screen, phase]);

  const chooseSide = (next: OneHandSide) => {
    setSide(next);
    try {
      localStorage.setItem(ONE_HAND_STORAGE_KEY, next);
    } catch {
      /* preference just will not persist */
    }
  };

  const go = (next: Screen) => {
    buzz();
    if (next === 'breathe') {
      setPhase('in');
      setCycles(0);
    }
    if (next === 'ground') setStepIdx(0);
    setScreen(next);
  };

  // Thumb zone: primary actions sit at the bottom, pulled toward
  // the chosen hand so the thumb arc covers them.
  const thumbZone = (children: ReactNode) => (
    <div
      data-testid="one-hand-thumb-zone"
      data-side={side}
      className={`mt-auto flex w-[94%] flex-col gap-3 pb-[env(safe-area-inset-bottom)] sm:w-[68%] ${
        side === 'left' ? 'self-start' : 'self-end'
      }`}
    >
      {children}
    </div>
  );

  const big =
    'flex w-full items-center justify-center rounded-3xl border px-5 text-center font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-glow-300';
  const primary = `${big} min-h-[88px] border-glow-400/50 bg-glow-400/20 text-2xl text-glow-300 hover:bg-glow-400/30`;
  const secondary = `${big} min-h-[72px] border-night-700/70 bg-night-900/70 text-xl text-mist-50 hover:bg-night-850`;
  const quiet = `${big} min-h-14 border-night-700/60 text-lg text-mist-100 hover:bg-night-850`;

  const heading = (text: string) => (
    <h2
      ref={headingRef}
      tabIndex={-1}
      className="font-display text-4xl font-medium leading-tight text-mist-50 outline-none focus-visible:outline-none focus-visible:shadow-none"
    >
      {text}
    </h2>
  );

  const crisisRow = (
    <div className="grid grid-cols-2 gap-3">
      <a
        href="tel:999"
        aria-label={t('panic.call999')}
        className={`${big} min-h-14 border-rosesoft-300/60 bg-rosesoft-300/20 text-xl text-rosesoft-300 hover:bg-rosesoft-300/30`}
      >
        {tr('Call 999', '999-এ কল')}
      </a>
      <a
        href="tel:09612119911"
        aria-label={t('panic.callKaan')}
        className={`${big} min-h-14 border-night-700/70 bg-night-900/70 text-lg text-mist-50 hover:bg-night-850`}
      >
        {tr('Kaan Pete Roi', 'কান পেতে রই')}
      </a>
    </div>
  );

  return (
    <section
      aria-label={tr('One-hand mode', 'এক হাতের মোড')}
      className="flex min-h-[calc(100dvh-8.5rem)] flex-col"
    >
      {screen === 'home' && (
        <>
          {heading(tr('One thing at a time.', 'একবারে একটা কাজ।'))}
          <p className="mt-3 max-w-[36ch] text-lg leading-relaxed text-mist-300">
            {tr(
              'Big buttons, one thumb. Nothing here needs reading twice.',
              'বড় বোতাম, এক বুড়ো আঙুলেই চলবে। কিছুই দুবার পড়তে হবে না।',
            )}
          </p>
          <div
            role="group"
            aria-label={tr('Which hand?', 'কোন হাতে ধরেছেন?')}
            className="mt-6 grid grid-cols-2 gap-3"
          >
            {(
              [
                ['left', tr('Left hand', 'বাম হাত')],
                ['right', tr('Right hand', 'ডান হাত')],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={side === value}
                onClick={() => chooseSide(value)}
                className={`min-h-14 rounded-2xl border px-4 text-lg font-semibold ${
                  side === value
                    ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                    : 'border-night-700/70 text-mist-300 hover:text-mist-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {thumbZone(
            <>
              <button
                type="button"
                className={primary}
                onClick={() => go('breathe')}
              >
                {tr('Breathe with me', 'আমার সাথে শ্বাস নিন')}
              </button>
              <button
                type="button"
                className={secondary}
                onClick={() => go('ground')}
              >
                {tr('Ground me: 5-4-3-2-1', 'গ্রাউন্ডিং: ৫-৪-৩-২-১')}
              </button>
              {crisisRow}
              {onReachSomeone && (
                <button
                  type="button"
                  className={quiet}
                  onClick={onReachSomeone}
                >
                  {t('panic.reachSomeone')}
                </button>
              )}
              <button
                type="button"
                className={quiet}
                onClick={() => go('better')}
              >
                {tr("I'm feeling better", 'এখন একটু ভালো লাগছে')}
              </button>
              <button type="button" className={quiet} onClick={onExit}>
                {tr('All calm tools', 'সব শান্ত হওয়ার উপায়')}
              </button>
            </>,
          )}
        </>
      )}

      {screen === 'breathe' && (
        <>
          {heading(tr('Slow and easy.', 'ধীরে, সহজে।'))}
          <div className="flex flex-1 flex-col items-center justify-center py-8">
            <div
              aria-hidden="true"
              className="breathing-orb grid place-items-center rounded-full transition-[width,height] ease-in-out motion-reduce:transition-none"
              style={{
                width: phase === 'in' ? 184 : 124,
                height: phase === 'in' ? 184 : 124,
                transitionDuration: phase === 'in' ? '4s' : '6s',
              }}
            >
              <span
                data-testid="one-hand-breath-count"
                className="font-display text-5xl font-semibold tabular-nums text-mist-50"
              >
                {phaseSecond}
              </span>
            </div>
            <p
              aria-live={announcePhases ? 'polite' : undefined}
              aria-atomic={announcePhases ? true : undefined}
              className="mt-8 font-display text-4xl text-mist-50"
            >
              {phase === 'in'
                ? `${t('panic.breatheIn')}…`
                : `${t('panic.breatheOut')}…`}
            </p>
            <p className="mt-2 text-lg text-mist-300">
              {tr(
                cycles === 0
                  ? 'In for 4, out for 6. Nothing to force.'
                  : `${cycles} ${cycles === 1 ? 'breath' : 'breaths'} done. Stay as long as you like.`,
                cycles === 0
                  ? '৪ গুনে শ্বাস নিন, ৬ গুনে ছাড়ুন। জোর করবেন না।'
                  : `${cycles} বার শ্বাস হয়েছে। যতক্ষণ ইচ্ছা থাকুন।`,
              )}
            </p>
          </div>
          {thumbZone(
            <>
              {crisisRow}
              <button
                type="button"
                className={primary}
                onClick={() => go('better')}
              >
                {tr("I'm feeling better", 'এখন একটু ভালো লাগছে')}
              </button>
              <button
                type="button"
                className={secondary}
                onClick={() => go('home')}
              >
                {t('panic.stop')}
              </button>
            </>,
          )}
        </>
      )}

      {screen === 'ground' && (
        <>
          {heading(tr('Look around you.', 'চারপাশে তাকান।'))}
          <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
            <p
              aria-hidden="true"
              className="font-display text-8xl text-glow-300"
            >
              {GROUNDING[stepIdx].count}
            </p>
            <p
              aria-live="polite"
              className="mt-6 max-w-[30ch] text-2xl leading-relaxed text-mist-50"
            >
              {tr(GROUNDING[stepIdx].en, GROUNDING[stepIdx].bn)}
            </p>
            <p className="mt-4 text-lg text-mist-300">
              {tr(
                `Step ${stepIdx + 1} of ${GROUNDING.length}. No rush, nothing to tap but Next.`,
                `ধাপ ${stepIdx + 1} / ${GROUNDING.length}। তাড়া নেই, শুধু পরের বোতামটি টিপুন।`,
              )}
            </p>
          </div>
          {thumbZone(
            <>
              {crisisRow}
              <button
                type="button"
                className={primary}
                onClick={() => {
                  buzz();
                  if (stepIdx === GROUNDING.length - 1) go('better');
                  else setStepIdx(stepIdx + 1);
                }}
              >
                {stepIdx === GROUNDING.length - 1
                  ? t('panic.finish')
                  : t('panic.next')}
              </button>
              {stepIdx > 0 && (
                <button
                  type="button"
                  className={secondary}
                  onClick={() => setStepIdx(stepIdx - 1)}
                >
                  {t('panic.back')}
                </button>
              )}
              <button
                type="button"
                className={quiet}
                onClick={() => go('home')}
              >
                {t('panic.stop')}
              </button>
            </>,
          )}
        </>
      )}

      {screen === 'better' && (
        <>
          {heading(t('panic.wellDone'))}
          <p className="mt-3 max-w-[36ch] text-lg leading-relaxed text-mist-300">
            {t('panic.hereMoment')}{' '}
            {tr(
              'If worrying symptoms come back or you feel unsafe, call 999 first.',
              'উদ্বেগজনক লক্ষণ ফিরে এলে বা নিরাপদ না লাগলে প্রথমে 999-এ কল করুন।',
            )}
          </p>
          {thumbZone(
            <>
              {crisisRow}
              {!guest && onLogEpisode ? (
                <button
                  type="button"
                  className={primary}
                  onClick={onLogEpisode}
                >
                  {tr('Log what happened', 'কী হয়েছিল লিখে রাখুন')}
                </button>
              ) : (
                <button type="button" className={primary} onClick={onClose}>
                  {tr('Close calm space', 'শান্ত জায়গাটি বন্ধ করুন')}
                </button>
              )}
              <button
                type="button"
                className={secondary}
                onClick={() => go('home')}
              >
                {tr('Stay a little longer', 'আরেকটু থাকি')}
              </button>
              <button type="button" className={quiet} onClick={onExit}>
                {tr('All calm tools', 'সব শান্ত হওয়ার উপায়')}
              </button>
            </>,
          )}
        </>
      )}
    </section>
  );
}
