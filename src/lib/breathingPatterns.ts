/**
 * Guided-breathing presets for Panic Mode (#310).
 *
 * Each preset states its full cycle length explicitly so tests can
 * prove the phase durations sum to it — a wrong total would make the
 * guide drift from its label (e.g. "Box 4–4–4–4" must be 16s).
 * Zero-duration phases are skipped by the guide.
 */
import type { StringKey } from '../i18n/LanguageContext';

export interface BreathPattern {
  id: string;
  labelKey: StringKey;
  /** Seconds breathing in. */
  in: number;
  /** Seconds holding after breathing in (0 = skipped). */
  hold: number;
  /** Seconds breathing out. */
  out: number;
  /** Seconds resting after breathing out (0 = skipped). */
  rest: number;
  /** Stated full cycle length in seconds: in + hold + out + rest. */
  cycleSeconds: number;
}

export const BREATH_PATTERNS: readonly BreathPattern[] = [
  {
    id: 'calm',
    labelKey: 'panic.patternCalm',
    in: 4,
    hold: 0,
    out: 6,
    rest: 0,
    cycleSeconds: 10,
  },
  {
    id: 'box',
    labelKey: 'panic.patternBox',
    in: 4,
    hold: 4,
    out: 4,
    rest: 4,
    cycleSeconds: 16,
  },
  {
    id: 'relax',
    labelKey: 'panic.patternRelax',
    in: 4,
    hold: 7,
    out: 8,
    rest: 0,
    cycleSeconds: 19,
  },
  // #174: coherent breathing (~5.5 breaths/min: 5.5s in, 5.5s out)
  // and triangle breathing (equal in / hold / out).
  {
    id: 'coherent',
    labelKey: 'panic.patternCoherent',
    in: 5.5,
    hold: 0,
    out: 5.5,
    rest: 0,
    cycleSeconds: 11,
  },
  {
    id: 'triangle',
    labelKey: 'panic.patternTriangle',
    in: 4,
    hold: 4,
    out: 4,
    rest: 0,
    cycleSeconds: 12,
  },
];

export const breathPatternCycleSeconds = (pattern: BreathPattern): number =>
  pattern.in + pattern.hold + pattern.out + pattern.rest;
