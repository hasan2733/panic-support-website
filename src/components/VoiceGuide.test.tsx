import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import VoiceGuide from './VoiceGuide';
import { LanguageProvider } from '../i18n/LanguageContext';
import { AuthProvider } from '../context/AuthContext';

vi.mock('../context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  useAuth: () => ({ user: null, loading: false }),
}));

function renderGuide() {
  return render(
    <AuthProvider>
      <LanguageProvider>
        <VoiceGuide />
      </LanguageProvider>
    </AuthProvider>,
  );
}

describe('VoiceGuide (F10)', () => {
  const synth = {
    cancel: vi.fn(),
    speak: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    getVoices: vi.fn(() => [{ lang: 'en-US' }, { lang: 'bn-BD' }]),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    Object.defineProperty(window, 'speechSynthesis', {
      value: synth,
      configurable: true,
    });
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        lang = '';
        rate = 1;
        voice: unknown = null;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(public text: string) {}
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('never autoplays; Listen speaks fixed steps, Stop cancels', () => {
    renderGuide();
    expect(synth.speak).not.toHaveBeenCalled();
    expect(screen.getByText(/Name five things/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
    expect(synth.speak).toHaveBeenCalledTimes(1);
    const utterance = synth.speak.mock.calls[0][0] as { text: string };
    expect(utterance.text).toMatch(/five things/);
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(synth.pause).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(synth.cancel).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Listen' })).toBeInTheDocument();
  });

  it('quiet guide keeps the 999 line in the transcript', () => {
    renderGuide();
    fireEvent.click(screen.getByRole('button', { name: 'Quiet pause' }));
    expect(screen.getByText(/call 999/)).toBeInTheDocument();
  });

  it('Bangla mode speaks Bangla steps with a Bangla voice', () => {
    localStorage.setItem('psw_language', 'bn');
    renderGuide();
    fireEvent.click(screen.getByRole('button', { name: 'শুনুন' }));
    const utterance = synth.speak.mock.calls[0][0] as {
      text: string;
      lang: string;
      voice: { lang: string } | null;
    };
    expect(utterance.text).toMatch(/পাঁচটি/);
    expect(utterance.lang).toBe('bn-BD');
    expect(utterance.voice?.lang).toBe('bn-BD');
  });

  it('Bangla mode without a Bangla voice shows honest fallback copy', () => {
    localStorage.setItem('psw_language', 'bn');
    synth.getVoices.mockReturnValue([{ lang: 'en-US' }]);
    renderGuide();
    expect(screen.getByText(/বাংলা কণ্ঠ পাওয়া যায়নি/)).toBeInTheDocument();
    expect(screen.getByText(/পাঁচটি জিনিসের নাম বলুন/)).toBeInTheDocument();
  });

  it('unsupported browser still shows the full transcript', () => {
    // @ts-expect-error removing the API for this case
    delete window.speechSynthesis;
    renderGuide();
    expect(screen.getByText(/cannot speak aloud/)).toBeInTheDocument();
    expect(screen.getByText(/Name five things/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Listen' })).toBeDisabled();
  });
});
