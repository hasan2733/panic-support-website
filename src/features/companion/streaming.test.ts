import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetKeylessHealth } from '../../lib/keylessAutoRoute';
import { runCompanionTurn, type CompanionTurnInput } from './turnEngine';

const rag = vi.hoisted(() => ({
  retrieveChunks: vi.fn(),
  guardNumbers: vi.fn(),
}));
vi.mock('./rag', () => rag);

const CHUNK = {
  title: 'Grounding 5-4-3-2-1',
  source: 'Learning chapter: Grounding',
  text: 'Grounding names five things you can see, four you can touch, three you can hear, two you can smell, and one you can taste.',
  language: 'en',
  category: 'coping',
};

function input(
  overrides: Partial<CompanionTurnInput> = {},
): CompanionTurnInput {
  return {
    text: 'How can grounding help when I feel anxious at work?',
    language: 'en',
    companionName: 'Joya',
    history: [],
    faithChoice: null,
    ...overrides,
  };
}

/** A controllable SSE response so a test can prove the first sentence
 *  is delivered before the provider has finished the reply. */
function sseStream() {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
  });
  const response = {
    ok: true,
    status: 200,
    headers: {
      get: (name: string) =>
        name.toLowerCase() === 'content-type' ? 'text/event-stream' : null,
    },
    body,
  };
  const send = (text: string) =>
    controller.enqueue(
      encoder.encode(
        `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`,
      ),
    );
  const done = () => {
    controller.enqueue(encoder.encode('data: [DONE]\n\n'));
    controller.close();
  };
  const fail = (error: Error) => controller.error(error);
  return { response, send, done, fail };
}

async function until(check: () => boolean, timeoutMs = 1500) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

beforeEach(() => {
  vi.restoreAllMocks();
  resetKeylessHealth();
  rag.retrieveChunks.mockReset();
  rag.guardNumbers.mockReset();
  rag.guardNumbers.mockImplementation((reply: string) =>
    reply.replace(/\+?\d[\d\s-]*\d/g, (match: string) => match),
  );
  rag.retrieveChunks.mockResolvedValue([{ chunk: CHUNK, score: 0.9 }]);
});

describe('streaming friend replies', () => {
  it('releases the first safe sentence before the provider finishes', async () => {
    const stream = sseStream();
    const fetchMock = vi.fn(async () => stream.response);
    vi.stubGlobal('fetch', fetchMock);
    const sentences: string[] = [];
    let settled = false;

    const turn = runCompanionTurn(
      input({
        onSentence: (sentence) => sentences.push(sentence),
      }),
    ).finally(() => {
      settled = true;
    });

    stream.send('I hear you, and grounding can help.');
    await until(() => sentences.length === 1);
    expect(settled).toBe(false);
    expect(sentences[0]).toBe('I hear you, and grounding can help.');

    stream.send(" Let's try one slow breath together.");
    stream.done();
    const result = await turn;

    expect(result.source).toBe('rag-llm');
    expect(result.reply).toBe(
      "I hear you, and grounding can help. Let's try one slow breath together.",
    );
    expect(sentences).toHaveLength(2);
  });

  it('keeps the spoken prefix when the provider drops after it', async () => {
    const stream = sseStream();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => stream.response),
    );
    const sentences: string[] = [];
    const turn = runCompanionTurn(
      input({ onSentence: (sentence) => sentences.push(sentence) }),
    );

    stream.send('I hear you, and grounding can help.');
    await until(() => sentences.length === 1);
    stream.fail(new Error('provider dropped'));

    const result = await turn;
    expect(sentences).toEqual(['I hear you, and grounding can help.']);
    expect(result.reply).toBe('I hear you, and grounding can help.');
    expect(result.source).toBe('rag-llm');
  });

  it('runs the full output guards before a streamed sentence can play', async () => {
    const stream = sseStream();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => stream.response),
    );
    const sentences: string[] = [];
    const spoken: string[] = [];

    const turn = runCompanionTurn(
      input({
        language: 'bn',
        text: 'উদ্বেগ হলে আমি কী করব?',
        onMeta: (meta) => {
          expect(meta.replyLanguage).toBe('bn');
        },
        onSentence: (sentence) => {
          spoken.push(sentence);
          sentences.push(sentence);
        },
      }),
    );

    stream.send('তুমি এখন ধীরে শ্বাস নাও। ');
    await until(() => sentences.length === 1);
    expect(sentences[0]).toContain('আপনি');
    expect(sentences[0]).not.toContain('তুমি');
    expect(sentences[0]).not.toContain('নাও');

    stream.send('কল করুন 01712345678 এখনই। ');
    stream.done();
    await turn;
    expect(spoken.join(' ')).not.toContain('0171');
  });

  it('aborting after the first sentence emits nothing further', async () => {
    const stream = sseStream();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => stream.response),
    );
    const sentences: string[] = [];
    const controller = new AbortController();
    const turn = runCompanionTurn(
      input({
        signal: controller.signal,
        onSentence: (sentence) => sentences.push(sentence),
      }),
    );

    stream.send('I hear you, and grounding can help.');
    await until(() => sentences.length === 1);
    controller.abort();

    await turn;
    expect(sentences).toEqual(['I hear you, and grounding can help.']);
  });
});

describe('AI consent gate in the turn engine', () => {
  it('aiSending false never calls a provider or emits a stream', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const sentences: string[] = [];

    const result = await runCompanionTurn(
      input({
        text: 'How can grounding help when I feel anxious?',
        aiSending: false,
        onSentence: (sentence) => sentences.push(sentence),
      }),
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(sentences).toEqual([]);
    expect(result.source).not.toBe('rag-llm');
    expect(result.reply.length).toBeGreaterThan(0);
  });

  it('safety replies are emitted with no provider and no sentence stream', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const sentences: string[] = [];

    const result = await runCompanionTurn(
      input({
        text: 'I want to kill myself tonight',
        aiSending: false,
        onSentence: (sentence) => sentences.push(sentence),
      }),
    );

    expect(result.mode).toBe('crisis');
    expect(result.source).toBe('fixed');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(sentences).toEqual([]);
  });
});
