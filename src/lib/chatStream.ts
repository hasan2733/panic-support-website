/**
 * Reader for streamed (`stream: true`) chat completions: OpenAI-style
 * server-sent events, as sent by OpenRouter, LLM7 and Pollinations.
 */

/** The stream itself failed; the same request can be retried without streaming. */
export class ChatStreamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChatStreamError';
  }
}

interface StreamChunk {
  error?: unknown;
  choices?: {
    delta?: { content?: unknown };
    /** Completions-style providers stream plain text here instead. */
    text?: unknown;
    finish_reason?: string | null;
  }[];
}

/**
 * Extracts the visible text from one chunk. `content` is normally a
 * string, but some OpenAI-compatible providers send an array of parts
 * (`[{ type: 'text', text: '…' }]`); reasoning fields are deliberately
 * NOT read — a model's chain-of-thought is not a reply, and a stream
 * that only ever sends reasoning correctly ends as an empty-reply
 * failure that routes to the next model.
 */
function chunkText(
  choice: NonNullable<StreamChunk['choices']>[number],
): string {
  const content = choice.delta?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) =>
        part &&
        typeof part === 'object' &&
        typeof (part as { text?: unknown }).text === 'string'
          ? (part as { text: string }).text
          : '',
      )
      .join('');
  }
  return typeof choice.text === 'string' ? choice.text : '';
}

/**
 * Reads the stream to its end and resolves with the whole reply. `onText` gets
 * the reply so far each time it grows; `onActivity` is called for every data
 * event (keep-alive comments do not count).
 *
 * Rejects with a {@link ChatStreamError} if the provider reports an error, the
 * connection drops, the stream ends before it is finished or holds no text, and
 * with an `AbortError` if `signal` is aborted.
 */
export async function readChatStream(
  body: ReadableStream<Uint8Array>,
  {
    signal,
    onText,
    onActivity,
  }: {
    signal: AbortSignal;
    onText: (text: string) => void;
    onActivity?: () => void;
  },
): Promise<string> {
  const reader = body.getReader();
  // `stream: true` holds back a character whose bytes are split across chunks.
  const decoder = new TextDecoder();
  const cancel = () => void reader.cancel().catch(() => undefined);
  signal.addEventListener('abort', cancel);

  let buffer = '';
  let reply = '';
  let finished = false;
  let done = false;

  const readLine = (line: string) => {
    if (done || !line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload) return;
    onActivity?.();
    if (payload === '[DONE]') {
      finished = true;
      done = true;
      return;
    }
    let chunk: StreamChunk | null;
    try {
      chunk = JSON.parse(payload) as StreamChunk | null;
    } catch {
      throw new ChatStreamError('The reply stream could not be read.');
    }
    const choice = chunk?.choices?.[0];
    if (chunk?.error || choice?.finish_reason === 'error') {
      throw new ChatStreamError('The provider reported an error mid-reply.');
    }
    const token = choice ? chunkText(choice) : '';
    if (token) {
      reply += token;
      onText(reply);
    }
    if (choice?.finish_reason) finished = true;
  };

  try {
    while (!done) {
      let result: ReadableStreamReadResult<Uint8Array>;
      try {
        result = await reader.read();
      } catch {
        if (signal.aborted) break;
        throw new ChatStreamError('The connection dropped mid-reply.');
      }
      if (signal.aborted) break;
      buffer += result.done
        ? `${decoder.decode()}\n`
        : decoder.decode(result.value, { stream: true });
      // The last piece is an incomplete line until its newline arrives.
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      lines.forEach(readLine);
      if (result.done) break;
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
  }

  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  if (!finished) throw new ChatStreamError('The reply was cut off.');
  if (!reply.trim()) throw new ChatStreamError('The reply was empty.');
  return reply;
}
