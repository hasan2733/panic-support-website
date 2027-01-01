/**
 * Shared speech timeline, phrase highlighter, and expression state
 * machine for the Joya / Joy companion.
 *
 * One segment clock drives:
 * 1. Subtitle page + highlighted phrase (EN, BN script, Roman Bangla)
 * 2. Mouth progress (`segmentProgress` 0..1) + silence/pause gating
 *    for both Avatar2D (2.5D) and Avatar3D (WebGL2)
 * 3. Expression state transitions at segment boundaries (no extra
 *    LLM call; never smiles during crisis, grief, distress, or
 *    offline/error states).
 *
 * Highlighting is **phrase-level** (sentence split into readable
 * clause/word groups). This is intentionally honest: mobile browsers
 * frequently omit `SpeechSynthesisUtterance.onboundary` word events,
 * especially for Bengali, so phrase-level highlighting locked to the
 * shared segment clock stays smooth and predictable without pretending
 * to have phoneme-exact word timestamps.
 */
import type { AvatarExpression, CompanionLang } from './companionTypes';

export type CompanionExpressionState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking-calm'
  | 'speaking-guide'
  | 'concerned'
  | 'crisis'
  | 'offline-error';

export type SpeechTimelinePace =
  'greeting' | 'normal' | 'gentle' | 'panic-guide' | 'crisis';

export interface SpeechPhrase {
  /** Exact display substring (never split mid-word). */
  text: string;
  /** Offset inside parent segment speech duration [0..1]. */
  startRatio: number;
  endRatio: number;
}

export interface SpeechSegment {
  index: number;
  displayText: string;
  spokenText: string;
  /** Start time on the shared reply clock (ms). */
  startMs: number;
  /** End time of audible speech for this segment (ms). */
  endMs: number;
  /** Silent pause after this segment (ms). */
  pauseAfterMs: number;
  phrases: SpeechPhrase[];
  expression: CompanionExpressionState;
}

export interface SpeechTimeline {
  segments: SpeechSegment[];
  /** Total span including trailing pauses between segments (ms). */
  totalDurationMs: number;
  pace: SpeechTimelinePace;
  lang: CompanionLang;
}

export interface TimelineFlags {
  muted?: boolean;
  captionOnly?: boolean;
  loading?: boolean;
  crisisPopup?: boolean;
  offline?: boolean;
  error?: boolean;
  listening?: boolean;
  thinking?: boolean;
}

export interface SpeechClockSnapshot {
  status: 'idle' | 'playing' | 'paused' | 'ended';
  elapsedMs: number;
  totalDurationMs: number;
  segmentIndex: number;
  segment: SpeechSegment | null;
  /** Active highlighted phrase inside `segment.phrases`, or -1 when inactive. */
  phraseIndex: number;
  /** 0..1 progress inside `segment.spokenText` (drives visemes on 2D + 3D). */
  segmentProgress: number;
  /** True during inter-segment punctuation/breath pauses (mouth closed). */
  inPause: boolean;
  /** True ONLY when mouth movement is allowed right now. */
  mouthAllowed: boolean;
  /** Resolved expression state at this moment/segment boundary. */
  expressionState: CompanionExpressionState;
  /** Base 3-value expression compatible with Avatar2D + Avatar3D. */
  avatarExpression: AvatarExpression;
}

const DEFAULT_PAUSE_MS: Record<SpeechTimelinePace, number> = {
  greeting: 240,
  normal: 280,
  gentle: 340,
  'panic-guide': 420,
  crisis: 360,
};

/** Approximate ms per grapheme/char by language + pace. */
const MS_PER_CHAR: Record<CompanionLang, Record<SpeechTimelinePace, number>> = {
  en: {
    greeting: 60,
    normal: 64,
    gentle: 72,
    'panic-guide': 82,
    crisis: 74,
  },
  bn: {
    greeting: 74,
    normal: 80,
    gentle: 88,
    'panic-guide': 98,
    crisis: 88,
  },
};

