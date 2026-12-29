/**
 * Shared calm-audio engine for every game (#346).
 *
 * One lazily-created AudioContext (created only inside a user gesture,
 * never on mount), one master gain, and one persisted sound preference
 * (muted + volume) shared by CalmGames and Sound Garden — muting in
 * any game mutes all of them, across reloads.
 *
 * The storage keys keep their original Sound Garden names on purpose:
 * existing users' mute/volume choices are the migration — they are
 * read as-is, so nobody who muted yesterday hears a chime today.
 * dataStores already registers both keys for export/wipe.
 */
import { useCallback, useEffect, useState } from 'react';

export const CALM_SOUND_MUTED_KEY = 'panic-sound-garden-muted';
export const CALM_SOUND_VOLUME_KEY = 'panic-sound-garden-volume';
/** Legacy names kept for existing imports/tests. */
export const SOUND_GARDEN_MUTED_KEY = CALM_SOUND_MUTED_KEY;
export const SOUND_GARDEN_VOLUME_KEY = CALM_SOUND_VOLUME_KEY;
/** 100 keeps the pre-#323 loudness for existing users. */
export const CALM_SOUND_DEFAULT_VOLUME = 100;
export const SOUND_GARDEN_DEFAULT_VOLUME = CALM_SOUND_DEFAULT_VOLUME;

/** Keep the master level low: this sits next to a panic tool. */
export const CALM_MASTER_GAIN = 0.12;

export interface CalmSoundPreference {
  muted: boolean;
  volume: number;
}

const PREF_EVENT = 'panic-calm-sound-preference';

export function readCalmSoundPreference(): CalmSoundPreference {
  let muted = false;
  let volume = CALM_SOUND_DEFAULT_VOLUME;
  try {
    muted = localStorage.getItem(CALM_SOUND_MUTED_KEY) === 'true';
    const raw = localStorage.getItem(CALM_SOUND_VOLUME_KEY);
    if (raw !== null) {
      const parsed = Number(raw);
      volume = Number.isFinite(parsed)
        ? Math.min(100, Math.max(0, Math.round(parsed)))
        : CALM_SOUND_DEFAULT_VOLUME;
    }
  } catch {
    // Storage unavailable: calm defaults for this session.
  }
  return { muted, volume };
}

function persist(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage unavailable: the choice still applies this session.
  }
}

function announcePreference(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(PREF_EVENT));
  }
}

export function setCalmSoundMuted(muted: boolean): void {
  persist(CALM_SOUND_MUTED_KEY, String(muted));
  announcePreference();
}

export function setCalmSoundVolume(volume: number): number {
  const clamped = Math.min(100, Math.max(0, Math.round(volume)));
  persist(CALM_SOUND_VOLUME_KEY, String(clamped));
  if (masterGain) masterGain.gain.value = CALM_MASTER_GAIN * (clamped / 100);
  announcePreference();
  return clamped;
}

