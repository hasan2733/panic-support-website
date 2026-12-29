import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LearningAudio from './LearningAudio';
import { LanguageProvider } from '../i18n/LanguageContext';
import type { ReaderDocument } from '../data/learning';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}));

const doc: ReaderDocument = {
  id: 'test',
  kind: 'resource',
  title: 'Test',
  subtitle: '',
  sourceLabel: 'Test',
  sections: [
    {
      id: 's1',
      titleEn: 'First',
      titleBn: 'প্রথম',
      paragraphsEn: ['Breathe in. Breathe out.'],
      paragraphsBn: ['শ্বাস নিন। শ্বাস ছাড়ুন।'],
    },
  ],
  mcqSourceEn: [],
  mcqDistractorEn: [],
  mcqSourceBn: [],
  mcqDistractorBn: [],
  mcqFixed: [],
};

class FakeUtterance {
  text: string;
  rate = 1;
  lang = '';
  voice: unknown = null;
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

describe('LearningAudio', () => {
  const spoken: FakeUtterance[] = [];
  const synth = {
    speak: vi.fn(),
    cancel: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    getVoices: vi.fn(() => [] as unknown[]),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };

  beforeEach(() => {
    spoken.length = 0;
    synth.speak.mockReset().mockImplementation((u: FakeUtterance) => spoken.push(u));
    synth.cancel.mockReset();
    synth.pause.mockReset();
    synth.resume.mockReset();
    synth.getVoices.mockReset().mockReturnValue([
      { lang: 'bn-BD', default: true, localService: true },
      { lang: 'en-US', default: false, localService: true },
    ]);
    vi.stubGlobal('speechSynthesis', synth);
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    localStorage.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  function renderAudio(readerLang: 'bn' | 'en', onCurrent = vi.fn()) {
    render(
      <LanguageProvider>
        <LearningAudio doc={doc} readerLang={readerLang} onCurrentChange={onCurrent} />
      </LanguageProvider>,
    );
    return onCurrent;
  }

  it('Bangla mode plays pre-generated MP3 chapter-by-chapter and highlights paragraph', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => btoa('fake-mp3') })));
    URL.createObjectURL = vi.fn(() => 'blob:bn-audio');
    const play = vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pause = vi.spyOn(window.HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    const onCurrent = renderAudio('bn');
    fireEvent.click(screen.getByRole('button', { name: /Play|চালান/ }));
    const audio = document.querySelector('audio')!;
    await waitFor(() => expect(audio.getAttribute('src')).toMatch(/^blob:/));
    expect(play).toHaveBeenCalled();
    expect(spoken).toHaveLength(0);
    fireEvent.ended(audio);
    await waitFor(() => expect(play.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(onCurrent).toHaveBeenCalledWith('s1:bn:0');
    fireEvent.click(screen.getByRole('button', { name: /Pause|থামান/ }));
    expect(pause).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Resume|আবার চালান/ }));
    expect(play.mock.calls.length).toBeGreaterThanOrEqual(3);
    fireEvent.click(screen.getByRole('button', { name: /Stop|বন্ধ করুন/ }));
    play.mockRestore(); pause.mockRestore();
  });

  it('no Bangla voice on device: Bangla MP3 still plays, no notice', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => btoa('fake-mp3') })));
    URL.createObjectURL = vi.fn(() => 'blob:bn-audio');
    synth.getVoices.mockReturnValue([
      { lang: 'en-US', default: true, localService: true },
    ]);
    const play = vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    renderAudio('bn');
    expect(screen.queryByText(/no Bangla voice|বাংলা ভয়েস নেই/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Play|চালান/ }));
    await waitFor(() => expect(play).toHaveBeenCalled());
    expect(spoken).toHaveLength(0);
    play.mockRestore();
  });

  it('English mode uses en-US', () => {
    renderAudio('en');
    fireEvent.click(screen.getByRole('button', { name: /Play/ }));
    expect(spoken[0].lang).toBe('en-US');
    expect(spoken[0].text).toContain('First');
  });

  // Regression: ArticleReader passes an inline onCurrentChange that
  // setStates on every chunk, so the parent re-renders with a new
  // callback identity while playback is running. That must not stop
  // playback — previously the stop-effect cleanup cancelled speech
  // right after the chapter title started ("only hears the title").
  it('inline onCurrentChange re-renders do not cancel English playback', () => {
    const twoChapters: ReaderDocument = {
      ...doc,
      sections: [
        {
          id: 'how',
          titleEn: 'How to read this article',
          titleBn: 'কীভাবে পড়বেন',
          paragraphsEn: ['Read one chapter at a time.'],
          paragraphsBn: [],
        },
        {
          id: 'abstract',
          titleEn: 'Abstract — part 1',
          titleBn: 'সারসংক্ষেপ — অংশ ১',
          paragraphsEn: ['Generalized anxiety disorder is common.'],
          paragraphsBn: [],
        },
      ],
    };
    function Parent() {
      const [, setKey] = useState<string | null>(null);
      return (
        <LanguageProvider>
          <LearningAudio
            doc={twoChapters}
            readerLang="en"
            onCurrentChange={(key) => setKey(key)}
          />
        </LanguageProvider>
      );
    }
    render(<Parent />);
    fireEvent.click(screen.getByRole('button', { name: /Play/ }));
    // Title chunk started and was NOT cancelled by the parent re-render.
    expect(spoken.map((u) => u.text)).toEqual(['How to read this article']);
    expect(synth.cancel).toHaveBeenCalledTimes(1); // only speakFrom's own reset
    expect(screen.getByRole('button', { name: /Pause/ })).toBeTruthy();
    // Advance chunk by chunk through both chapters.
    act(() => spoken[0].onend?.());
    expect(spoken[1].text).toBe('Read one chapter at a time.');
    act(() => spoken[1].onend?.());
    expect(spoken[2].text).toBe('Abstract — part 1');
    act(() => spoken[2].onend?.());
    expect(spoken[3].text).toBe('Generalized anxiety disorder is common.');
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    act(() => spoken[3].onend?.());
    expect(screen.getByRole('button', { name: /Play/ })).toBeTruthy();
  });

  it('inline onCurrentChange re-renders do not pause Bangla MP3 playback', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => btoa('fake-mp3') })));
    URL.createObjectURL = vi.fn(() => 'blob:bn-audio');
    const play = vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pause = vi.spyOn(window.HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    function Parent() {
      const [, setKey] = useState<string | null>(null);
      return (
        <LanguageProvider>
          <LearningAudio
            doc={doc}
            readerLang="bn"
            onCurrentChange={(key) => setKey(key)}
          />
        </LanguageProvider>
      );
    }
    render(<Parent />);
    fireEvent.click(screen.getByRole('button', { name: /Play|চালান/ }));
    const audio = document.querySelector('audio')!;
    await waitFor(() => expect(audio.getAttribute('src')).toMatch(/^blob:/));
    expect(play).toHaveBeenCalled();
    // speakFrom pauses once before starting; the parent re-render for
    // the highlight key must not pause the playing MP3 again.
    const pausesAfterStart = pause.mock.calls.length;
    fireEvent.ended(audio);
    await waitFor(() => expect(play.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(pause.mock.calls.length).toBe(pausesAfterStart);
    expect(screen.getByRole('button', { name: /Pause|থামান/ })).toBeTruthy();
    play.mockRestore(); pause.mockRestore();
  });
});

