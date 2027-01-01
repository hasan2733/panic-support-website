/** ColourMatch — split from CalmGames (#347); behaviour, copy (EN/BN via tr) and test ids preserved. Timers/effects are owned here and cleaned up on tab switch/unmount. */
import { useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { toBengaliDigits } from '../../i18n/digits';
import {
  COLOUR_GOAL,
  COLOUR_TILES,
  chooseColour,
  createColourGame,
  restartColourGame,
  type ColourTileId,
} from '../../lib/calmGames';
import type { CalmGameProps } from './shared';

const COLOUR_TILE_CLASSES: Record<ColourTileId, string> = {
  'green-circle': 'border-glow-400/70 bg-glow-500/25 text-glow-300',
  'blue-square': 'border-softblue-300/70 bg-softblue-300/20 text-softblue-300',
  'warm-triangle': 'border-warm-300/70 bg-warm-300/20 text-warm-300',
  'rose-diamond': 'border-rosesoft-300/70 bg-rosesoft-300/20 text-rosesoft-300',
  'pale-moon': 'border-mist-300/60 bg-mist-300/15 text-mist-100',
  'soft-cross': 'border-night-600 bg-night-800 text-mist-100',
};


export default function ColourMatch({ playTone, playChord, onSessionComplete }: CalmGameProps) {
  const { tr } = useLanguage();
  // --- 6. Color + Shape Match ---
  const [colour, setColour] = useState(() => createColourGame());
  const colourTarget =
    COLOUR_TILES.find((tile) => tile.id === colour.targetId) ?? COLOUR_TILES[0];

  const handleChooseColour = (id: ColourTileId) => {
    const result = chooseColour(colour, id);
    setColour(result.state);
    if (result.justCompleted) {
      playChord([261.63, 329.63, 392.0, 523.25], 1.15);
      onSessionComplete?.({
        game: 'colour',
        roundsCompleted: result.state.rounds,
        actions: result.state.actions,
      });
    } else if (result.correct) {
      playChord([329.63, 392.0], 0.6);
    } else {
      playTone(261.63, 0.4, 0.03, false);
    }
  };

  return (
        <div
          role="tabpanel"
          id="calm-games-panel-colour"
          aria-labelledby="calm-games-tab-colour"
          className="space-y-3"
        >
          <div className="rounded-2xl border border-glow-400/25 bg-glow-500/10 px-4 py-2.5">
            <p
              className="text-sm font-medium text-mist-50"
              role="status"
              aria-live="polite"
            >
              {colour.complete
                ? tr(
                    'All matched. Take one slow breath — keep going only if you want.',
                    'সব মিলেছে। একটি ধীর শ্বাস নিন — ইচ্ছে হলেই কেবল চালিয়ে যান।',
                  )
                : colour.lastPick === 'gentle'
                  ? tr(
                      `Not that one — no rush. Find the ${colourTarget.label.toLowerCase()}.`,
                      `ওটা নয় — তাড়া নেই। ${colourTarget.labelBn} খুঁজুন।`,
                    )
                  : tr(
                      `Tap the ${colourTarget.label.toLowerCase()}.`,
                      `${colourTarget.labelBn} ট্যাপ করুন।`,
                    )}{' '}
              <span className="text-xs font-semibold text-glow-300">
                {tr(
                  `(${colour.matches}/${COLOUR_GOAL} matched)`,
                  `(${toBengaliDigits(colour.matches)}/${toBengaliDigits(COLOUR_GOAL)} মিলেছে)`,
                )}
              </span>
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {colour.optionIds.map((id) => {
              const tile =
                COLOUR_TILES.find((item) => item.id === id) ?? COLOUR_TILES[0];
              const tried = colour.triedIds.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  disabled={colour.complete}
                  onClick={() => handleChooseColour(id)}
                  aria-label={tr(tile.label, tile.labelBn)}
                  className={`flex min-h-24 touch-manipulation flex-col items-center justify-center rounded-3xl border-2 p-3 motion-safe:transition-opacity motion-safe:active:scale-95 ${COLOUR_TILE_CLASSES[id]} ${tried ? 'opacity-40' : ''}`}
                >
                  <span aria-hidden="true" className="text-3xl leading-none">
                    {tile.symbol}
                  </span>
                  <span className="mt-1.5 text-xs font-semibold text-mist-50">
                    {tr(tile.label, tile.labelBn)}
                  </span>
                </button>
              );
            })}
          </div>
          {colour.complete && (
            <button
              type="button"
              onClick={() => setColour((prev) => restartColourGame(prev))}
              className="min-h-12 w-full rounded-2xl border border-glow-400/40 bg-glow-500/15 px-4 text-sm font-semibold text-glow-300 hover:bg-glow-500/25"
            >
              {tr('Keep going', 'চালিয়ে যান')}
            </button>
          )}
        </div>
  );
}
