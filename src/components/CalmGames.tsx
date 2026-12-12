/**
 * Calm grounding games for moments when reading or deciding feels hard.
 * One visible step at a time, large tap targets, no timer and no fail state.
 */
import { useEffect, useRef, useState } from 'react';
import { Card } from './ui';

type GameTab = 'bubbles' | 'trace' | 'match';

interface Bubble {
  id: number;
  slot: number;
  phrase: string;
}

const TAP_GOAL = 8;
const BUBBLE_SLOTS = [
  { x: 24, y: 30, size: 104 },
  { x: 74, y: 26, size: 92 },
  { x: 50, y: 72, size: 112 },
];
const CALM_PHRASES = [
  'Feet on the floor',
  'Drop your shoulders',
  'Loosen your jaw',
  'Look around slowly',
  'Feel the chair under you',
  'Let your hands rest',
  'One slow breath out',
  'You only need this step',
];
const PAIR_SYMBOLS = [
  { id: 'wave', label: 'Wave', glyph: '≈' },
  { id: 'leaf', label: 'Leaf', glyph: '❦' },
  { id: 'sun', label: 'Sun', glyph: '☼' },
  { id: 'moon', label: 'Moon', glyph: '☾' },
];
const FOCUS =
  'focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-glow-300';

function createBubble(id: number, slot: number): Bubble {
  return { id, slot, phrase: CALM_PHRASES[id % CALM_PHRASES.length] };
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
    gain.gain.exponentialRampToValueAtTime(0.04, ctx.currentTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.5);
    window.setTimeout(() => void ctx.close(), 600);
  } catch {
    /* Sound is optional; ignore browser restrictions. */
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

function Progress({ value, total, label }: { value: number; total: number; label: string }) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <span className="text-base font-semibold text-mist-100">{label}</span>
        <span className="text-base text-mist-300">
          {value} / {total}
        </span>
      </div>
      <div
        className="h-3 overflow-hidden rounded-full bg-night-800"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={value}
      >
        <div
          className="h-full rounded-full bg-glow-400 transition-[width] duration-300 motion-reduce:transition-none"
          style={{ width: `${total ? (value / total) * 100 : 0}%` }}
        />
      </div>
    </div>
  );
}

function Step({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-3xl border border-glow-400/30 bg-glow-500/10 px-4 py-3 text-center text-xl font-bold leading-snug text-mist-50 sm:text-2xl">
      {children}
    </p>
  );
}

