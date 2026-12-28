import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MEDITATIONS } from '../data/meditations';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import { clearCopingFeedbackCache } from '../lib/copingFeedback';
import PracticeStudio, { SyncedMeditationCard, Timer } from './PracticeStudio';

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../hooks/useCollection', () => ({
  useCollection: () => ({ items: [], loading: false, error: '' }),
}));
vi.mock('../lib/db', () => ({ addItem: vi.fn(), updateItem: vi.fn(), deleteItem: vi.fn() }));
vi.mock('./CalmGames', () => ({ default: () => null }));
vi.mock('./DramaTriangleGame', () => ({ default: () => null }));

describe('practice Timer', () => {
  afterEach(() => vi.useRealTimers());
  it('completes again after reset (held PR #95 regression)', () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();
    render(<Timer minutes={1} onComplete={onComplete} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Done ✓' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(onComplete).toHaveBeenCalledTimes(2);
  });
  it('pause freezes remaining time and resume finishes it', () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();
    render(<Timer minutes={1} onComplete={onComplete} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    act(() => { vi.advanceTimersByTime(10_000); });
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.getByText('00:50')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(600_000); });
    expect(onComplete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    act(() => { vi.advanceTimersByTime(50_000); });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});

describe('SyncedMeditationCard transcript visibility', () => {
  it('hides the transcript until audio plays or the user toggles Show transcript', () => {
    const m = MEDITATIONS[0];
    render(
      <SyncedMeditationCard
        meditation={m}
        todayCount={0}
        totalCount={0}
        history={[]}
        onSavePractice={vi.fn()}
      />,
    );

    expect(screen.queryByText(/Now speaking/)).not.toBeInTheDocument();
    expect(screen.queryByText(m.transcript[0])).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show transcript' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    // English now uses the same per-paragraph MP3 player as Bangla.
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    fireEvent.click(screen.getByRole('button', { name: /Play/ }));
    expect(screen.getByText(/Now speaking · Part 1/)).toBeInTheDocument();
    expect(screen.getAllByText(m.transcript[0]).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: /Stop/ }));
    expect(screen.queryByText(/Now speaking/)).not.toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});

import { LanguageProvider } from '../i18n/LanguageContext';
import { MEDITATIONS_BN } from '../data/meditationsBn';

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

describe('SyncedMeditationCard Bangla mode', () => {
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

  function renderBn() {
    localStorage.setItem('psw_language', 'bn');
    const m = MEDITATIONS[0];
    const utils = render(
      <LanguageProvider>
        <SyncedMeditationCard
          meditation={m}
          todayCount={0}
          totalCount={0}
          history={[]}
          onSavePractice={vi.fn()}
        />
      </LanguageProvider>,
    );
    return { m, ...utils };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('shows Bangla title/description/transcript and plays Bangla MP3 (no device voice needed)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => btoa('fake-mp3') })));
    URL.createObjectURL = vi.fn(() => 'blob:bn-audio');
    spoken.length = 0;
    synth.speak.mockReset().mockImplementation((u: FakeUtterance) => spoken.push(u));
    synth.getVoices.mockReset().mockReturnValue([
      { lang: 'en-US', name: 'English', default: true, localService: true },
    ]);
    vi.stubGlobal('speechSynthesis', synth);
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    const play = vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pause = vi.spyOn(window.HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    const { container } = renderBn();
    const bn = MEDITATIONS_BN['calm-breathing'];
    expect(screen.getByText(bn.title)).toBeInTheDocument();
    expect(screen.getByText(bn.description)).toBeInTheDocument();
    expect(screen.queryByText(/বাংলা ভয়েস নেই/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /চালান/ }));
    const audio = container.querySelector('audio')!;
    await waitFor(() => expect(audio.getAttribute('src')).toMatch(/^blob:/));
    expect(play).toHaveBeenCalled();
    expect(spoken).toHaveLength(0);
    expect(screen.getAllByText(bn.transcript[0]).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole('button', { name: /থামান/ }));
    expect(pause).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /আবার চালান/ }));
    expect(play.mock.calls.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(screen.getByRole('button', { name: /বন্ধ করুন/ }));
    play.mockRestore(); pause.mockRestore();
  });

  it('no Bangla voice on device: Bangla MP3 still plays, no honest-notice needed', () => {
    synth.getVoices.mockReset().mockReturnValue([]);
    vi.stubGlobal('speechSynthesis', synth);
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    const play = vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    renderBn();
    expect(screen.queryByText(/বাংলা ভয়েস নেই/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /চালান/ })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'ট্রান্সক্রিপ্ট দেখান' }));
    expect(
      screen.getAllByText(MEDITATIONS_BN['calm-breathing'].transcript[0]).length,
    ).toBeGreaterThanOrEqual(1);
    play.mockRestore();
  });

  it('Bangla scripts match English paragraph counts for every meditation', () => {
    for (const m of MEDITATIONS) {
      const bn = MEDITATIONS_BN[m.id];
      expect(bn, m.id).toBeTruthy();
      expect(bn.transcript.length).toBe(m.transcript.length);
      expect(bn.title).toMatch(/[\u0980-\u09FF]/);
      for (const line of bn.transcript) expect(line).toMatch(/[\u0980-\u09FF]/);
    }
  });
});

describe('PracticeStudio pre-rating carry', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    clearCopingFeedbackCache(null);
  });
  afterEach(() => vi.restoreAllMocks());

  const renderStudio = () =>
    render(
      <LanguageProvider>
        <PracticeStudio />
      </LanguageProvider>,
    );

  const preRateFirstMeditation = (value: number) => {
    fireEvent.click(
      screen.getAllByRole('button', { name: /Rate how you feel before/ })[0],
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: `Distress before you start (0–10): ${value} of 10`,
      }),
    );
    expect(screen.getByText(`Before: ${value}`)).toBeInTheDocument();
  };

  const completeFirstMeditation = () => {
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Record practice session' })[0],
    );
    return screen.getByRole('region', { name: /Rate Calm Breathing/ });
  };

  it('fresh pre-rating is carried into the capture prompt', () => {
    renderStudio();
    preRateFirstMeditation(7);
    const prompt = completeFirstMeditation();
    expect(within(prompt).getByText(/you rated this at the start/)).toBeInTheDocument();
    expect(
      within(prompt).getByRole('button', {
        name: /you rated this at the start \(0–10\): 7 of 10/,
      }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('expired pre-rating (over 20 minutes) stays retrospective', () => {
    renderStudio();
    preRateFirstMeditation(7);
    const realNow = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(realNow + 21 * 60_000);
    const prompt = completeFirstMeditation();
    expect(
      within(prompt).queryByText(/you rated this at the start/),
    ).not.toBeInTheDocument();
    expect(
      within(prompt).getByRole('button', {
        name: 'Distress before you started (0–10): 7 of 10',
      }),
    ).toHaveAttribute('aria-pressed', 'false');
  });

  it('skip does not re-carry the pre-rating on the next completion', () => {
    renderStudio();
    preRateFirstMeditation(7);
    const prompt = completeFirstMeditation();
    fireEvent.click(within(prompt).getByRole('button', { name: 'Skip' }));
    const again = completeFirstMeditation();
    expect(
      within(again).queryByText(/you rated this at the start/),
    ).not.toBeInTheDocument();
    expect(
      within(again).getByRole('button', {
        name: 'Distress before you started (0–10): 7 of 10',
      }),
    ).toHaveAttribute('aria-pressed', 'false');
  });
});
