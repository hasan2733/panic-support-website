/** MemoryMatch — split from CalmGames (#347); behaviour, copy (EN/BN via tr) and test ids preserved. Timers/effects are owned here and cleaned up on tab switch/unmount. */
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { toBengaliDigits } from '../../i18n/digits';
import {
  IconGround,
  IconHeart,
  IconLeaf,
  IconSpark,
  IconStar,
  IconWave,
} from '../icons';
import type { CalmGameProps } from './shared';

const MATCH_CARDS = [
  { id: 'leaf', label: 'Leaf', labelBn: 'পাতা', Icon: IconLeaf },
  { id: 'wave', label: 'Wave', labelBn: 'ঢেউ', Icon: IconWave },
  { id: 'star', label: 'Star', labelBn: 'তারা', Icon: IconStar },
  { id: 'heart', label: 'Heart', labelBn: 'হৃদয়', Icon: IconHeart },
  { id: 'spark', label: 'Light', labelBn: 'আলো', Icon: IconSpark },
  { id: 'earth', label: 'Earth', labelBn: 'পৃথিবী', Icon: IconGround },
];


function shuffledDeck(pairCount: 4 | 6) {
  const pool = MATCH_CARDS.slice(0, pairCount);
  const deck = [...pool, ...pool].map((item, idx) => ({
    uid: `${item.id}-${idx}`,
    ...item,
  }));
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export default function MemoryMatch({ playTone, playChord, onSessionComplete }: CalmGameProps) {
  const { tr } = useLanguage();
  // --- 3. Nature Pair Match ---
  const [pairCount, setPairCount] = useState<4 | 6>(4);
  const [cards, setCards] = useState(() => shuffledDeck(4));
  const [flipped, setFlipped] = useState<number[]>([]);
  const [matched, setMatched] = useState<string[]>([]);
  const [matchFeedback, setMatchFeedback] = useState({ en: 'Tap any card to begin.', bn: 'শুরু করতে যেকোনো কার্ডে ট্যাপ করুন।' });
  const lockRef = useRef(false);
  const matchReportedRef = useRef(false);

  useEffect(() => {
    if (flipped.length !== 2) return;
    const [a, b] = flipped;
    if (cards[a].id === cards[b].id) {
      const nextMatched = [...matched, cards[a].id];
      setMatched(nextMatched);
      setFlipped([]);
      if (nextMatched.length === pairCount) {
        if (!matchReportedRef.current) {
          matchReportedRef.current = true;
          onSessionComplete?.({
            game: 'match',
            roundsCompleted: 1,
            actions: pairCount,
          });
        }
        playChord([261.63, 329.63, 392.0, 523.25], 1.2);
        setMatchFeedback({ en: 'All pairs matched. Take one slow breath.', bn: 'সব জোড়া মিলেছে। একটি ধীর শ্বাস নিন।' });
      } else {
        playChord([329.63, 392.0], 0.6);
        setMatchFeedback({ en: 'Matched! Find another pair.', bn: 'মিলেছে! আরেকটি জোড়া খুঁজুন।' });
      }
    } else {
      lockRef.current = true;
      setMatchFeedback({ en: 'Different symbols — take your time.', bn: 'আলাদা চিহ্ন — সময় নিন।' });
      const timer = window.setTimeout(() => {
        setFlipped([]);
        setMatchFeedback({ en: 'Tap any card.', bn: 'যেকোনো কার্ডে ট্যাপ করুন।' });
        lockRef.current = false;
      }, 850);
      return () => window.clearTimeout(timer);
    }
  }, [flipped, cards, matched, pairCount, playChord, onSessionComplete]);

  const tapCard = (idx: number) => {
    if (lockRef.current || flipped.includes(idx) || matched.includes(cards[idx].id)) {
      return;
    }
    playTone(392.0, 0.28, 0.035, false);
    if (flipped.length === 0) setMatchFeedback({ en: 'Pick a second card.', bn: 'দ্বিতীয় কার্ডটি বেছে নিন।' });
    setFlipped((f) => [...f, idx]);
  };

  const resetMatch = (nextCount: 4 | 6 = pairCount) => {
    setPairCount(nextCount);
    setCards(shuffledDeck(nextCount));
    setFlipped([]);
    setMatched([]);
    setMatchFeedback({ en: 'Tap any card to begin.', bn: 'শুরু করতে যেকোনো কার্ডে ট্যাপ করুন।' });
    lockRef.current = false;
    matchReportedRef.current = false;
  };

  return (
        <div
          role="tabpanel"
          id="calm-games-panel-match"
          aria-labelledby="calm-games-tab-match"
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-mist-100" role="status" aria-live="polite">
              {tr(matchFeedback.en, matchFeedback.bn)}{' '}
              {tr(`(${matched.length}/${pairCount} pairs)`, `(${toBengaliDigits(matched.length)}/${toBengaliDigits(pairCount)} জোড়া)`)}
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-pressed={pairCount === 4}
                onClick={() => resetMatch(4)}
                className={`min-h-11 min-w-11 rounded-full border px-3 text-xs font-medium ${
                  pairCount === 4
                    ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                    : 'border-night-700 text-mist-500'
                }`}
              >
                {tr('4 pairs', `${toBengaliDigits(4)} জোড়া`)}
              </button>
              <button
                type="button"
                aria-pressed={pairCount === 6}
                onClick={() => resetMatch(6)}
                className={`min-h-11 min-w-11 rounded-full border px-3 text-xs font-medium ${
                  pairCount === 6
                    ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                    : 'border-night-700 text-mist-500'
                }`}
              >
                {tr('6 pairs', `${toBengaliDigits(6)} জোড়া`)}
              </button>
              <button
                type="button"
                onClick={() => resetMatch(pairCount)}
                className="min-h-11 min-w-11 rounded-full border border-night-700 px-3 text-xs font-medium text-glow-300"
              >
                {tr('Shuffle', 'এলোমেলো করুন')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2 sm:gap-3">
            {cards.map((card, idx) => {
              const isOpen = flipped.includes(idx) || matched.includes(card.id);
              const isDone = matched.includes(card.id);
              const IconComp = card.Icon;
              return (
                <button
                  key={card.uid}
                  type="button"
                  onClick={() => tapCard(idx)}
                  disabled={isDone}
                  aria-label={
                    isDone
                      ? tr(`${card.label} card, matched`, `${card.labelBn} কার্ড, মিলেছে`)
                      : isOpen
                        ? tr(`${card.label} card`, `${card.labelBn} কার্ড`)
                        : tr(`Hidden card ${idx + 1}`, `লুকানো কার্ড ${toBengaliDigits(idx + 1)}`)
                  }
                  aria-pressed={isOpen}
                  className={`flex min-h-20 flex-col items-center justify-center rounded-2xl border-2 p-2 transition-[color,background-color,border-color,transform] active:scale-95 ${
                    isDone
                      ? 'border-glow-400 bg-glow-500/25 text-glow-300'
                      : isOpen
                        ? 'border-glow-400/60 bg-night-800 text-mist-50'
                        : 'border-night-700 bg-night-950/60 text-mist-500 hover:border-glow-400/40'
                  }`}
                >
                  {isOpen ? (
                    <>
                      <IconComp className="h-6 w-6" aria-hidden="true" />
                      <span className="mt-1 text-xs font-semibold">{tr(card.label, card.labelBn)}</span>
                    </>
                  ) : (
                    <span aria-hidden="true" className="text-lg font-medium text-mist-600">•</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
  );
}
