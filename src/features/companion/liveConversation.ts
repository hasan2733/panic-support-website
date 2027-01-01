/**
 * Live conversation policy (pure, no DOM).
 *
 * Zone E phase 1: the loop wiring lives in CompanionPrototype; every
 * decision that can be wrong in a way a user feels — restart storms,
 * echo self-sends, terminal-vs-retryable recognition errors, Safari
 * Bangla honesty, barge-in budget — is decided here so it is unit
 * tested without a microphone. Nothing here stores audio or text:
 * callers pass the current caption/interim strings in memory only.
 */

/** Barge-in budget: VAD confirm (400ms speaking gate) + stop. */
export const BARGE_IN_CONFIRM_MS = 400;
export const BARGE_IN_STOP_BUDGET_MS = 150;
export const BARGE_IN_TOTAL_TARGET_MS =
  BARGE_IN_CONFIRM_MS + BARGE_IN_STOP_BUDGET_MS; // 550

/** Speech-end → first-audio targets (measured, never claimed). */
export const LIVE_LATENCY_TARGET = {
  p50Ms: 2500,
  p95Ms: 5000,
} as const;

/** Recognition restart loop bounds (Chrome Android ends early). */
export const RESTART_WINDOW_MS = 10_000;
export const RESTART_MAX_IN_WINDOW = 3;
export const RESTART_BACKOFF_MS = [200, 400, 800] as const;

export type RecognitionErrorKind =
  | 'aborted'
  | 'no-speech'
  | 'network'
  | 'not-allowed'
  | 'service-not-allowed'
  | 'audio-capture'
  | 'language-not-supported'
  | 'unknown';

export function classifyRecognitionError(
  error: string | undefined,
): RecognitionErrorKind {
  switch (error) {
    case 'aborted':
    case 'no-speech':
    case 'network':
    case 'not-allowed':
    case 'service-not-allowed':
    case 'audio-capture':
    case 'language-not-supported':
      return error;
    default:
      return 'unknown';
  }
}

/**
 * Terminal errors must never restart-loop: permission denied, no mic,
 * or a language the engine does not have (Safari + Bengali). Retryable
 * ones (network blip, no-speech, unknown) get the bounded restart.
 */
export function isTerminalRecognitionError(
  kind: RecognitionErrorKind,
): boolean {
  return (
    kind === 'not-allowed' ||
    kind === 'service-not-allowed' ||
    kind === 'audio-capture' ||
    kind === 'language-not-supported'
  );
}

/**
 * Safari/Apple speech engines have no Bengali. Detect the honest-copy
 * case: Bangla requested and the engine refused the language/service.
 * (Chrome BN works; EN on Safari works — neither hits this.)
 */
export function isSafariBanglaUnsupported(input: {
  speechLang: 'en' | 'bn';
  error: string | undefined;
  userAgent?: string;
}): boolean {
  if (input.speechLang !== 'bn') return false;
  const kind = classifyRecognitionError(input.error);
  if (kind !== 'language-not-supported' && kind !== 'service-not-allowed') {
    return false;
  }
  const ua = input.userAgent ?? '';
  // Chrome on iOS is WebKit too; CriOS/FxiOS still use Apple engine.
  const appleEngine =
    /iPhone|iPad|iPod/.test(ua) ||
    (/Safari/.test(ua) && !/Chrome|Chromium|Edg|OPR/.test(ua));
  return appleEngine || kind === 'language-not-supported';
}

/** Bounded restart decision for recognition `onend` while live. */
export function restartDecision(input: {
  live: boolean;
  crisisActive: boolean;
  /** Timestamps (ms) of restarts already made. */
  restartAt: readonly number[];
  now: number;
  lastError?: RecognitionErrorKind | null;
}): { restart: boolean; delayMs: number; reason: string } {
  if (!input.live) return { restart: false, delayMs: 0, reason: 'not-live' };
  if (input.crisisActive)
    return { restart: false, delayMs: 0, reason: 'crisis' };
  if (input.lastError && isTerminalRecognitionError(input.lastError)) {
    return {
      restart: false,
      delayMs: 0,
      reason: `terminal:${input.lastError}`,
    };
  }
  const recent = input.restartAt.filter(
    (t) => input.now - t < RESTART_WINDOW_MS,
  );
  if (recent.length >= RESTART_MAX_IN_WINDOW) {
    return { restart: false, delayMs: 0, reason: 'restart-budget' };
  }
  const delayMs =
    RESTART_BACKOFF_MS[Math.min(recent.length, RESTART_BACKOFF_MS.length - 1)];
  return { restart: true, delayMs, reason: 'early-end' };
}

function normalizeForEcho(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Echo / self-transcript guard: recognition that substantially repeats
 * the caption the companion is (or just was) speaking is the speaker
 * hearing itself, not the user. Requires a real overlap (≥3 shared
 * content words and ≥60% of the heard words inside the caption) so a
 * short genuine reply ("yes", "হ্যাঁ") is never suppressed, and a user
 * quoting one word back still gets through.
 */
export function isSelfTranscript(input: {
  heard: string;
  caption: string;
  /** ms since speech ended; guard only applies in the echo tail. */
  msSinceSpeechEnd: number | null;
  speaking: boolean;
}): boolean {
  if (
    !input.speaking &&
    (input.msSinceSpeechEnd === null || input.msSinceSpeechEnd > 1500)
  ) {
    return false;
  }
  const heard = normalizeForEcho(input.heard);
  const caption = new Set(normalizeForEcho(input.caption));
  if (heard.length < 3 || caption.size === 0) return false;
  const shared = heard.filter((w) => caption.has(w)).length;
  return shared >= 3 && shared / heard.length >= 0.6;
}

/**
 * What a final transcript does. Live mode auto-sends (after the
 * caller's crisis classification of every alternative); push-to-talk
 * keeps review-before-send. Empty/clipped barge-in turns recover with
 * a fixed "say that again" instead of sending noise.
 */
export function finalTranscriptAction(input: {
  live: boolean;
  text: string;
  bargedIn: boolean;
}): 'auto-send' | 'review' | 'recover-empty' | 'ignore-empty' {
  if (!input.text.trim()) {
    return input.live && input.bargedIn ? 'recover-empty' : 'ignore-empty';
  }
  return input.live ? 'auto-send' : 'review';
}

/** Percentile helper for latency reporting (sorted copy, nearest rank). */
export function percentile(
  samples: readonly number[],
  p: number,
): number | null {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const rank = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[rank];
}

export function latencySummary(samples: readonly number[]): {
  n: number;
  p50: number | null;
  p95: number | null;
  meetsTarget: boolean;
} {
  const p50 = percentile(samples, 50);
  const p95 = percentile(samples, 95);
  return {
    n: samples.length,
    p50,
    p95,
    meetsTarget:
      p50 !== null &&
      p95 !== null &&
      p50 <= LIVE_LATENCY_TARGET.p50Ms &&
      p95 <= LIVE_LATENCY_TARGET.p95Ms,
  };
}
