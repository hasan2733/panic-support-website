/**
 * AI summary / translation for the learning reader, over the same free
 * keyless models as chat (chatProvider + keylessAutoRoute, import-only).
 *
 * Why this is separate from the reader component — and why the reader's
 * AI used to fail while chat worked:
 *
 * - The reader sent ONE non-streaming request and aborted it after
 *   KEYLESS_ATTEMPT_TIMEOUT_MS (15s). That constant is the *first
 *   response* budget for a streamed chat reply, not a whole-request
 *   budget: a non-streaming provider sends nothing until the full
 *   summary/translation is generated, so a 6,000-character text with a
 *   600-token reply routinely needed longer than 15s on every model in
 *   the chain, and the reader always landed on the offline extract.
 *   Here the reply streams (first-response + idle + total budgets, like
 *   chat), with a non-streaming retry only when a provider refuses or
 *   breaks the stream, and that retry gets the whole remaining attempt
 *   budget instead of the first-response budget.
 * - The reader inherited the chat model choice, so picking the Offline
 *   CBT Guide in chat made the reader's chain empty and its AI
 *   instantly "unavailable"; the default chat choice is also the
 *   slowest model (Gemma 4 31B). Learning always tries the fast cloud
 *   models first (see buildLearningAiChain); the model that answered is
 *   named in the UI.
 * - HTTP failures were plain errors, so a 402/429 free-limit reply was
 *   classified as a generic failure (15s cooldown, no provider
 *   deferral, Retry-After ignored). Failures now go through
 *   keylessHttpError / KeylessAttemptError like chat.
 * - Translation sent up to 6,000 characters but capped the reply at 600
 *   tokens, silently truncating it. Input and reply caps are now paired
 *   per task, and truncation of the input is reported to the UI so it
 *   can be labelled honestly.
 *
 * Nothing here fakes a result: when every model fails the caller gets
 * `usedOffline: true` with empty text and shows a labelled extract of
 * the text itself instead.
 */
import { resolveKeylessModel, type KeylessModelOption } from './chatProvider';
import { buildKeylessChatRequest, type ChatApiMessage } from './chatRequest';
import { ChatStreamError, readChatStream } from './chatStream';
import {
  KEYLESS_FALLBACK_ORDER,
  KeylessAttemptError,
  buildKeylessFallbackChain,
  keylessHttpError,
  runKeylessAutoRoute,
} from './keylessAutoRoute';

export type LearningAiKind = 'summary' | 'translate';
export type LearningAiLang = 'en' | 'bn';

/**
 * Paired input/reply caps. A summary of a long text is short, so it can
 * read more; a translation is about as long as its input (longer in
 * Bangla), so it reads less and may reply with more tokens — otherwise
 * the reply cap silently cuts the translation off mid-sentence.
 */
export const LEARNING_AI_LIMITS: Record<
  LearningAiKind,
  { inputChars: number; maxTokens: number }
> = {
  summary: { inputChars: 6000, maxTokens: 450 },
  translate: { inputChars: 3200, maxTokens: 1200 },
};

/** How long a streamed attempt may wait for the response to start. */
export const LEARNING_AI_FIRST_RESPONSE_MS = 25_000;
/** How long a started stream may go quiet between pieces. */
export const LEARNING_AI_STREAM_IDLE_MS = 15_000;
/** Hard cap on one model attempt, streaming + any retry included. */
export const LEARNING_AI_ATTEMPT_TOTAL_MS: Record<LearningAiKind, number> = {
  summary: 60_000,
  translate: 90_000,
};
/**
 * Hard cap on the whole chain. Without it, five slow models could keep
 * the reader "working" for five minutes; past this the reader shows
 * its labelled offline fallback instead.
 */
export const LEARNING_AI_OVERALL_MS = 150_000;
/** A new attempt needs at least this much of the overall budget left. */
const MIN_ATTEMPT_MS = 4_000;
/** A non-streaming retry needs at least this much attempt budget left. */
const MIN_RETRY_MS = 10_000;

export interface LearningAiStatus {
  phase: 'trying' | 'switching' | 'writing';
  model: KeylessModelOption;
  /** 1-based position in the chain. */
  attempt: number;
}

export interface LearningAiResult {
  /** Empty when `usedOffline` or `stopped` — never a faked AI reply. */
  text: string;
  model: KeylessModelOption;
  attempts: string[];
  usedOffline: boolean;
  /** The source text was longer than the input cap for this task. */
  truncatedInput: boolean;
  /** Set when the run was cut short instead of finishing the chain. */
  stopped?: 'cancelled' | 'deadline';
}

