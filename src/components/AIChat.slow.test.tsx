import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AIChat from './AIChat';
import { resetKeylessHealth } from '../lib/keylessAutoRoute';
import { addItem } from '../lib/db';
import { SLOW_REPLY_MS } from '../lib/chatRequest';
import { RateLimitError, checkRateLimit } from '../lib/rateLimit';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'u1' } }),
}));
vi.mock('../hooks/useCollection', () => ({
  useCollection: () => ({ items: [], loading: false, error: '' }),
}));
vi.mock('../hooks/useSyncedSettings', () => ({
  getStoredKey: () => '',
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

vi.mock('../lib/rateLimit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/rateLimit')>();
  return { ...actual, checkRateLimit: vi.fn(actual.checkRateLimit) };
});

/** A request that never answers but rejects like fetch when it is aborted. */
function hangingFetch(_url: string, init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () =>
      reject(new DOMException('Aborted', 'AbortError')),
    );
  });
}

function reply(text: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function sendHello() {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hello there' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  });
}

describe('AIChat slow replies', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    localStorage.clear();
    resetKeylessHealth();
    localStorage.setItem('psw_chat_provider', 'keyless');
    vi.mocked(addItem).mockClear();
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows the notice after the delay and retries once without a duplicate message', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(hangingFetch)
      .mockResolvedValueOnce(reply('A calm answer.'));
    vi.stubGlobal('fetch', fetchMock);

    render(<AIChat onSettings={() => undefined} />);
    await sendHello();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('slow-reply-notice')).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SLOW_REPLY_MS);
    });
    expect(screen.getByTestId('slow-reply-notice')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Retry with / }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const saved = vi.mocked(addItem).mock.calls.map((c) => c[2] as { role: string; content: string });
    expect(saved.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(saved.filter((m) => m.role === 'user')[0].content).toBe('hello there');
    expect(saved.filter((m) => m.role === 'assistant')).toHaveLength(1);
    expect(screen.queryByTestId('slow-reply-notice')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('answers with the offline guide when asked, and stores each message once', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(hangingFetch));

    render(<AIChat onSettings={() => undefined} />);
    await sendHello();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SLOW_REPLY_MS);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Use Offline CBT Guide now' }));
      await vi.advanceTimersByTimeAsync(0);
    });

    const saved = vi.mocked(addItem).mock.calls.map((c) => c[2] as { role: string });
    expect(saved.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(saved.filter((m) => m.role === 'assistant')).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('auto-routes to the offline guide when every model fails on its own', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);

    render(<AIChat onSettings={() => undefined} />);
    await sendHello();
    // All five cloud keyless models are tried automatically, then the
    // Offline CBT Guide answers — no pink banner, no manual retry.
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('auto-route-notice')).toHaveTextContent(
      'Offline CBT Guide',
    );
    const saved = vi.mocked(addItem).mock.calls.map((c) => c[2] as { role: string });
    expect(saved.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(saved.filter((m) => m.role === 'assistant')).toHaveLength(1);
  });

  it('hides the notice while a retry is running and shows it again if that is slow too', async () => {
    const fetchMock = vi.fn().mockImplementation(hangingFetch);
    vi.stubGlobal('fetch', fetchMock);

    render(<AIChat onSettings={() => undefined} />);
    await sendHello();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SLOW_REPLY_MS);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Retry with / }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('slow-reply-notice')).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SLOW_REPLY_MS);
    });
    expect(screen.getByTestId('slow-reply-notice')).toBeInTheDocument();
  });

  it('puts the message back when a retry is refused by the rate limit', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(hangingFetch));

    render(<AIChat onSettings={() => undefined} />);
    await sendHello();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SLOW_REPLY_MS);
    });
    vi.mocked(checkRateLimit).mockImplementationOnce(() => {
      throw new RateLimitError(2);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Retry with / }));
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Slow down a little');
    expect(screen.getByRole('textbox')).toHaveValue('hello there');
    expect(screen.queryByTestId('slow-reply-notice')).toBeNull();
    expect(addItem).not.toHaveBeenCalled();
  });
});
