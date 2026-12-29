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
  generateLocalCbtReply: () => 'Breathe in slowly. Hold it gently!',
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

class FakeRecognition {
  static instances: FakeRecognition[] = [];
  lang = '';
  interimResults = false;
  continuous = true;
  onresult:
    | ((event: {
        resultIndex: number;
        results: {
          length: number;
          [index: number]: {
            isFinal: boolean;
            [index: number]: { transcript: string };
          };
        };
      }) => void)
    | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn(() => this.onend?.());
  abort = vi.fn(() => this.onend?.());
  constructor() {
    FakeRecognition.instances.push(this);
  }
  emit(transcript: string, isFinal: boolean) {
    const result = Object.assign([{ transcript }], { isFinal });
    this.onresult?.({
      resultIndex: 0,
      results: Object.assign([result], { length: 1 }),
    });
  }
}

describe('AIChat voice conversation (#344)', () => {
  const spoken: FakeUtterance[] = [];
  const synth = {
    speak: vi.fn(),
    cancel: vi.fn(),
    getVoices: vi.fn(() => [] as unknown[]),
  };

  beforeEach(() => {
    spoken.length = 0;
    FakeRecognition.instances = [];
    synth.speak
      .mockReset()
      .mockImplementation((u: FakeUtterance) => spoken.push(u));
    synth.cancel.mockReset();
    synth.getVoices.mockReset().mockReturnValue([]);
    vi.stubGlobal('speechSynthesis', synth);
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('SpeechRecognition', FakeRecognition);
    localStorage.clear();
    resetKeylessHealth();
    localStorage.setItem('psw_chat_provider', 'keyless');
    localStorage.setItem('psw_keyless_model', 'local:cbt-coach');
    vi.mocked(addItem).mockClear();
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => vi.unstubAllGlobals());

  const mic = () =>
    screen.getByRole('button', { name: /voice input|ভয়েস ইনপুট/i });

  it('recognises in the app language and reviews before sending by default', () => {
    localStorage.setItem('psw_language', 'bn');
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(mic());
    const recognition = FakeRecognition.instances[0];
    expect(recognition.lang).toBe('bn-BD');
    act(() => recognition.emit('আমি উদ্বিগ্ন', true));
    expect(screen.getByRole('textbox')).toHaveValue('আমি উদ্বিগ্ন');
    expect(addItem).not.toHaveBeenCalled();
  });

  it('lets the voice-language override win over the app language', () => {
    localStorage.setItem('psw_language', 'bn');
    localStorage.setItem('psw_voice_lang', 'en-US');
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(mic());
    expect(FakeRecognition.instances[0].lang).toBe('en-US');
  });

  it('shows a specific notice when the language is unsupported', () => {
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(mic());
    act(() =>
      FakeRecognition.instances[0].onerror?.({
        error: 'language-not-supported',
      }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      /not available in this browser/i,
    );
    expect(addItem).not.toHaveBeenCalled();
  });

  it('auto-sends a final transcript only when opted in', async () => {
    localStorage.setItem('psw_voice_autosend', '1');
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(mic());
    await act(async () => {
      FakeRecognition.instances[0].emit('hello', true);
    });
    expect(addItem).toHaveBeenCalledWith(
      'u1',
      'chatMessages',
      expect.objectContaining({ role: 'user', content: 'hello' }),
    );
  });

  it('barge-in: tapping the mic while speaking cancels TTS first', async () => {
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Voice replies off/ }));
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'hello' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    });
    expect(spoken.length).toBeGreaterThan(0);
    synth.cancel.mockClear();
    fireEvent.click(mic());
    expect(synth.cancel).toHaveBeenCalled();
    expect(FakeRecognition.instances[FakeRecognition.instances.length - 1]?.start).toHaveBeenCalled();
    expect(
      synth.cancel.mock.invocationCallOrder[0],
    ).toBeLessThan(
      vi.mocked(FakeRecognition.instances[FakeRecognition.instances.length - 1]!.start).mock
        .invocationCallOrder[0],
    );
  });

  it('loops back to listening after a spoken reply in conversation mode', async () => {
    localStorage.setItem('psw_voice_autosend', '1');
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Voice replies off/ }));
    fireEvent.click(mic());
    await act(async () => {
      FakeRecognition.instances[0].emit('hello', true);
    });
    expect(spoken.length).toBeGreaterThan(0);
    const before = FakeRecognition.instances.length;
    act(() => {
      for (const u of spoken) u.onend?.();
    });
    expect(FakeRecognition.instances.length).toBeGreaterThan(before);
    expect(FakeRecognition.instances[FakeRecognition.instances.length - 1]?.start).toHaveBeenCalled();
  });
});
