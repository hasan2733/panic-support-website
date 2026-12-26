/**
 * Auto-route for keyless (free, no-key) chat models.
 *
 * The model the user selected is tried first (unless it is cooling down
 * after a recent failure — see health memory below). If it fails for any
 * reason — a rate limit (402/429), another HTTP error, a network failure,
 * a timeout, or an empty "could not generate" reply — the next keyless
 * model in the fallback chain is tried automatically, with no manual
 * retry and without re-sending or re-saving the user's message. If every
 * cloud keyless model fails, the on-device Offline CBT Guide answers
 * instead, so a keyless send always produces a reply.
 *
 * Fallback order (after the selected model): the LLM7 models come before
 * Pollinations, whose anonymous tier allows roughly one message per 45s,
 * so burning a Pollinations attempt while LLM7 may still answer would
 * waste that scarce slot. Within LLM7, Mistral Nemo ("Fast") goes first,
 * then GPT-OSS 20B ("Balanced"), then Gemma 4 31B (best quality, slowest
 * to first token). Pollinations' reasoning model is last because it is
 * the slowest. Live-discovered extra models are only tried when the user
 * selected one themselves; their reliability is unknown, so they are not
 * added to everyone else's chain.
 *
 * Two reliability refinements on top of the static order:
 *
 * - Provider-down deferral: a 5xx / network failure is a property of the
 *   provider, not the model, so the remaining models of that provider
 *   are deferred behind the other provider instead of being tried next
 *   (three doomed LLM7 attempts would otherwise delay Pollinations by
 *   up to ~45s). Deferred models stay in the queue as a last resort.
 *   Rate limits and timeouts do NOT defer: a 429 is usually per-model
 *   quota, and a slow 31B model says nothing about a fast model on the
 *   same provider.
 * - Health memory: recent failures put a model into a short cooldown
 *   (rate limit 60s, provider-down 30s, timeout 20s, other/empty 15s,
 *   doubling on consecutive failures, capped at 5 minutes; a provider
 *   `Retry-After` overrides the base). Cooling models are ordered after
 *   healthy ones in the next chain — including the selected model, so a
 *   second message inside Pollinations' 45s window does not waste its
 *   first attempt on a guaranteed 429. A success clears the record.
 *   Memory is in-session only: cooldowns are minutes long, so persisting
 *   them across reloads would mostly punish models that already healed.
 */
import { KEYLESS_MODELS, type KeylessModelOption } from './chatProvider';

/**
 * How long one keyless attempt may wait for the response to start
 * (headers / first streamed piece) before routing to the next model.
 * Free models are slow to first token at busy times, but a person in a
 * panic wave should not wait longer than this on a silent model when a
 * faster fallback exists.
 */
export const KEYLESS_FIRST_RESPONSE_TIMEOUT_MS = 15_000;
/** How long a started stream may go quiet between pieces. */
export const KEYLESS_STREAM_IDLE_TIMEOUT_MS = 10_000;
/**
 * Hard cap on one model attempt, including a non-streaming retry after a
 * broken stream. Without it a slow-drip stream (each piece just inside
 * the idle limit) could hold the send open indefinitely.
 */
export const KEYLESS_ATTEMPT_TOTAL_TIMEOUT_MS = 45_000;
/**
 * Back-compat name: the per-attempt timeout callers used to apply to the
 * whole request. It is now the first-response timeout.
 */
export const KEYLESS_ATTEMPT_TIMEOUT_MS = KEYLESS_FIRST_RESPONSE_TIMEOUT_MS;

/** Built-in cloud keyless models in fallback order (selected excluded). */
export const KEYLESS_FALLBACK_ORDER: readonly string[] = [
  'llm7:mistral-Nemo-Instruct-2407',
  'llm7:gpt-oss:20b',
  'llm7:gemma4:31b',
  'pollinations:openai',
  'pollinations:ovh-reasoning',
];

/** Why a keyless attempt failed; drives deferral and cooldown length. */
export type KeylessFailureKind =
  'rate-limit' | 'provider-down' | 'timeout' | 'empty' | 'other';

/**
 * Error type attempts can throw to tell the router what happened.
 * Plain errors are classified by {@link classifyKeylessFailure}.
 */
