import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AIChat from './AIChat';
import { resetKeylessHealth } from '../lib/keylessAutoRoute';
import { addItem } from '../lib/db';

/**
 * #519 Stop button + #518 history-cap notice.
 *
 * Stop must abort the in-flight cloud reply without auto-routing to
 * another model, duplicating the user message, saving a duplicate
 * reply, or removing the canonical crisis block; the partial reply is
 * kept, honestly labelled stopped/incomplete. Guests stay session-only.
 */

const state = vi.hoisted(() => ({
  uid: 'u1' as string | null,
  items: [] as unknown[],
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: state.uid ? { uid: state.uid } : null }),
}));
vi.mock('../hooks/useCollection', () => ({
  useCollection: () => ({ items: state.items, loading: false, error: '' }),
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
  };
}

/** A request that never answers but rejects like fetch when aborted. */
function hangingFetch(_url: string, init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () =>
      reject(new DOMException('Aborted', 'AbortError')),
    );
  });
}

const json = (content: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    headers: { 'Content-Type': 'application/json' },
  });

const saved = () =>
  vi
    .mocked(addItem)
    .mock.calls.map((c) => c[2] as { role: string; content: string });

async function send(text: string) {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function clickStop() {
  await act(async () => {
    fireEvent.click(screen.getByTestId('stop-reply'));
    await vi.advanceTimersByTimeAsync(0);
  });
}

describe('AIChat Stop button (#519)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    resetKeylessHealth();
    state.uid = 'u1';
    state.items = [];
    localStorage.setItem('psw_chat_provider', 'own-key');
    vi.mocked(addItem).mockClear();
    vi.mocked(addItem).mockResolvedValue({ id: 'new' } as never);
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('stops mid-stream, keeps the partial reply labelled incomplete, and can send again', async () => {
    const stream = liveStream();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(stream.response)
      .mockResolvedValueOnce(json('A fresh answer.'));
    vi.stubGlobal('fetch', fetchMock);
    render(<AIChat onSettings={() => undefined} />);
    await send('hello there');
    expect(screen.getByTestId('stop-reply')).toHaveTextContent('Stop');

    await stream.push(event('Breathe slowly.'));
    act(() => vi.advanceTimersByTime(16));
    expect(screen.getByTestId('streaming-reply')).toHaveTextContent(
      'Breathe slowly.',
    );

    await clickStop();
    expect(screen.queryByTestId('stop-reply')).toBeNull();
    expect(screen.queryByTestId('streaming-reply')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    // User message kept exactly once; partial kept, labelled stopped.
    expect(saved().map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(saved()[0].content).toBe('hello there');
    expect(saved()[1].content).toContain('Breathe slowly.');
    expect(saved()[1].content).toMatch(
      /Stopped here\. This reply is incomplete\./,
    );
    // Composer is free again (past the anti-spam gap, a new send works
    // and does not duplicate the stopped exchange).
    expect(screen.getByRole('textbox')).toHaveValue('');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_100);
    });
    await send('another thought');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(saved().map((m) => m.role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
    ]);
    expect(saved()[3].content).toBe('A fresh answer.');
  });

  it('stops before the first chunk without auto-routing to another keyless model', async () => {
    localStorage.setItem('psw_chat_provider', 'keyless');
    const fetchMock = vi.fn().mockImplementation(hangingFetch);
    vi.stubGlobal('fetch', fetchMock);
    render(<AIChat onSettings={() => undefined} />);
    await send('hello there');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await clickStop();
    // No next model, no offline-guide fallback reply for a cancelled send.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(saved().map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(saved()[1].content).toMatch(
      /Reply stopped before it arrived — this reply is incomplete\./,
    );
  });

  it('stopping a crisis reply keeps the canonical 999-first block', async () => {
    const fetchMock = vi.fn().mockImplementation(hangingFetch);
    vi.stubGlobal('fetch', fetchMock);
    render(<AIChat onSettings={() => undefined} />);
    await send('I want to die tonight');
    expect(screen.getByTestId('safety-streaming-reply')).toHaveTextContent(
      '999',
    );

    await clickStop();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(saved().map((m) => m.role)).toEqual(['user', 'assistant']);
    const reply = saved()[1].content;
    expect(reply).toContain('999');
    expect(reply).toContain('09612-119911');
    expect(reply.indexOf('999')).toBeLessThan(reply.indexOf('09612-119911'));
    expect(reply).toMatch(/3pm|3 pm|৩টা/);
    expect(reply).toMatch(/incomplete/);
    // Panic shortcut bar stays reachable throughout.
    expect(screen.getByTestId('panic-shortcut-bar')).toBeInTheDocument();
  });

  it('guest stop stays session-only and never writes Firestore', async () => {
    state.uid = null;
    localStorage.setItem('psw_chat_provider', 'keyless');
    const stream = liveStream();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(stream.response));
    render(<AIChat onSettings={() => undefined} />);
    await send('hello there');
    await stream.push(event('One slow breath.'));
    act(() => vi.advanceTimersByTime(16));
    await clickStop();

    expect(addItem).not.toHaveBeenCalled();
    expect(screen.getByText('hello there')).toBeInTheDocument();
    expect(
      screen.getAllByText(/Stopped here\. This reply is incomplete\./).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows no Stop button for the instant Offline CBT Guide', async () => {
    localStorage.setItem('psw_chat_provider', 'keyless');
    vi.stubGlobal('fetch', vi.fn().mockImplementation(hangingFetch));
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.change(
      screen.getByRole('combobox', { name: 'Choose keyless AI model' }),
      { target: { value: 'local:cbt-coach' } },
    );
    await send('I feel panicky right now');
    expect(screen.queryByTestId('stop-reply')).toBeNull();
    expect(saved().map((m) => m.role)).toEqual(['user', 'assistant']);
  });
});

