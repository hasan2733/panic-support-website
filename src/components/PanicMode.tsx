/**
 * Panic Mode — a calm, low-distraction full-screen overlay for difficult moments.
 * Includes breathing guide, interactive 5-4-3-2-1 grounding, calming games,
 * personal coping card, and direct 1-tap outreach to trusted relatives/friends.
 */
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { getUserDoc, setUserDoc } from '../lib/db';
import type { CopingCard } from '../types';
import CalmGames from './CalmGames';
import TimedGroundingExercise from './TimedGroundingExercise';
import { useModalDialog } from '../hooks/useModalDialog';
import { Card, Field, GhostButton, PrimaryButton } from './ui';
import {
  IconClose,
  IconGround,
  IconHeart,
  IconJournal,
  IconSpark,
  IconWave,
} from './icons';

const DEFAULT_CARD: CopingCard = {
  title: 'My coping card',
  steps:
    '1. This is panic, not danger. It will pass on its own.\n2. Slow my breathing: in 4, out 6 — easy and unforced.\n3. Name what I can see, hear and feel around me.\n4. Let the feelings be present without fighting them.\n5. Choose one small, safe next step.',
  updatedAt: 0,
};

const GROUNDING_STEPS = [
  { count: 5, sense: 'see', prompt: 'Tap 5 things you can see around you.' },
  { count: 4, sense: 'feel', prompt: 'Tap 4 things you can feel (clothes, chair, air, floor).' },
  { count: 3, sense: 'hear', prompt: 'Tap 3 sounds you can hear right now.' },
  { count: 2, sense: 'smell', prompt: 'Tap 2 things you can smell (or notice fresh air).' },
  { count: 1, sense: 'taste', prompt: 'Tap 1 thing you can taste (or sip water).' },
];

const BREATH_PATTERNS = [
  { id: 'calm', label: 'Calm 4–6', in: 4, hold: 0, out: 6, rest: 0 },
  { id: 'box', label: 'Box 4–4–4–4', in: 4, hold: 4, out: 4, rest: 4 },
  { id: 'relax', label: 'Relax 4–7–8', in: 4, hold: 7, out: 8, rest: 0 },
] as const;

type Phase = 'in' | 'hold' | 'out' | 'rest';
const PHASE_ORDER: readonly Phase[] = ['in', 'hold', 'out', 'rest'];