/** Live shared preference: every mounted game sees the same choice. */
export function useCalmSoundPreference(): {
  muted: boolean;
  volume: number;
  setMuted: (muted: boolean) => void;
  setVolume: (volume: number) => void;
} {
  const [pref, setPref] = useState<CalmSoundPreference>(
    readCalmSoundPreference,
  );
  useEffect(() => {
    const sync = () => setPref(readCalmSoundPreference());
    sync();
    window.addEventListener(PREF_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(PREF_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const setMuted = useCallback((muted: boolean) => {
    setPref((p) => ({ ...p, muted }));
    setCalmSoundMuted(muted);
  }, []);
  const setVolume = useCallback((volume: number) => {
    const clamped = setCalmSoundVolume(volume);
    setPref((p) => ({ ...p, volume: clamped }));
  }, []);
  return { muted: pref.muted, volume: pref.volume, setMuted, setVolume };
}

// --- Shared AudioContext (refcounted so tab switches don't kill it) ---
let sharedContext: AudioContext | null = null;
let masterGain: GainNode | null = null;
let holders = 0;

/** Register a mounted game; pair with releaseCalmAudio on unmount. */
export function acquireCalmAudio(): void {
  holders += 1;
}

/** Last game unmounted: close the context and forget it. */
export function releaseCalmAudio(): void {
  holders = Math.max(0, holders - 1);
  if (holders > 0) return;
  const ctx = sharedContext;
  sharedContext = null;
  masterGain = null;
  if (ctx && ctx.state !== 'closed') {
    void ctx.close().catch(() => undefined);
  }
}

/**
 * The one context, created lazily. Call only from a user gesture (or a
 * sequence the user started) and only when not muted — muted games
 * must never create/resume audio. Resumes a suspended context.
 */
export function ensureCalmAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  try {
    if (!sharedContext || sharedContext.state === 'closed') {
      sharedContext = new Ctor();
      masterGain = sharedContext.createGain();
      masterGain.gain.value =
        CALM_MASTER_GAIN * (readCalmSoundPreference().volume / 100);
      masterGain.connect(sharedContext.destination);
    }
    if (sharedContext.state === 'suspended') {
      void sharedContext.resume().catch(() => undefined);
    }
    return sharedContext;
  } catch {
    return null;
  }
}

export interface CalmToneOptions {
  duration?: number;
  /** Peak gain before the shared volume scaling. */
  peak?: number;
  overtone?: boolean;
  attack?: number;
  /** Route through the shared master gain (Sound Garden stones). */
  throughMaster?: boolean;
  stopAfter?: number;
}

/** One soft-attack pentatonic tone; silent (no context) while muted. */
export function playCalmTone(freq: number, options: CalmToneOptions = {}): void {
  if (readCalmSoundPreference().muted) return;
  const ctx = ensureCalmAudioContext();
  if (!ctx) return;
  const {
    duration = 0.65,
    peak = 0.055,
    overtone = true,
    attack = 0.03,
    throughMaster = false,
    stopAfter,
  } = options;
  try {
    const now = ctx.currentTime;
    const volumeScale = throughMaster
      ? 1
      : readCalmSoundPreference().volume / 100;
    const destination: AudioNode =
      throughMaster && masterGain ? masterGain : ctx.destination;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(throughMaster ? 0.0001 : 0.001, now);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.0001, peak * volumeScale),
      now + attack,
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(destination);
    osc.start(now);
    osc.stop(now + (stopAfter ?? duration + 0.03));

    if (overtone) {
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(freq * 2, now);
      gain2.gain.setValueAtTime(0.0005, now);
      gain2.gain.exponentialRampToValueAtTime(
        Math.max(0.0001, peak * 0.25 * volumeScale),
        now + 0.02,
      );
      gain2.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.6);
      osc2.connect(gain2);
      gain2.connect(destination);
      osc2.start(now);
      osc2.stop(now + duration * 0.65);
    }
  } catch {
    /* ignore Web Audio errors */
  }
}

export function playCalmChord(freqs: number[], duration = 1.1): void {
  freqs.forEach((f, idx) => {
    window.setTimeout(
      () => playCalmTone(f, { duration, peak: 0.035, overtone: false }),
      idx * 55,
    );
  });
}

/**
 * Hook form for games: holds the shared engine while mounted and
 * exposes tone/chord helpers honouring the shared preference.
 */
export function useCalmAudio() {
  useEffect(() => {
    acquireCalmAudio();
    return releaseCalmAudio;
  }, []);
  const playTone = useCallback(
    (freq: number, duration = 0.65, volume = 0.055, overtone = true) =>
      playCalmTone(freq, { duration, peak: volume, overtone }),
    [],
  );
  const playChord = useCallback(
    (freqs: number[], duration = 1.1) => playCalmChord(freqs, duration),
    [],
  );
  return { playTone, playChord };
}
