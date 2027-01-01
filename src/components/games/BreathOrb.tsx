/** BreathOrb — split from CalmGames (#347); behaviour, copy (EN/BN via tr) and test ids preserved. Timers/effects are owned here and cleaned up on tab switch/unmount. */
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { toBengaliDigits } from '../../i18n/digits';
import {
  GAME_SESSION_THRESHOLDS,
  reachedGameThreshold,
} from '../../lib/gameSessions';
import type { CalmGameProps } from './shared';
import { useBreathingAnnounce } from '../../hooks/useBreathingAnnounce';

const BREATH_MODES = [
  { id: 'calm', label: 'Calm 4–6', labelBn: 'শান্ত 4–6', in: 4, hold: 0, out: 6, rest: 0 },
  { id: 'box', label: 'Box 4–4–4–4', labelBn: 'বক্স 4–4–4–4', in: 4, hold: 4, out: 4, rest: 4 },
  { id: 'relax', label: 'Relax 4–7–8', labelBn: 'রিল্যাক্স 4–7–8', in: 4, hold: 7, out: 8, rest: 0 },
] as const;


export default function BreathOrb({ playTone, onSessionComplete }: CalmGameProps) {
  const { tr } = useLanguage();
  const announcePhases = useBreathingAnnounce();
  // --- 2. Interactive Breath Orb (Hold-to-Inhale OR Guided Auto-Pace) ---
  const [breathModeId, setBreathModeId] = useState<(typeof BREATH_MODES)[number]['id']>('calm');
  const [breathAuto, setBreathAuto] = useState(false);
  const [holding, setHolding] = useState(false);
  const [breathPhase, setBreathPhase] = useState<'in' | 'hold' | 'out' | 'rest'>('in');
  const [phaseSecondsLeft, setPhaseSecondsLeft] = useState(4);
  const [breathCycles, setBreathCycles] = useState(0);
  const breathReportedRef = useRef(0);
  useEffect(() => {
    if (
      reachedGameThreshold(breathCycles, GAME_SESSION_THRESHOLDS.breath) &&
      breathReportedRef.current !== breathCycles
    ) {
      breathReportedRef.current = breathCycles;
      onSessionComplete?.({
        game: 'breath',
        roundsCompleted: breathCycles / GAME_SESSION_THRESHOLDS.breath,
        actions: breathCycles,
      });
    }
  }, [breathCycles, onSessionComplete]);

  const activeBreath =
    BREATH_MODES.find((m) => m.id === breathModeId) ?? BREATH_MODES[0];

  useEffect(() => {
    if (!breathAuto) return;
    const id = window.setInterval(() => {
      setPhaseSecondsLeft((sec) => {
        if (sec > 1) return sec - 1;
        const order: ('in' | 'hold' | 'out' | 'rest')[] = ['in', 'hold', 'out', 'rest'];
        const curIdx = order.indexOf(breathPhase);
        let nextPhase: 'in' | 'hold' | 'out' | 'rest' = 'in';
        let nextDur: number = activeBreath.in;
        for (let step = 1; step <= order.length; step += 1) {
          const cand = order[(curIdx + step) % order.length];
          const dur = activeBreath[cand];
          if (dur > 0) {
            nextPhase = cand;
            nextDur = dur;
            break;
          }
        }
        if (nextPhase === 'in') {
          setBreathCycles((c) => c + 1);
          playTone(329.63, 0.85, 0.04, false);
        } else if (nextPhase === 'out') {
          playTone(261.63, 0.95, 0.04, false);
        }
        setBreathPhase(nextPhase);
        return nextDur;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [breathAuto, breathPhase, activeBreath, playTone]);

  const orbExpanded = breathAuto
    ? breathPhase === 'in' || breathPhase === 'hold'
    : holding;

  const breathInstruction = breathAuto
    ? breathPhase === 'in'
      ? tr(`Breathe in (${phaseSecondsLeft}s)`, `শ্বাস নিন (${phaseSecondsLeft} সেকেন্ড)`)
      : breathPhase === 'hold'
        ? tr(`Hold gently (${phaseSecondsLeft}s)`, `আলতো করে ধরে রাখুন (${phaseSecondsLeft} সেকেন্ড)`)
        : breathPhase === 'out'
          ? tr(`Breathe out (${phaseSecondsLeft}s)`, `শ্বাস ছাড়ুন (${phaseSecondsLeft} সেকেন্ড)`)
          : tr(`Rest (${phaseSecondsLeft}s)`, `বিশ্রাম (${phaseSecondsLeft} সেকেন্ড)`)
    : holding
      ? tr('Breathe in slowly while holding…', 'ধরে রেখে ধীরে শ্বাস নিন…')
      : tr('Press & hold orb to inhale, release to exhale', 'শ্বাস নিতে গোলকটি চেপে ধরে রাখুন, শ্বাস ছাড়তে ছেড়ে দিন');

  // Screen readers hear the phase change only — never the per-second
  // countdown, which would announce every second (#148).
  const breathPhaseAnnouncement = breathAuto
    ? breathPhase === 'in'
      ? tr('Breathe in', 'শ্বাস নিন')
      : breathPhase === 'hold'
        ? tr('Hold gently', 'আলতো করে ধরে রাখুন')
        : breathPhase === 'out'
          ? tr('Breathe out', 'শ্বাস ছাড়ুন')
          : tr('Rest', 'বিশ্রাম')
    : breathInstruction;

  return (
        <div
          role="tabpanel"
          id="calm-games-panel-breath"
          aria-labelledby="calm-games-tab-breath"
          className="space-y-4 text-center"
        >
          <div className="flex flex-wrap items-center justify-center gap-2">
            {BREATH_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setBreathModeId(m.id);
                  setBreathPhase('in');
                  setPhaseSecondsLeft(m.in);
                }}
                aria-pressed={breathModeId === m.id}
                className={`min-h-11 min-w-11 rounded-full border px-3 text-xs font-semibold ${
                  breathModeId === m.id
                    ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                    : 'border-night-700 text-mist-500 hover:text-mist-100'
                }`}
              >
                {tr(m.label, m.labelBn)}
              </button>
            ))}
          </div>

          <p
            className="font-display text-xl text-mist-50"
            aria-hidden={breathAuto || undefined}
            role={breathAuto ? undefined : 'status'}
            aria-live={breathAuto ? undefined : 'polite'}
          >
            {breathInstruction}
          </p>
          {/* #308: auto phase announcements are opt-in (Settings,
              default off). Manual hold/release feedback above stays. */}
          {breathAuto && announcePhases && (
            <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
              {breathPhaseAnnouncement}
            </p>
          )}

          <div className="flex h-56 items-center justify-center">
            <button
              type="button"
              aria-label={
                breathAuto
                  ? tr(
                      `Breathing orb active: ${
                        breathPhase === 'in'
                          ? 'breathe in'
                          : breathPhase === 'hold'
                            ? 'hold'
                            : breathPhase === 'out'
                              ? 'breathe out'
                              : 'rest'
                      }`,
                      `শ্বাসের গোলক চালু আছে: ${
                        breathPhase === 'in'
                          ? 'শ্বাস নিন'
                          : breathPhase === 'hold'
                            ? 'ধরে রাখুন'
                            : breathPhase === 'out'
                              ? 'শ্বাস ছাড়ুন'
                              : 'বিশ্রাম'
                      }`,
                    )
                  : holding
                    ? tr('Inhaling, release to breathe out', 'শ্বাস নিচ্ছেন, শ্বাস ছাড়তে ছেড়ে দিন')
                    : tr('Press and hold to breathe in', 'শ্বাস নিতে চেপে ধরে রাখুন')
              }
              onPointerDown={() => {
                if (!breathAuto) {
                  setHolding(true);
                  playTone(329.63, 0.8, 0.04, false);
                }
              }}
              onPointerUp={() => {
                if (!breathAuto && holding) {
                  setHolding(false);
                  setBreathCycles((c) => c + 1);
                  playTone(261.63, 0.9, 0.04, false);
                }
              }}
              onPointerLeave={() => {
                if (!breathAuto && holding) {
                  setHolding(false);
                }
              }}
              onPointerCancel={() => setHolding(false)}
              onKeyDown={(e) => {
                if (!breathAuto && (e.key === ' ' || e.key === 'Enter')) {
                  e.preventDefault();
                  setHolding(true);
                  playTone(329.63, 0.8, 0.04, false);
                }
              }}
              onKeyUp={(e) => {
                if (!breathAuto && (e.key === ' ' || e.key === 'Enter')) {
                  e.preventDefault();
                  setHolding(false);
                  setBreathCycles((c) => c + 1);
                  playTone(261.63, 0.9, 0.04, false);
                }
              }}
              style={{
                width: orbExpanded ? 186 : 108,
                height: orbExpanded ? 186 : 108,
                transition: breathAuto
                  ? `width ${activeBreath[breathPhase] || 1}s ease-in-out, height ${activeBreath[breathPhase] || 1}s ease-in-out`
                  : 'width 2.8s ease-out, height 3.5s ease-in-out',
              }}
              className="grid touch-none select-none place-items-center rounded-full border-2 border-glow-400/70 bg-glow-500/25 text-xs font-semibold text-mist-50 shadow-[0_8px_24px_rgba(36,56,43,0.12)]"
            >
              {breathAuto
                ? breathPhase === 'in'
                  ? tr('In', 'শ্বাস নিন')
                  : breathPhase === 'hold'
                    ? tr('Hold', 'ধরে রাখুন')
                    : breathPhase === 'out'
                      ? tr('Out', 'শ্বাস ছাড়ুন')
                      : tr('Rest', 'বিশ্রাম')
                : holding
                  ? tr('Inhaling…', 'শ্বাস নিচ্ছেন…')
                  : tr('Hold me', 'আমাকে ধরে রাখুন')}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (breathAuto) {
                  setBreathAuto(false);
                } else {
                  setBreathPhase('in');
                  setPhaseSecondsLeft(activeBreath.in);
                  setBreathAuto(true);
                  playTone(329.63, 0.8, 0.04, false);
                }
              }}
              className="min-h-11 min-w-11 rounded-2xl border border-glow-400/40 bg-glow-500/15 px-4 text-xs font-semibold text-glow-300 hover:bg-glow-500/25"
            >
              {breathAuto ? tr('Switch to manual hold', 'নিজে ধরে রাখার ধরনে যান') : tr('Start guided auto-pace', 'গাইডেড অটো-গতি শুরু করুন')}
            </button>
            <span className="text-xs text-mist-500">
              {tr(
                `${breathCycles} ${breathCycles === 1 ? 'breath' : 'breaths'} completed`,
                `${toBengaliDigits(breathCycles)}টি শ্বাস সম্পন্ন হয়েছে`,
              )}
            </span>
          </div>
        </div>
  );
}