export interface LearningAiTimeouts {
  firstResponseMs?: number;
  idleMs?: number;
  attemptTotalMs?: number;
  overallMs?: number;
}

/**
 * Fast cloud models first, whatever the chat model choice is (the
 * offline guide is never in the chain — it cannot summarise or
 * translate). Models cooling down after a recent failure go last, via
 * the shared health memory.
 */
export function buildLearningAiChain(): KeylessModelOption[] {
  return buildKeylessFallbackChain(
    resolveKeylessModel(KEYLESS_FALLBACK_ORDER[0]),
  );
}

export function buildLearningAiMessages(
  kind: LearningAiKind,
  outputLang: LearningAiLang,
  sourceText: string,
): ChatApiMessage[] {
  const language = outputLang === 'bn' ? 'Bangla (Bengali script)' : 'English';
  const system =
    kind === 'summary'
      ? `You summarise a learning text for a person learning about panic and anxiety. Use ONLY the text provided: do not add facts, diagnosis, treatment advice, or anything not in the text. Write a short plain-language summary in ${language} in at most 5 short sentences. Output only the summary.`
      : `You translate a learning text faithfully into ${language}. Use ONLY the text provided: do not add facts, advice, or commentary. Keep it plain and readable. Output only the translation.`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: sourceText },
  ];
}

/**
 * Reads the reply text out of a non-streaming chat-completions body.
 * `content` is normally a string; some providers send an array of
 * parts, which the old reader read as an empty (failed) reply.
 */
export function parseLearningAiJson(data: unknown): string {
  const content = (
    data as { choices?: { message?: { content?: unknown } }[] } | null
  )?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) =>
        part &&
        typeof part === 'object' &&
        typeof (part as { text?: unknown }).text === 'string'
          ? (part as { text: string }).text
          : '',
      )
      .join('')
      .trim();
  }
  return '';
}

function abortError(): Error {
  return new DOMException('Aborted', 'AbortError');
}

