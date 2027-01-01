/** ZenGrid — split from CalmGames (#347); behaviour, copy (EN/BN via tr) and test ids preserved. Timers/effects are owned here and cleaned up on tab switch/unmount. */
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { toBengaliDigits } from '../../i18n/digits';
import {
  GAME_SESSION_THRESHOLDS,
  reachedGameThreshold,
} from '../../lib/gameSessions';
import { PENTATONIC_HZ, type CalmGameProps } from './shared';

export default function ZenGrid({ playTone, reportGame }: CalmGameProps) {
  const { tr } = useLanguage();
  // --- 4. Harmonic Zen Grid (4x4 interactive pattern tiles) ---
  const [gridActive, setGridActive] = useState<boolean[]>(() => Array(16).fill(false));
  const [gridEcho, setGridEcho] = useState<boolean[]>(() => Array(16).fill(false));
  const [gridTaps, setGridTaps] = useState(0);
  const echoTimers = useRef<number[]>([]);
  useEffect(
    () => () => {
      echoTimers.current.forEach((id) => window.clearTimeout(id));
      echoTimers.current = [];
    },
    [],
  );

  const tapZenTile = (idx: number) => {
    const freq = PENTATONIC_HZ[idx % PENTATONIC_HZ.length];
    playTone(freq, 0.6, 0.05, true);
    const nextGridTaps = gridTaps + 1;
    setGridTaps(nextGridTaps);
    if (reachedGameThreshold(nextGridTaps, GAME_SESSION_THRESHOLDS.grid)) {
      reportGame(
        'grid',
        nextGridTaps,
        nextGridTaps / GAME_SESSION_THRESHOLDS.grid,
      );
    }
    setGridActive((prev) => prev.map((v, i) => (i === idx ? !v : v)));

    const row = Math.floor(idx / 4);
    const col = idx % 4;
    const neighbors = [
      row > 0 ? idx - 4 : -1,
      row < 3 ? idx + 4 : -1,
      col > 0 ? idx - 1 : -1,
      col < 3 ? idx + 1 : -1,
    ].filter((n) => n >= 0);

    setGridEcho((prev) => prev.map((v, i) => (neighbors.includes(i) ? true : v)));
    echoTimers.current.push(
      window.setTimeout(() => {
        setGridEcho((prev) =>
          prev.map((v, i) => (neighbors.includes(i) ? false : v)),
        );
      }, 360),
    );
  };

  const litCount = gridActive.filter(Boolean).length;

  return (
        <div
          role="tabpanel"
          id="calm-games-panel-grid"
          aria-labelledby="calm-games-tab-grid"
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-mist-300">
              {tr(
                `Tap tiles to play soft notes and light calm ripples (${litCount} lit · ${gridTaps} taps).`,
                `নরম সুর বাজাতে ও শান্ত ঢেউ জ্বালাতে টাইলসে ট্যাপ করুন (${litCount}টি জ্বলছে · ${gridTaps}টি ট্যাপ)।`,
              )}
            </p>
            <button
              type="button"
              onClick={() => setGridActive(Array(16).fill(false))}
              className="min-h-11 min-w-11 rounded-full border border-night-700 px-3 text-xs font-medium text-glow-300"
            >
              {tr('Clear board', 'বোর্ড পরিষ্কার করুন')}
            </button>
          </div>
          <div className="mx-auto grid max-w-sm grid-cols-4 gap-2.5">
            {gridActive.map((on, idx) => {
              const echoing = gridEcho[idx];
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => tapZenTile(idx)}
                  aria-pressed={on}
                  aria-label={tr(`Zen tile ${idx + 1}${on ? ' lit' : ''}`, `জেন টাইল ${toBengaliDigits(idx + 1)}${on ? ' জ্বলছে' : ''}`)}
                  className={`aspect-square min-h-14 rounded-2xl border-2 transition-[color,background-color,border-color,transform] duration-200 active:scale-90 ${
                    on
                      ? 'border-glow-400 bg-glow-500/35 shadow-[0_6px_18px_rgba(36,56,43,0.14)]'
                      : echoing
                        ? 'border-softblue-300/60 bg-softblue-300/20 scale-[1.03]'
                        : 'border-night-700 bg-night-950/60 hover:border-glow-400/40'
                  }`}
                />
              );
            })}
          </div>
        </div>
  );
}
