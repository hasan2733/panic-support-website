/**
 * Interactive calming & grounding games for panic waves, anxiety, and overwhelm.
 *
 * Features rich, gentle synthesized Web Audio soundscapes (on by default with
 * a 1-tap mute toggle), smooth animations (respecting prefers-reduced-motion),
 * zero fail states, and full Day / Night / Read theme contrast:
 * 1. Calm Ripples — floating interactive orbs with expanding water ripples & chimes.
 * 2. Breath Orb — interactive press-and-hold OR guided 4-6 / Box / 4-7-8 breathing orb.
 * 3. Memory Match — SVG nature icon pairs (4 or 6 pairs) with gentle chime feedback.
 * 4. Zen Grid — interactive 4x4 harmonic marimba light-tile board.
 * 5. Calm Dot — tap one large dot; it only moves when tapped (no chasing).
 * 6. Color Match — tap the tile matching the named color + shape.
 * 7. Count Back — count back by 3 from 30, picking each next number.
 *
 * Games 5–7 keep their pure logic in lib/calmGames.ts. No game here
 * persists anything itself: each meaningful completion/engagement is
 * reported once to the parent via `onSessionComplete` (#345; see
 * lib/gameSessions for thresholds), and `initialTab` lets chat / Panic Mode open
 * straight on one game (remount with a new `key` to switch later).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Card } from './ui';
import WorryBalloon from './WorryBalloon';
import SoundGarden from './SoundGarden';
import OneMinuteReset from './OneMinuteReset';
import { useLanguage } from '../i18n/LanguageContext';
import {
  GAME_SESSION_THRESHOLDS,
  reachedGameThreshold,
  type GameSessionId,
} from '../lib/gameSessions';
import {
  COLOUR_GOAL,
  COLOUR_TILES,
  COUNT_BACK_START,
  DOT_GOAL,
  DOT_POSITIONS,
  chooseColour,
  chooseCountBack,
  createColourGame,
  createCountBack,
  createDotGame,
  dotPositionIndex,
  restartColourGame,
  restartCountBack,
  tapDot,
  type CalmGameSessionResult,
  type ColourTileId,
} from '../lib/calmGames';

export type { CalmGameSessionResult };
import {
  IconGround,
  IconHeart,
  IconLeaf,
  IconSpark,
  IconStar,
  IconWave,
} from './icons';

export type CalmGamesTab =
  | 'reset'
  | 'ripples'
  | 'breath'
  | 'match'
  | 'grid'
  | 'garden'
  | 'worry'
  | 'dot'
  | 'colour'
  | 'countback';

type GameTab = CalmGamesTab;

const COLOUR_TILE_CLASSES: Record<ColourTileId, string> = {
  'green-circle': 'border-glow-400/70 bg-glow-500/25 text-glow-300',
  'blue-square': 'border-softblue-300/70 bg-softblue-300/20 text-softblue-300',
  'warm-triangle': 'border-warm-300/70 bg-warm-300/20 text-warm-300',
  'rose-diamond': 'border-rosesoft-300/70 bg-rosesoft-300/20 text-rosesoft-300',
  'pale-moon': 'border-mist-300/60 bg-mist-300/15 text-mist-100',
  'soft-cross': 'border-night-600 bg-night-800 text-mist-100',
};

interface Orb {
  id: number;
  x: number;
  y: number;
  size: number;
  word: string;
  wordBn: string;
  phrase: string;
  phraseBn: string;
  tone: 'glow' | 'blue' | 'warm';
  delay: number;
}

interface RippleRing {
  id: number;
  x: number;
  y: number;
  tone: 'glow' | 'blue' | 'warm';
}

const ORB_WORDS = [
  { word: 'Breathe', wordBn: 'শ্বাস নিন', phrase: 'Drop your shoulders and soften your jaw.', phraseBn: 'কাঁধ নামিয়ে চোয়ালের টান ছেড়ে দিন।' },
  { word: 'Here', wordBn: 'এখানে', phrase: 'Feel your feet resting on the floor.', phraseBn: 'পায়ের পাতা মেঝেতে আছে অনুভব করুন।' },
  { word: 'Ease', wordBn: 'কমে', phrase: 'Panic waves usually peak and ease. If you have worrying physical symptoms or feel unsafe, call 999 first or seek urgent care.', phraseBn: 'প্যানিকের ঢেউ সাধারণত চূড়ায় উঠে কমে। উদ্বেগজনক শারীরিক লক্ষণ থাকলে বা অনিরাপদ বোধ করলে প্রথমে 999-এ কল করুন বা জরুরি চিকিৎসা নিন।' },
  { word: 'Steady', wordBn: 'স্থির', phrase: 'Notice the chair or floor supporting you.', phraseBn: 'চেয়ার বা মেঝে আপনাকে ধরে রেখেছে, লক্ষ করুন।' },
  { word: 'Soften', wordBn: 'নরম করুন', phrase: 'Let your hands unclench gently.', phraseBn: 'হাতের মুঠো আলতো করে খুলে দিন।' },
  { word: 'Safe', wordBn: 'নিরাপদ', phrase: 'You only need this single moment right now.', phraseBn: 'এখন শুধু এই একটি মুহূর্তই দরকার।' },
  { word: 'Anchor', wordBn: 'ভরসা', phrase: 'Name one steady color you can see.', phraseBn: 'দেখতে পাওয়া একটি স্থির রঙের নাম বলুন।' },
  { word: 'Ease', wordBn: 'সহজ', phrase: 'Longer out-breath — nothing to force.', phraseBn: 'শ্বাস ছাড়া একটু লম্বা করুন — জোর করার কিছু নেই।' },
];

const ORB_ZONES = [
  { x: 20, y: 26 },
  { x: 52, y: 22 },
  { x: 80, y: 30 },
  { x: 26, y: 68 },
  { x: 56, y: 74 },
  { x: 82, y: 68 },
];

const BREATH_MODES = [
  { id: 'calm', label: 'Calm 4–6', labelBn: 'শান্ত 4–6', in: 4, hold: 0, out: 6, rest: 0 },
  { id: 'box', label: 'Box 4–4–4–4', labelBn: 'বক্স 4–4–4–4', in: 4, hold: 4, out: 4, rest: 4 },
  { id: 'relax', label: 'Relax 4–7–8', labelBn: 'রিল্যাক্স 4–7–8', in: 4, hold: 7, out: 8, rest: 0 },
] as const;

const MATCH_CARDS = [
  { id: 'leaf', label: 'Leaf', labelBn: 'পাতা', Icon: IconLeaf },
  { id: 'wave', label: 'Wave', labelBn: 'ঢেউ', Icon: IconWave },
  { id: 'star', label: 'Star', labelBn: 'তারা', Icon: IconStar },
  { id: 'heart', label: 'Heart', labelBn: 'হৃদয়', Icon: IconHeart },
  { id: 'spark', label: 'Light', labelBn: 'আলো', Icon: IconSpark },
  { id: 'earth', label: 'Earth', labelBn: 'পৃথিবী', Icon: IconGround },
];

// Gentle C-major pentatonic scale across 3 octaves (Hz)
const PENTATONIC_HZ = [
  261.63, 293.66, 329.63, 392.0, 440.0,
  523.25, 587.33, 659.25, 783.99, 880.0,
  1046.5,
];

const ROUND_GOAL = 10;

function spawnOrb(id: number, zoneIdx: number): Orb {
  const zone = ORB_ZONES[zoneIdx % ORB_ZONES.length];
  const item = ORB_WORDS[id % ORB_WORDS.length];
  const tones: Orb['tone'][] = ['glow', 'blue', 'warm'];
  const jitterX = ((id * 7) % 11) - 5;
  const jitterY = ((id * 5) % 11) - 5;
  return {
    id,
    x: Math.max(14, Math.min(86, zone.x + jitterX)),
    y: Math.max(18, Math.min(82, zone.y + jitterY)),
    size: 72 + (id % 3) * 10,
    word: item.word,
    wordBn: item.wordBn,
    phrase: item.phrase,
    phraseBn: item.phraseBn,
    tone: tones[id % tones.length],
    delay: (zoneIdx % 4) * 0.45,
  };
}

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

function useCalmAudio(soundOn: boolean) {
  const ctxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    return () => {
      if (ctxRef.current) {
        void ctxRef.current.close().catch(() => {});
        ctxRef.current = null;
      }
    };
  }, []);

  const getContext = useCallback((): AudioContext | null => {
    if (!soundOn || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      if (!ctxRef.current || ctxRef.current.state === 'closed') {
        ctxRef.current = new AudioCtx();
      }
      if (ctxRef.current.state === 'suspended') {
        void ctxRef.current.resume().catch(() => {});
      }
      return ctxRef.current;
    } catch {
      return null;
    }
  }, [soundOn]);

  const playTone = useCallback(
    (freq: number, duration = 0.65, volume = 0.055, overtone = true) => {
      const ctx = getContext();
      if (!ctx) return;
      try {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(volume, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + duration + 0.03);

        if (overtone) {
          const osc2 = ctx.createOscillator();
          const gain2 = ctx.createGain();
          osc2.type = 'triangle';
          osc2.frequency.setValueAtTime(freq * 2, now);
          gain2.gain.setValueAtTime(0.0005, now);
          gain2.gain.exponentialRampToValueAtTime(volume * 0.25, now + 0.02);
          gain2.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.6);
          osc2.connect(gain2);
          gain2.connect(ctx.destination);
          osc2.start(now);
          osc2.stop(now + duration * 0.65);
        }
      } catch {
        /* ignore Web Audio errors */
      }
    },
    [getContext],
  );

  const playChord = useCallback(
    (freqs: number[], duration = 1.1) => {
      freqs.forEach((f, idx) => {
        window.setTimeout(() => playTone(f, duration, 0.035, false), idx * 55);
      });
    },
    [playTone],
  );

  return { playTone, playChord };
}

