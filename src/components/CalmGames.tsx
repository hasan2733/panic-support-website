/**
 * Interactive calming games designed specifically for panic attacks,
 * anxiety spikes, and low-energy overwhelm:
 * - Zero timers, zero fail states, gentle contrast, touch-friendly.
 * - Includes: (1) Ripple Bubble Tap, (2) Trace the Breath, (3) Calm Pair Match.
 */
import { useEffect, useRef, useState } from 'react';
import { Card } from './ui';

type GameTab = 'bubbles' | 'trace' | 'match';

interface Bubble {
  id: number;
  x: number; // %
  y: number; // %
  size: number; // px
  tone: 'glow' | 'blue' | 'warm';
  phrase: string;
}

const CALM_PHRASES = [
  'Drop your shoulders',
  'Feet on the floor',
  'This wave will pass',
  'Unclench your jaw',
  'Slow out-breath',
  'Nothing to fix right now',
  'You are here',
  'Safe in this moment',
];

const PAIR_SYMBOLS = [
  { id: 'wave', label: 'Wave', glyph: '≈' },
  { id: 'leaf', label: 'Leaf', glyph: '❦' },
  { id: 'sun', label: 'Warmth', glyph: '☼' },
  { id: 'moon', label: 'Rest', glyph: '☾' },
  { id: 'star', label: 'Anchor', glyph: '✦' },
  { id: 'peak', label: 'Steady', glyph: '▲' },
];

function createBubble(id: number): Bubble {
  const tones: Bubble['tone'][] = ['glow', 'blue', 'warm'];
  return {
    id,
    x: 12 + Math.floor(Math.random() * 72),
    y: 14 + Math.floor(Math.random() * 68),
    size: 54 + Math.floor(Math.random() * 20),
    tone: tones[id % tones.length],
    phrase: CALM_PHRASES[id % CALM_PHRASES.length],
  };
}

function playSoftChime(enabled: boolean, index: number) {
  if (!enabled || typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const freqs = [261.63, 293.66, 329.63, 392.0, 440.0];
    osc.type = 'sine';
    osc.frequency.value = freqs[index % freqs.length];
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.05, ctx.currentTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.5);
    window.setTimeout(() => void ctx.close(), 600);
  } catch {
    /* ignore audio restriction */
  }
}