export default function CalmGames({ compact = false }: { compact?: boolean }) {
  const [tab, setTab] = useState<GameTab>('bubbles');

  // Game 1: tap one clearly highlighted, very large circle.
  const nextId = useRef(3);
  const [bubbles, setBubbles] = useState<Bubble[]>(() => [
    createBubble(0, 0),
    createBubble(1, 1),
    createBubble(2, 2),
  ]);
  const [popCount, setPopCount] = useState(0);
  const [lastPhrase, setLastPhrase] = useState('Tap the bright circle.');
  const [soundOn, setSoundOn] = useState(false);
  const targetSlot = popCount % BUBBLE_SLOTS.length;
  const tapDone = popCount >= TAP_GOAL;

  const popBubble = (bubble: Bubble) => {
    if (tapDone) return;
    playSoftChime(soundOn, popCount);
    const nextCount = popCount + 1;
    setPopCount(nextCount);
    setLastPhrase(
      nextCount >= TAP_GOAL ? 'Done. Rest here for a moment.' : bubble.phrase,
    );
    setBubbles((prev) =>
      prev.map((item) => {
        if (item.id !== bubble.id) return item;
        const id = nextId.current;
        nextId.current += 1;
        return createBubble(id, item.slot);
      }),
    );
  };

  const restartTaps = () => {
    setPopCount(0);
    setLastPhrase('Tap the bright circle.');
  };

  // Game 2: drag around the ring, or use one large tap button instead.
  const [traceAngle, setTraceAngle] = useState(0);
  const [tracing, setTracing] = useState(false);
  const [laps, setLapCount] = useState(0);
  const lastQuad = useRef(0);
  const svgRef = useRef<SVGSVGElement>(null);
  const tracePhase = traceAngle < 144 ? 'Breathe in' : 'Breathe out';

  const updateTrace = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const rad = Math.atan2(
      clientY - (rect.top + rect.height / 2),
      clientX - (rect.left + rect.width / 2),
    );
    let deg = (rad * 180) / Math.PI + 90;
    if (deg < 0) deg += 360;
    setTraceAngle(deg);
    const quad = Math.floor(deg / 90);
    if (lastQuad.current === 3 && quad === 0) setLapCount((c) => c + 1);
    lastQuad.current = quad;
  };

  const stepTrace = () => {
    setTraceAngle((angle) => {
      const next = angle + 30;
      if (next >= 360) {
        setLapCount((c) => c + 1);
        lastQuad.current = 0;
        return next - 360;
      }
      lastQuad.current = Math.floor(next / 90);
      return next;
    });
  };

  // Game 3: only four pairs, with plain feedback and no penalty.
  const [cards, setCards] = useState(() => shuffledDeck());
  const [flipped, setFlipped] = useState<number[]>([]);
  const [matched, setMatched] = useState<string[]>([]);
  const [matchFeedback, setMatchFeedback] = useState('Tap one card.');
  const lockRef = useRef(false);

  useEffect(() => {
    if (flipped.length !== 2) return;
    const [a, b] = flipped;
    if (cards[a].id === cards[b].id) {
      const nextMatched = [...matched, cards[a].id];
      setMatched(nextMatched);
      setFlipped([]);
      setMatchFeedback(
        nextMatched.length === PAIR_SYMBOLS.length
          ? 'All matched. Well done.'
          : 'Same. Good. Tap another card.',
      );
    } else {
      lockRef.current = true;
      setMatchFeedback('Not the same. That is okay.');
      const timer = window.setTimeout(() => {
        setFlipped([]);
        setMatchFeedback('Tap one card.');
        lockRef.current = false;
      }, 1100);
      return () => window.clearTimeout(timer);
    }
  }, [flipped, cards, matched]);

  const tapCard = (idx: number) => {
    if (lockRef.current || flipped.includes(idx) || matched.includes(cards[idx].id)) return;
    if (flipped.length === 0) setMatchFeedback('Now tap one more card.');
    setFlipped((f) => [...f, idx]);
  };

  const resetMatch = () => {
    setCards(shuffledDeck());
    setFlipped([]);
    setMatched([]);
    setMatchFeedback('Tap one card.');
    lockRef.current = false;
  };

  return (
    <Card className={compact ? '!p-4' : ''}>
      <div className="mb-4">
        <h3 className="font-display text-2xl text-mist-50">Calm grounding games</h3>
        <p className="mt-1 text-base text-mist-300">Pick one. No timer. No wrong move.</p>
      </div>

      <div className="mb-5 grid grid-cols-3 gap-2" role="tablist" aria-label="Choose a calming game">
        {(
          [
            { id: 'bubbles', label: 'Tap', icon: '●' },
            { id: 'trace', label: 'Breathe', icon: '○' },
            { id: 'match', label: 'Match', icon: '▦' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`min-h-16 rounded-3xl border px-2 text-lg font-bold transition-colors motion-reduce:transition-none ${FOCUS} ${
              tab === item.id
                ? 'border-glow-300 bg-glow-500/25 text-glow-200'
                : 'border-night-700 bg-night-950/50 text-mist-300 hover:text-mist-50'
            }`}
          >
            <span aria-hidden="true" className="mr-1 text-xl">{item.icon}</span>
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'bubbles' && (
        <div className="space-y-4">
          <Step>{tapDone ? 'Done. Rest here.' : 'Tap the bright circle'}</Step>
          <Progress value={Math.min(popCount, TAP_GOAL)} total={TAP_GOAL} label="Calm taps" />
          <p className="min-h-8 text-center text-xl font-semibold text-glow-200" role="status" aria-live="polite">
            {lastPhrase}
          </p>
          <div className="relative h-80 w-full overflow-hidden rounded-[2rem] border border-night-700/70 bg-night-950/60 select-none">
            {bubbles.map((bubble) => {
              const slot = BUBBLE_SLOTS[bubble.slot];
              const isTarget = bubble.slot === targetSlot && !tapDone;
              return (
                <button
                  key={bubble.id}
                  type="button"
                  onClick={() => popBubble(bubble)}
                  disabled={tapDone}
                  aria-label={isTarget ? 'Tap the bright circle' : 'Tap a calm circle'}
                  style={{
                    left: `${slot.x}%`,
                    top: `${slot.y}%`,
                    width: `${slot.size}px`,
                    height: `${slot.size}px`,
                  }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-4 transition-transform duration-200 active:scale-90 motion-reduce:transition-none ${FOCUS} ${
                    isTarget
                      ? 'border-glow-200 bg-glow-400/40 shadow-[0_0_36px_rgba(120,220,170,0.45)]'
                      : 'border-softblue-300/40 bg-softblue-300/15 opacity-70'
                  }`}
                >
                  <span aria-hidden="true" className="text-4xl text-mist-50">{isTarget ? '●' : '○'}</span>
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={soundOn}
              onClick={() => setSoundOn((s) => !s)}
              className={`min-h-14 rounded-2xl border border-night-700 px-3 text-base font-bold text-mist-100 ${FOCUS}`}
            >
              Sound {soundOn ? 'on' : 'off'}
            </button>
            <button
              type="button"
              onClick={restartTaps}
              className={`min-h-14 rounded-2xl border border-night-700 px-3 text-base font-bold text-glow-200 ${FOCUS}`}
            >
              Start again
            </button>
          </div>
        </div>
      )}

      {tab === 'trace' && (
        <div className="space-y-4 text-center">
          <Step>{tracePhase}</Step>
          <p className="text-base text-mist-300">Drag around the ring, or tap the big button.</p>
          <svg
            ref={svgRef}
            viewBox="0 0 200 200"
            role="img"
            aria-label={`Breathing ring. ${tracePhase}. ${laps} full ${laps === 1 ? 'round' : 'rounds'} done.`}
            className="mx-auto h-64 w-64 max-w-full touch-none select-none sm:h-72 sm:w-72"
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
            <circle cx="100" cy="100" r="76" fill="none" stroke="currentColor" strokeWidth="16" className="text-night-800" />
            <circle
              cx="100"
              cy="100"
              r="76"
              fill="none"
              stroke="currentColor"
              strokeWidth="16"
              strokeLinecap="round"
              strokeDasharray={`${2 * Math.PI * 76}`}
              strokeDashoffset={`${2 * Math.PI * 76 * (1 - traceAngle / 360)}`}
              transform="rotate(-90 100 100)"
              className="text-glow-400"
            />
            {(() => {
              const rad = ((traceAngle - 90) * Math.PI) / 180;
              return (
                <circle
                  cx={100 + 76 * Math.cos(rad)}
                  cy={100 + 76 * Math.sin(rad)}
                  r="16"
                  className="fill-glow-200 stroke-night-950"
                  strokeWidth="4"
                />
              );
            })()}
          </svg>
          <Progress value={Math.round(traceAngle / 30)} total={12} label="This round" />
          <button
            type="button"
            onClick={stepTrace}
            className={`min-h-16 w-full rounded-3xl bg-glow-500/25 px-4 text-xl font-bold text-glow-100 ring-1 ring-glow-300/60 ${FOCUS}`}
          >
            Tap to move slowly
          </button>
          <p className="text-base text-mist-300" role="status" aria-live="polite">
            {laps} full {laps === 1 ? 'round' : 'rounds'} done
          </p>
        </div>
      )}

      {tab === 'match' && (
        <div className="space-y-4">
          <Step>{matchFeedback}</Step>
          <Progress value={matched.length} total={PAIR_SYMBOLS.length} label="Pairs found" />
          <div className="grid grid-cols-4 gap-2 sm:gap-3">
            {cards.map((card, idx) => {
              const isOpen = flipped.includes(idx) || matched.includes(card.id);
              const isDone = matched.includes(card.id);
              return (
                <button
                  key={card.uid}
                  type="button"
                  onClick={() => tapCard(idx)}
                  disabled={isDone}
                  aria-label={isOpen ? `${card.label} card` : `Hidden card ${idx + 1}`}
                  aria-pressed={isOpen}
                  className={`flex min-h-24 flex-col items-center justify-center rounded-3xl border-2 p-2 transition-colors motion-reduce:transition-none ${FOCUS} ${
                    isDone
                      ? 'border-glow-300 bg-glow-500/25 text-glow-100'
                      : isOpen
                        ? 'border-glow-400/70 bg-night-800 text-mist-50'
                        : 'border-night-700 bg-night-950/70 text-mist-400 hover:border-glow-400/50'
                  }`}
                >
                  <span aria-hidden="true" className="text-4xl leading-none">{isOpen ? card.glyph : '?'}</span>
                  <span className="mt-2 min-h-5 text-sm font-bold">{isOpen ? card.label : 'Tap'}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={resetMatch}
            className={`min-h-14 w-full rounded-2xl border border-night-700 px-3 text-base font-bold text-glow-200 ${FOCUS}`}
          >
            New cards
          </button>
        </div>
      )}
    </Card>
  );
}