export default function CalmGames({
  compact = false,
  initialTab = 'ripples',
  onSessionComplete,
}: {
  compact?: boolean;
  /** Game shown on mount, e.g. 'dot' when launched from chat/panic. */
  initialTab?: CalmGamesTab;
  /** Called once per meaningful completion/engagement of any calm game. */
  onSessionComplete?: (result: CalmGameSessionResult) => void;
}) {
  const { t, tr } = useLanguage();
  const reportGame = (
    game: Exclude<GameSessionId, 'drama'>,
    actions: number,
    roundsCompleted = 1,
  ) => onSessionComplete?.({ game, roundsCompleted, actions });
  const [tab, setTab] = useState<GameTab>(initialTab);
  const [soundOn, setSoundOn] = useState(true);
  const { playTone, playChord } = useCalmAudio(soundOn);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const GAME_TABS = [
    'reset', 'ripples', 'breath', 'match', 'grid',
    'garden', 'worry', 'dot', 'colour', 'countback',
  ] as const;
  const onTabKeyDown = (e: React.KeyboardEvent, index: number) => {
    let next: number | null = null;
    if (e.key === 'ArrowRight') next = (index + 1) % GAME_TABS.length;
    else if (e.key === 'ArrowLeft')
      next = (index - 1 + GAME_TABS.length) % GAME_TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = GAME_TABS.length - 1;
    if (next === null) return;
    e.preventDefault();
    setTab(GAME_TABS[next]);
    tabRefs.current[next]?.focus();
  };

  // --- 1. Calm Ripples ---
  const nextOrbId = useRef(7);
  const nextRippleId = useRef(1);
  const pondRef = useRef<HTMLDivElement>(null);
  const [orbs, setOrbs] = useState<Orb[]>(() =>
    ORB_ZONES.map((_, idx) => spawnOrb(idx + 1, idx)),
  );
  const [ripples, setRipples] = useState<RippleRing[]>([]);
  const [tapCount, setTapCount] = useState(0);
  const [activePhrase, setActivePhrase] = useState({
    en: 'Tap any floating orb (or touch the pond) to send a calm ripple.',
    bn: 'শান্ত ঢেউ পাঠাতে যেকোনো ভাসমান গোলকে ট্যাপ করুন (অথবা পুকুরে ছোঁয়ান)।',
  });

  const addRippleAt = (xPct: number, yPct: number, tone: RippleRing['tone']) => {
    const rid = nextRippleId.current;
    nextRippleId.current += 1;
    setRipples((prev) => [...prev.slice(-6), { id: rid, x: xPct, y: yPct, tone }]);
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== rid));
    }, 850);
  };

  const popOrb = (orb: Orb, zoneIdx: number) => {
    const noteHz = PENTATONIC_HZ[tapCount % 8];
    playTone(noteHz, 0.7, 0.055, true);
    addRippleAt(orb.x, orb.y, orb.tone);
    const next = tapCount + 1;
    setTapCount(next);
    if (next % ROUND_GOAL === 0) {
      reportGame('ripples', next, next / ROUND_GOAL);
      playChord([261.63, 329.63, 392.0, 523.25], 1.15);
      setActivePhrase({
        en: `Round complete (${next} ripples). Keep going or rest here.`,
        bn: `রাউন্ড শেষ (${next}টি ঢেউ)। চালিয়ে যান বা এখানে বিশ্রাম নিন।`,
      });
    } else {
      setActivePhrase({ en: orb.phrase, bn: orb.phraseBn });
    }
    const freshId = nextOrbId.current;
    nextOrbId.current += 1;
    setOrbs((prev) =>
      prev.map((o, idx) => (idx === zoneIdx ? spawnOrb(freshId, zoneIdx) : o)),
    );
  };

  const handlePondClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || !pondRef.current) return;
    const rect = pondRef.current.getBoundingClientRect();
    const xPct = Math.max(5, Math.min(95, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(5, Math.min(95, ((e.clientY - rect.top) / rect.height) * 100));
    addRippleAt(xPct, yPct, 'blue');
    playTone(PENTATONIC_HZ[(tapCount + 2) % 8], 0.55, 0.04, true);
  };

  const lastDragRipple = useRef(0);
  const handlePondPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons !== 1 || e.target !== e.currentTarget || !pondRef.current) return;
    const now = Date.now();
    if (now - lastDragRipple.current < 140) return;
    lastDragRipple.current = now;
    const rect = pondRef.current.getBoundingClientRect();
    const xPct = Math.max(5, Math.min(95, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(5, Math.min(95, ((e.clientY - rect.top) / rect.height) * 100));
    addRippleAt(xPct, yPct, 'blue');
    playTone(PENTATONIC_HZ[(tapCount + 4) % 8], 0.5, 0.03, true);
  };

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

  // --- 4. Harmonic Zen Grid (4x4 interactive pattern tiles) ---
  const [gridActive, setGridActive] = useState<boolean[]>(() => Array(16).fill(false));
  const [gridEcho, setGridEcho] = useState<boolean[]>(() => Array(16).fill(false));
  const [gridTaps, setGridTaps] = useState(0);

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
    window.setTimeout(() => {
      setGridEcho((prev) =>
        prev.map((v, i) => (neighbors.includes(i) ? false : v)),
      );
    }, 360);
  };

  const litCount = gridActive.filter(Boolean).length;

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
    <Card className={compact ? '!p-4' : ''}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-xl text-mist-50">{tr('Interactive calm games', 'ইন্টারঅ্যাক্টিভ মন শান্ত করার খেলা')}</h3>
          <p className="mt-0.5 text-xs text-mist-500">
            {tr('Gentle sensory grounding with soft chimes — no timers, no fail states.', 'নরম ঘণ্টার শব্দে হালকা ইন্দ্রিয়-ভিত্তিক গ্রাউন্ডিং — কোনো টাইমার নেই, ব্যর্থ হওয়ারও কিছু নেই।')}
          </p>
        </div>
        <button
          type="button"
          aria-pressed={soundOn}
          onClick={() => setSoundOn((s) => !s)}
          className={`min-h-11 min-w-11 rounded-full border px-3 text-xs font-semibold transition-colors ${
            soundOn
              ? 'border-glow-400 bg-glow-500/20 text-glow-300'
              : 'border-night-700 text-mist-500 hover:text-mist-100'
          }`}
        >
          {soundOn ? tr('Sound on', 'শব্দ চালু') : tr('Sound muted', 'শব্দ বন্ধ')}
        </button>
      </div>

      <button
        type="button"
        onClick={() => setTab('reset')}
        className="mb-4 flex min-h-16 w-full flex-col items-center justify-center rounded-3xl bg-glow-400 px-4 py-3 text-on-accent transition-colors hover:bg-glow-300"
      >
        <span className="text-base font-bold">{t('games.calmNow')}</span>
        <span className="text-xs font-medium opacity-80">{t('games.calmNowHint')}</span>
      </button>

      {/* Mode Tabs */}
      <div
        className="mb-4 grid grid-cols-3 gap-2 sm:grid-cols-5"
        role="tablist"
        aria-label={tr('Choose a calming game', 'মন শান্ত করার একটি খেলা বেছে নিন')}
      >
        {(
          [
            { id: 'reset', label: t('reset.tab') },
            { id: 'ripples', label: tr('Calm ripples', 'শান্ত ঢেউ') },
            { id: 'breath', label: tr('Breath orb', 'শ্বাসের গোলক') },
            { id: 'match', label: tr('Memory match', 'স্মৃতি মেলানো') },
            { id: 'grid', label: tr('Zen grid', 'জেন গ্রিড') },
            { id: 'garden', label: t('garden.tab') },
            { id: 'worry', label: t('worry.tab') },
            { id: 'dot', label: tr('Calm dot', 'শান্ত বিন্দু') },
            { id: 'colour', label: tr('Color match', 'রঙ মেলানো') },
            { id: 'countback', label: tr('Count back', 'উল্টো গোনা') },
          ] as const
        ).map((item, index) => (
          <button
            key={item.id}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            id={`calm-games-tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            aria-controls={`calm-games-panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            onClick={() => setTab(item.id)}
            onKeyDown={(e) => onTabKeyDown(e, index)}
            className={`min-h-11 min-w-11 rounded-2xl border px-2 text-xs font-semibold leading-tight transition-colors ${
              tab === item.id
                ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                : 'border-night-700 bg-night-950/40 text-mist-500 hover:text-mist-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'reset' && (
        <div role="tabpanel" id="calm-games-panel-reset" aria-labelledby="calm-games-tab-reset">
          <OneMinuteReset onSessionComplete={(count) => reportGame('reset', count)} />
        </div>
      )}
      {tab === 'garden' && (
        <div role="tabpanel" id="calm-games-panel-garden" aria-labelledby="calm-games-tab-garden">
          <SoundGarden onSessionComplete={(count) => reportGame('garden', count, count / GAME_SESSION_THRESHOLDS.garden)} />
        </div>
      )}

      {/* GAME 1: Calm Ripples */}
      {tab === 'ripples' && (
        <div
          role="tabpanel"
          id="calm-games-panel-ripples"
          aria-labelledby="calm-games-tab-ripples"
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-glow-400/25 bg-glow-500/10 px-4 py-2.5">
            <p className="text-sm font-medium text-mist-50" role="status" aria-live="polite">
              {tr(activePhrase.en, activePhrase.bn)}
            </p>
            <span className="shrink-0 text-xs font-semibold text-glow-300">
              {tr(`${tapCount} ${tapCount === 1 ? 'ripple' : 'ripples'}`, `${tapCount}টি ঢেউ`)}
            </span>
          </div>

          <div
            className="h-2 overflow-hidden rounded-full bg-night-800"
            role="progressbar"
            aria-label={tr('Round ripples', 'রাউন্ডের ঢেউ')}
            aria-valuemin={0}
            aria-valuemax={ROUND_GOAL}
            aria-valuenow={tapCount % ROUND_GOAL || (tapCount > 0 ? ROUND_GOAL : 0)}
          >
            <div
              className="h-full rounded-full bg-glow-400 transition-[width] duration-300"
              style={{
                width: `${
                  tapCount === 0
                    ? 0
                    : (((tapCount - 1) % ROUND_GOAL) + 1) * (100 / ROUND_GOAL)
                }%`,
              }}
            />
          </div>

          <div
            ref={pondRef}
            onClick={handlePondClick}
            onPointerMove={handlePondPointerMove}
            className="relative h-72 w-full cursor-pointer overflow-hidden rounded-3xl border border-night-700/80 bg-night-950/60 select-none sm:h-80"
          >
            {ripples.map((r) => (
              <span
                key={r.id}
                aria-hidden="true"
                style={{ left: `${r.x}%`, top: `${r.y}%` }}
                className={`ripple-bloom pointer-events-none absolute h-20 w-20 rounded-full border-2 ${
                  r.tone === 'glow'
                    ? 'border-glow-400/70'
                    : r.tone === 'blue'
                      ? 'border-softblue-300/70'
                      : 'border-warm-300/70'
                }`}
              />
            ))}

            {orbs.map((orb, zoneIdx) => {
              const toneClasses =
                orb.tone === 'glow'
                  ? 'border-glow-400/70 bg-glow-500/25 text-mist-50'
                  : orb.tone === 'blue'
                    ? 'border-softblue-300/70 bg-softblue-300/20 text-mist-50'
                    : 'border-warm-300/70 bg-warm-300/20 text-mist-50';
              return (
                <button
                  key={orb.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    popOrb(orb, zoneIdx);
                  }}
                  aria-label={tr(`Tap calm orb ${orb.word}: ${orb.phrase}`, `শান্ত গোলকটিতে ট্যাপ করুন ${orb.wordBn}: ${orb.phraseBn}`)}
                  style={{
                    left: `${orb.x}%`,
                    top: `${orb.y}%`,
                    width: `${orb.size}px`,
                    height: `${orb.size}px`,
                    animationDelay: `${orb.delay}s`,
                  }}
                  className={`float-orb absolute grid place-items-center rounded-full border-2 text-xs font-semibold shadow-md transition-transform hover:scale-105 active:scale-90 ${toneClasses}`}
                >
                  {tr(orb.word, orb.wordBn)}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* GAME 2: Interactive Breath Orb */}
      {tab === 'breath' && (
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
          {breathAuto && (
            <p className="sr-only" role="status" aria-live="polite">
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
                `${breathCycles}টি শ্বাস সম্পন্ন হয়েছে`,
              )}
            </span>
          </div>
        </div>
      )}

      {/* GAME 3: Nature Memory Match */}
      {tab === 'match' && (
        <div
          role="tabpanel"
          id="calm-games-panel-match"
          aria-labelledby="calm-games-tab-match"
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-mist-100" role="status" aria-live="polite">
              {tr(matchFeedback.en, matchFeedback.bn)}{' '}
              {tr(`(${matched.length}/${pairCount} pairs)`, `(${matched.length}/${pairCount} জোড়া)`)}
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
                {tr('4 pairs', '4 জোড়া')}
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
                {tr('6 pairs', '6 জোড়া')}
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
                        : tr(`Hidden card ${idx + 1}`, `লুকানো কার্ড ${idx + 1}`)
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
      )}

      {/* GAME 4: Harmonic Zen Grid */}
      {tab === 'worry' && (
        <div role="tabpanel" id="calm-games-panel-worry" aria-labelledby="calm-games-tab-worry">
          <WorryBalloon onSessionComplete={(count) => reportGame('worry', count, count)} />
        </div>
      )}

      {tab === 'grid' && (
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
                  aria-label={tr(`Zen tile ${idx + 1}${on ? ' lit' : ''}`, `জেন টাইল ${idx + 1}${on ? ' জ্বলছে' : ''}`)}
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
      )}

      {/* GAME 5: Calm Dot — one large dot, moves only when tapped */}
      {tab === 'dot' && (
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
                      `শান্ত বিন্দু, ${DOT_GOAL}টির মধ্যে ${dot.taps + 1} নম্বর ট্যাপ`,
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
      )}

      {/* GAME 6: Color + Shape Match */}
      {tab === 'colour' && (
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
                  `(${colour.matches}/${COLOUR_GOAL} মিলেছে)`,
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
      )}

      {/* GAME 7: Count Back by 3 */}
      {tab === 'countback' && (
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
      )}
    </Card>
  );
}