const DISTRESS_RE =
  /\b(sorry|heavy|hard|hurts?|grief|loss|alone|scared|afraid|terrified|overwhelm(?:ed|ing)|pain|cry(?:ing)?|bhoy|koshto|kanna|ekaki)\b|কষ্ট|ভয়|দুঃখ|কান্না|শোক|একা|ভারী|ব্যথা/i;
const GUIDE_RE =
  /\b(breathe|inhale|exhale|4[-–]6|5[-–]4[-–]3[-–]2[-–]1|ground(?:ing)?|shoulders?|jaw|feet.{0,24}floor|notice \d|sense|shash|chhara|kadh)\b|শ্বাস|ছাড়ুন|কাঁধ|চোয়াল|পায়ের পাতা|ইন্দ্রিয়|গ্রাউন্ডিং/i;

export function splitTimelineSentences(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const matches = clean.match(/[^।.!?…]+[।.!?…]+["'”’)\]]*|[^।.!?…]+$/g);
  return (matches ?? [clean]).map((s) => s.trim()).filter(Boolean);
}

/**
 * Split one segment's display text into short, natural phrase chunks
 * (whole words/clauses, Bengali + English safe) with proportional
 * [startRatio, endRatio] offsets inside the segment.
 */
export function buildPhrases(
  text: string,
  maxPhraseChars = 30,
): SpeechPhrase[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  // Prefer clause boundaries first; subdivide long clauses by words.
  const rawClauses = clean
    .split(/(?<=[,;:\u2014–—])\s+/)
    .map((c) => c.trim())
    .filter(Boolean);
  const parts: string[] = [];
  for (const clause of rawClauses) {
    if (clause.length <= maxPhraseChars) {
      parts.push(clause);
      continue;
    }
    const words = clause.split(/\s+/).filter(Boolean);
    let buf = '';
    for (const word of words) {
      if (!buf) {
        buf = word;
      } else if (buf.length + 1 + word.length <= maxPhraseChars) {
        buf = `${buf} ${word}`;
      } else {
        parts.push(buf);
        buf = word;
      }
    }
    if (buf) parts.push(buf);
  }
  const finalParts = parts.length > 0 ? parts : [clean];
  const weights = finalParts.map((p) => Math.max(1, p.length));
  const total = weights.reduce((a, b) => a + b, 0);
  let cursor = 0;
  return finalParts.map((part, i) => {
    const startRatio = cursor / total;
    cursor += weights[i];
    const endRatio = i === finalParts.length - 1 ? 1 : cursor / total;
    return { text: part, startRatio, endRatio };
  });
}

export function estimateSegmentDurationMs(
  spokenText: string,
  lang: CompanionLang,
  pace: SpeechTimelinePace,
): number {
  const clean = spokenText.replace(/\s+/g, ' ').trim();
  if (!clean) return 0;
  const bn = /[\u0980-\u09FF]/.test(clean) ? 'bn' : lang;
  const perChar = MS_PER_CHAR[bn][pace];
  return Math.max(650, Math.round(clean.length * perChar));
}

export function resolveSegmentExpression(input: {
  displayText: string;
  spokenText: string;
  pace: SpeechTimelinePace;
  mode?: 'friend' | 'panic-guide' | 'crisis' | 'medical' | string;
  emotion?: string;
  crisisActive?: boolean;
  offline?: boolean;
  error?: boolean;
}): CompanionExpressionState {
  if (
    input.crisisActive ||
    input.mode === 'crisis' ||
    input.mode === 'medical' ||
    input.pace === 'crisis'
  ) {
    return 'crisis';
  }
  const combined = `${input.displayText} ${input.spokenText}`;
  if (
    input.emotion === 'concerned' ||
    input.emotion === 'gentle-boundary' ||
    DISTRESS_RE.test(combined)
  ) {
    return 'concerned';
  }
  if (
    input.mode === 'panic-guide' ||
    input.emotion === 'calm-guide' ||
    input.pace === 'panic-guide' ||
    GUIDE_RE.test(combined)
  ) {
    return 'speaking-guide';
  }
  if (input.offline || input.error) {
    return 'offline-error';
  }
  return 'speaking-calm';
}

export function toAvatarExpression(
  state: CompanionExpressionState,
): AvatarExpression {
  switch (state) {
    case 'crisis':
    case 'concerned':
    case 'speaking-guide':
      return 'concerned';
    case 'speaking-calm':
      return 'smile';
    case 'listening':
    case 'thinking':
    case 'offline-error':
    case 'idle':
    default:
      return 'neutral';
  }
}

export interface BuildTimelineInput {
  displayText: string;
  spokenText?: string;
  lang: CompanionLang;
  pace?: SpeechTimelinePace;
  mode?: string;
  emotion?: string;
  crisisActive?: boolean;
  offline?: boolean;
  error?: boolean;
  /** Optional known duration (e.g. MP3 audio.duration * 1000). */
  totalDurationMs?: number;
  maxPhraseChars?: number;
}

export function buildSpeechTimeline(input: BuildTimelineInput): SpeechTimeline {
  const pace = input.pace ?? 'normal';
  const displaySentences = splitTimelineSentences(input.displayText);
  const spokenRaw = input.spokenText ?? input.displayText;
  const spokenSentences = splitTimelineSentences(spokenRaw);
  const count = Math.max(displaySentences.length, 0);
  const segments: SpeechSegment[] = [];
  let cursorMs = 0;

  for (let i = 0; i < count; i += 1) {
    const display = displaySentences[i];
    // Preserve display/spoken mapping when sentence counts match;
    // otherwise keep full spoken chunk aligned proportionally.
    const spoken =
      spokenSentences.length === displaySentences.length
        ? spokenSentences[i]
        : i === 0 && displaySentences.length === 1
          ? spokenRaw
          : display;
    const dur = estimateSegmentDurationMs(spoken, input.lang, pace);
    const pauseAfterMs = i < count - 1 ? DEFAULT_PAUSE_MS[pace] : 0;
    const bn = /[\u0980-\u09FF]/.test(display);
    segments.push({
      index: i,
      displayText: display,
      spokenText: spoken,
      startMs: cursorMs,
      endMs: cursorMs + dur,
      pauseAfterMs,
      phrases: buildPhrases(display, input.maxPhraseChars ?? (bn ? 26 : 30)),
      expression: resolveSegmentExpression({
        displayText: display,
        spokenText: spoken,
        pace,
        mode: input.mode,
        emotion: input.emotion,
        crisisActive: input.crisisActive,
        offline: input.offline,
        error: input.error,
      }),
    });
    cursorMs += dur + pauseAfterMs;
  }

  // Rescale cleanly if the actual MP3 duration is known up front.
  if (
    typeof input.totalDurationMs === 'number' &&
    Number.isFinite(input.totalDurationMs) &&
    input.totalDurationMs > 0 &&
    cursorMs > 0
  ) {
    const scale = input.totalDurationMs / cursorMs;
    let c = 0;
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      const speechLen = Math.max(
        100,
        Math.round((seg.endMs - seg.startMs) * scale),
      );
      const pauseLen =
        i < segments.length - 1 ? Math.round(seg.pauseAfterMs * scale) : 0;
      seg.startMs = c;
      seg.endMs = c + speechLen;
      seg.pauseAfterMs = pauseLen;
      c = seg.endMs + pauseLen;
    }
    cursorMs = c;
  }

  return { segments, totalDurationMs: cursorMs, pace, lang: input.lang };
}

/**
 * Append one streaming sentence to an active timeline without shifting
 * earlier segments' start/end timestamps.
 */
export function appendTimelineSegment(
  timeline: SpeechTimeline,
  displayText: string,
  opts: {
    spokenText?: string;
    mode?: string;
    emotion?: string;
    crisisActive?: boolean;
    offline?: boolean;
    error?: boolean;
    pauseAfterMs?: number;
  } = {},
): SpeechTimeline {
  const display = displayText.replace(/\s+/g, ' ').trim();
  if (!display) return timeline;
  const spoken = (opts.spokenText ?? display).replace(/\s+/g, ' ').trim();
  const prev = timeline.segments[timeline.segments.length - 1];
  const pauseBefore = prev
    ? prev.pauseAfterMs > 0
      ? prev.pauseAfterMs
      : DEFAULT_PAUSE_MS[timeline.pace]
    : 0;
  const nextSegments = timeline.segments.map((s, idx) =>
    idx === timeline.segments.length - 1
      ? { ...s, pauseAfterMs: pauseBefore }
      : s,
  );
  const startMs = prev ? prev.endMs + pauseBefore : 0;
  const dur = estimateSegmentDurationMs(spoken, timeline.lang, timeline.pace);
  const bn = /[\u0980-\u09FF]/.test(display);
  const newSeg: SpeechSegment = {
    index: nextSegments.length,
    displayText: display,
    spokenText: spoken,
    startMs,
    endMs: startMs + dur,
    pauseAfterMs: opts.pauseAfterMs ?? 0,
    phrases: buildPhrases(display, bn ? 26 : 30),
    expression: resolveSegmentExpression({
      displayText: display,
      spokenText: spoken,
      pace: timeline.pace,
      mode: opts.mode,
      emotion: opts.emotion,
      crisisActive: opts.crisisActive,
      offline: opts.offline,
      error: opts.error,
    }),
  };
  nextSegments.push(newSeg);
  return {
    ...timeline,
    segments: nextSegments,
    totalDurationMs: newSeg.endMs + newSeg.pauseAfterMs,
  };
}

/** Resolve idle/non-speaking expression when no segment is playing. */
export function resolveIdleExpression(
  flags: TimelineFlags,
): CompanionExpressionState {
  if (flags.crisisPopup) return 'crisis';
  if (flags.offline || flags.error) return 'offline-error';
  if (flags.thinking) return 'thinking';
  if (flags.listening) return 'listening';
  return 'idle';
}

/** Evaluate timeline state at an exact `elapsedMs` timestamp. */
export function sampleTimeline(
  timeline: SpeechTimeline | null,
  elapsedMs: number,
  status: SpeechClockSnapshot['status'],
  flags: TimelineFlags = {},
): SpeechClockSnapshot {
  const idleState = resolveIdleExpression(flags);
  if (!timeline || timeline.segments.length === 0 || status === 'idle') {
    return {
      status,
      elapsedMs: 0,
      totalDurationMs: timeline?.totalDurationMs ?? 0,
      segmentIndex: -1,
      segment: null,
      phraseIndex: -1,
      segmentProgress: 0,
      inPause: false,
      mouthAllowed: false,
      expressionState: idleState,
      avatarExpression: toAvatarExpression(idleState),
    };
  }

  const clamped = Math.max(0, Math.min(elapsedMs, timeline.totalDurationMs));
  let seg = timeline.segments[timeline.segments.length - 1];
  let inPause = false;
  for (const candidate of timeline.segments) {
    if (clamped < candidate.endMs) {
      seg = candidate;
      inPause = false;
      break;
    }
    if (clamped < candidate.endMs + candidate.pauseAfterMs) {
      seg = candidate;
      inPause = true;
      break;
    }
  }

  const segDur = Math.max(1, seg.endMs - seg.startMs);
  const rawSegProg = inPause
    ? 1
    : Math.max(0, Math.min(1, (clamped - seg.startMs) / segDur));
  const segProg = status === 'ended' ? 1 : rawSegProg;

  let phraseIdx = -1;
  if (status === 'playing' || status === 'paused') {
    phraseIdx = seg.phrases.length - 1;
    for (let i = 0; i < seg.phrases.length; i += 1) {
      if (segProg < seg.phrases[i].endRatio) {
        phraseIdx = i;
        break;
      }
    }
    if (flags.muted || flags.loading || flags.crisisPopup) {
      // Crisis popup keeps words readable, never animating mouth;
      // muted/caption-only keeps phrase highlight synced for reading.
      if (status !== 'playing' && status !== 'paused') phraseIdx = -1;
    }
  }

  const active = status === 'playing';
  const expressionState: CompanionExpressionState = flags.crisisPopup
    ? 'crisis'
    : active || status === 'paused'
      ? seg.expression
      : idleState;
  const mouthAllowed =
    active &&
    !flags.muted &&
    !flags.captionOnly &&
    !flags.loading &&
    !flags.crisisPopup &&
    !inPause;

  return {
    status,
    elapsedMs: clamped,
    totalDurationMs: timeline.totalDurationMs,
    segmentIndex: seg.index,
    segment: seg,
    phraseIndex: phraseIdx,
    segmentProgress: segProg,
    inPause,
    mouthAllowed,
    expressionState,
    avatarExpression: toAvatarExpression(expressionState),
  };
}

/**
 * Deterministic shared speech clock controller. Inject `now` in tests
 * to assert exact subtitle/mouth/expression transitions with zero flakiness.
 */
export interface SpeechTimelineClock {
  /**
   * Start the clock. With `awaitingAudio` the clock is HELD at 0
   * (mouth closed, no phrase advance) until resume() is called
   * from the real audio onStart — captions/mouth must never run
   * on a timer while playback has not actually begun.
   */
  start(timeline: SpeechTimeline, opts?: { awaitingAudio?: boolean }): void;
  append(
    displayText: string,
    opts?: Parameters<typeof appendTimelineSegment>[2],
  ): void;
  /** Re-anchor clock to the start of a specific segment (streaming handoff). */
  seekToSegment(segIndex: number): void;
  /** Re-anchor clock to one segment's real playback progress (0..1, optional actual ms). */
  syncSegmentProgress(
    segIndex: number,
    segmentProgress01: number,
    actualDurationMs?: number,
  ): void;
  /** Re-anchor clock to real audio playback progress (0..1, optional actual ms). */
  syncAudioProgress(globalProgress01: number, actualDurationMs?: number): void;
  pause(): void;
  resume(): void;
  stop(): void;
  replay(): void;
  end(): void;
  setFlags(patch: Partial<TimelineFlags>): void;
  getTimeline(): SpeechTimeline | null;
  snapshot(): SpeechClockSnapshot;
}

export function createSpeechTimelineClock(
  opts: { now?: () => number } = {},
): SpeechTimelineClock {
  const now = opts.now ?? (() => performance.now());
  let timeline: SpeechTimeline | null = null;
  let status: SpeechClockSnapshot['status'] = 'idle';
  let startedAt = 0;
  let frozenElapsedMs = 0;
  let flags: TimelineFlags = {};

  const currentElapsed = () => {
    if (status === 'playing')
      return Math.max(frozenElapsedMs, now() - startedAt);
    return frozenElapsedMs;
  };

  return {
    start(next, opts) {
      timeline = next;
      status =
        next.segments.length === 0
          ? 'idle'
          : opts?.awaitingAudio
            ? 'paused'
            : 'playing';
      frozenElapsedMs = 0;
      startedAt = now();
    },
    append(displayText, appendOpts) {
      if (!timeline) return;
      timeline = appendTimelineSegment(timeline, displayText, appendOpts);
      if (status === 'ended') {
        status = 'playing';
        startedAt = now() - frozenElapsedMs;
      }
    },
    seekToSegment(segIndex) {
      if (!timeline || segIndex < 0 || segIndex >= timeline.segments.length)
        return;
      const seg = timeline.segments[segIndex];
      frozenElapsedMs = seg.startMs;
      startedAt = now() - seg.startMs;
      if (status === 'ended' || status === 'idle') status = 'playing';
    },
    syncSegmentProgress(segIndex, segmentProgress01, actualDurationMs) {
      if (!timeline || status !== 'playing') return;
      if (segIndex < 0 || segIndex >= timeline.segments.length) return;
      const p = Math.max(0, Math.min(1, segmentProgress01));
      const target = timeline.segments[segIndex];
      const currentDur = Math.max(100, target.endMs - target.startMs);
      if (
        typeof actualDurationMs === 'number' &&
        Number.isFinite(actualDurationMs) &&
        actualDurationMs > 0 &&
        Math.abs(actualDurationMs - currentDur) > 200
      ) {
        const delta = Math.round(actualDurationMs) - currentDur;
        const nextSegs = timeline.segments.map((seg, i) => {
          if (i < segIndex) return seg;
          if (i === segIndex) {
            return { ...seg, endMs: seg.endMs + delta };
          }
          return {
            ...seg,
            startMs: seg.startMs + delta,
            endMs: seg.endMs + delta,
          };
        });
        const last = nextSegs[nextSegs.length - 1];
        timeline = {
          ...timeline,
          segments: nextSegs,
          totalDurationMs: last.endMs + last.pauseAfterMs,
        };
      }
      const seg = timeline.segments[segIndex];
      const anchoredMs = seg.startMs + p * Math.max(1, seg.endMs - seg.startMs);
      frozenElapsedMs = anchoredMs;
      startedAt = now() - anchoredMs;
    },
    syncAudioProgress(globalProgress01, actualDurationMs) {
      const current = timeline;
      if (!current || status !== 'playing') return;
      const p = Math.max(0, Math.min(1, globalProgress01));
      if (
        typeof actualDurationMs === 'number' &&
        Number.isFinite(actualDurationMs) &&
        actualDurationMs > 0 &&
        Math.abs(actualDurationMs - current.totalDurationMs) > 250 &&
        current.totalDurationMs > 0
      ) {
        const scale = actualDurationMs / current.totalDurationMs;
        let c = 0;
        const scaled = current.segments.map((seg, i) => {
          const speechLen = Math.max(
            100,
            Math.round((seg.endMs - seg.startMs) * scale),
          );
          const pauseLen =
            i < current.segments.length - 1
              ? Math.round(seg.pauseAfterMs * scale)
              : 0;
          const out = {
            ...seg,
            startMs: c,
            endMs: c + speechLen,
            pauseAfterMs: pauseLen,
          };
          c = out.endMs + pauseLen;
          return out;
        });
        timeline = { ...current, segments: scaled, totalDurationMs: c };
      }
      const anchoredMs =
        p * (timeline?.totalDurationMs ?? current.totalDurationMs);
      frozenElapsedMs = anchoredMs;
      startedAt = now() - anchoredMs;
    },
    pause() {
      if (status !== 'playing') return;
      frozenElapsedMs = currentElapsed();
      status = 'paused';
    },
    resume() {
      if (status !== 'paused' || !timeline) return;
      startedAt = now() - frozenElapsedMs;
      status = 'playing';
    },
    stop() {
      status = 'idle';
      frozenElapsedMs = 0;
      startedAt = 0;
    },
    replay() {
      if (!timeline || timeline.segments.length === 0) return;
      frozenElapsedMs = 0;
      startedAt = now();
      status = 'playing';
    },
    end() {
      if (!timeline) return;
      frozenElapsedMs = timeline.totalDurationMs;
      status = 'ended';
    },
    setFlags(patch) {
      flags = { ...flags, ...patch };
    },
    getTimeline() {
      return timeline;
    },
    snapshot() {
      return sampleTimeline(timeline, currentElapsed(), status, flags);
    },
  };
}
