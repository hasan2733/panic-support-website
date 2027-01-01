/** CalmRipples — split from CalmGames (#347); behaviour, copy (EN/BN via tr) and test ids preserved. Timers/effects are owned here and cleaned up on tab switch/unmount. */
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { toBengaliDigits } from '../../i18n/digits';
import { PENTATONIC_HZ, type CalmGameProps } from './shared';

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


export default function CalmRipples({ playTone, playChord, reportGame }: CalmGameProps) {
  const { tr } = useLanguage();
  // --- 1. Calm Ripples ---
  const rippleTimers = useRef<number[]>([]);
  useEffect(
    () => () => {
      rippleTimers.current.forEach((id) => window.clearTimeout(id));
      rippleTimers.current = [];
    },
    [],
  );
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
    rippleTimers.current.push(
      window.setTimeout(() => {
        setRipples((prev) => prev.filter((r) => r.id !== rid));
      }, 850),
    );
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

  return (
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
              {tr(`${tapCount} ${tapCount === 1 ? 'ripple' : 'ripples'}`, `${toBengaliDigits(tapCount)}টি ঢেউ`)}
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
  );
}
