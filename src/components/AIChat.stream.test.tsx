import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AIChat from './AIChat';
import { resetKeylessHealth } from '../lib/keylessAutoRoute';
import { addItem } from '../lib/db';
import { SLOW_REPLY_MS } from '../lib/chatRequest';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'u1' } }),
}));
vi.mock('../hooks/useCollection', () => ({
  useCollection: () => ({ items: [], loading: false, error: '' }),
}));
vi.mock('../hooks/useSyncedSettings', () => ({
  getStoredKey: () => 'sk-test',
  getStoredModel: () => 'openrouter/free',
  useSyncedSettings: () => ({ enabled: false, error: '' }),
}));
vi.mock('../lib/db', () => ({
  addItem: vi.fn().mockResolvedValue({ id: 'new' }),
  clearUserCollection: vi.fn(),
}));
vi.mock('../lib/chatProvider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/chatProvider')>();
  return { ...actual, fetchLiveKeylessModels: vi.fn().mockResolvedValue([]) };
});

const encoder = new TextEncoder();
const event = (content: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;

/** An SSE response the test writes to by hand, erroring like fetch on abort. */
function liveStream() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
  });
  return {
    response: new Response(body, {
      headers: { 'Content-Type': 'text/event-stream' },
    }),
    push: (text: string) =>
      act(async () => {
        controller.enqueue(encoder.encode(text));
        await vi.advanceTimersByTimeAsync(0);
      }),
    close: () =>
      act(async () => {
        controller.close();
        await vi.advanceTimersByTimeAsync(0);
      }),
  };
}

const json = (content: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    headers: { 'Content-Type': 'application/json' },
  });

const bodyOf = (call: unknown[]) =>
  JSON.parse(String((call[1] as RequestInit).body)) as {
    stream?: boolean;
    model: string;
  };

const saved = () =>
  vi
    .mocked(addItem)
    .mock.calls.map((c) => c[2] as { role: string; content: string });

async function sendHello(text = 'hello there') {
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: text },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await vi.advanceTimersByTimeAsync(0);
  });
}

describe('AIChat streaming replies', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    resetKeylessHealth();
    localStorage.setItem('psw_chat_provider', 'own-key');
    vi.mocked(addItem).mockClear();
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows the reply as it arrives and saves it once when complete', async () => {
    const stream = liveStream();
    const fetchMock = vi.fn().mockResolvedValue(stream.response);
    vi.stubGlobal('fetch', fetchMock);
    render(<AIChat onSettings={() => undefined} />);
    await sendHello();
    expect(bodyOf(fetchMock.mock.calls[0]).stream).toBe(true);

    await stream.push(event('Breathe'));
    // A trailing partial sentence is held by the stream guard, so
    // unguarded model text never flashes before the final guard.
    act(() => vi.advanceTimersByTime(16));
    expect(screen.queryByTestId('streaming-reply')).toBeNull();
    await stream.push(event(' slowly.'));
    act(() => vi.advanceTimersByTime(16));
    expect(screen.getByTestId('streaming-reply')).toHaveTextContent(
      'Breathe slowly.',
    );
    expect(addItem).not.toHaveBeenCalled();

    await stream.push('data: [DONE]\n\n');
    expect(saved().map((m) => m.content)).toEqual([
      'hello there',
      'Breathe slowly.',
    ]);
    expect(screen.queryByTestId('streaming-reply')).toBeNull();
  });

  it('asks again without streaming when the stream breaks, dropping the partial text', async () => {
    const stream = liveStream();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(stream.response)
      .mockResolvedValueOnce(json('A whole answer.'));
    vi.stubGlobal('fetch', fetchMock);
    render(<AIChat onSettings={() => undefined} />);
    await sendHello();
    await stream.push(event('Half'));
    await stream.close();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(bodyOf(fetchMock.mock.calls[1]).stream).toBeUndefined();
    expect(saved().map((m) => m.content)).toEqual([
      'hello there',
      'A whole answer.',
    ]);
    expect(screen.queryByTestId('streaming-reply')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('leaves no bubble behind when the fallback fails too', async () => {
    const stream = liveStream();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(stream.response)
        .mockResolvedValueOnce(new Response('', { status: 500 })),
    );
    render(<AIChat onSettings={() => undefined} />);
    await sendHello();
    await stream.push(event('Half'));
    await stream.close();

    expect(screen.getByRole('alert')).toHaveTextContent(
      'OpenRouter returned an error (500)',
    );
    expect(screen.queryByTestId('streaming-reply')).toBeNull();
    expect(screen.getByRole('textbox')).toHaveValue('hello there');
    expect(addItem).not.toHaveBeenCalled();
  });

  it('can be stopped mid-stream from the slow-reply notice without saving the partial reply', async () => {
    localStorage.setItem('psw_chat_provider', 'keyless');
    const stream = liveStream();
    const fetchMock = vi.fn().mockResolvedValue(stream.response);
    vi.stubGlobal('fetch', fetchMock);
    render(<AIChat onSettings={() => undefined} />);
    await sendHello();
    await stream.push(event('Half'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SLOW_REPLY_MS);
    });
    expect(screen.getByTestId('slow-reply-notice')).toHaveTextContent(
      /Still (writing|thinking)/,
    );

    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Use Offline CBT Guide now' }),
      );
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(saved().map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(saved()[1].content).not.toContain('Half');
    expect(screen.queryByTestId('streaming-reply')).toBeNull();
  });
  it('never streams raw model text on a panic turn', async () => {
    const stream = liveStream();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(stream.response));
    render(<AIChat onSettings={() => undefined} />);
    await sendHello('panic attack now, my heart is pounding');
    await stream.push(event('You are safe, call 01712-345678.'));
    act(() => vi.advanceTimersByTime(16));
    expect(screen.queryByTestId('streaming-reply')).toBeNull();
    expect(screen.getByTestId('safety-streaming-reply')).toHaveTextContent(
      "I'm here. A fuller reply is on its way.",
    );
    expect(document.body.textContent).not.toContain('01712');
    await stream.push('data: [DONE]\n\n');
    const reply = saved()[1].content;
    expect(reply).not.toContain('01712');
    expect(reply).not.toContain('You are safe');
  });
});
