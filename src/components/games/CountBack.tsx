/** CountBack — split from CalmGames (#347); behaviour, copy (EN/BN via tr) and test ids preserved. Timers/effects are owned here and cleaned up on tab switch/unmount. Step choice (#506): by 2 from 20, by 3 from 30 (default), by 5 from 50; changing it restarts the round gently, session-only. */
import { useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { toBengaliDigits } from '../../i18n/digits';
import {
  COUNT_BACK_OPTIONS,
  chooseCountBack,
  createCountBack,
  restartCountBack,
  type CountBackOption,
} from '../../lib/calmGames';
import { PENTATONIC_HZ, type CalmGameProps } from './shared';

export default function CountBack({ playTone, playChord, onSessionComplete }: CalmGameProps) {
  const { language, tr } = useLanguage();
  // --- 7. Count Back (by 2, 3 or 5) ---
  const [countBack, setCountBack] = useState(() => createCountBack());

  /** Numbers follow the language: Bangla digits in BN, plain in EN. */
  const num = (value: number) =>
    language === 'bn' ? toBengaliDigits(value) : String(value);

  /** Switching step restarts the round gently; nothing is scored or lost. */
  const handleChooseOption = (option: CountBackOption) => {
    setCountBack((prev) =>
      prev.start === option.start && prev.step === option.step
        ? prev
        : restartCountBack(prev, Math.random, option),
    );
  };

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
          <div
            role="group"
            aria-label={tr('Count back step', 'উল্টো গোনার ধাপ')}
            className="mx-auto grid max-w-sm grid-cols-3 gap-2"
          >
            {COUNT_BACK_OPTIONS.map((option) => {
              const selected =
                countBack.start === option.start &&
                countBack.step === option.step;
              return (
                <button
                  key={option.step}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => handleChooseOption(option)}
                  className={`min-h-11 touch-manipulation rounded-2xl border px-2 py-1.5 text-xs font-semibold leading-snug ${
                    selected
                      ? 'border-glow-400/60 bg-glow-500/15 text-glow-300'
                      : 'border-night-700 text-mist-300 hover:text-mist-50'
                  }`}
                >
                  {tr(
                    `By ${option.step} · from ${option.start}`,
                    `${num(option.step)} করে · ${num(option.start)} থেকে`,
                  )}
                </button>
              );
            })}
          </div>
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
                    `Count back by ${countBack.step}. Which number comes next?`,
                    `${num(countBack.step)} করে উল্টো গুনুন। পরের সংখ্যাটি কোনটি?`,
                  )}
          </p>
          <p
            className="font-display text-6xl text-mist-50"
            aria-label={tr(
              `Current number ${countBack.current}`,
              `বর্তমান সংখ্যা ${num(countBack.current)}`,
            )}
          >
            {num(countBack.current)}
          </p>
          {!countBack.complete && (
            <div className="mx-auto grid max-w-sm grid-cols-3 gap-2.5">
              {countBack.choices.map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => handleChooseCountBack(value)}
                  aria-label={tr(
                    `Next number ${value}`,
                    `পরের সংখ্যা ${num(value)}`,
                  )}
                  className="min-h-16 touch-manipulation rounded-3xl border-2 border-night-700 bg-night-950/60 text-2xl font-semibold text-mist-50 hover:border-glow-400/50 motion-safe:active:scale-95"
                >
                  {num(value)}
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
              `Start again from ${countBack.start}`,
              `${num(countBack.start)} থেকে আবার শুরু করুন`,
            )}
          </button>
        </div>
  );
}
