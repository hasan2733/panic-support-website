import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AIChat from './AIChat';
import { resetKeylessHealth } from '../lib/keylessAutoRoute';
import { addItem } from '../lib/db';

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
  addItem: vi.fn().mockResolvedValue({ id: 'assistant-1' }),
  clearUserCollection: vi.fn(),
}));
vi.mock('../lib/chatProvider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/chatProvider')>();
  return { ...actual, fetchLiveKeylessModels: vi.fn().mockResolvedValue([]) };
});
vi.mock('../lib/localCbtCoach', () => ({
  generateLocalCbtReply: () =>
    'Breathe in slowly. Hold it gently! আপনি ঠিক আছেন।',
}));

class FakeUtterance {
  text: string;
  rate = 1;
  lang = '';
  voice: unknown = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

describe('AIChat voice replies', () => {
  const spoken: FakeUtterance[] = [];
  const synth = {
    speak: vi.fn(),
    cancel: vi.fn(),
    getVoices: vi.fn(() => [] as unknown[]),
  };

  beforeEach(() => {
    spoken.length = 0;
    synth.speak
      .mockReset()
      .mockImplementation((u: FakeUtterance) => spoken.push(u));
    synth.cancel.mockReset();
    synth.getVoices
      .mockReset()
      .mockReturnValue([
        { lang: 'en-US', name: 'English', default: true, localService: true },
        { lang: 'bn-BD', name: 'Bangla', default: false, localService: true },
      ]);
    vi.stubGlobal('speechSynthesis', synth);
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    localStorage.clear();
    resetKeylessHealth();
    localStorage.setItem('psw_chat_provider', 'keyless');
    localStorage.setItem('psw_keyless_model', 'local:cbt-coach');
    vi.mocked(addItem).mockClear();
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => vi.unstubAllGlobals());

  async function send(text: string) {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    });
  }

  it('speaks a reply one sentence at a time, in order', async () => {
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Voice replies off/ }));
    await send('hello');
    expect(spoken.map((u) => u.text)).toEqual([
      'Breathe in slowly.',
      'Hold it gently!',
      'আপনি ঠিক আছেন।',
    ]);
  });

  it('shows the stop button while speaking and clears the queue when stopped', async () => {
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Voice replies off/ }));
    await send('hello');
    synth.cancel.mockClear();
    fireEvent.click(await screen.findByRole('button', { name: /Stop audio/ }));
    expect(synth.cancel).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Stop audio/ })).toBeNull();
  });

  it('hides the stop button once the last sentence has finished', async () => {
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Voice replies off/ }));
    await send('hello');
    expect(
      screen.getByRole('button', { name: /Stop audio/ }),
    ).toBeInTheDocument();
    act(() => spoken[0].onend?.());
    act(() => spoken[1].onend?.());
    expect(
      screen.getByRole('button', { name: /Stop audio/ }),
    ).toBeInTheDocument();
    act(() => spoken[2].onend?.());
    expect(screen.queryByRole('button', { name: /Stop audio/ })).toBeNull();
  });

  it('keeps the stop button while later sentences are still speaking after one fails', async () => {
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Voice replies off/ }));
    await send('hello');
    act(() => spoken[0].onend?.());
    act(() => spoken[1].onerror?.());
    expect(
      screen.getByRole('button', { name: /Stop audio/ }),
    ).toBeInTheDocument();
    act(() => spoken[2].onend?.());
    expect(screen.queryByRole('button', { name: /Stop audio/ })).toBeNull();
  });

  it('cancels speech as soon as a new message is sent, before its reply arrives', async () => {
    localStorage.setItem('psw_keyless_model', 'llm7:gemma4:31b');
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Voice replies off/ }));
    synth.cancel.mockClear();
    await send('hello');
    expect(synth.cancel).toHaveBeenCalled();
    expect(synth.speak).not.toHaveBeenCalled();
  });

  it('reads English UI replies with an English voice (en-US)', async () => {
    const enVoice = {
      lang: 'en-US',
      name: 'English',
      default: true,
      localService: true,
    };
    synth.getVoices.mockReturnValue([
      { lang: 'bn-BD', name: 'Bangla', default: false, localService: true },
      enVoice,
    ]);
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Voice replies off/ }));
    await send('hello');
    // English sentences read in English; the Bangla sentence in the
    // same reply reads with the Bangla voice, never as English.
    expect(spoken.map((u) => u.lang)).toEqual(['en-US', 'en-US', 'bn-BD']);
    expect(spoken[0].voice).toBe(enVoice);
    expect(spoken[2].voice).toMatchObject({ lang: 'bn-BD' });
    expect(screen.queryByTestId('voice-notice')).toBeNull();
  });

  it('reads Bangla sentences with a Bangla voice in Roman Bangla mode', async () => {
    localStorage.setItem('psw_language', 'bn-Latn');
    const bnVoice = {
      lang: 'bn-BD',
      name: 'Bangla',
      default: false,
      localService: true,
    };
    const enVoice = {
      lang: 'en-US',
      name: 'English',
      default: true,
      localService: true,
    };
    synth.getVoices.mockReturnValue([enVoice, bnVoice]);
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: /voice uttor bondho|ভয়েস উত্তর বন্ধ/,
      }),
    );
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'hello' },
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: /pathan|পাঠান|Send/ }),
      );
    });
    expect(spoken.map((u) => u.lang)).toEqual(['en-US', 'en-US', 'bn-BD']);
    expect(spoken[2].voice).toBe(bnVoice);
  });

  it('reads Bangla UI replies with a Bangla voice (bn-BD)', async () => {
    localStorage.setItem('psw_language', 'bn');
    const bnVoice = {
      lang: 'bn-BD',
      name: 'Bangla',
      default: false,
      localService: true,
    };
    synth.getVoices.mockReturnValue([
      { lang: 'en-US', name: 'English', default: true, localService: true },
      bnVoice,
    ]);
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /ভয়েস উত্তর বন্ধ/ }));
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'হ্যালো' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'পাঠান' }));
    });
    expect(spoken.length).toBeGreaterThan(0);
    expect(spoken.every((u) => u.lang === 'bn-BD' && u.voice === bnVoice)).toBe(
      true,
    );
    expect(screen.queryByTestId('voice-notice')).toBeNull();
  });

  it('says honestly when the device has no Bangla voice', async () => {
    localStorage.setItem('psw_language', 'bn');
    synth.getVoices.mockReturnValue([
      { lang: 'en-US', name: 'English', default: true, localService: true },
    ]);
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /ভয়েস উত্তর বন্ধ/ }));
    const notice = await screen.findByTestId('voice-notice');
    expect(notice).toHaveTextContent(/কোনো বাংলা কণ্ঠ পাওয়া যাচ্ছে না/);
    expect(synth.speak).not.toHaveBeenCalled();
  });

  it('does not speak when voice replies are off', async () => {
    render(<AIChat onSettings={() => undefined} />);
    await send('hello');
    expect(synth.speak).not.toHaveBeenCalled();
  });
});
