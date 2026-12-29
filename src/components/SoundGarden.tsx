/**
 * Sound Garden (issue #211): seven glowing tone stones.
 *
 * Tap a stone (or press number keys 1-7) to hear a gentle C-major
 * pentatonic tone, or press Listen and let a slow sequence play. There is no score,
 * no timer and no way to fail — every combination sounds calm.
 *
 * Audio is generated with WebAudio (no audio files). The AudioContext
 * is created lazily on the first tap / Listen press (browser autoplay
 * rules) and closed on unmount. The mute choice persists in
 * localStorage under 'panic-sound-garden-muted'; every 12 stone plays
 * report one count-only session to the parent (#345).
 *
 * Glow uses an inline transition, so no new CSS is required; the
 * global prefers-reduced-motion rule in index.css already collapses
 * transition durations, leaving a simple colour change.
 */
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  GAME_SESSION_THRESHOLDS,
  reachedGameThreshold,
} from '../lib/gameSessions';

export const SOUND_GARDEN_MUTED_KEY = 'panic-sound-garden-muted';

/** C-major pentatonic: C4 D4 E4 G4 A4 C5 E5 — no dissonant pairs. */
const STONES = [
  { note: 'C', frequency: 261.63 },
  { note: 'D', frequency: 293.66 },
  { note: 'E', frequency: 329.63 },
  { note: 'G', frequency: 392.0 },
  { note: 'A', frequency: 440.0 },
  { note: 'C', frequency: 523.25 },
  { note: 'E', frequency: 659.25 },
] as const;

/** Static class strings so Tailwind can see them; palette from index.css. */
const STONE_CLASSES = [
  'border-glow-400/60 bg-glow-500/25 text-mist-50',
  'border-softblue-300/60 bg-softblue-300/20 text-mist-50',
  'border-warm-300/60 bg-warm-300/20 text-mist-50',
  'border-glow-300/60 bg-glow-400/20 text-mist-50',
  'border-softblue-300/50 bg-night-800 text-mist-50',
  'border-warm-300/50 bg-night-850 text-mist-50',
  'border-glow-400/50 bg-glow-500/15 text-mist-50',
] as const;

/** Gentle wandering order for Listen mode (indexes into STONES). */
const LISTEN_PATTERN = [0, 2, 4, 3, 5, 4, 6, 4, 2, 1] as const;
const LISTEN_STEP_MS = 1600;
const GLOW_MS = 900;
/** Keep the master level low: this sits next to a panic tool. */
const MASTER_GAIN = 0.12;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.closest(
      'input, textarea, select, [contenteditable="true"], ' +
        '[contenteditable=""], [contenteditable="plaintext-only"]',
    ) !== null
  );
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(SOUND_GARDEN_MUTED_KEY) === 'true';
  } catch {
    return false;
  }
}

