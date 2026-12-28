import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildLearningAiChain,
  buildLearningAiMessages,
  parseLearningAiJson,
  runLearningAi,
  type LearningAiStatus,
} from './learningAi';
import {
  keylessCooldownRemainingMs,
  resetKeylessHealth,
} from './keylessAutoRoute';

vi.mock('../hooks/useSyncedSettings', () => ({
  getStoredKey: () => '',
}));

beforeEach(() => {
  resetKeylessHealth();
});

const encoder = new TextEncoder();

function sseResponse(text: string): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(
        encoder.encode(
          `data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: null }] })}\n\n`,
        ),
      );
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function errorResponse(status: number, retryAfter?: string): Response {
  return new Response(JSON.stringify({ error: 'nope' }), {
    status,
    headers: retryAfter ? { 'Retry-After': retryAfter } : {},
  });
}

interface RecordedCall {
  url: string;
  body: {
    model: string;
    max_tokens: number;
    stream?: boolean;
    messages: { role: string; content: string }[];
  };
}

/** A fetch mock that answers from a queue and records every request. */
function queuedFetch(answers: (Response | Error)[]) {
  const calls: RecordedCall[] = [];
  const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init?.body)) });
    const answer = answers.shift();
    if (!answer) throw new Error('unexpected extra request');
    if (answer instanceof Error) throw answer;
    return answer;
  });
  return { calls, fetchFn: fetchFn as unknown as typeof fetch };
}

/** A fetch mock that hangs until its signal aborts, like a silent model. */
function hangingFetch() {
  const calls: RecordedCall[] = [];
  const fetchFn = vi.fn(
    (url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        calls.push({ url, body: JSON.parse(String(init?.body)) });
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        );
      }),
  );
  return { calls, fetchFn: fetchFn as unknown as typeof fetch };
}

describe('buildLearningAiChain', () => {
  it('tries fast cloud models first and never the offline guide', () => {
    expect(buildLearningAiChain().map((m) => m.id)).toEqual([
      'llm7:mistral-Nemo-Instruct-2407',
      'llm7:gpt-oss:20b',
      'llm7:gemma4:31b',
      'pollinations:openai',
      'pollinations:ovh-reasoning',
    ]);
  });
});

describe('buildLearningAiMessages', () => {
  it('asks for a Bangla summary from the text only', () => {
    const [system, user] = buildLearningAiMessages('summary', 'bn', 'TEXT');
    expect(system.content).toContain('Bangla (Bengali script)');
    expect(system.content).toContain('Use ONLY the text provided');
    expect(user).toEqual({ role: 'user', content: 'TEXT' });
  });

  it('asks for a faithful English translation', () => {
    const [system] = buildLearningAiMessages('translate', 'en', 'TEXT');
    expect(system.content).toContain('translate');
    expect(system.content).toContain('into English');
  });
});

describe('parseLearningAiJson', () => {
  it('reads a plain string reply', () => {
    expect(
      parseLearningAiJson({ choices: [{ message: { content: ' hi ' } }] }),
    ).toBe('hi');
  });

  it('reads an array-of-parts reply instead of treating it as empty', () => {
    expect(
      parseLearningAiJson({
        choices: [
          {
            message: {
              content: [
                { type: 'text', text: 'Hello ' },
                { type: 'text', text: 'world' },
              ],
            },
          },
        ],
      }),
    ).toBe('Hello world');
  });

  it('returns empty for a malformed body', () => {
    expect(parseLearningAiJson(null)).toBe('');
    expect(parseLearningAiJson({ choices: [] })).toBe('');
  });
});