export class KeylessAttemptError extends Error {
  readonly kind: KeylessFailureKind;
  readonly status?: number;
  /** Provider-supplied `Retry-After`, when present. */
  readonly retryAfterMs?: number;

  constructor(
    message: string,
    kind: KeylessFailureKind,
    options: { status?: number; retryAfterMs?: number } = {},
  ) {
    super(message);
    this.name = 'KeylessAttemptError';
    this.kind = kind;
    this.status = options.status;
    this.retryAfterMs = options.retryAfterMs;
  }
}

/** Builds the router error for a non-OK HTTP response from a provider. */
export function keylessHttpError(
  model: KeylessModelOption,
  status: number,
  retryAfterHeader?: string | null,
): KeylessAttemptError {
  const kind: KeylessFailureKind =
    status === 402 || status === 429
      ? 'rate-limit'
      : status >= 500
        ? 'provider-down'
        : 'other';
  let retryAfterMs: number | undefined;
  if (retryAfterHeader) {
    const seconds = Number(retryAfterHeader);
    if (Number.isFinite(seconds) && seconds > 0) {
      retryAfterMs = Math.min(seconds * 1000, 10 * 60_000);
    } else {
      const at = Date.parse(retryAfterHeader);
      if (!Number.isNaN(at)) {
        retryAfterMs = Math.min(Math.max(at - Date.now(), 0), 10 * 60_000);
      }
    }
  }
  return new KeylessAttemptError(
    `${model.label} is temporarily unavailable (${status}).`,
    kind,
    { status, retryAfterMs },
  );
}

export function classifyKeylessFailure(error: unknown): KeylessFailureKind {
  if (error instanceof KeylessAttemptError) return error.kind;
  // fetch() rejects with a TypeError when the network/provider is
  // unreachable — a provider-level failure, not a model-level one.
  if (error instanceof TypeError) return 'provider-down';
  return 'other';
}

interface KeylessHealth {
  consecutiveFailures: number;
  cooldownUntil: number;
}

const health = new Map<string, KeylessHealth>();

const COOLDOWN_BASE_MS: Record<KeylessFailureKind, number> = {
  // Pollinations' anonymous window is ~45s; 60s clears it with margin.
  'rate-limit': 60_000,
  'provider-down': 30_000,
  timeout: 20_000,
  empty: 15_000,
  other: 15_000,
};
const COOLDOWN_MAX_MS = 5 * 60_000;

/** Records one attempt outcome in the in-session health memory. */
export function recordKeylessOutcome(
  modelId: string,
  outcome:
    | { ok: true }
    | { ok: false; kind: KeylessFailureKind; retryAfterMs?: number },
  now: number = Date.now(),
): void {
  if (outcome.ok) {
    health.delete(modelId);
    return;
  }
  const failures = (health.get(modelId)?.consecutiveFailures ?? 0) + 1;
  const backoff = Math.min(2 ** (failures - 1), 4);
  const cooldown = Math.min(
    Math.max(
      COOLDOWN_BASE_MS[outcome.kind] * backoff,
      outcome.retryAfterMs ?? 0,
    ),
    COOLDOWN_MAX_MS,
  );
  health.set(modelId, {
    consecutiveFailures: failures,
    cooldownUntil: now + cooldown,
  });
}

/** Milliseconds until `modelId` leaves cooldown (0 when healthy). */
export function keylessCooldownRemainingMs(
  modelId: string,
  now: number = Date.now(),
): number {
  return Math.max((health.get(modelId)?.cooldownUntil ?? 0) - now, 0);
}

/** Clears the health memory (account switch, tests). */
export function resetKeylessHealth(): void {
  health.clear();
}

/**
 * Builds the cloud-model chain for a send: the selected model first,
 * then the remaining built-in keyless models in fallback order — except
 * that models still cooling down after a recent failure go after all
 * healthy models (soonest to recover first among themselves). The
 * Offline CBT Guide is never in the chain — it is the final step after
 * the chain. A selected offline guide yields an empty chain (no cloud
 * attempt at all).
 */
