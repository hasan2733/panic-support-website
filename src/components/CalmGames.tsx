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
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Card } from './ui';
import WorryBalloon from './WorryBalloon';
import SoundGarden from './SoundGarden';
import OneMinuteReset from './OneMinuteReset';
import { useLanguage } from '../i18n/LanguageContext';
import {
  IconGround,
  IconHeart,
  IconLeaf,
  IconSpark,
  IconStar,
  IconWave,
} from './icons';

type GameTab = 'reset' | 'ripples' | 'breath' | 'match' | 'grid' | 'garden' | 'worry';

interface Orb {
  id: number;
  x: number;
  y: number;
  size: number;
  word: string;
  phrase: string;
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
  { word: 'Breathe', phrase: 'Drop your shoulders and soften your jaw.' },
  { word: 'Here', phrase: 'Feel your feet resting on the floor.' },
  { word: 'Pass', phrase: 'Adrenaline waves peak and pass on their own.' },
  { word: 'Steady', phrase: 'Notice the chair or floor supporting you.' },
  { word: 'Soften', phrase: 'Let your hands unclench gently.' },
  { word: 'Safe', phrase: 'You only need this single moment right now.' },
  { word: 'Anchor', phrase: 'Name one steady color you can see.' },
  { word: 'Ease', phrase: 'Longer out-breath — nothing to force.' },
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
  { id: 'calm', label: 'Calm 4–6', in: 4, hold: 0, out: 6, rest: 0 },
  { id: 'box', label: 'Box 4–4–4–4', in: 4, hold: 4, out: 4, rest: 4 },
  { id: 'relax', label: 'Relax 4–7–8', in: 4, hold: 7, out: 8, rest: 0 },
] as const;