describe('runLearningAi', () => {
  it('streams a summary from the first model and reports partial text', async () => {
    const { calls, fetchFn } = queuedFetch([sseResponse('A short summary.')]);
    const partials: string[] = [];
    const statuses: LearningAiStatus[] = [];
    const result = await runLearningAi({
      kind: 'summary',
      outputLang: 'en',
      sourceText: 'x'.repeat(7000),
      fetchFn,
      onPartial: (text) => partials.push(text),
      onStatus: (status) => statuses.push(status),
    });
    expect(result.text).toBe('A short summary.');
    expect(result.usedOffline).toBe(false);
    expect(result.model.id).toBe('llm7:mistral-Nemo-Instruct-2407');
    expect(result.truncatedInput).toBe(true);
    expect(partials).toContain('A short summary.');
    expect(statuses.map((s) => s.phase)).toContain('writing');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.llm7.io/v1/chat/completions');
    expect(calls[0].body.stream).toBe(true);
    expect(calls[0].body.max_tokens).toBe(450);
    expect(calls[0].body.messages[1].content).toHaveLength(6000);
  });

  it('pairs a smaller input cap with a larger reply cap for translation', async () => {
    const { calls, fetchFn } = queuedFetch([sseResponse('অনুবাদ')]);
    const result = await runLearningAi({
      kind: 'translate',
      outputLang: 'bn',
      sourceText: 'y'.repeat(5000),
      fetchFn,
    });
    expect(result.text).toBe('অনুবাদ');
    expect(result.truncatedInput).toBe(true);
    expect(calls[0].body.max_tokens).toBe(1200);
    expect(calls[0].body.messages[1].content).toHaveLength(3200);
    expect(calls[0].body.messages[0].content).toContain(
      'Bangla (Bengali script)',
    );
  });

  it('switches models after a 429 and records the rate-limit cooldown', async () => {
    const { calls, fetchFn } = queuedFetch([
      errorResponse(429, '60'),
      sseResponse('Second model answered.'),
    ]);
    const phases: string[] = [];
    const result = await runLearningAi({
      kind: 'summary',
      outputLang: 'en',
      sourceText: 'Some text.',
      fetchFn,
      onStatus: (status) => phases.push(status.phase),
    });
    expect(result.text).toBe('Second model answered.');
    expect(result.model.id).toBe('llm7:gpt-oss:20b');
    expect(result.attempts).toEqual([
      'llm7:mistral-Nemo-Instruct-2407',
      'llm7:gpt-oss:20b',
    ]);
    expect(phases).toContain('switching');
    expect(calls).toHaveLength(2);
    // Rate-limit cooldown (60s base), not the generic 15s one.
    expect(
      keylessCooldownRemainingMs('llm7:mistral-Nemo-Instruct-2407'),
    ).toBeGreaterThan(30_000);
  });

  it('retries without streaming when a provider refuses the stream', async () => {
    const { calls, fetchFn } = queuedFetch([
      errorResponse(422),
      jsonResponse({
        choices: [{ message: { content: 'Plain JSON summary.' } }],
      }),
    ]);
    const result = await runLearningAi({
      kind: 'summary',
      outputLang: 'en',
      sourceText: 'Some text.',
      fetchFn,
    });
    expect(result.text).toBe('Plain JSON summary.');
    expect(calls).toHaveLength(2);
    expect(calls[0].body.stream).toBe(true);
    expect(calls[1].body.stream).toBeUndefined();
    expect(calls[1].body.model).toBe(calls[0].body.model);
  });

  it('accepts a plain JSON reply from a provider that ignores streaming', async () => {
    const { fetchFn } = queuedFetch([
      jsonResponse({
        choices: [
          { message: { content: [{ type: 'text', text: 'Parts reply.' }] } },
        ],
      }),
    ]);
    const result = await runLearningAi({
      kind: 'summary',
      outputLang: 'en',
      sourceText: 'Some text.',
      fetchFn,
    });
    expect(result.text).toBe('Parts reply.');
    expect(result.usedOffline).toBe(false);
  });

  it('reports usedOffline with empty text when every model is limited', async () => {
    const { calls, fetchFn } = queuedFetch([
      errorResponse(429),
      errorResponse(429),
      errorResponse(429),
      errorResponse(402),
      errorResponse(402),
    ]);
    const result = await runLearningAi({
      kind: 'summary',
      outputLang: 'en',
      sourceText: 'Some text.',
      fetchFn,
    });
    expect(result.usedOffline).toBe(true);
    expect(result.text).toBe('');
    expect(result.attempts).toHaveLength(5);
    expect(calls.map((c) => c.url)).toEqual([
      'https://api.llm7.io/v1/chat/completions',
      'https://api.llm7.io/v1/chat/completions',
      'https://api.llm7.io/v1/chat/completions',
      'https://text.pollinations.ai/openai',
      'https://text.pollinations.ai/openai',
    ]);
  });

  it('times out a silent model and moves to the next instead of hanging', async () => {
    vi.useFakeTimers();
    try {
      const { calls, fetchFn } = hangingFetch();
      const started = Date.now();
      const run = runLearningAi({
        kind: 'summary',
        outputLang: 'en',
        sourceText: 'Some text.',
        fetchFn,
        timeouts: { firstResponseMs: 30, idleMs: 30, attemptTotalMs: 200 },
      });
      // 5 attempts x 30 ms first-response budget, in fake time.
      await vi.advanceTimersByTimeAsync(1_000);
      const result = await run;
      expect(result.usedOffline).toBe(true);
      expect(result.attempts).toHaveLength(5);
      expect(calls).toHaveLength(5);
      expect(Date.now() - started).toBeLessThanOrEqual(1_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops the whole chain at the overall deadline', async () => {
    vi.useFakeTimers();
    try {
      const { fetchFn } = hangingFetch();
      const run = runLearningAi({
        kind: 'summary',
        outputLang: 'en',
        sourceText: 'Some text.',
        fetchFn,
        timeouts: {
          firstResponseMs: 100,
          idleMs: 100,
          attemptTotalMs: 4_000,
          overallMs: 4_300,
        },
      });
      await vi.advanceTimersByTimeAsync(10_000);
      const result = await run;
      expect(result.stopped).toBe('deadline');
      expect(result.text).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a user cancel instead of an offline fallback', async () => {
    vi.useFakeTimers();
    try {
      const { fetchFn } = hangingFetch();
      const controller = new AbortController();
      const run = runLearningAi({
        kind: 'translate',
        outputLang: 'bn',
        sourceText: 'Some text.',
        fetchFn,
        signal: controller.signal,
      });
      setTimeout(() => controller.abort(), 20);
      await vi.advanceTimersByTimeAsync(100);
      const result = await run;
      expect(result.stopped).toBe('cancelled');
      expect(result.text).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });
});
