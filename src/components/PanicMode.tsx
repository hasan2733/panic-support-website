/**
 * Panic Mode — a calm, low-distraction full-screen overlay for difficult moments.
 * Includes breathing guide, interactive 5-4-3-2-1 grounding, calming games,
 * personal coping card, and direct 1-tap outreach to trusted relatives/friends.
 */
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useAppearanceOptional } from '../context/AppearanceContext';
// lib/db (and the Firestore SDK behind it) is loaded lazily, only
// for a signed-in coping-card read/write (#374): a static import
// pulled the ~172 kB-gzip Firestore chunk into the precached
// offline shell, so every guest paid for it before Calm space could
// open offline. Guests never load it at all.
const loadDb = () => import('../lib/db');
import type { CopingCard } from '../types';
import CalmGames from './CalmGames';
import EmergencyContacts from './EmergencyContacts';
import OneHandPanic from './OneHandPanic';
import TimedGroundingExercise from './TimedGroundingExercise';
import WakeLockToggle from './WakeLockToggle';

// Optional post-exercise rating, lazy so the panic chunk stays
// within budget; it only loads after an exercise completes.
const PanicCopingCapture = lazy(() => import('./PanicCopingCapture'));
// Voice-first guidance (F10) + optional local tool feedback (F34):
// lazy so the panic chunk stays within budget.
const VoiceGuide = lazy(() => import('./VoiceGuide'));
const ToolFeedback = lazy(() => import('./ToolFeedback'));
import { useModalDialog } from '../hooks/useModalDialog';
import { useLanguage, type StringKey } from '../i18n/LanguageContext';
import { Card, CompanionEntryButton, DEFAULT_CARD_STEPS_BN, Field, GhostButton, PrimaryButton } from './ui';
import {
  CommunicationCard,
  NonBreathingPath,
  RecoveryPlanRunner,
} from './CalmSetup';
import CalmCard from './CalmCard';
const AdaptivePanic = lazy(() => import('./AdaptivePanic'));
import { useCalmSetup } from '../hooks/useCalmSetup';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { BREATH_PATTERNS } from '../lib/breathingPatterns';
import {
  clearCalmSession,
  isResumable,
  readCalmSession,
  saveCalmSession,
  type BreathPatternId,
  type CalmSessionCheckpoint,
  type CalmSessionTool,
} from '../lib/calmSession';
import { orderedCalmTools, type CalmToolId } from '../lib/calmSetup';
import { gentleHaptic } from '../lib/comfortPrefs';
import { useBreathingAnnounce } from '../hooks/useBreathingAnnounce';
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
    '1. This feels intense. Panic waves usually pass; if I have worrying physical symptoms or feel unsafe, I will call 999 or seek urgent care.\n2. Slow my breathing: in 4, out 6 — easy and unforced.\n3. Name what I can see, hear and feel around me.\n4. Let the feelings be present without fighting them.\n5. Choose one small, safe next step.',
  updatedAt: 0,
};

// Bangla rendering of the built-in default card above lives in ui.tsx
// (entry) to keep this precached chunk within budget.

const GROUNDING_STEPS: {
  count: number;
  sense: string;
  promptKey: StringKey;
}[] = [
  { count: 5, sense: 'see', promptKey: 'panic.promptSee' },
  { count: 4, sense: 'feel', promptKey: 'panic.promptFeel' },
  { count: 3, sense: 'hear', promptKey: 'panic.promptHear' },
  { count: 2, sense: 'smell', promptKey: 'panic.promptSmell' },
  { count: 1, sense: 'taste', promptKey: 'panic.promptTaste' },
];

// Presets live in lib/breathingPatterns.ts so phase-sum tests (#310)
// can import them without rendering Panic Mode.

type Phase = 'in' | 'hold' | 'out' | 'rest';
const PHASE_ORDER: readonly Phase[] = ['in', 'hold', 'out', 'rest'];