export async function runLearningAi(options: {
  kind: LearningAiKind;
  outputLang: LearningAiLang;
  sourceText: string;
  /** Aborting stops the run; the result reports `stopped: 'cancelled'`. */
  signal?: AbortSignal;
  onStatus?: (status: LearningAiStatus) => void;
  /** The reply so far, as it streams in (reset when a model switches). */
  onPartial?: (text: string, model: KeylessModelOption) => void;
  fetchFn?: typeof fetch;
  timeouts?: LearningAiTimeouts;
}): Promise<LearningAiResult> {
  const { kind, outputLang, signal, onStatus, onPartial } = options;
  const fetchFn = options.fetchFn ?? fetch;
  const limits = LEARNING_AI_LIMITS[kind];
  const truncatedInput = options.sourceText.length > limits.inputChars;
  const messages = buildLearningAiMessages(
    kind,
    outputLang,
    options.sourceText.slice(0, limits.inputChars),
  );
  const firstResponseMs =
    options.timeouts?.firstResponseMs ?? LEARNING_AI_FIRST_RESPONSE_MS;
  const idleMs = options.timeouts?.idleMs ?? LEARNING_AI_STREAM_IDLE_MS;
  const attemptTotalMs =
    options.timeouts?.attemptTotalMs ?? LEARNING_AI_ATTEMPT_TOTAL_MS[kind];
  const overallDeadline =
    Date.now() + (options.timeouts?.overallMs ?? LEARNING_AI_OVERALL_MS);
  let stopped: LearningAiResult['stopped'];
  let attemptNumber = 0;

  /**
   * One HTTP request, bounded by a first-response budget (until
   * headers), an idle budget (gaps while the body arrives) and the
   * attempt deadline. A budget expiry becomes a classified timeout so
   * auto-route moves on; the caller's own abort stays an AbortError,
   * which stops the whole run.
   */
  const requestOnce = async (
    model: KeylessModelOption,
    stream: boolean,
    attemptDeadline: number,
  ): Promise<{
    status: number;
    ok: boolean;
    text: string;
    retryAfter: string | null;
  }> => {
    const request = buildKeylessChatRequest(
      model,
      messages,
      limits.maxTokens,
      stream,
    );
    const controller = new AbortController();
    const abortFromCaller = () => controller.abort();
    if (signal?.aborted) controller.abort();
    else signal?.addEventListener('abort', abortFromCaller, { once: true });
    let timedOut = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const arm = (ms: number) => {
      const timer = setTimeout(
        () => {
          timedOut = true;
          controller.abort();
        },
        Math.max(ms, 0),
      );
      timers.push(timer);
      return timer;
    };
    // A non-streaming provider may send headers only once generation is
    // done, so its "first response" budget is the whole attempt budget;
    // a streamed reply must start promptly or the next model is tried.
    let idleTimer = arm(
      Math.min(
        stream ? firstResponseMs : attemptDeadline - Date.now(),
        attemptDeadline - Date.now(),
      ),
    );
    const restartIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = arm(Math.min(idleMs, attemptDeadline - Date.now()));
    };
    try {
      const res = await fetchFn(request.url, {
        ...request.init,
        signal: controller.signal,
      });
      const { status, ok } = res;
      const retryAfter = res.headers.get('retry-after');
      if (!ok) return { status, ok, text: '', retryAfter };
      restartIdle();
      if (
        stream &&
        res.body &&
        res.headers.get('content-type')?.includes('text/event-stream')
      ) {
        const text = await readChatStream(res.body, {
          signal: controller.signal,
          onText: (soFar) => {
            onStatus?.({ phase: 'writing', model, attempt: attemptNumber });
            onPartial?.(soFar.slice(0, 8000), model);
          },
          onActivity: restartIdle,
        });
        return { status, ok, text: text.trim().slice(0, 8000), retryAfter };
      }
      // Plain JSON (non-streaming request, or a provider that ignored
      // `stream`). The idle timer above bounds a hanging body.
      const data: unknown = await res.json().catch(() => null);
      if (controller.signal.aborted) throw abortError();
      return {
        status,
        ok,
        text: parseLearningAiJson(data).slice(0, 8000),
        retryAfter,
      };
    } catch (error) {
      if (signal?.aborted) throw abortError();
      if (timedOut) {
        throw new KeylessAttemptError(
          `${model.label} took too long to reply.`,
          'timeout',
        );
      }
      throw error;
    } finally {
      timers.forEach((timer) => clearTimeout(timer));
      signal?.removeEventListener('abort', abortFromCaller);
    }
  };

  const attempt = async (model: KeylessModelOption): Promise<string> => {
    attemptNumber += 1;
    if (signal?.aborted) {
      stopped = 'cancelled';
      throw abortError();
    }
    if (overallDeadline - Date.now() < MIN_ATTEMPT_MS) {
      stopped = 'deadline';
      throw abortError();
    }
    onStatus?.({ phase: 'trying', model, attempt: attemptNumber });
    onPartial?.('', model);
    const attemptDeadline = Math.min(
      Date.now() + attemptTotalMs,
      overallDeadline,
    );
    try {
      const streamed = await requestOnce(model, true, attemptDeadline);
      if (![400, 415, 422].includes(streamed.status)) {
        if (!streamed.ok) {
          throw keylessHttpError(model, streamed.status, streamed.retryAfter);
        }
        return streamed.text;
      }
      // Stream refused (400/415/422): fall through to the retry below.
    } catch (error) {
      if (!(error instanceof ChatStreamError)) throw error;
      // Broken stream: fall through to one non-streaming retry below.
    }
    if (attemptDeadline - Date.now() < MIN_RETRY_MS) {
      throw new KeylessAttemptError(
        `${model.label} took too long to reply.`,
        'timeout',
      );
    }
    onPartial?.('', model);
    const result = await requestOnce(model, false, attemptDeadline);
    if (!result.ok) {
      throw keylessHttpError(model, result.status, result.retryAfter);
    }
    return result.text;
  };

  try {
    const result = await runKeylessAutoRoute({
      chain: buildLearningAiChain(),
      offlineModel: resolveKeylessModel('local:cbt-coach'),
      attempt,
      // Never fake an AI answer: empty text + usedOffline is handled by
      // the caller with an honest message / labelled extract.
      offlineReply: () => '',
      onSwitch: (_from, to) =>
        onStatus?.({
          phase: 'switching',
          model: to,
          attempt: attemptNumber + 1,
        }),
    });
    return {
      text: result.usedOffline ? '' : result.reply,
      model: result.model,
      attempts: result.attempts,
      usedOffline: result.usedOffline,
      truncatedInput,
    };
  } catch (error) {
    const name = (error as { name?: unknown })?.name;
    if (name !== 'AbortError') throw error;
    return {
      text: '',
      model: resolveKeylessModel('local:cbt-coach'),
      attempts: [],
      usedOffline: true,
      truncatedInput,
      stopped: stopped ?? 'cancelled',
    };
  }
}
