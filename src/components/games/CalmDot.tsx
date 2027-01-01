/** CalmDot — split from CalmGames (#347); behaviour, copy (EN/BN via tr) and test ids preserved. Timers/effects are owned here and cleaned up on tab switch/unmount. */
import { useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { toBengaliDigits } from '../../i18n/digits';
import {
  DOT_GOAL,
  DOT_POSITIONS,
  createDotGame,
  dotPositionIndex,
  tapDot,
} from '../../lib/calmGames';
import { PENTATONIC_HZ, type CalmGameProps } from './shared';

export default function CalmDot({ playTone, playChord, onSessionComplete }: CalmGameProps) {
  const { tr } = useLanguage();
  // --- 5. Calm Dot (moves only when tapped; no chasing, no timer) ---
  const [dot, setDot] = useState(createDotGame);
  const dotPos = DOT_POSITIONS[dotPositionIndex(dot)];

  const handleTapDot = () => {
    const result = tapDot(dot);
    setDot(result.state);
    if (result.justCompleted) {
      playChord([261.63, 329.63, 392.0, 523.25], 1.15);
      onSessionComplete?.({
        game: 'dot',
        roundsCompleted: result.state.rounds,
        actions: result.state.actions,
      });
    } else {
      playTone(
        PENTATONIC_HZ[result.state.taps % PENTATONIC_HZ.length],
        0.6,
        0.05,
        true,
      );
    }
  };

  return (
        <div
          role="tabpanel"
          id="calm-games-panel-dot"
          aria-labelledby="calm-games-tab-dot"
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-glow-400/25 bg-glow-500/10 px-4 py-2.5">
            <p
              className="text-sm font-medium text-mist-50"
              role="status"
              aria-live="polite"
            >
              {dot.complete
                ? tr(
                    'Round complete. Rest here, or tap the dot to go again.',
                    'রাউন্ড শেষ। এখানে বিশ্রাম নিন, অথবা আবার খেলতে বিন্দুটিতে ট্যাপ করুন।',
                  )
                : tr(
                    'Tap the dot. It only moves when you tap — nothing is timed.',
                    'বিন্দুটিতে ট্যাপ করুন। আপনি ট্যাপ করলেই শুধু নড়ে — কোনো সময়ের চাপ নেই।',
                  )}
            </p>
            <span className="shrink-0 text-xs font-semibold text-glow-300">
              {tr(
                `${dot.taps}/${DOT_GOAL} taps`,
                `${dot.taps}/${DOT_GOAL} ট্যাপ`,
              )}
            </span>
          </div>
          <div className="relative h-64 w-full overflow-hidden rounded-3xl border border-night-700/80 bg-night-950/60 select-none sm:h-72">
            <button
              type="button"
              onClick={handleTapDot}
              aria-label={
                dot.complete
                  ? tr(
                      'Calm dot, round complete, tap to play again',
                      'শান্ত বিন্দু, রাউন্ড শেষ, আবার খেলতে ট্যাপ করুন',
                    )
                  : tr(
                      `Calm dot, tap ${dot.taps + 1} of ${DOT_GOAL}`,
                      `শান্ত বিন্দু, ${toBengaliDigits(DOT_GOAL)}টির মধ্যে ${toBengaliDigits(dot.taps + 1)} নম্বর ট্যাপ`,
                    )
              }
              style={{
                left: `${dotPos.x}%`,
                top: `${dotPos.y}%`,
                transform: 'translate(-50%, -50%)',
              }}
              className="absolute grid h-[88px] w-[88px] touch-manipulation place-items-center rounded-full border-2 border-glow-400/70 bg-glow-500/25 text-xs font-semibold text-mist-50 shadow-md motion-safe:transition-[left,top] motion-safe:duration-500 motion-safe:ease-in-out motion-safe:active:scale-95"
            >
              {dot.complete ? tr('Done', 'শেষ') : tr('Tap', 'ট্যাপ করুন')}
            </button>
          </div>
        </div>
  );
}