export default function SoundGarden({
  onSessionComplete,
}: {
  /** Called once per 12 stone plays (count only). */
  onSessionComplete?: (count: number) => void;
} = {}) {
  const { t } = useLanguage();
  const [muted, setMuted] = useState<boolean>(readMuted);
  const [listening, setListening] = useState(false);
  const [activeStone, setActiveStone] = useState<number | null>(null);
  const [announce, setAnnounce] = useState('');

  const audioRef = useRef<AudioContext | null>(null);
  const masterRef = useRef<GainNode | null>(null);
  const listenTimerRef = useRef<number | null>(null);
  const glowTimerRef = useRef<number | null>(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const playsRef = useRef(0);

  const ensureContext = (): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return null;
    if (!audioRef.current) {
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.value = MASTER_GAIN;
      master.connect(ctx.destination);
      audioRef.current = ctx;
      masterRef.current = master;
    }
    if (audioRef.current.state === 'suspended') {
      void audioRef.current.resume().catch(() => undefined);
    }
    return audioRef.current;
  };

  const glow = (index: number) => {
    setActiveStone(index);
    if (glowTimerRef.current !== null) {
      window.clearTimeout(glowTimerRef.current);
    }
    glowTimerRef.current = window.setTimeout(() => {
      setActiveStone((current) => (current === index ? null : current));
      glowTimerRef.current = null;
    }, GLOW_MS);
  };

  const playStone = (index: number, fromListen = false) => {
    playsRef.current += 1;
    if (
      reachedGameThreshold(playsRef.current, GAME_SESSION_THRESHOLDS.garden)
    ) {
      onSessionComplete?.(playsRef.current);
    }
    glow(index);
    if (!fromListen) {
      setAnnounce(t('garden.played', { n: index + 1 }));
    }
    // Muted: still glow and announce, but never create/resume audio.
    if (mutedRef.current) return;
    const ctx = ensureContext();
    const master = masterRef.current;
    if (!ctx || !master) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(STONES[index].frequency, now);

    // Soft attack, long gentle decay — like a struck singing bowl.
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.9, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.4);

    osc.connect(gain);
    gain.connect(master);
    osc.start(now);
    osc.stop(now + 2.5);
  };

  const playStoneRef = useRef(playStone);
  playStoneRef.current = playStone;

  // Number keys 1-7 play stones while Sound Garden is on screen.
  // Never fire while typing, with modifier keys, or on key repeat.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      if (isTypingTarget(event.target)) return;
      if (!/^[1-7]$/.test(event.key)) return;
      playStoneRef.current(Number(event.key) - 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const stopListening = (announceStop = true) => {
    if (listenTimerRef.current !== null) {
      window.clearInterval(listenTimerRef.current);
      listenTimerRef.current = null;
    }
    setListening(false);
    if (announceStop) setAnnounce(t('garden.listeningStopped'));
  };

  const startListening = () => {
    // Create/resume audio inside the click handler (autoplay policy),
    // unless muted — then Listen is a silent, visual-only sequence.
    if (!mutedRef.current) ensureContext();
    setListening(true);
    setAnnounce(t('garden.listening'));
    let step = 0;
    playStone(LISTEN_PATTERN[0], true);
    listenTimerRef.current = window.setInterval(() => {
      step = (step + 1) % LISTEN_PATTERN.length;
      playStone(LISTEN_PATTERN[step], true);
    }, LISTEN_STEP_MS);
  };

  const toggleMuted = () => {
    const next = !muted;
    setMuted(next);
    mutedRef.current = next;
    try {
      localStorage.setItem(SOUND_GARDEN_MUTED_KEY, String(next));
    } catch {
      // Storage unavailable: the choice still applies this session.
    }
    setAnnounce(t(next ? 'garden.muted' : 'garden.unmuted'));
  };

  // Stop Listen mode, pending glow and all audio when leaving the page.
  useEffect(() => {
    return () => {
      if (listenTimerRef.current !== null) {
        window.clearInterval(listenTimerRef.current);
        listenTimerRef.current = null;
      }
      if (glowTimerRef.current !== null) {
        window.clearTimeout(glowTimerRef.current);
        glowTimerRef.current = null;
      }
      const ctx = audioRef.current;
      audioRef.current = null;
      masterRef.current = null;
      if (ctx && ctx.state !== 'closed') {
        void ctx.close().catch(() => undefined);
      }
    };
  }, []);

  return (
    <div className="space-y-3">
      <p className="text-sm text-mist-300">{t('garden.intro')}</p>
      <p className="text-xs text-mist-500">{t('garden.keyboardHint')}</p>

      <div
        className="flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-night-700 bg-night-950/60 px-4 py-6"
        role="group"
        aria-label={t('garden.stonesLabel')}
      >
        {STONES.map((stone, index) => {
          const isActive = activeStone === index;
          return (
            <button
              key={`${stone.note}-${stone.frequency}`}
              type="button"
              aria-pressed={isActive}
              aria-label={t('garden.stone', { n: index + 1 })}
              aria-keyshortcuts={String(index + 1)}
              onClick={() => playStone(index)}
              className={`sound-stone-glow flex h-20 w-20 min-h-16 min-w-16 flex-col items-center justify-center gap-1 rounded-full border text-base font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-glow-400 sm:h-24 sm:w-24 ${STONE_CLASSES[index]}`}
              style={{
                transition:
                  'transform 450ms ease-out, box-shadow 450ms ease-out, background-color 450ms ease-out',
                transform: isActive ? 'scale(1.1)' : 'scale(1)',
                boxShadow: isActive
                  ? '0 0 28px 6px rgba(139, 195, 158, 0.55)'
                  : '0 0 10px 0 rgba(139, 195, 158, 0.18)',
              }}
            >
              <span aria-hidden="true">{stone.note}</span>
              <kbd
                aria-hidden="true"
                className="rounded border border-current/40 px-1.5 text-xs font-medium opacity-80"
              >
                {index + 1}
              </kbd>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={listening ? () => stopListening() : startListening}
          aria-pressed={listening}
          className="min-h-11 rounded-2xl bg-glow-400 px-5 text-sm font-semibold text-on-accent hover:bg-glow-300"
        >
          {listening ? t('garden.stopListening') : t('garden.listen')}
        </button>
        <button
          type="button"
          onClick={toggleMuted}
          aria-pressed={muted}
          className="min-h-11 rounded-2xl border border-night-700 px-5 text-sm font-medium text-mist-300 hover:text-mist-50"
        >
          {muted ? t('garden.unmute') : t('garden.mute')}
        </button>
      </div>

      <p className="text-xs text-mist-500">{t('garden.privacy')}</p>
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>
    </div>
  );
}
