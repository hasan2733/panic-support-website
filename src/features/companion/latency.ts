/**
 * Companion latency trace (local only).
 *
 * Measures the user-visible path: send/mic-stop -> first streamed
 * sentence -> voice start -> avatar lips. Marks are labels and
 * millisecond deltas only — never the user's text, the reply, or any
 * identifier — and logging is off in production builds. Tests inject
 * a clock and sink to assert ordering deterministically.
 */
export type LatencyStage =
  | 'mic-end'
  | 'stt-final'
  | 'submit'
  | 'first-sentence'
  | 'voice-start'
  | 'lips'
  | 'done'
  | 'barge-candidate'
  | 'barge-stopped';

export interface LatencyMark {
  stage: LatencyStage;
  at: number;
  /** Milliseconds since `submit` (or since the first mark). */
  ms: number;
}

export interface LatencyTrace {
  mark: (stage: LatencyStage, at?: number) => void;
  marks: () => LatencyMark[];
  /** True once every user-visible stage has a mark. */
  complete: () => boolean;
  /** Emit labels+ms to the sink when enabled; never user text. */
  log: () => void;
}

export interface LatencyTraceOptions {
  label?: string;
  now?: () => number;
  enabled?: boolean;
  sink?: (label: string, marks: LatencyMark[]) => void;
}

/** Core turn stages; mic/barge marks are extra measurements. */
const STAGES: LatencyStage[] = [
  'submit',
  'first-sentence',
  'voice-start',
  'lips',
  'done',
];

function originOf(seen: Map<LatencyStage, number>, order: LatencyStage[]): number {
  // Speech-end is the honest origin for live turns when present.
  return seen.get('mic-end') ?? seen.get('submit') ?? seen.get(order[0]) ?? 0;
}

function defaultEnabled(): boolean {
  try {
    return Boolean(import.meta.env?.DEV);
  } catch {
    return false;
  }
}

export function createLatencyTrace({
  label = 'companion',
  now = () => (typeof performance !== 'undefined' ? performance.now() : 0),
  enabled = defaultEnabled(),
  sink = (name, marks) => {
    // Labels + numbers only. Safe to leave on in dev/test logs.
    console.debug(`[${name}-latency]`, marks);
  },
}: LatencyTraceOptions = {}): LatencyTrace {
  const seen = new Map<LatencyStage, number>();
  const order: LatencyStage[] = [];

  return {
    mark: (stage, at = now()) => {
      if (seen.has(stage)) return;
      seen.set(stage, at);
      order.push(stage);
    },
    marks: () => {
      const origin = originOf(seen, order);
      return order.map((stage) => {
        const at = seen.get(stage) ?? 0;
        return { stage, at, ms: Math.max(0, Math.round(at - origin)) };
      });
    },
    complete: () => STAGES.every((stage) => seen.has(stage)),
    log: () => {
      if (!enabled) return;
      sink(
        label,
        order.map((stage) => {
          const origin = originOf(seen, order);
          const at = seen.get(stage) ?? 0;
          return { stage, at, ms: Math.max(0, Math.round(at - origin)) };
        }),
      );
    },
  };
}
