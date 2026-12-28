import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AIChat from './AIChat';
import { addItem } from '../lib/db';
import {
  KEYLESS_ATTEMPT_TIMEOUT_MS,
  resetKeylessHealth,
} from '../lib/keylessAutoRoute';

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

function reply(text: string): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content: text } }] }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    },
  );
}

function modelOf(call: unknown[]): string {
  const init = call[1] as RequestInit;
  return (JSON.parse(String(init.body)) as { model: string }).model;
}

function savedMessages() {
  return vi.mocked(addItem).mock.calls.map(
    (c) =>
      c[2] as {
        role: string;
        content: string;
        source?: string;
        sourceLabel?: string;
      },
  );
}

async function sendHello() {
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'hello there' },
  });
  await act(async () => {
    // The send button is 'পাঠান' when Bangla is selected.
    fireEvent.click(screen.getByRole('button', { name: /^(Send|পাঠান)$/ }));
  });
}

describe('AIChat keyless auto-route', () => {
  beforeEach(() => {
    localStorage.clear();
    resetKeylessHealth();
    localStorage.setItem('psw_chat_provider', 'keyless');
    vi.mocked(addItem).mockClear();
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('routes past a rate-limited model automatically, saving the user message once', async () => {
    // Default selection is Gemma 4 31B; it rate-limits, Mistral answers.
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 429 }))
      .mockResolvedValueOnce(reply('A calm Mistral answer.'));
    vi.stubGlobal('fetch', fetchMock);

    render(<AIChat onSettings={() => undefined} />);
    await sendHello();

    expect(fetchMock.mock.calls.map(modelOf)).toEqual([
      'gemma4:31b',
      'mistral-Nemo-Instruct-2407',
    ]);
    const saved = savedMessages();
    expect(saved.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(saved.filter((m) => m.role === 'user')[0].content).toBe(
      'hello there',
    );
    expect(saved.filter((m) => m.role === 'assistant')).toEqual([
      expect.objectContaining({
        content: 'A calm Mistral answer.',
        source: 'ai',
        sourceLabel: 'Mistral Nemo',
      }),
    ]);
    // Calm switched-model notice instead of the pink banner + manual retry.
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('auto-route-notice')).toHaveTextContent(
      'Gemma 4 31B was busy, so this reply came from Mistral Nemo.',
    );
    expect(screen.queryByRole('button', { name: /^Retry with / })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Use Offline CBT Guide now' }),
    ).toBeNull();
  });

  it('routes past an empty "could not generate" reply instead of saving it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(reply(''))
      .mockResolvedValueOnce(reply('A real answer.'));
    vi.stubGlobal('fetch', fetchMock);

    render(<AIChat onSettings={() => undefined} />);
    await sendHello();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const saved = savedMessages();
    expect(saved.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(saved.filter((m) => m.role === 'assistant')[0].content).toBe(
      'A real answer.',
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('tries the selected model first, then the chain in order', async () => {
    localStorage.setItem('psw_keyless_model', 'llm7:gpt-oss:20b');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 429 }))
      .mockResolvedValueOnce(new Response('', { status: 500 }))
      .mockResolvedValueOnce(reply('Gemma answer.'));
    vi.stubGlobal('fetch', fetchMock);

    render(<AIChat onSettings={() => undefined} />);
    await sendHello();

    // Mistral's 500 is provider-level, so Pollinations is tried before
    // another LLM7 model (Gemma) instead of after it.
    expect(fetchMock.mock.calls.map(modelOf)).toEqual([
      'gpt-oss:20b',
      'mistral-Nemo-Instruct-2407',
      'openai',
    ]);
    expect(savedMessages().filter((m) => m.role === 'user')).toHaveLength(1);
    expect(screen.getByTestId('auto-route-notice')).toHaveTextContent(
      'GPT-OSS 20B was busy, so this reply came from GPT-Luna (Pollinations).',
    );
  });

  it('answers with the Offline CBT Guide when every keyless model fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response('', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);

    render(<AIChat onSettings={() => undefined} />);
    await sendHello();

    // 500s are provider-level: after Gemma fails, Pollinations is tried
    // before more LLM7 models instead of burning three doomed attempts.
    expect(fetchMock.mock.calls.map(modelOf)).toEqual([
      'gemma4:31b',
      'openai',
      'mistral-Nemo-Instruct-2407',
      'ovh-reasoning',
      'gpt-oss:20b',
    ]);
    const saved = savedMessages();
    expect(saved.filter((m) => m.role === 'user')).toHaveLength(1);
    const assistant = saved.filter((m) => m.role === 'assistant');
    expect(assistant).toHaveLength(1);
    expect(assistant[0].content).toContain('I hear you.');
    // Saved as the offline guide, never as AI, so the header stays
    // honest after reload.
    expect(assistant[0]).toMatchObject({ source: 'offline-guide' });
    expect(assistant[0]).not.toHaveProperty('sourceLabel');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('auto-route-notice')).toHaveTextContent(
      'this reply came from the Offline CBT Guide',
    );
    expect(screen.queryByRole('button', { name: /^Retry with / })).toBeNull();
  });

  it('routes to the next model when the selected one times out', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    try {
      const hangingFetch = (
        _url: string,
        init?: RequestInit,
      ): Promise<Response> =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        });
      const fetchMock = vi
        .fn()
        .mockImplementationOnce(hangingFetch)
        .mockResolvedValueOnce(reply('Answer after timeout.'));
      vi.stubGlobal('fetch', fetchMock);

      render(<AIChat onSettings={() => undefined} />);
      await sendHello();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(KEYLESS_ATTEMPT_TIMEOUT_MS);
      });

      expect(fetchMock.mock.calls.map(modelOf)).toEqual([
        'gemma4:31b',
        'mistral-Nemo-Instruct-2407',
      ]);
      const saved = savedMessages();
      expect(saved.filter((m) => m.role === 'user')).toHaveLength(1);
      expect(saved.filter((m) => m.role === 'assistant')[0].content).toBe(
        'Answer after timeout.',
      );
      expect(screen.queryByRole('alert')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the switched-model notice in Bangla when Bangla is selected', async () => {
    localStorage.setItem('psw_language', 'bn');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 429 }))
      .mockResolvedValueOnce(reply('A calm answer.'));
    vi.stubGlobal('fetch', fetchMock);

    render(<AIChat onSettings={() => undefined} />);
    await sendHello();

    expect(screen.getByTestId('auto-route-notice')).toHaveTextContent(
      'ব্যস্ত ছিল',
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('skips a just-rate-limited model on the next message and says why', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 429 }))
      // Fresh Response per call: a body can only be read once.
      .mockImplementation(async () => reply('Mistral answer.'));
    vi.stubGlobal('fetch', fetchMock);

    render(<AIChat onSettings={() => undefined} />);
    await sendHello();
    expect(fetchMock.mock.calls.map(modelOf)).toEqual([
      'gemma4:31b',
      'mistral-Nemo-Instruct-2407',
    ]);

    // Clear only the anti-spam cooldown; model health memory remains.
    localStorage.removeItem('psw_rate_chat_send');
    await sendHello();

    // Gemma is cooling down, so the second send starts with Mistral.
    expect(fetchMock.mock.calls.map(modelOf)).toEqual([
      'gemma4:31b',
      'mistral-Nemo-Instruct-2407',
      'mistral-Nemo-Instruct-2407',
    ]);
    expect(screen.getByTestId('auto-route-notice')).toHaveTextContent(
      /Gemma 4 31B hit its free limit recently/,
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