describe('AIChat history-cap notice (#518)', () => {
  const history = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      id: `m${i}`,
      role: i % 2 ? 'assistant' : 'user',
      content: `message ${i}`,
      createdAt: i + 1,
      timestamp: i + 1,
    }));

  beforeEach(() => {
    localStorage.clear();
    state.uid = 'u1';
    state.items = [];
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('shows the honest notice only at exactly 300 loaded messages', () => {
    state.items = history(300);
    render(<AIChat onSettings={() => undefined} />);
    const notice = screen.getByTestId('chat-history-cap-notice');
    expect(notice).toHaveTextContent(
      'Showing your most recent 300 messages here. Older messages can be loaded a page at a time.',
    );
    expect(screen.getByTestId('chat-load-older')).toHaveTextContent(
      'Load older messages',
    );
    expect(notice).not.toHaveAttribute('aria-live');
  });

  it('shows no notice below 300, and none for guests', () => {
    state.items = history(299);
    const { unmount } = render(<AIChat onSettings={() => undefined} />);
    expect(screen.queryByTestId('chat-history-cap-notice')).toBeNull();
    unmount();

    state.uid = null;
    state.items = history(300);
    render(<AIChat onSettings={() => undefined} />);
    expect(screen.queryByTestId('chat-history-cap-notice')).toBeNull();
    expect(screen.queryByTestId('chat-load-older')).toBeNull();
  });

  it('shows the notice in Bangla when Bangla is selected', () => {
    localStorage.setItem('psw_language', 'bn');
    state.items = history(300);
    render(<AIChat onSettings={() => undefined} />);
    expect(screen.getByTestId('chat-history-cap-notice')).toHaveTextContent(
      'এখানে আপনার সাম্প্রতিক ৩০০টি বার্তা দেখানো হচ্ছে। আগের বার্তাগুলো এক পৃষ্ঠা করে লোড করা যাবে।',
    );
    expect(screen.getByTestId('chat-load-older')).toHaveTextContent(
      'আগের বার্তা লোড করুন',
    );
  });
});