export function buildKeylessFallbackChain(
  selected: KeylessModelOption,
  allModels: readonly KeylessModelOption[] = KEYLESS_MODELS,
  now: number = Date.now(),
): KeylessModelOption[] {
  if (selected.backend === 'local') return [];
  const byId = new Map(allModels.map((m) => [m.id, m]));
  const ordered: KeylessModelOption[] = [selected];
  for (const id of KEYLESS_FALLBACK_ORDER) {
    if (id === selected.id) continue;
    const option = byId.get(id) ?? KEYLESS_MODELS.find((m) => m.id === id);
    if (option && option.backend !== 'local') ordered.push(option);
  }
  const healthy = ordered.filter(
    (m) => keylessCooldownRemainingMs(m.id, now) === 0,
  );
  const cooling = ordered
    .filter((m) => keylessCooldownRemainingMs(m.id, now) > 0)
    .sort(
      (a, b) =>
        keylessCooldownRemainingMs(a.id, now) -
        keylessCooldownRemainingMs(b.id, now),
    );
  return [...healthy, ...cooling];
}

export interface KeylessAutoRouteResult {
  reply: string;
  /** Model that produced the reply (the offline guide if all cloud failed). */
  model: KeylessModelOption;
  /** Cloud models attempted, in order. */
  attempts: string[];
  /** True when every cloud model failed and the offline guide answered. */
  usedOffline: boolean;
  /** True when the reply did not come from the first model in the chain. */
  switched: boolean;
}

function isAbortError(error: unknown): boolean {
  // DOMException (what fetch rejects with) is not always an Error instance.
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

/**
 * Runs one keyless send through the fallback chain.
 *
 * `attempt` performs a single model request and resolves with the reply
 * text; an empty/whitespace reply counts as a failure (the old
 * "could not generate a reply" case). Any other rejection — rate limit,
 * HTTP error, network failure, or a timeout the caller converts to a
 * {@link KeylessAttemptError} — also moves on to the next model, with
 * same-provider models deferred after a provider-down failure (see the
 * module comment). An `AbortError` is the one exception: it means the
 * send was deliberately stopped (e.g. the slow-reply notice superseded
 * it), so it is rethrown immediately and no further model or offline
 * reply is produced for the stopped send. Every outcome is recorded in
 * the health memory so the next send's chain avoids known-bad models.
 *
 * `onSwitch` is called before each fallback attempt so the UI can show a
 * calm "trying another model" status while the next request runs.
 */
export async function runKeylessAutoRoute(options: {
  chain: readonly KeylessModelOption[];
  offlineModel: KeylessModelOption;
  attempt: (model: KeylessModelOption) => Promise<string>;
  offlineReply: () => string;
  onSwitch?: (from: KeylessModelOption, to: KeylessModelOption) => void;
}): Promise<KeylessAutoRouteResult> {
  const { offlineModel, attempt, offlineReply, onSwitch } = options;
  const queue = [...options.chain];
  const attempts: string[] = [];
  let attemptIndex = 0;

  while (queue.length > 0) {
    const model = queue.shift() as KeylessModelOption;
    attempts.push(model.id);
    try {
      const reply = (await attempt(model)).trim();
      if (!reply) {
        throw new KeylessAttemptError(
          `${model.label} returned an empty reply.`,
          'empty',
        );
      }
      recordKeylessOutcome(model.id, { ok: true });
      return {
        reply,
        model,
        attempts,
        usedOffline: false,
        switched: attemptIndex > 0,
      };
    } catch (error) {
      if (isAbortError(error)) throw error;
      const kind = classifyKeylessFailure(error);
      recordKeylessOutcome(model.id, {
        ok: false,
        kind,
        retryAfterMs:
          error instanceof KeylessAttemptError ? error.retryAfterMs : undefined,
      });
      if (kind === 'provider-down') {
        // The provider looks down: try the other provider before any
        // more of this one's models (they stay queued as last resort).
        const sameBackend = queue.filter((m) => m.backend === model.backend);
        if (sameBackend.length > 0 && sameBackend.length < queue.length) {
          const otherBackend = queue.filter((m) => m.backend !== model.backend);
          queue.length = 0;
          queue.push(...otherBackend, ...sameBackend);
        }
      }
      const next = queue[0];
      if (next) onSwitch?.(model, next);
    }
    attemptIndex += 1;
  }

  return {
    reply: offlineReply(),
    model: offlineModel,
    attempts,
    usedOffline: true,
    switched: attempts.length > 0,
  };
}
