import { describe, expect, it, vi } from 'vitest';
import { ChatStreamError, readChatStream } from './chatStream';

const encoder = new TextEncoder();

function streamOf(...chunks: (string | Uint8Array)[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks)
        controller.enqueue(typeof c === 'string' ? encoder.encode(c) : c);
      controller.close();
    },
  });
}

const event = (content: string, finish: string | null = null) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: finish }] })}\n\n`;

function read(
  body: ReadableStream<Uint8Array>,
  signal = new AbortController().signal,
) {
  const onText = vi.fn();
  return { onText, result: readChatStream(body, { signal, onText }) };
}

describe('readChatStream', () => {
  it('reports the reply as it grows and stops at [DONE]', async () => {
    const { onText, result } = read(
      streamOf(
        event('Hello'),
        event(' there'),
        'data: [DONE]\n\n',
        event(' ignored'),
      ),
    );
    await expect(result).resolves.toBe('Hello there');
    expect(onText.mock.calls).toEqual([['Hello'], ['Hello there']]);
  });

  it('joins JSON lines and [DONE] split at any chunk boundary', async () => {
    const wire = `${event('One')}${event(' two')}data: [DONE]\n\n`;
    for (let cut = 1; cut < wire.length; cut += 1) {
      const { result } = read(streamOf(wire.slice(0, cut), wire.slice(cut)));
      await expect(result).resolves.toBe('One two');
    }
  });

  it('decodes Bangla split across chunks one byte at a time', async () => {
    const bytes = encoder.encode(
      `${event('আমি আছি। ধীরে শ্বাস নিন।')}data: [DONE]\n\n`,
    );
    const { result } = read(
      streamOf(...Array.from(bytes, (b) => Uint8Array.of(b))),
    );
    await expect(result).resolves.toBe('আমি আছি। ধীরে শ্বাস নিন।');
  });

  it('accepts CRLF, comments, empty deltas and a finish reason without [DONE]', async () => {
    const { result } = read(
      streamOf(
        ': OPENROUTER PROCESSING\r\n\r\n',
        'data: {"choices":[{"delta":{"role":"assistant"}}]}\r\n\r\n',
        event('Fine', 'stop').trimEnd(),
      ),
    );
    await expect(result).resolves.toBe('Fine');
  });

  it.each([
    ['ends before it is finished', [event('Half a')]],
    [
      'reports an error',
      [event('Half'), 'data: {"error":{"message":"overloaded"}}\n\n'],
    ],
    ['finishes with an error', [event('Half', 'error')]],
    ['has a broken line', ['data: {"choices":\n\n']],
    ['holds no text', [event('', 'stop'), 'data: [DONE]\n\n']],
  ])('rejects a stream that %s', async (_name, chunks) => {
    await expect(read(streamOf(...chunks)).result).rejects.toBeInstanceOf(
      ChatStreamError,
    );
  });

  it('rejects when the connection drops', async () => {
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new TypeError('network'));
      },
    });
    await expect(read(body).result).rejects.toBeInstanceOf(ChatStreamError);
  });

  it('rejects with AbortError when aborted mid-stream and cancels the body', async () => {
    const onCancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(event('Half')));
      },
      cancel: onCancel,
    });
    const controller = new AbortController();
    const { onText, result } = read(body, controller.signal);
    await vi.waitFor(() => expect(onText).toHaveBeenCalled());
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(onCancel).toHaveBeenCalled();
  });
});