function BreathingGuide() {
  const [running, setRunning] = useState(false);
  const [patternId, setPatternId] = useState<'calm' | 'box' | 'relax'>('calm');
  const [phase, setPhase] = useState<Phase>('in');
  const [cycles, setCycles] = useState(0);
  const timer = useRef<number | null>(null);

  const pattern = BREATH_PATTERNS.find((p) => p.id === patternId) ?? BREATH_PATTERNS[0];

  const durationOf = (p: Phase): number =>
    p === 'in'
      ? pattern.in
      : p === 'hold'
        ? pattern.hold
        : p === 'out'
          ? pattern.out
          : pattern.rest;

  useEffect(() => {
    if (!running) return;
    const duration =
      phase === 'in'
        ? pattern.in
        : phase === 'hold'
          ? pattern.hold
          : phase === 'out'
            ? pattern.out
            : pattern.rest;
    const findNext = (p: Phase): Phase => {
      const start = PHASE_ORDER.indexOf(p);
      for (let step = 1; step <= PHASE_ORDER.length; step += 1) {
        const candidate = PHASE_ORDER[(start + step) % PHASE_ORDER.length];
        const d =
          candidate === 'in'
            ? pattern.in
            : candidate === 'hold'
              ? pattern.hold
              : candidate === 'out'
                ? pattern.out
                : pattern.rest;
        if (d > 0) return candidate;
      }
      return 'in';
    };

    timer.current = window.setTimeout(() => {
      setPhase((p) => {
        const next = findNext(p);
        if (next === 'in') setCycles((c) => c + 1);
        return next;
      });
    }, duration * 1000);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [running, phase, pattern]);

  const stop = () => {
    setRunning(false);
    setPhase('in');
    if (timer.current) window.clearTimeout(timer.current);
  };

  if (!running) {
    return (
      <div className="text-center">
        <p className="mb-4 text-sm leading-relaxed text-mist-500">
          Optional: choose a pattern and follow the circle. Nothing to force —
          skip this if breath focus bothers you.
        </p>
        <div className="mb-5 flex flex-wrap justify-center gap-2">
          {BREATH_PATTERNS.map((p) => (
            <button
              key={p.id}
              onClick={() => setPatternId(p.id)}
              aria-pressed={patternId === p.id}
              className={`min-h-11 rounded-full border px-4 py-2 text-sm font-medium ${
                patternId === p.id
                  ? 'border-glow-400 bg-glow-500/15 text-glow-300'
                  : 'border-white/10 text-mist-300 hover:border-glow-400/30 hover:bg-night-900/60'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <button
          onClick={() => {
            setCycles(0);
            setPhase('in');
            setRunning(true);
          }}
          className="min-h-11 rounded-full border border-glow-400/35 bg-glow-400/15 px-6 py-2.5 text-sm font-medium text-glow-300 hover:bg-glow-400/25"
        >
          Start breathing guide
        </button>
      </div>
    );
  }

  return (
    <div className="text-center">
      <div className="mb-1 flex h-48 items-center justify-center">
        <div className="relative grid place-items-center">
          <div
            className="absolute rounded-full bg-glow-400/10"
            style={{
              width: phase === 'in' || phase === 'hold' ? 176 : 116,
              height: phase === 'in' || phase === 'hold' ? 176 : 116,
              transition: `width ${durationOf(phase)}s ease-in-out, height ${durationOf(phase)}s ease-in-out`,
            }}
          />
          <div
            className="rounded-full border border-glow-300/50 bg-glow-400/20 shadow-[0_0_40px_rgba(125,206,180,0.25)]"
            style={{
              width: phase === 'in' || phase === 'hold' ? 140 : 86,
              height: phase === 'in' || phase === 'hold' ? 140 : 86,
              transition: `width ${durationOf(phase)}s ease-in-out, height ${durationOf(phase)}s ease-in-out`,
            }}
          />
        </div>
      </div>
      <p className="mb-1 font-display text-2xl text-mist-50">
        {phase === 'in'
          ? 'Breathe in'
          : phase === 'hold'
            ? 'Hold'
            : phase === 'out'
              ? 'Breathe out'
              : 'Rest'}
      </p>
      <p className="mb-4 text-xs text-mist-600">
        {patternId} · {pattern.in}s in
        {pattern.hold > 0 ? ` / ${pattern.hold}s hold` : ''} / {pattern.out}s out
        {pattern.rest > 0 ? ` / ${pattern.rest}s rest` : ''} · {cycles}{' '}
        {cycles === 1 ? 'breath' : 'breaths'} · easy, unforced
      </p>
      <button
        onClick={stop}
        className="min-h-11 rounded-full border border-white/10 px-6 py-2 text-sm text-mist-300 hover:bg-white/5"
      >
        Stop
      </button>
    </div>
  );
}

function GroundingWalkthrough() {
  const [stepIdx, setStepIdx] = useState(0);
  const [tapped, setTapped] = useState<number[]>([]);
  const [done, setDone] = useState(false);
  const step = GROUNDING_STEPS[stepIdx];

  const toggleItem = (n: number) => {
    setTapped((prev) =>
      prev.includes(n) ? prev.filter((x) => x !== n) : [...prev, n],
    );
  };

  const goNext = () => {
    setTapped([]);
    if (stepIdx === GROUNDING_STEPS.length - 1) setDone(true);
    else setStepIdx(stepIdx + 1);
  };

  if (done) {
    return (
      <div className="py-2 text-center">
        <p className="mb-1 font-display text-lg text-glow-300">Well done.</p>
        <p className="mb-3 text-sm leading-relaxed text-mist-500">
          You are here, in this moment. The feeling will pass.
        </p>
        <button
          className="text-sm text-glow-300"
          onClick={() => {
            setStepIdx(0);
            setTapped([]);
            setDone(false);
          }}
        >
          Do it again
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4 flex gap-1.5">
        {GROUNDING_STEPS.map((s, i) => (
          <div
            key={s.sense}
            className={`h-1.5 flex-1 rounded-full ${
              i <= stepIdx ? 'bg-glow-400' : 'bg-night-600'
            }`}
          />
        ))}
      </div>
      <p className="mb-1 font-medium leading-relaxed text-mist-100">
        {step.count} — {step.prompt}
      </p>
      <p className="mb-3 text-xs text-mist-600">
        Tap each circle as you notice one ({tapped.length}/{step.count}). No rush.
      </p>
      <div className="mb-4 flex flex-wrap gap-2">
        {Array.from({ length: step.count }, (_, idx) => idx + 1).map((n) => {
          const checked = tapped.includes(n);
          return (
            <button
              key={n}
              type="button"
              onClick={() => toggleItem(n)}
              aria-pressed={checked}
              className={`min-h-11 min-w-11 rounded-2xl border px-3 text-sm font-semibold transition-colors ${
                checked
                  ? 'border-glow-400 bg-glow-500/25 text-glow-300'
                  : 'border-night-700 bg-night-950/50 text-mist-500 hover:text-mist-100'
              }`}
            >
              {checked ? `✓ ${n}` : `${n}`}
            </button>
          );
        })}
      </div>
      <div className="flex gap-2">
        {stepIdx > 0 && (
          <GhostButton
            onClick={() => {
              setTapped([]);
              setStepIdx(stepIdx - 1);
            }}
          >
            Back
          </GhostButton>
        )}
        <PrimaryButton onClick={goNext}>
          {stepIdx === GROUNDING_STEPS.length - 1 ? 'Finish' : 'Next'}
        </PrimaryButton>
      </div>
    </div>
  );
}

export default function PanicMode({
  onClose,
  onLogEpisode,
  onReachSomeone,
  guest = false,
}: {
  onClose: () => void;
  onLogEpisode?: () => void;
  onReachSomeone?: () => void;
  /** Signed-out visitors get calming content only — nothing personal, nothing saved. */
  guest?: boolean;
}) {
  const { user } = useAuth();
  const [card, setCard] = useState<CopingCard>(DEFAULT_CARD);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [cardError, setCardError] = useState('');
  const [cardLoadFailed, setCardLoadFailed] = useState(false);
  const [savingCard, setSavingCard] = useState(false);
  const [focusTool, setFocusTool] = useState<'all' | 'breathe' | 'games' | 'ground'>('all');
  const [groundingMode, setGroundingMode] = useState<'pace' | 'timed'>('pace');
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  useModalDialog(dialogRef, onClose, closeButtonRef);

  useEffect(() => {
    if (!user) return;
    getUserDoc<CopingCard>(user.uid, 'copingCards', 'default')
      .then((c) => {
        if (c) setCard(c);
      })
      .catch(() => {
        setCardLoadFailed(true);
        setCardError(
          'Your saved coping card could not be loaded. Editing is paused so it is not overwritten — please reopen this space when your connection is back.',
        );
      });
  }, [user]);

  const saveCard = async () => {
    if (!user || savingCard) return;
    const next: CopingCard = {
      title: 'My coping card',
      steps: draft.trim() || DEFAULT_CARD.steps,
      updatedAt: Date.now(),
    };
    setSavingCard(true);
    setCardError('');
    try {
      await setUserDoc(user.uid, 'copingCards', 'default', next);
      setCard(next);
      setEditing(false);
    } catch {
      setCardError(
        'Your coping card could not be saved. Your draft is still here — please check your connection and try again.',
      );
    } finally {
      setSavingCard(false);
    }
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="panic-mode-title"
      tabIndex={-1}
      className="fixed inset-0 z-50 overflow-y-auto bg-night-950/95"
    >
      <div className="ambient" aria-hidden="true" />
      <div className="relative mx-auto max-w-4xl px-4 pt-6 pb-16 sm:px-6">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <p className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.2em] text-glow-400/80">
              You are here
            </p>
            <h1 id="panic-mode-title" className="font-display text-3xl font-medium text-mist-50">
              You are safe.
            </h1>
            <p className="mt-1.5 max-w-[44ch] text-sm leading-relaxed text-mist-500">
              This feeling is uncomfortable, not dangerous. It will pass on its own.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {onReachSomeone && !guest && (
              <button
                type="button"
                onClick={onReachSomeone}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-rosesoft-300/40 bg-rosesoft-300/15 px-3 text-xs font-semibold text-rosesoft-300 hover:bg-rosesoft-300/25"
              >
                <IconHeart className="h-3.5 w-3.5" />
                Reach someone
              </button>
            )}
            <button
              ref={closeButtonRef}
              onClick={onClose}
              aria-label="Close panic mode"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/10 text-mist-500 hover:text-mist-100"
            >
              <IconClose className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Quick Jump Filter Pills */}
        <div className="mb-5 flex flex-wrap gap-2">
          {(
            [
              { id: 'all', label: 'All calm tools' },
              { id: 'breathe', label: 'Breathing' },
              { id: 'games', label: 'Interactive games' },
              { id: 'ground', label: '5-4-3-2-1 Grounding' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFocusTool(tab.id)}
              aria-pressed={focusTool === tab.id}
              className={`min-h-10 rounded-full border px-3.5 text-xs font-semibold ${
                focusTool === tab.id
                  ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                  : 'border-night-700 text-mist-500 hover:text-mist-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          {(focusTool === 'all' || focusTool === 'breathe') && (
            <Card>
              <h2 className="mb-3 flex items-center gap-2 font-display text-lg text-mist-50">
                <IconWave className="h-4 w-4 text-glow-300" />
                Breathing guide
              </h2>
              <BreathingGuide />
            </Card>
          )}

          {(focusTool === 'all' || focusTool === 'ground') && (
            <Card>
              <h2 className="mb-3 flex items-center gap-2 font-display text-lg text-mist-50">
                <IconGround className="h-4 w-4 text-glow-300" />
                Grounding: 5-4-3-2-1
              </h2>
              <div className="mb-4 flex gap-2" role="group" aria-label="Grounding style">
                {(
                  [
                    ['pace', 'At your pace'],
                    ['timed', '60-second guided'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={groundingMode === id}
                    onClick={() => setGroundingMode(id)}
                    className={`min-h-11 rounded-full border px-4 py-2 text-sm font-medium ${
                      groundingMode === id
                        ? 'border-glow-400 bg-glow-500/15 text-glow-300'
                        : 'border-white/10 text-mist-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {groundingMode === 'pace' ? (
                <GroundingWalkthrough />
              ) : (
                <TimedGroundingExercise onClose={() => setGroundingMode('pace')} />
              )}
            </Card>
          )}

          {(focusTool === 'all' || focusTool === 'games') && (
            <div className="lg:col-span-2">
              <div className="mb-1 flex items-center gap-2 px-1 text-xs font-semibold uppercase tracking-wider text-glow-300">
                <IconSpark className="h-3.5 w-3.5" />
                Interactive calming games
              </div>
              <CalmGames />
            </div>
          )}

          {focusTool === 'all' && (
            <>
              <Card className="border-glow-400/20">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 font-display text-lg text-mist-50">
                    <IconJournal className="h-4 w-4 text-glow-300" />
                    My coping card
                  </h2>
                  {!guest && !cardLoadFailed && (
                    <button
                      className="text-xs text-glow-300"
                      onClick={() => {
                        setDraft(card.steps);
                        setEditing(!editing);
                      }}
                    >
                      {editing ? 'Cancel' : 'Edit'}
                    </button>
                  )}
                </div>
                {cardError && (
                  <p
                    role="alert"
                    className="mb-3 rounded-2xl border border-rosesoft-300/25 bg-rosesoft-300/10 px-3.5 py-2.5 text-sm text-rosesoft-300"
                  >
                    {cardError}
                  </p>
                )}
                {editing ? (
                  <>
                    <Field label="Write this when you are calm, read it when you need it.">
                      <textarea
                        rows={6}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                      />
                    </Field>
                    <PrimaryButton onClick={saveCard} disabled={savingCard}>
                      {savingCard ? 'Saving…' : 'Save coping card'}
                    </PrimaryButton>
                  </>
                ) : (
                  <p className="whitespace-pre-line text-sm leading-relaxed text-mist-300">
                    {card.steps}
                  </p>
                )}
              </Card>

              <Card>
                <h2 className="mb-2 flex items-center gap-2 font-display text-lg text-mist-50">
                  <IconHeart className="h-4 w-4 text-glow-300" />
                  Let it be there
                </h2>
                <p className="mb-4 text-sm leading-relaxed text-mist-300">
                  You do not have to fight this feeling or make it disappear. Try to
                  let it be present, like a wave passing through. Keep doing one
                  small, safe thing — sit, sip water, feel your feet on the floor.
                </p>
                {!guest && (
                  <div className="border-t border-night-700/70 pt-3">
                    <p className="mb-3 text-xs leading-relaxed text-mist-500">
                      When it passes, logging what happened builds evidence that you got
                      through it.
                    </p>
                    <PrimaryButton onClick={onLogEpisode}>Log this episode</PrimaryButton>
                  </div>
                )}
              </Card>
            </>
          )}
        </div>

        {guest && (
          <p className="mt-4 text-center text-xs leading-relaxed text-mist-600">
            Guest mode shows calming tools only — nothing is saved. Closing this space
            returns to the sign-in screen.
          </p>
        )}
      </div>
    </div>
  );
}
