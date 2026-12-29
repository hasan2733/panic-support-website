/** CountBack — split from CalmGames (#347); behaviour, copy (EN/BN via tr) and test ids preserved. Timers/effects are owned here and cleaned up on tab switch/unmount. */
import { useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import {
  COUNT_BACK_START,
  chooseCountBack,
  createCountBack,
  restartCountBack,
} from '../../lib/calmGames';
import { PENTATONIC_HZ, type CalmGameProps } from './shared';

export default function CountBack({ playTone, playChord, onSessionComplete }: CalmGameProps) {
  const { tr } = useLanguage();
  // --- 7. Count Back by 3 ---
  const [countBack, setCountBack] = useState(() => createCountBack());

  const handleChooseCountBack = (value: number) => {
    const result = chooseCountBack(countBack, value);
    setCountBack(result.state);
    if (result.justCompleted) {
      playChord([261.63, 329.63, 392.0, 523.25], 1.15);
      onSessionComplete?.({
        game: 'countback',
        roundsCompleted: result.state.rounds,
        actions: result.state.actions,
      });
    } else if (result.correct) {
      // Pitch eases down as the count does.
      const idx = Math.max(
        0,
        Math.min(7, Math.round(result.state.current / 4)),
      );
      playTone(PENTATONIC_HZ[idx], 0.55, 0.045, true);
    } else {
      playTone(261.63, 0.4, 0.03, false);
    }
  };

  return (
        <div
          role="tabpanel"
          id="calm-games-panel-countback"
          aria-labelledby="calm-games-tab-countback"
          className="space-y-3 text-center"
        >
          <p className="text-sm text-mist-300" role="status" aria-live="polite">
            {countBack.complete
              ? tr(
                  'You reached zero. Rest, or start again when you are ready.',
                  'শূন্যে পৌঁছেছেন। বিশ্রাম নিন, অথবা প্রস্তুত হলে আবার শুরু করুন।',
                )
              : countBack.lastPick === 'gentle'
                ? tr(
                    'Not that one — try another. No rush, nothing to lose.',
                    'ওটা নয় — আরেকটি চেষ্টা করুন। তাড়া নেই, হারানোর কিছু নেই।',
                  )
                : tr(
                    'Count back by 3. Which number comes next?',
                    '3 করে উল্টো গুনুন। পরের সংখ্যাটি কোনটি?',
                  )}
          </p>
          <p
            className="font-display text-6xl text-mist-50"
            aria-label={tr(
              `Current number ${countBack.current}`,
              `বর্তমান সংখ্যা ${countBack.current}`,
            )}
          >
            {countBack.current}
          </p>
          {!countBack.complete && (
            <div className="mx-auto grid max-w-sm grid-cols-3 gap-2.5">
              {countBack.choices.map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => handleChooseCountBack(value)}
                  aria-label={tr(`Next number ${value}`, `পরের সংখ্যা ${value}`)}
                  className="min-h-16 touch-manipulation rounded-3xl border-2 border-night-700 bg-night-950/60 text-2xl font-semibold text-mist-50 hover:border-glow-400/50 motion-safe:active:scale-95"
                >
                  {value}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => setCountBack((prev) => restartCountBack(prev))}
            className={`min-h-12 rounded-2xl border px-4 text-sm font-semibold ${
              countBack.complete
                ? 'w-full border-glow-400/40 bg-glow-500/15 text-glow-300 hover:bg-glow-500/25'
                : 'border-night-700 text-glow-300'
            }`}
          >
            {tr(
              `Start again from ${COUNT_BACK_START}`,
              `${COUNT_BACK_START} থেকে আবার শুরু করুন`,
            )}
          </button>
        </div>
  );
}