function shuffledDeck() {
  const deck = [...PAIR_SYMBOLS, ...PAIR_SYMBOLS].map((item, idx) => ({
    uid: `${item.id}-${idx}`,
    ...item,
  }));
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export default function CalmGames({ compact = false }: { compact?: boolean }) {
  const [tab, setTab] = useState<GameTab>('bubbles');

  // --- Game 1: Bubble Tap ---
  const nextId = useRef(6);
  const [bubbles, setBubbles] = useState<Bubble[]>(() => [
    createBubble(1),
    createBubble(2),
    createBubble(3),
    createBubble(4),
    createBubble(5),
  ]);
  const [popCount, setPopCount] = useState(0);
  const [lastPhrase, setLastPhrase] = useState('Tap any orb slowly at your own pace.');
  const [soundOn, setSoundOn] = useState(false);

  const popBubble = (b: Bubble) => {
    playSoftChime(soundOn, popCount);
    setPopCount((c) => c + 1);
    setLastPhrase(b.phrase);
    setBubbles((prev) =>
      prev.map((item) => {
        if (item.id !== b.id) return item;
        const id = nextId.current;
        nextId.current += 1;
        return createBubble(id);
      }),
    );
  };

  // --- Game 2: Trace the Breath ---
  const [traceAngle, setTraceAngle] = useState(0);
  const [tracing, setTracing] = useState(false);
  const [laps, setLapCount] = useState(0);
  const lastQuad = useRef<number>(0);
  const svgRef = useRef<SVGSVGElement>(null);

  const updateTrace = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const rad = Math.atan2(clientY - cy, clientX - cx);
    let deg = (rad * 180) / Math.PI + 90;
    if (deg < 0) deg += 360;
    setTraceAngle(deg);
    const quad = Math.floor(deg / 90);
    if (lastQuad.current === 3 && quad === 0) {
      setLapCount((c) => c + 1);
    }
    lastQuad.current = quad;
  };

  const tracePhase =
    traceAngle < 144 ? 'Breathe in slowly…' : 'Breathe out gently…';

  // --- Game 3: Calm Pair Match ---
  const [cards, setCards] = useState(() => shuffledDeck());
  const [flipped, setFlipped] = useState<number[]>([]);
  const [matched, setMatched] = useState<string[]>([]);
  const lockRef = useRef(false);

  useEffect(() => {
    if (flipped.length !== 2) return;
    const [a, b] = flipped;
    if (cards[a].id === cards[b].id) {
      setMatched((m) => [...m, cards[a].id]);
      setFlipped([]);
    } else {
      lockRef.current = true;
      const timer = window.setTimeout(() => {
        setFlipped([]);
        lockRef.current = false;
      }, 750);
      return () => window.clearTimeout(timer);
    }
  }, [flipped, cards]);

  const tapCard = (idx: number) => {
    if (lockRef.current) return;
    if (flipped.includes(idx) || matched.includes(cards[idx].id)) return;
    setFlipped((f) => [...f, idx]);
  };

  const resetMatch = () => {
    setCards(shuffledDeck());
    setFlipped([]);
    setMatched([]);
    lockRef.current = false;
  };

  return (
    <Card className={compact ? '!p-4' : ''}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-lg text-mist-50">Calm grounding games</h3>
          <p className="text-xs text-mist-500">
            Gentle, zero-pressure focus activities to settle a racing mind.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Choose a calming game">
          {(
            [
              { id: 'bubbles', label: 'Ripple tap' },
              { id: 'trace', label: 'Trace breath' },
              { id: 'match', label: 'Calm match' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`min-h-10 rounded-full border px-3 text-xs font-medium ${
                tab === item.id
                  ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                  : 'border-night-700 text-mist-500 hover:text-mist-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'bubbles' && (
        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-glow-300" role="status">
              {lastPhrase}
            </p>
            <div className="flex items-center gap-2">
              <span className="text-xs text-mist-500">{popCount} calm taps</span>
              <button
                type="button"
                aria-pressed={soundOn}
                onClick={() => setSoundOn((s) => !s)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                  soundOn
                    ? 'border-glow-400/50 bg-glow-500/20 text-glow-300'
                    : 'border-night-700 text-mist-500'
                }`}
              >
                Chime {soundOn ? 'on' : 'off'}
              </button>
            </div>
          </div>
          <div className="relative h-64 w-full overflow-hidden rounded-3xl border border-night-700/70 bg-night-950/60 select-none">
            {bubbles.map((b) => {
              const colorClass =
                b.tone === 'glow'
                  ? 'border-glow-400/50 bg-glow-500/20 text-glow-300'
                  : b.tone === 'blue'
                    ? 'border-softblue-300/50 bg-softblue-300/20 text-softblue-300'
                    : 'border-warm-300/50 bg-warm-300/20 text-warm-300';
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => popBubble(b)}
                  aria-label={`Tap calm orb: ${b.phrase}`}
                  style={{
                    left: `${b.x}%`,
                    top: `${b.y}%`,
                    width: `${b.size}px`,
                    height: `${b.size}px`,
                  }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border shadow-sm transition-transform active:scale-90 hover:scale-105 ${colorClass}`}
                >
                  <span className="sr-only">{b.phrase}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'trace' && (
        <div className="flex flex-col items-center py-2 text-center">
          <p className="mb-1 font-display text-base text-mist-50">{tracePhase}</p>
          <p className="mb-3 text-xs text-mist-500">
            Drag slowly around the ring with your finger or mouse ({laps}{' '}
            {laps === 1 ? 'cycle' : 'cycles'}).
          </p>
          <svg
            ref={svgRef}
            viewBox="0 0 200 200"
            className="h-52 w-52 touch-none select-none"
            onPointerDown={(e) => {
              setTracing(true);
              e.currentTarget.setPointerCapture(e.pointerId);
              updateTrace(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (tracing) updateTrace(e.clientX, e.clientY);
            }}
            onPointerUp={() => setTracing(false)}
            onPointerCancel={() => setTracing(false)}
          >
            <circle
              cx="100"
              cy="100"
              r="76"
              fill="none"
              stroke="currentColor"
              strokeWidth="12"
              className="text-night-700"
            />
            <circle
              cx="100"
              cy="100"
              r="76"
              fill="none"
              stroke="currentColor"
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={`${2 * Math.PI * 76}`}
              strokeDashoffset={`${2 * Math.PI * 76 * (1 - traceAngle / 360)}`}
              transform="rotate(-90 100 100)"
              className="text-glow-400"
            />
            {(() => {
              const rad = ((traceAngle - 90) * Math.PI) / 180;
              const hx = 100 + 76 * Math.cos(rad);
              const hy = 100 + 76 * Math.sin(rad);
              return (
                <circle
                  cx={hx}
                  cy={hy}
                  r="13"
                  className="fill-glow-300 stroke-night-950"
                  strokeWidth="3"
                />
              );
            })()}
          </svg>
        </div>
      )}

      {tab === 'match' && (
        <div>
          <div className="mb-3 flex items-center justify-between">
            <p className="text-xs text-mist-500">
              {matched.length === PAIR_SYMBOLS.length
                ? 'All pairs matched — take a gentle breath.'
                : `Matched ${matched.length} of ${PAIR_SYMBOLS.length} calm pairs (no timer)`}
            </p>
            <button
              type="button"
              onClick={resetMatch}
              className="rounded-full border border-night-700 px-3 py-1 text-xs font-medium text-glow-300 hover:bg-glow-500/10"
            >
              New board
            </button>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {cards.map((card, idx) => {
              const isOpen = flipped.includes(idx) || matched.includes(card.id);
              const isDone = matched.includes(card.id);
              return (
                <button
                  key={card.uid}
                  type="button"
                  onClick={() => tapCard(idx)}
                  aria-label={isOpen ? card.label : `Hidden calm card ${idx + 1}`}
                  className={`flex min-h-14 flex-col items-center justify-center rounded-2xl border p-2 transition-colors ${
                    isDone
                      ? 'border-glow-400/60 bg-glow-500/20 text-glow-300'
                      : isOpen
                        ? 'border-glow-400/40 bg-night-800 text-mist-50'
                        : 'border-night-700 bg-night-950/60 text-mist-600 hover:border-glow-400/30'
                  }`}
                >
                  <span className="text-lg leading-none">{isOpen ? card.glyph : '·'}</span>
                  {isOpen && (
                    <span className="mt-1 text-[10px] font-medium">{card.label}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </Card>
  );
}