function BreathingGuide({
  onCalmFinished,
  initialPattern = 'calm',
  onPatternChange,
}: {
  /** Calm 4-6 pattern stopped after running at least 30 seconds. */
  onCalmFinished?: () => void;
  /** Resume checkpoint pattern (#375); reports changes back. */
  initialPattern?: BreathPatternId;
  onPatternChange?: (pattern: BreathPatternId) => void;
}) {
  const { t } = useLanguage();
  const announcePhases = useBreathingAnnounce();
  const [running, setRunning] = useState(false);
  const [patternId, setPatternIdState] =
    useState<BreathPatternId>(initialPattern);
  const setPatternId = (next: BreathPatternId) => {
    setPatternIdState(next);
    onPatternChange?.(next);
  };
  const [phase, setPhase] = useState<Phase>('in');
  const [phaseSecond, setPhaseSecond] = useState(1);
  const timer = useRef<number | null>(null);
  const startedAt = useRef<number | null>(null);

  const pattern =
    BREATH_PATTERNS.find((p) => p.id === patternId) ?? BREATH_PATTERNS[0];

  const durationOf = (p: Phase): number =>
    p === 'in'
      ? pattern.in
      : p === 'hold'
        ? pattern.hold
        : p === 'out'
          ? pattern.out
          : pattern.rest;

  // #197: one soft pulse per breathing phase, only if the user
  // enabled gentle vibration in Settings (default off).
  useEffect(() => {
    if (running) gentleHaptic('breathingPhase');
  }, [running, phase]);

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
        return next;
      });
    }, duration * 1000);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [running, phase, pattern]);

  useEffect(() => {
    if (!running) {
      setPhaseSecond(1);
      return;
    }
    setPhaseSecond(1);
    const maxCount = Math.max(1, Math.ceil(durationOf(phase)));
    const tick = window.setInterval(() => {
      setPhaseSecond((s) => (s < maxCount ? s + 1 : s));
    }, 1000);
    return () => window.clearInterval(tick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, phase, pattern]);

  const stop = () => {
    const ranMs =
      startedAt.current !== null ? Date.now() - startedAt.current : 0;
    startedAt.current = null;
    setRunning(false);
    setPhase('in');
    setPhaseSecond(1);
    if (timer.current) window.clearTimeout(timer.current);
    // Only the calm 4-6 pattern maps to the slow-breathing rating;
    // box / 4-7-8 never prompt (no honest id for them here).
    if (patternId === 'calm' && ranMs >= 30_000) onCalmFinished?.();
  };

  if (!running) {
    return (
      <div className="text-center">
        <p className="mb-4 text-sm leading-relaxed text-mist-500">
          {t('panic.breathingIntro')}
        </p>
        <div className="mb-5 flex flex-wrap justify-center gap-2">
          {BREATH_PATTERNS.map((p) => (
            <button
              key={p.id}
              onClick={() => setPatternId(p.id as BreathPatternId)}
              aria-pressed={patternId === p.id}
              className={`min-h-11 rounded-full border px-4 py-2 text-sm font-medium ${
                patternId === p.id
                  ? 'border-glow-400 bg-glow-500/15 text-glow-300'
                  : 'border-night-700/60 text-mist-300 hover:border-glow-400/30 hover:bg-night-900/60'
              }`}
            >
              {t(p.labelKey)}
            </button>
          ))}
        </div>
        <button
          onClick={() => {
            setPhase('in');
            startedAt.current = Date.now();
            setRunning(true);
          }}
          className="min-h-14 rounded-full border border-glow-400/35 bg-glow-400/15 px-8 text-base font-medium text-glow-300 hover:bg-glow-400/25"
        >
          {t('panic.startBreathing')}
        </button>
      </div>
    );
  }

  const expanded = phase === 'in' || phase === 'hold';

  return (
    <div className="text-center">
      {/* One calm scene: a large, slow orb and a single phase word.
          Pattern metadata stays hidden while breathing. */}
      <div className="mb-2 flex h-64 items-center justify-center sm:h-72">
        <div className="relative grid place-items-center">
          <div
            aria-hidden="true"
            className="breathing-halo absolute rounded-full"
            style={{
              width: expanded ? 264 : 176,
              height: expanded ? 264 : 176,
              transition: `width ${durationOf(phase)}s ease-in-out, height ${durationOf(phase)}s ease-in-out`,
            }}
          />
          <div
            aria-hidden="true"
            className="breathing-orb relative grid place-items-center rounded-full"
            style={{
              width: expanded ? 196 : 128,
              height: expanded ? 196 : 128,
              transition: `width ${durationOf(phase)}s ease-in-out, height ${durationOf(phase)}s ease-in-out`,
            }}
          >
            <span
              data-testid="breathing-count"
              className="font-display text-4xl font-semibold tabular-nums text-mist-50"
            >
              {phaseSecond}
            </span>
          </div>
        </div>
      </div>
      {/* #308: phase word is announced only when the user opted in
          (Settings, default off); polite so it never interrupts. */}
      <p
        aria-live={announcePhases ? 'polite' : undefined}
        aria-atomic={announcePhases ? true : undefined}
        className="mb-6 font-display text-3xl text-mist-50"
      >
        {phase === 'in'
          ? `${t('panic.breatheIn')}…`
          : phase === 'hold'
            ? t('panic.hold')
            : phase === 'out'
              ? `${t('panic.breatheOut')}…`
              : t('panic.rest')}
      </p>
      <button
        onClick={stop}
        className="min-h-14 rounded-full border border-night-700/70 px-10 text-base font-medium text-mist-100 hover:bg-night-850"
      >
        {t('panic.stop')}
      </button>
    </div>
  );
}

function GroundingWalkthrough({
  onFinished,
  initialStep = 0,
  onStepChange,
}: {
  onFinished?: () => void;
  /** Resume checkpoint step (#375), clamped to the walkthrough. */
  initialStep?: number;
  onStepChange?: (step: number) => void;
} = {}) {
  const { t } = useLanguage();
  const [stepIdx, setStepIdxState] = useState(
    Math.min(GROUNDING_STEPS.length - 1, Math.max(0, initialStep)),
  );
  const setStepIdx = (next: number) => {
    setStepIdxState(next);
    onStepChange?.(next);
  };
  const [tapped, setTapped] = useState<number[]>([]);
  const [done, setDone] = useState(false);
  const step = GROUNDING_STEPS[stepIdx];

  const toggleItem = (n: number) => {
    setTapped((prev) =>
      prev.includes(n) ? prev.filter((x) => x !== n) : [...prev, n],
    );
  };

  const goNext = () => {
    gentleHaptic('stepComplete');
    setTapped([]);
    if (stepIdx === GROUNDING_STEPS.length - 1) {
      setDone(true);
      // Finished: the checkpoint should reopen at the start, not
      // on the last step.
      onStepChange?.(0);
      onFinished?.();
    } else setStepIdx(stepIdx + 1);
  };

  if (done) {
    return (
      <div className="py-2 text-center">
        <p className="mb-1 font-display text-lg text-glow-300">
          {t('panic.wellDone')}
        </p>
        <p className="mb-3 text-sm leading-relaxed text-mist-500">
          {t('panic.hereMoment')}
        </p>
        <button
          className="text-sm text-glow-300"
          onClick={() => {
            setStepIdx(0);
            setTapped([]);
            setDone(false);
          }}
        >
          {t('panic.doAgain')}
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
        {step.count} — {t(step.promptKey)}
      </p>
      <p className="mb-3 text-xs text-mist-600">
        {t('panic.tapCircles', { done: tapped.length, total: step.count })}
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
            {t('panic.back')}
          </GhostButton>
        )}
        <PrimaryButton onClick={goNext}>
          {stepIdx === GROUNDING_STEPS.length - 1
            ? t('panic.finish')
            : t('panic.next')}
        </PrimaryButton>
      </div>
    </div>
  );
}