describe('LearningAudio slow-network fallback (#452)', () => {
  it('shows buffering on stall, retry after slow start, clears on playing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, text: async () => btoa('fake-mp3') })),
    );
    URL.createObjectURL = vi.fn(() => 'blob:bn-audio');
    const play = vi
      .spyOn(window.HTMLMediaElement.prototype, 'play')
      .mockResolvedValue(undefined);
    const pause = vi
      .spyOn(window.HTMLMediaElement.prototype, 'pause')
      .mockImplementation(() => {});
    render(
      <LanguageProvider>
        <LearningAudio doc={doc} readerLang="bn" onCurrentChange={vi.fn()} />
      </LanguageProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Play|চালান/ }));
    const audio = document.querySelector('audio')!;
    await waitFor(() => expect(audio.getAttribute('src')).toMatch(/^blob:/));
    // Buffering is announced while the MP3 loads; transcript remains.
    expect(screen.getByText(/Loading audio|অডিও লোড হচ্ছে/)).toBeTruthy();
    fireEvent.waiting(audio);
    expect(screen.getByText(/Loading audio|অডিও লোড হচ্ছে/)).toBeTruthy();
    // Slow start past the threshold offers an honest retry.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 6100));
    });
    expect(
      screen.getByRole('button', { name: /Try audio again|অডিও আবার/ }),
    ).toBeTruthy();
    expect(screen.getByText(/taking a long time|অনেক সময়/)).toBeTruthy();
    // Playback starting clears buffering + retry.
    fireEvent.playing(audio);
    expect(screen.queryByText(/Loading audio|অডিও লোড হচ্ছে/)).toBeNull();
    expect(
      screen.queryByRole('button', { name: /Try audio again|অডিও আবার/ }),
    ).toBeNull();
    play.mockRestore();
    pause.mockRestore();
  }, 15000);
});