const MATCH_CARDS = [
  { id: 'leaf', label: 'Leaf', Icon: IconLeaf },
  { id: 'wave', label: 'Wave', Icon: IconWave },
  { id: 'star', label: 'Star', Icon: IconStar },
  { id: 'heart', label: 'Heart', Icon: IconHeart },
  { id: 'spark', label: 'Light', Icon: IconSpark },
  { id: 'earth', label: 'Earth', Icon: IconGround },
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
    phrase: item.phrase,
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

export default function CalmGames({ compact = false }: { compact?: boolean }) {
  const { t } = useLanguage();
  const [tab, setTab] = useState<GameTab>('ripples');
  const [soundOn, setSoundOn] = useState(true);
  const { playTone, playChord } = useCalmAudio(soundOn);

  // --- 1. Calm Ripples ---
  const nextOrbId = useRef(7);
  const nextRippleId = useRef(1);
  const pondRef = useRef<HTMLDivElement>(null);
  const [orbs, setOrbs] = useState<Orb[]>(() =>
    ORB_ZONES.map((_, idx) => spawnOrb(idx + 1, idx)),
  );
  const [ripples, setRipples] = useState<RippleRing[]>([]);
  const [tapCount, setTapCount] = useState(0);
  const [activePhrase, setActivePhrase] = useState(
    'Tap any floating orb (or touch the pond) to send a calm ripple.',
  );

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
      playChord([261.63, 329.63, 392.0, 523.25], 1.15);
      setActivePhrase(`Round complete (${next} ripples). Keep going or rest here.`);
    } else {
      setActivePhrase(orb.phrase);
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
      ? `Breathe in (${phaseSecondsLeft}s)`
      : breathPhase === 'hold'
        ? `Hold gently (${phaseSecondsLeft}s)`
        : breathPhase === 'out'
          ? `Breathe out (${phaseSecondsLeft}s)`
          : `Rest (${phaseSecondsLeft}s)`
    : holding
      ? 'Breathe in slowly while holding…'
      : 'Press & hold orb to inhale, release to exhale';

  // --- 3. Nature Pair Match ---
  const [pairCount, setPairCount] = useState<4 | 6>(4);
  const [cards, setCards] = useState(() => shuffledDeck(4));
  const [flipped, setFlipped] = useState<number[]>([]);
  const [matched, setMatched] = useState<string[]>([]);
  const [matchFeedback, setMatchFeedback] = useState('Tap any card to begin.');
  const lockRef = useRef(false);

  useEffect(() => {
    if (flipped.length !== 2) return;
    const [a, b] = flipped;
    if (cards[a].id === cards[b].id) {
      const nextMatched = [...matched, cards[a].id];
      setMatched(nextMatched);
      setFlipped([]);
      if (nextMatched.length === pairCount) {
        playChord([261.63, 329.63, 392.0, 523.25], 1.2);
        setMatchFeedback('All pairs matched. Take one slow breath.');
      } else {
        playChord([329.63, 392.0], 0.6);
        setMatchFeedback('Matched! Find another pair.');
      }
    } else {
      lockRef.current = true;
      setMatchFeedback('Different symbols — take your time.');
      const timer = window.setTimeout(() => {
        setFlipped([]);
        setMatchFeedback('Tap any card.');
        lockRef.current = false;
      }, 850);
      return () => window.clearTimeout(timer);
    }
  }, [flipped, cards, matched, pairCount, playChord]);

  const tapCard = (idx: number) => {
    if (lockRef.current || flipped.includes(idx) || matched.includes(cards[idx].id)) {
      return;
    }
    playTone(392.0, 0.28, 0.035, false);
    if (flipped.length === 0) setMatchFeedback('Pick a second card.');
    setFlipped((f) => [...f, idx]);
  };

  const resetMatch = (nextCount: 4 | 6 = pairCount) => {
    setPairCount(nextCount);
    setCards(shuffledDeck(nextCount));
    setFlipped([]);
    setMatched([]);
    setMatchFeedback('Tap any card to begin.');
    lockRef.current = false;
  };

  // --- 4. Harmonic Zen Grid (4x4 interactive pattern tiles) ---
  const [gridActive, setGridActive] = useState<boolean[]>(() => Array(16).fill(false));
  const [gridEcho, setGridEcho] = useState<boolean[]>(() => Array(16).fill(false));
  const [gridTaps, setGridTaps] = useState(0);

  const tapZenTile = (idx: number) => {
    const freq = PENTATONIC_HZ[idx % PENTATONIC_HZ.length];
    playTone(freq, 0.6, 0.05, true);
    setGridTaps((t) => t + 1);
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

  return (
    <Card className={compact ? '!p-4' : ''}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-xl text-mist-50">Interactive calm games</h3>
          <p className="mt-0.5 text-xs text-mist-500">
            Gentle sensory grounding with soft chimes — no timers, no fail states.
          </p>
        </div>
        <button
          type="button"
          aria-pressed={soundOn}
          onClick={() => setSoundOn((s) => !s)}
          className={`min-h-10 rounded-full border px-3 text-xs font-semibold transition-colors ${
            soundOn
              ? 'border-glow-400 bg-glow-500/20 text-glow-300'
              : 'border-night-700 text-mist-500 hover:text-mist-100'
          }`}
        >
          Sound {soundOn ? 'on' : 'muted'}
        </button>
      </div>

      <button
        type="button"
        onClick={() => setTab('reset')}
        className="mb-4 flex min-h-16 w-full flex-col items-center justify-center rounded-3xl bg-glow-400 px-4 py-3 text-night-950 transition-colors hover:bg-glow-300"
      >
        <span className="text-base font-bold">{t('games.calmNow')}</span>
        <span className="text-xs font-medium opacity-80">{t('games.calmNowHint')}</span>
      </button>

      {/* Mode Tabs */}
      <div
        className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4"
        role="tablist"
        aria-label="Choose a calming game"
      >
        {(
          [
            { id: 'reset', label: t('reset.tab') },
            { id: 'ripples', label: 'Calm ripples' },
            { id: 'breath', label: 'Breath orb' },
            { id: 'match', label: 'Memory match' },
            { id: 'grid', label: 'Zen grid' },
            { id: 'garden', label: t('garden.tab') },
            { id: 'worry', label: t('worry.tab') },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`min-h-11 rounded-2xl border px-3 text-xs font-semibold transition-colors ${
              tab === item.id
                ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                : 'border-night-700 bg-night-950/40 text-mist-500 hover:text-mist-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'reset' && <OneMinuteReset />}
      {tab === 'garden' && <SoundGarden />}

      {/* GAME 1: Calm Ripples */}
      {tab === 'ripples' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-glow-400/25 bg-glow-500/10 px-4 py-2.5">
            <p className="text-sm font-medium text-mist-50" role="status" aria-live="polite">
              {activePhrase}
            </p>
            <span className="shrink-0 text-xs font-semibold text-glow-300">
              {tapCount} {tapCount === 1 ? 'ripple' : 'ripples'}
            </span>
          </div>

          <div
            className="h-2 overflow-hidden rounded-full bg-night-800"
            role="progressbar"
            aria-label="Round ripples"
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
                  aria-label={`Tap calm orb ${orb.word}: ${orb.phrase}`}
                  style={{
                    left: `${orb.x}%`,
                    top: `${orb.y}%`,
                    width: `${orb.size}px`,
                    height: `${orb.size}px`,
                    animationDelay: `${orb.delay}s`,
                  }}
                  className={`float-orb absolute grid place-items-center rounded-full border-2 text-xs font-semibold shadow-md transition-transform hover:scale-105 active:scale-90 ${toneClasses}`}
                >
                  {orb.word}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* GAME 2: Interactive Breath Orb */}
      {tab === 'breath' && (
        <div className="space-y-4 text-center">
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
                className={`min-h-10 rounded-full border px-3 text-xs font-semibold ${
                  breathModeId === m.id
                    ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                    : 'border-night-700 text-mist-500 hover:text-mist-100'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <p className="font-display text-xl text-mist-50" role="status" aria-live="polite">
            {breathInstruction}
          </p>

          <div className="flex h-56 items-center justify-center">
            <button
              type="button"
              aria-label={
                breathAuto
                  ? `Breathing orb active: ${
                      breathPhase === 'in'
                        ? 'breathe in'
                        : breathPhase === 'hold'
                          ? 'hold'
                          : breathPhase === 'out'
                            ? 'breathe out'
                            : 'rest'
                    }`
                  : holding
                    ? 'Inhaling, release to breathe out'
                    : 'Press and hold to breathe in'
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
              className="grid touch-none select-none place-items-center rounded-full border-2 border-glow-400/70 bg-glow-500/25 text-xs font-semibold text-mist-50 shadow-[0_0_40px_rgba(63,118,89,0.25)]"
            >
              {breathAuto
                ? breathPhase === 'in'
                  ? 'In'
                  : breathPhase === 'hold'
                    ? 'Hold'
                    : breathPhase === 'out'
                      ? 'Out'
                      : 'Rest'
                : holding
                  ? 'Inhaling…'
                  : 'Hold me'}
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
              className="min-h-11 rounded-2xl border border-glow-400/40 bg-glow-500/15 px-4 text-xs font-semibold text-glow-300 hover:bg-glow-500/25"
            >
              {breathAuto ? 'Switch to manual hold' : 'Start guided auto-pace'}
            </button>
            <span className="text-xs text-mist-500">
              {breathCycles} {breathCycles === 1 ? 'breath' : 'breaths'} completed
            </span>
          </div>
        </div>
      )}

      {/* GAME 3: Nature Memory Match */}
      {tab === 'match' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-mist-100" role="status" aria-live="polite">
              {matchFeedback} ({matched.length}/{pairCount} pairs)
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-pressed={pairCount === 4}
                onClick={() => resetMatch(4)}
                className={`min-h-9 rounded-full border px-3 text-xs font-medium ${
                  pairCount === 4
                    ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                    : 'border-night-700 text-mist-500'
                }`}
              >
                4 pairs
              </button>
              <button
                type="button"
                aria-pressed={pairCount === 6}
                onClick={() => resetMatch(6)}
                className={`min-h-9 rounded-full border px-3 text-xs font-medium ${
                  pairCount === 6
                    ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                    : 'border-night-700 text-mist-500'
                }`}
              >
                6 pairs
              </button>
              <button
                type="button"
                onClick={() => resetMatch(pairCount)}
                className="min-h-9 rounded-full border border-night-700 px-3 text-xs font-medium text-glow-300"
              >
                Shuffle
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
                      ? `${card.label} card, matched`
                      : isOpen
                        ? `${card.label} card`
                        : `Hidden card ${idx + 1}`
                  }
                  aria-pressed={isOpen}
                  className={`flex min-h-20 flex-col items-center justify-center rounded-2xl border-2 p-2 transition-all active:scale-95 ${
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
                      <span className="mt-1 text-[11px] font-semibold">{card.label}</span>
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
      {tab === 'worry' && <WorryBalloon />}

      {tab === 'grid' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-mist-300">
              Tap tiles to play soft notes and light calm ripples ({litCount} lit · {gridTaps} taps).
            </p>
            <button
              type="button"
              onClick={() => setGridActive(Array(16).fill(false))}
              className="min-h-9 rounded-full border border-night-700 px-3 text-xs font-medium text-glow-300"
            >
              Clear board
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
                  aria-label={`Zen tile ${idx + 1}${on ? ' lit' : ''}`}
                  className={`aspect-square min-h-14 rounded-2xl border-2 transition-all duration-200 active:scale-90 ${
                    on
                      ? 'border-glow-400 bg-glow-500/35 shadow-[0_0_20px_rgba(63,118,89,0.28)]'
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
    </Card>
  );
}