export default function PanicMode({
  onClose,
  onQuickExit,
  onLogEpisode,
  onReachSomeone,
  onCompanion,
  guest = false,
  allowPersonalCard = false,
}: {
  onClose: () => void;
  onQuickExit?: () => void;
  onLogEpisode?: () => void;
  onReachSomeone?: () => void;
  /**
   * Navigate to the AI companion (Joya/Joy) screen. Callback only:
   * PanicMode is precached for offline Calm space, so it must never
   * import companion code. Absent = entry hidden (feature flag off,
   * PIN-locked/guest-help renderings, auth still loading).
   */
  onCompanion?: () => void;
  /** Signed-out visitors get calming content only — nothing personal, nothing saved. */
  guest?: boolean;
  /**
   * Explicit opt-in from the normal signed-in app shell only. Defaults to
   * false so PIN-lock / verify-email / guest renderings can never load or
   * show the signed-in user's personal coping card (privacy P0-2), even
   * though a `user` object exists in those contexts.
   */
  allowPersonalCard?: boolean;
}) {
  const { user } = useAuth();
  const { t, tr } = useLanguage();
  const [card, setCard] = useState<CopingCard>(DEFAULT_CARD);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [cardError, setCardError] = useState<{ en: string; bn: string } | null>(
    null,
  );
  const [cardLoadFailed, setCardLoadFailed] = useState(false);
  const [savingCard, setSavingCard] = useState(false);
  // Personal coping card only for an authenticated, non-guest user in
  // the normal app context. `guest` always wins over the opt-in.
  const canUsePersonalCard = !guest && allowPersonalCard && Boolean(user);
  // Local personal data (calm plan / card message / sensory profile,
  // saved contacts, helped ratings): a true guest (no account)
  // may use their own guest-scope data, and the normal signed-in
  // shell may use the account's. A guest rendering while an account
  // exists — PIN-locked, verify-email, auth still loading, or the
  // /?panic=1 deep link — must never read the account's data, or
  // whoever holds the locked phone could read the owner's plan,
  // card message and contacts without unlocking.
  const canUseLocalPersonalData = !user || canUsePersonalCard;
  const [setup, updateSetup, calmSetupPending] =
    useCalmSetup(canUseLocalPersonalData);
  const online = useOnlineStatus();
  const { lowStimulation } = useAppearanceOptional();
  const [focusTool, setFocusTool] = useState<CalmSessionTool>(
    canUseLocalPersonalData && setup.preferNonBreathing ? 'non-breathe' : 'all',
  );
  const [groundingMode, setGroundingMode] = useState<'pace' | 'timed'>('pace');
  // Step/pattern checkpoint values live in refs, not state: a
  // grounding tap must not re-render the whole calm space just to
  // update sessionStorage. The tools keep their own step state and
  // report changes here; remounts (tab switch, Resume) seed from
  // the refs.
  const groundingStepRef = useRef(0);
  const planStepRef = useRef<number | null>(null);
  const breathPatternRef = useRef<BreathPatternId>('calm');
  const [resumeMountKey, setResumeMountKey] = useState(0);
  // Resume checkpoint owner (#375): the guest scope, or the signed-in
  // account in the normal shell. PIN-lock / verify-email / guest
  // renderings with an account present get no owner, so they never
  // read, offer, write, or clear the owner's checkpoint.
  const sessionOwner = canUsePersonalCard && user ? user.uid : !user ? 'guest' : null;
  const [pendingResume, setPendingResume] =
    useState<CalmSessionCheckpoint | null>(() => {
      if (!sessionOwner) return null;
      const checkpoint = readCalmSession(sessionOwner);
      return checkpoint && isResumable(checkpoint) ? checkpoint : null;
    });
  const pendingResumeRef = useRef(pendingResume);
  pendingResumeRef.current = pendingResume;
  // Keep the checkpoint current while this space is open. Only
  // tool + step are stored (lib/calmSession); nothing is uploaded,
  // guest included. While the resume offer is unanswered, do not
  // overwrite the interrupted session with the fresh default state.
  const writeCheckpoint = (
    tool: CalmSessionTool = focusTool,
    mode: 'pace' | 'timed' = groundingMode,
  ) => {
    if (!sessionOwner || pendingResumeRef.current) return;
    const step =
      tool === 'ground'
        ? groundingStepRef.current
        : tool === 'plan' || tool === 'all'
          ? (planStepRef.current ?? 0)
          : 0;
    if (tool === 'all' && step === 0) {
      clearCalmSession();
      return;
    }
    saveCalmSession({
      owner: sessionOwner,
      tool,
      step,
      groundingMode: mode,
      breathPattern: breathPatternRef.current,
    });
  };
  useEffect(() => {
    writeCheckpoint();
    // writeCheckpoint reads refs + the two state values below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionOwner, pendingResume, focusTool, groundingMode]);
  const resumeSession = () => {
    if (!pendingResume) return;
    breathPatternRef.current = pendingResume.breathPattern;
    if (pendingResume.tool === 'ground')
      groundingStepRef.current = pendingResume.step;
    if (pendingResume.tool === 'plan' || pendingResume.tool === 'all')
      planStepRef.current =
        pendingResume.step > 0 ? pendingResume.step : null;
    setFocusTool(pendingResume.tool);
    setGroundingMode(pendingResume.groundingMode);
    setResumeMountKey((k) => k + 1);
    setPendingResume(null);
  };
  const startFresh = () => {
    clearCalmSession();
    groundingStepRef.current = 0;
    planStepRef.current = null;
    breathPatternRef.current = 'calm';
    setFocusTool('all');
    setGroundingMode('pace');
    setResumeMountKey((k) => k + 1);
    setPendingResume(null);
  };
  // An explicit close ends the session discreetly: unmounting
  // clears the checkpoint. A refresh, phone call, or tab switch
  // does not run this cleanup, so an interrupted session can still
  // offer Resume when the space reopens. Locked renderings (no
  // owner) never clear the owner's checkpoint.
  useEffect(() => {
    if (!sessionOwner) return;
    return () => clearCalmSession();
    // Owner is fixed for a mount; a scope change remounts the space.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const discardResume = () => {
    // Dismiss the offer and forget the checkpoint, staying exactly
    // where the user already is (unlike Start fresh, which resets).
    clearCalmSession();
    setPendingResume(null);
  };
  // F32: private on-device open count for the focused calm tool.
  // Never while PIN-locked/verify-email: that would write into the
  // account scope from a locked phone.
  useEffect(() => {
    if (!canUseLocalPersonalData) return;
    const tool =
      focusTool === 'breathe'
        ? 'breathing'
        : focusTool === 'ground'
          ? 'grounding'
          : focusTool === 'games'
            ? 'games'
            : null;
    if (tool) {
      void import('../lib/feedback').then((m) => m.recordToolUse(tool));
    }
  }, [focusTool, canUseLocalPersonalData]);
  const [oneHand, setOneHand] = useState(false);
  // One opt-in "Keep screen on" switch for the whole calm space
  // (#507): off by default, held only while Panic Mode is open, so
  // breathing, grounding, the plan runner and games are covered
  // without stacking a switch inside every tool. State lives here
  // so it survives switching to/from one-hand mode.
  const [keepScreenOn, setKeepScreenOn] = useState(false);
  // Encrypted calm setup hydrates async after a reload: once it
  // lands, honour a saved non-breathing preference for the initial
  // tab (only the initial choice — never override a tab the user
  // picked themselves while waiting).
  const calmPreferenceAppliedRef = useRef(false);
  useEffect(() => {
    if (calmSetupPending || calmPreferenceAppliedRef.current || pendingResume)
      return;
    calmPreferenceAppliedRef.current = true;
    if (
      canUseLocalPersonalData &&
      setup.preferNonBreathing &&
      !pendingResume
    ) {
      setFocusTool((current) => (current === 'all' ? 'non-breathe' : current));
    }
  }, [
    calmSetupPending,
    canUseLocalPersonalData,
    setup.preferNonBreathing,
    pendingResume,
  ]);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  useModalDialog(dialogRef, onClose, closeButtonRef);
  useEffect(() => {
    if (oneHand) dialogRef.current?.scrollTo?.({ top: 0 });
  }, [oneHand]);

  // Optional post-exercise coping rating. Privacy gate: a true
  // guest (no user) may save to the guest scope; a signed-in user
  // only in the normal opted-in shell. PIN-lock / verify-email /
  // guest renderings with a user present hide capture entirely and
  // never touch the store. Scope is derived here, never from
  // getActiveDataScope().
  const copingScope = canUsePersonalCard && user ? user.uid : null;
  // One prompt per technique id per mount: Save or "Not now" both
  // settle it, and a repeat completion never re-prompts.
  const promptedTechniques = useRef<Set<string>>(new Set());
  const [pendingCapture, setPendingCapture] = useState<
    'grounding-54321' | 'slow-breathing' | null
  >(null);
  const requestCapture = (id: 'grounding-54321' | 'slow-breathing') => {
    if (!canUseLocalPersonalData) return;
    if (promptedTechniques.current.has(id)) return;
    setPendingCapture((current) => current ?? id);
  };
  const captureDone = (id: 'grounding-54321' | 'slow-breathing') => {
    promptedTechniques.current.add(id);
    setPendingCapture(null);
  };
  const renderCapture = (id: 'grounding-54321' | 'slow-breathing') =>
    canUseLocalPersonalData && pendingCapture === id ? (
      <Suspense fallback={null}>
        <PanicCopingCapture
          scope={copingScope}
          techniqueId={id}
          onDone={() => captureDone(id)}
        />
      </Suspense>
    ) : null;

  useEffect(() => {
    // Never keep a previous context's card in state: reset to the default
    // whenever personal access is off or the account changes.
    setCard(DEFAULT_CARD);
    setEditing(false);
    setDraft('');
    setCardError(null);
    setCardLoadFailed(false);
    if (!canUsePersonalCard || !user) return;
    let cancelled = false;
    loadDb()
      .then(({ getUserDoc }) =>
        getUserDoc<CopingCard>(user.uid, 'copingCards', 'default'),
      )
      .then((c) => {
        if (!cancelled && c) setCard(c);
      })
      .catch(() => {
        if (cancelled) return;
        setCardLoadFailed(true);
        setCardError({
          en: 'Your saved coping card could not be loaded. Editing is paused so it is not overwritten — please reopen this space when your connection is back.',
          bn: 'আপনার সংরক্ষিত সামলে ওঠার কার্ড লোড করা যায়নি। যাতে তা মুছে না যায়, সম্পাদনা বন্ধ রাখা হয়েছে — সংযোগ ফিরে এলে এই জায়গাটি আবার খুলুন।',
        });
      });
    return () => {
      cancelled = true;
    };
  }, [canUsePersonalCard, user]);

  // Rendered card is derived, not just state: even if state somehow held a
  // personal card, a guest / non-opted-in rendering shows only the default.
  const visibleCard = canUsePersonalCard ? card : DEFAULT_CARD;
  // Only the built-in default steps are translated; anything the user
  // saved themselves is shown exactly as written.
  const visibleSteps =
    visibleCard.steps === DEFAULT_CARD.steps
      ? tr(DEFAULT_CARD.steps, DEFAULT_CARD_STEPS_BN)
      : visibleCard.steps;

  const saveCard = async () => {
    if (!canUsePersonalCard || !user || savingCard) return;
    const next: CopingCard = {
      title: 'My coping card',
      steps: draft.trim() || DEFAULT_CARD.steps,
      updatedAt: Date.now(),
    };
    setSavingCard(true);
    setCardError(null);
    try {
      const { setUserDoc } = await loadDb();
      await setUserDoc(user.uid, 'copingCards', 'default', next);
      setCard(next);
      setEditing(false);
    } catch {
      setCardError({
        en: 'Your coping card could not be saved. Your draft is still here — please check your connection and try again.',
        bn: 'আপনার সামলে ওঠার কার্ড সংরক্ষণ করা যায়নি। আপনার লেখাটি এখানেই আছে — সংযোগ দেখে আবার চেষ্টা করুন।',
      });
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
      className={`fixed inset-0 z-50 overflow-y-auto bg-night-950/95 ${setup.sensory.largeText ? 'sensory-large-text' : ''} ${setup.sensory.highContrast ? 'sensory-high-contrast' : ''} ${setup.sensory.reduceMotion ? 'sensory-reduce-motion' : ''}`}
    >
      {!lowStimulation && <div className="ambient" aria-hidden="true" />}
      <div
        className={`relative mx-auto px-4 pt-6 pb-16 sm:px-6 ${
          lowStimulation
            ? 'max-w-2xl'
            : 'max-w-4xl lg:max-w-5xl xl:max-w-6xl 2xl:max-w-7xl'
        }`}
      >
        {/* Title and close button always share the top row on phones so
            a long Reach someone label (especially in Bangla) cannot
            crush the heading into a narrow column and push Call 999 /
            Kaan Pete Roi below the fold. */}
        <div className="mb-5">
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 sm:flex-nowrap sm:gap-4">
            <div className="min-w-0 flex-1">
              {!setup.discreet && !oneHand && (
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.2em] text-glow-300">
                  {t('panic.youAreHere')}
                </p>
              )}
              <h1
                id="panic-mode-title"
                className="font-display text-3xl font-medium text-mist-50"
              >
                {setup.discreet
                  ? tr('A quiet moment.', 'একটি নিরিবিলি মুহূর্ত।')
                  : t('panic.youAreSafe')}
              </h1>
            </div>
            {((onReachSomeone && !oneHand) || (setup.discreet && onQuickExit)) && (
              <div className="order-3 flex w-full flex-wrap items-center gap-2 sm:order-none sm:w-auto sm:shrink-0">
                {onReachSomeone && (
                  <button
                    type="button"
                    onClick={onReachSomeone}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-rosesoft-300/40 bg-rosesoft-300/15 px-3.5 text-sm font-semibold text-rosesoft-300 hover:bg-rosesoft-300/25"
                  >
                    <IconHeart className="h-3.5 w-3.5" />
                    {t('panic.reachSomeone')}
                  </button>
                )}
                {setup.discreet && onQuickExit && (
                  <button
                    type="button"
                    onClick={onQuickExit}
                    className="inline-flex min-h-11 items-center rounded-full border border-night-700/60 px-3 text-xs font-semibold text-mist-300 hover:text-mist-100"
                  >
                    {tr('Quick exit', 'দ্রুত বেরিয়ে যান')}
                  </button>
                )}
              </div>
            )}
            <button
              ref={closeButtonRef}
              onClick={onClose}
              aria-label={t('panic.close')}
              className="order-2 grid h-11 w-11 shrink-0 place-items-center rounded-full border border-night-700/60 text-mist-500 hover:text-mist-100 sm:order-none"
            >
              <IconClose className="h-4 w-4" />
            </button>
          </div>
          {!setup.sensory.minimalWords && !oneHand && (
            <p className="mt-2 max-w-[44ch] text-sm leading-relaxed text-mist-500">
              {t('panic.feelingPass')}
            </p>
          )}
        </div>

        {!online && (
          <p
            role="status"
            className="mb-5 rounded-2xl border border-glow-400/30 bg-night-900/80 px-4 py-3 text-sm leading-relaxed text-mist-300"
          >
            {tr(
              canUseLocalPersonalData
                ? 'You are offline. Breathing, grounding, games, helplines and contacts saved on this device still work here — no sign-in or AI needed. Syncing waits until you are back online.'
                : 'You are offline. Breathing, grounding, games and helplines still work here — no sign-in or AI needed. Syncing waits until you are back online.',
              canUseLocalPersonalData
                ? 'আপনি অফলাইনে আছেন। শ্বাস-প্রশ্বাস, গ্রাউন্ডিং, গেম, হেল্পলাইন ও এই ডিভাইসে সংরক্ষিত যোগাযোগ এখানেই চলবে — সাইন-ইন বা AI লাগবে না। অনলাইনে ফিরলে সিঙ্ক হবে।'
                : 'আপনি অফলাইনে আছেন। শ্বাস-প্রশ্বাস, গ্রাউন্ডিং, গেম ও হেল্পলাইন এখানেই চলবে — সাইন-ইন বা AI লাগবে না। অনলাইনে ফিরলে সিঙ্ক হবে।',
            )}
          </p>
        )}

        {oneHand ? (
          <>
            <OneHandPanic
              guest={guest}
              onExit={() => setOneHand(false)}
              onClose={onClose}
              onLogEpisode={onLogEpisode}
              onReachSomeone={onReachSomeone}
            />
            <WakeLockToggle
              className="mt-5 rounded-3xl border border-night-700/60 bg-night-900/60 px-4 py-3"
              sessionActive
              keepOn={keepScreenOn}
              onKeepOnChange={setKeepScreenOn}
            />
          </>
        ) : (
          <>
        {/* One-tap crisis numbers for everyone, guest or signed in —
            a signed-in user in panic should not have to tap through
            the Reach modal to find 999. */}
        <section
          aria-label={t('panic.reachOutTitle')}
          className="mb-5 rounded-3xl border border-rosesoft-300/35 bg-rosesoft-300/10 px-4 py-3.5"
        >
          <h2 className="font-display text-base font-medium text-mist-50">
            {t('panic.reachOutTitle')}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-mist-300">
            {guest ? t('panic.reachOutBody') : t('panic.reachOutBodySignedIn')}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href="tel:999"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-rosesoft-300/50 bg-rosesoft-300/20 px-4 text-sm font-semibold text-rosesoft-300 hover:bg-rosesoft-300/30"
            >
              <IconHeart className="h-4 w-4 shrink-0" />
              {t('panic.call999')}
            </a>
            <a
              href="tel:09612119911"
              className="inline-flex min-h-11 items-start gap-2 rounded-2xl border border-night-700/70 px-4 py-2.5 text-left text-sm font-semibold leading-snug text-mist-100 hover:bg-night-850"
            >
              <IconHeart className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t('panic.callKaan')}</span>
            </a>
            {onReachSomeone && (
              <button
                type="button"
                onClick={onReachSomeone}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-night-700/70 px-4 text-sm font-semibold text-mist-100 hover:bg-night-850"
              >
                {t('panic.reachSomeone')}
              </button>
            )}
          </div>
        </section>

        {pendingResume && (
          <section
            aria-label={tr(
              'Resume your calm session',
              'আপনার শান্ত সেশন চালিয়ে যান',
            )}
            className="mb-5 rounded-3xl border border-glow-400/30 bg-glow-500/10 px-4 py-3.5"
          >
            <p className="text-sm leading-relaxed text-mist-100">
              {tr(
                'You were in the middle of a calm exercise. You can pick up where you left off, or start fresh — either is fine. This was kept only in this tab on this device.',
                'আপনি একটি শান্ত অনুশীলনের মাঝখানে ছিলেন। যেখানে ছিলেন সেখান থেকে চালিয়ে যেতে পারেন, অথবা নতুন করে শুরু করতে পারেন — দুটোই ঠিক আছে। এটি শুধু এই ডিভাইসের এই ট্যাবেই রাখা ছিল।',
              )}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={resumeSession}
                className="min-h-11 rounded-full bg-glow-400 px-5 text-sm font-semibold text-on-accent hover:bg-glow-300"
              >
                {tr('Resume', 'চালিয়ে যান')}
              </button>
              <button
                type="button"
                onClick={startFresh}
                className="min-h-11 rounded-full border border-night-700/70 px-5 text-sm font-medium text-mist-100 hover:bg-night-850"
              >
                {tr('Start fresh', 'নতুন করে শুরু করুন')}
              </button>
              <button
                type="button"
                onClick={discardResume}
                className="min-h-11 rounded-full px-4 text-sm font-medium text-mist-500 hover:text-mist-100"
              >
                {tr('Discard', 'বাদ দিন')}
              </button>
            </div>
          </section>
        )}

        <WakeLockToggle
          className="mb-5 rounded-3xl border border-night-700/60 bg-night-900/60 px-4 py-3"
          sessionActive
          keepOn={keepScreenOn}
          onKeepOnChange={setKeepScreenOn}
        />

        <button
          type="button"
          onClick={() => setOneHand(true)}
          className="mb-5 flex min-h-16 w-full items-center justify-center rounded-3xl border border-glow-400/50 bg-glow-400/15 px-5 text-center text-lg font-semibold text-glow-300 hover:bg-glow-400/25"
        >
          {tr(
            'One-hand mode — big buttons, one thumb',
            'এক হাতের মোড — বড় বোতাম, এক বুড়ো আঙুলেই চলবে',
          )}
        </button>

        {/* Companion entry: below the 999/Kaan numbers, never above
            them. Navigates away via callback; no companion code is
            imported here, so the precached chunk stays light. Hidden
            in discreet mode, like the other named content. */}
        {onCompanion && !setup.discreet && !lowStimulation && (
          <CompanionEntryButton onClick={onCompanion} />
        )}

        {/* Quick Jump Filter Pills */}
        <div className="mb-5 flex flex-wrap gap-2">
          {(
            [
              { id: 'all', label: t('panic.tabAll') },
              { id: 'for-me', label: tr('For me now', 'এখন আমার জন্য') },
              // The user's own tool order/tags (#375): helpful and
              // ordered tools first, not-preferred last but reachable.
              ...orderedCalmTools(setup).map((id) => ({
                id,
                label: (
                  {
                    plan: tr('My plan', 'আমার পরিকল্পনা'),
                    card: tr('My Calm Card', 'আমার শান্ত কার্ড'),
                    breathe: t('panic.tabBreathing'),
                    'non-breathe': tr('Without breathing', 'শ্বাস ছাড়া'),
                    games: t('panic.tabGames'),
                    ground: t('panic.tabGrounding'),
                    contacts: tr('Contacts', 'যোগাযোগ'),
                  } as Record<CalmToolId, string>
                )[id],
              })),
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFocusTool(tab.id)}
              aria-pressed={focusTool === tab.id}
              className={`min-h-11 rounded-full border px-3.5 text-xs font-semibold ${
                focusTool === tab.id
                  ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                  : 'border-night-700 text-mist-500 hover:text-mist-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className={`grid gap-4 ${lowStimulation ? '' : 'lg:grid-cols-2'}`}>
          {focusTool === 'all' && !lowStimulation && (
            /* Collapsed entry point only: keep My plan / breathing /
               grounding and Contacts accessible near the top of All. */
            <Card className="border-glow-400/25 lg:col-span-2">
              <h2 className="mb-2 flex items-center gap-2 font-display text-lg text-mist-50">
                <IconSpark className="h-4 w-4 text-glow-300" />
                {tr('For me now', 'এখন আমার জন্য')}
              </h2>
              <p className="mb-3 text-sm leading-relaxed text-mist-300">
                {tr(
                  'Not sure where to start? Answer a few taps and get suggestions ranked for this moment.',
                  'কোথা থেকে শুরু করবেন বুঝতে পারছেন না? কয়েকটি ট্যাপে এই মুহূর্তের জন্য সাজানো পরামর্শ পান।',
                )}
              </p>
              <PrimaryButton onClick={() => setFocusTool('for-me')}>
                {tr('Choose for me', 'আমার জন্য বেছে দিন')}
              </PrimaryButton>
            </Card>
          )}

          {focusTool === 'all' &&
            !lowStimulation &&
            !setup.toolPrefs.notPreferred.includes('contacts') && (
            <Card className="lg:col-span-2">
              <h2 className="mb-2 flex items-center gap-2 font-display text-lg text-mist-50">
                <IconHeart className="h-4 w-4 text-glow-300" />
                {canUseLocalPersonalData
                  ? tr('Emergency contacts & helplines', 'জরুরি যোগাযোগ ও হেল্পলাইন')
                  : tr('Verified helplines', 'যাচাই করা হেল্পলাইন')}
              </h2>
              <p className="mb-3 text-sm leading-relaxed text-mist-300">
                {canUseLocalPersonalData
                  ? tr(
                      'In immediate danger, call 999 first. Open your saved contacts and verified helplines.',
                      'বিপদে প্রথমে 999-এ কল করুন। সংরক্ষিত যোগাযোগ ও যাচাই করা হেল্পলাইন খুলুন।',
                    )
                  : tr(
                      'In immediate danger, call 999 first. Open verified Bangladesh helplines.',
                      'বিপদে প্রথমে 999-এ কল করুন। বাংলাদেশের যাচাই করা হেল্পলাইন খুলুন।',
                    )}
              </p>
              <button
                type="button"
                onClick={() => setFocusTool('contacts')}
                className="inline-flex min-h-11 items-center rounded-full border border-glow-400/40 bg-glow-500/15 px-4 text-sm font-semibold text-glow-300 hover:bg-glow-500/25"
              >
                {canUseLocalPersonalData
                  ? tr('Open contacts & helplines', 'যোগাযোগ ও হেল্পলাইন খুলুন')
                  : tr('Open helplines', 'হেল্পলাইন খুলুন')}
              </button>
            </Card>
          )}

          {focusTool === 'contacts' && (
            <Card className="lg:col-span-2">
              <h2 className="mb-3 flex items-center gap-2 font-display text-lg text-mist-50">
                <IconHeart className="h-4 w-4 text-glow-300" />
                {canUseLocalPersonalData
                  ? tr('Emergency contacts & helplines', 'জরুরি যোগাযোগ ও হেল্পলাইন')
                  : tr('Verified helplines', 'যাচাই করা হেল্পলাইন')}
              </h2>
              <EmergencyContacts
                compact
                showSafetyRules={false}
                hidePersonalContacts={!canUseLocalPersonalData}
              />
            </Card>
          )}

          {focusTool === 'for-me' && (
            <Card className="border-glow-400/25 lg:col-span-2">
              <h2 className="mb-3 flex items-center gap-2 font-display text-lg text-mist-50">
                <IconSpark className="h-4 w-4 text-glow-300" />
                {tr('For me now', 'এখন আমার জন্য')}
              </h2>
              <Suspense fallback={null}>
                <AdaptivePanic
                  preferNonBreathing={setup.preferNonBreathing}
                  canUsePersonalData={canUseLocalPersonalData}
                  scope={canUsePersonalCard && user ? user.uid : null}
                  onOpenTool={(tool) => setFocusTool(tool)}
                  hideMobileTopEmergency
                  suppressedFeedbackIds={promptedTechniques.current}
                  onFeedbackGiven={(id) =>
                    promptedTechniques.current.add(id)
                  }
                />
              </Suspense>
            </Card>
          )}

          {((focusTool === 'all' &&
            !setup.toolPrefs.notPreferred.includes('plan')) ||
            focusTool === 'plan') && (
            <Card className="border-glow-400/25">
              <h2 className="mb-3 flex items-center gap-2 font-display text-lg text-mist-50">
                <IconHeart className="h-4 w-4 text-glow-300" />
                {tr('My calm plan', 'আমার শান্ত পরিকল্পনা')}
              </h2>
              <RecoveryPlanRunner
                key={`plan-${resumeMountKey}`}
                setup={setup}
                onReachSomeone={onReachSomeone}
                showWakeLockToggle={false}
                initialIndex={planStepRef.current}
                onIndexChange={(index) => {
                  planStepRef.current = index;
                  writeCheckpoint();
                }}
              />
            </Card>
          )}

          {((focusTool === 'all' &&
            !setup.toolPrefs.notPreferred.includes('card')) ||
            focusTool === 'card') && (
            <Card className={focusTool === 'card' ? 'lg:col-span-2' : ''}>
              <h2 className="mb-3 flex items-center gap-2 font-display text-lg text-mist-50">
                <IconJournal className="h-4 w-4 text-glow-300" />
                {focusTool === 'card'
                  ? tr('My Calm Card', 'আমার শান্ত কার্ড')
                  : tr('Show my card', 'আমার কার্ড দেখান')}
              </h2>
              {focusTool === 'card' && (
                <div className="mb-5">
                  <CalmCard
                    setup={setup}
                    onSave={updateSetup}
                    editable={canUseLocalPersonalData}
                    pending={calmSetupPending}
                    onEmergency={onReachSomeone}
                    trustedScope={copingScope}
                  />
                </div>
              )}
              <CommunicationCard setup={setup} />
            </Card>
          )}

          {((focusTool === 'all' &&
            !setup.toolPrefs.notPreferred.includes('non-breathe')) ||
            focusTool === 'non-breathe') && (
            <Card>
              <h2 className="mb-3 flex items-center gap-2 font-display text-lg text-mist-50">
                <IconGround className="h-4 w-4 text-glow-300" />
                {tr('Without breathing focus', 'শ্বাসে মন না দিয়ে')}
              </h2>
              <NonBreathingPath />
            </Card>
          )}

          {((focusTool === 'all' &&
            !setup.showBreathingLess &&
            !setup.preferNonBreathing &&
            !setup.toolPrefs.notPreferred.includes('breathe')) ||
            focusTool === 'breathe') && (
            <Card>
              <h2 className="mb-3 flex items-center gap-2 font-display text-lg text-mist-50">
                <IconWave className="h-4 w-4 text-glow-300" />
                {t('panic.breathingGuide')}
              </h2>
              <p className="mb-3 text-sm leading-relaxed text-mist-300">
                {tr(
                  'Sit or lie somewhere safe; never do this while driving. Stop if you feel pain, dizziness, chest pain, trouble breathing, or faintness — worrying symptoms mean call 999 first or seek urgent care.',
                  'নিরাপদ জায়গায় বসুন বা শুয়ে পড়ুন; গাড়ি চালানোর সময় কখনো করবেন না। ব্যথা, মাথা ঘোরা, বুকে ব্যথা, শ্বাসকষ্ট বা অজ্ঞান ভাব হলে থামুন — উদ্বেগজনক লক্ষণ থাকলে প্রথমে 999-এ কল করুন বা জরুরি চিকিৎসা নিন।',
                )}
              </p>
              <BreathingGuide
                key={`breathe-${resumeMountKey}`}
                initialPattern={breathPatternRef.current}
                onPatternChange={(pattern) => {
                  breathPatternRef.current = pattern;
                  writeCheckpoint();
                }}
                onCalmFinished={() => requestCapture('slow-breathing')}
              />
              {renderCapture('slow-breathing')}
            </Card>
          )}

          {((focusTool === 'all' &&
            !setup.toolPrefs.notPreferred.includes('ground')) ||
            focusTool === 'ground') && (
            <Card>
              <h2 className="mb-3 flex items-center gap-2 font-display text-lg text-mist-50">
                <IconGround className="h-4 w-4 text-glow-300" />
                {t('panic.groundingTitle')}
              </h2>
              <div
                className="mb-4 flex gap-2"
                role="group"
                aria-label={tr('Grounding style', 'গ্রাউন্ডিংয়ের ধরন')}
              >
                {(
                  [
                    ['pace', t('panic.atYourPace')],
                    ['timed', t('panic.guided60')],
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
                        : 'border-night-700/60 text-mist-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {groundingMode === 'pace' ? (
                <GroundingWalkthrough
                  key={`ground-${resumeMountKey}`}
                  initialStep={groundingStepRef.current}
                  onStepChange={(step) => {
                    groundingStepRef.current = step;
                    writeCheckpoint();
                  }}
                  onFinished={() => requestCapture('grounding-54321')}
                />
              ) : (
                <TimedGroundingExercise
                  onClose={() => setGroundingMode('pace')}
                  onFinished={() => requestCapture('grounding-54321')}
                  showWakeLockToggle={false}
                />
              )}
              {renderCapture('grounding-54321')}
            </Card>
          )}

          {((focusTool === 'all' &&
            !lowStimulation &&
            !setup.toolPrefs.notPreferred.includes('games')) ||
            focusTool === 'games') && (
            <div className="lg:col-span-2">
              <div className="mb-1 flex items-center gap-2 px-1 text-xs font-semibold uppercase tracking-wider text-glow-300">
                <IconSpark className="h-3.5 w-3.5" />
                {t('panic.gamesTitle')}
              </div>
              <CalmGames initialTab="dot" />
            </div>
          )}

          {focusTool === 'all' && !lowStimulation && (
            <div className="lg:col-span-2">
              <Suspense fallback={null}>
                <VoiceGuide />
              </Suspense>
            </div>
          )}

          {focusTool === 'all' && !lowStimulation && (
            <>
              <Card className="border-glow-400/20">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 font-display text-lg text-mist-50">
                    <IconJournal className="h-4 w-4 text-glow-300" />
                    {t('panic.copingCard')}
                  </h2>
                  {canUsePersonalCard && !cardLoadFailed && (
                    <button
                      className="text-xs text-glow-300"
                      onClick={() => {
                        setDraft(visibleSteps);
                        setEditing(!editing);
                      }}
                    >
                      {editing ? t('panic.cancel') : t('panic.edit')}
                    </button>
                  )}
                </div>
                {canUsePersonalCard && cardError && (
                  <p
                    role="alert"
                    className="mb-3 rounded-2xl border border-rosesoft-300/25 bg-rosesoft-300/10 px-3.5 py-2.5 text-sm text-rosesoft-300"
                  >
                    {tr(cardError.en, cardError.bn)}
                  </p>
                )}
                {editing && canUsePersonalCard ? (
                  <>
                    <Field label={t('panic.writeCalm')}>
                      <textarea
                        rows={6}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                      />
                    </Field>
                    <PrimaryButton onClick={saveCard} disabled={savingCard}>
                      {savingCard ? t('panic.saving') : t('panic.saveCoping')}
                    </PrimaryButton>
                  </>
                ) : (
                  <p className="whitespace-pre-line text-sm leading-relaxed text-mist-300">
                    {visibleSteps}
                  </p>
                )}
              </Card>

              <Card>
                <h2 className="mb-2 flex items-center gap-2 font-display text-lg text-mist-50">
                  <IconHeart className="h-4 w-4 text-glow-300" />
                  {t('panic.letItBe')}
                </h2>
                <p className="mb-4 text-sm leading-relaxed text-mist-300">
                  {t('panic.letItBeBody')}
                </p>
                {!guest && (
                  <div className="border-t border-night-700/70 pt-3">
                    <p className="mb-3 text-xs leading-relaxed text-mist-500">
                      {t('panic.logNote')}
                    </p>
                    <PrimaryButton onClick={onLogEpisode}>
                      {t('panic.logEpisode')}
                    </PrimaryButton>
                  </div>
                )}
              </Card>
            </>
          )}
        </div>

        {/* F34: optional, local-only helpful mark after a calm tool.
            Hidden while PIN-locked (no account-scope writes). */}
        {canUseLocalPersonalData &&
          (focusTool === 'breathe' ||
            focusTool === 'ground' ||
            focusTool === 'games') && (
            <Suspense fallback={null}>
              <ToolFeedback
                key={focusTool}
                tool={
                  focusTool === 'breathe'
                    ? 'breathing'
                    : focusTool === 'ground'
                      ? 'grounding'
                      : 'games'
                }
              />
            </Suspense>
          )}

        {guest && (
          <p className="mt-4 text-center text-xs leading-relaxed text-mist-600">
            {t('panic.guestNote')}
          </p>
        )}
          </>
        )}
      </div>
    </div>
  );
}
